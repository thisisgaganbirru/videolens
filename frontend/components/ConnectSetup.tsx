"use client";

import { createContext, useContext, useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { Check, ChevronDown, Copy, Plug } from "lucide-react";
import ConfirmDialog from "@/components/ConfirmDialog";
import { AppIcon } from "@/components/ConnectIcons";
import { useAuthUser } from "@/application/useAuthSession";
import { useConnectedApps, type ConnectedApp } from "@/application/useConnectedApps";
import { formatDay } from "@/components/format";

/* Hallmark · component: app buttons, client tabs with steps, copyable code (/mcp) · genre: editorial
 * theme: custom (app/tokens.css)
 * states: code: default · copied · copy blocked (text selected instead);
 *         tabs: default · hover · focus-visible · selected;
 *         connected apps: none, unknown or slow (the ordinary page) · one · several;
 *         disconnect: asking · working · failed · done (note)
 *
 * The interactive half of the connect page. The visitor never types a key
 * here: the snippets carry a placeholder, and the key goes straight into the AI
 * app's own config. With `mcpAddress` (the online server) Claude connects by
 * signing in, and the key setup is the smaller "Other apps". `apiBaseUrl` is this build's own API address, so the dev site hands
 * out dev's address and production its own. */

export function CodeBlock({ code, label }: { code: string; label: string }) {
  const [state, setState] = useState<"idle" | "copied" | "blocked">("idle");
  const codeRef = useRef<HTMLElement>(null);

  useEffect(() => {
    if (state !== "copied") return;
    const handle = window.setTimeout(() => setState("idle"), 1600);
    return () => window.clearTimeout(handle);
  }, [state]);

  const copy = () => {
    const blocked = () => {
      setState("blocked");
      const selection = window.getSelection();
      if (codeRef.current && selection) selection.selectAllChildren(codeRef.current);
    };
    if (navigator.clipboard?.writeText) navigator.clipboard.writeText(code).then(() => setState("copied"), blocked);
    else blocked();
  };

  return (
    <div className="connect-code">
      <div className="connect-code__bar">
        <span className="connect-code__label">{label}</span>
        <button type="button" className="connect-copy" onClick={copy} aria-label={`Copy: ${label}`}>
          {state === "copied" ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
          {state === "copied" ? "Copied" : "Copy"}
        </button>
      </div>
      <pre className="connect-code__text">
        <code ref={codeRef}>{code}</code>
      </pre>
      <p role="status" className={state === "blocked" ? "connect-code__note" : "sr-only"}>
        {state === "copied" && "Copied to the clipboard."}
        {state === "blocked" && "Copying is blocked here. The text is selected, so copy it by hand."}
      </p>
    </div>
  );
}

type Client = "claude-code" | "claude-desktop" | "cursor" | "codex" | "other";

const CLIENTS: { id: Client; label: string; how: string }[] = [
  { id: "claude-code", label: "Claude Code", how: "Terminal" },
  { id: "claude-desktop", label: "Claude Desktop", how: "Settings file" },
  { id: "cursor", label: "Cursor", how: "Settings file" },
  { id: "codex", label: "Codex", how: "Settings file" },
  { id: "other", label: "Other apps", how: "Any local MCP app" },
];

/* Which app is chosen, shared by the app buttons at the top and foot of the
   page and by the tabs they jump to. */
const ClientContext = createContext<{
  active: Client;
  choose: (client: Client) => void;
  /** "Other apps" unfolded; only on the page with the online server. */
  othersOpen: boolean;
  openOthers: (open: boolean) => void;
}>({
  active: "claude-code",
  choose: () => {},
  othersOpen: false,
  openOthers: () => {},
});

/* Claude itself connects by signing in; Claude Code stays for local files. */
const KEY_CLIENTS = CLIENTS.filter(({ id }) => id !== "claude-desktop");

type Connected = {
  apps: ConnectedApp[];
  disconnect: (app: ConnectedApp) => Promise<boolean>;
  /** Said once an app was disconnected here. */
  gone: string | null;
};

const ConnectedContext = createContext<Connected>({ apps: [], disconnect: async () => false, gone: null });

export function ConnectProvider({ children }: { children: ReactNode }) {
  const [active, setActive] = useState<Client>("claude-code");
  const [othersOpen, openOthers] = useState(false);
  const userId = useAuthUser().user?.id ?? null;
  const { apps, disconnect } = useConnectedApps(userId);
  const [ended, setEnded] = useState<{ userId: string | null; name: string } | null>(null);
  const connected = {
    apps,
    disconnect: async (app: ConnectedApp) => {
      const done = await disconnect(app);
      if (done) setEnded({ userId, name: app.name });
      return done;
    },
    /* Not for the next person, nor once the app is connected again. */
    gone: ended && ended.userId === userId && !apps.some(({ name }) => name === ended.name) ? ended.name : null,
  };
  return (
    <ConnectedContext value={connected}>
      <ClientContext value={{ active, choose: setActive, othersOpen, openOthers }}>{children}</ClientContext>
    </ConnectedContext>
  );
}

/** `connected` in place of the children once an allowed app is confirmed: any
 *  app, or the one named. */
export function WhenConnected({
  app,
  connected,
  children,
}: {
  app?: string;
  connected: ReactNode;
  children: ReactNode;
}) {
  const { apps } = useContext(ConnectedContext);
  return apps.some(({ name }) => !app || name === app) ? connected : children;
}

/** Claude has signed in already, so nothing asks for it again and the other
 *  apps' steps are the page's own. */
const useClaudeConnected = () => useContext(ConnectedContext).apps.some(({ name }) => name === "Claude");

/** The apps the signed-in account has allowed, in the hero. */
export function ConnectedApps() {
  const { apps, disconnect } = useContext(ConnectedContext);
  const [asked, setAsked] = useState<ConnectedApp | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const confirm = async (app: ConnectedApp) => {
    setBusy(true);
    setError(null);
    const done = await disconnect(app);
    setBusy(false);
    if (done) setAsked(null);
    else setError(`${app.name} couldn’t be disconnected. Check your connection and try again.`);
  };

  return (
    <div className="connect-on">
      <ul className="connect-on__apps" aria-label="Connected to your account">
        {apps.map((app) => (
          <li key={app.name}>
            <span className="connect-on__icon">
              {app.name === "Claude" ? (
                <AppIcon app="claude-desktop" />
              ) : app.name === "Claude Code" ? (
                <AppIcon app="claude-code" />
              ) : (
                <Plug aria-hidden="true" />
              )}
            </span>
            <span className="connect-on__text">
              <strong>{app.name} is connected</strong>
              <span>Allowed on {formatDay(app.allowedAt)}</span>
            </span>
            <button
              type="button"
              className="connect-on__end"
              aria-label={`Disconnect ${app.name}`}
              onClick={() => {
                setError(null);
                setAsked(app);
              }}
            >
              Disconnect
            </button>
          </li>
        ))}
      </ul>
      <p className="connect-on__next">Paste a video link there and ask about it.</p>
      <ConfirmDialog
        open={asked !== null}
        title={`Disconnect ${asked?.name}?`}
        confirmLabel="Disconnect"
        busyLabel="Disconnecting…"
        busy={busy}
        error={error}
        onConfirm={() => asked && void confirm(asked)}
        onCancel={() => setAsked(null)}
      >
        <p>
          It loses access to your VideoLens account. This can take up to an hour, and until then it may still use your
          daily runs.
        </p>
        <p>VideoLens stays listed in {asked?.name} until you remove it there. You can connect it again at any time.</p>
      </ConfirmDialog>
    </div>
  );
}

/** What was just disconnected. Always there, so it is read out. */
export function DisconnectedNote() {
  const { gone } = useContext(ConnectedContext);
  return (
    <p role="status" className={gone ? "connect-gone" : "sr-only"}>
      {gone && `${gone} is disconnected. It can take up to an hour to lose access.`}
    </p>
  );
}

/** One link per app: picks its tab and jumps to the steps. */
export function AppButtons({ label, online }: { label: string; online: boolean }) {
  const { choose, openOthers } = useContext(ClientContext);
  const claudeDone = useClaudeConnected();
  const withKey = online ? KEY_CLIENTS.map((client) => ({ ...client, how: "With an API key" })) : CLIENTS;
  return (
    <nav className="connect-apps" aria-label={label}>
      {online && !claudeDone && (
        <a href="#connect" className="connect-jump">
          <span className="connect-jump__icon">
            <AppIcon app="claude-desktop" />
          </span>
          <span className="connect-jump__text">
            Claude
            <span className="connect-jump__how">Just sign in</span>
          </span>
        </a>
      )}
      {withKey.map((client) => (
        <a
          key={client.id}
          href={online && !claudeDone ? "#other-apps" : "#connect"}
          className="connect-jump"
          onClick={() => {
            choose(client.id);
            openOthers(true);
          }}
        >
          <span className="connect-jump__icon">
            <AppIcon app={client.id} />
          </span>
          <span className="connect-jump__text">
            {client.label}
            <span className="connect-jump__how">{client.how}</span>
          </span>
        </a>
      ))}
    </nav>
  );
}

/** The closing band's one button, to whichever steps the page leads with. */
export function BandButton() {
  return (
    <a href="#connect" className="btn btn-primary btn-pill connect-band__btn">
      <WhenConnected connected="Connect another app">Connect your AI</WhenConnected>
    </a>
  );
}

/** Claude, by the online server's address: no install and no key. The menu
 *  names are Claude's own (support.claude.com, article 11175166). */
export function ClaudeSteps({ mcpAddress }: { mcpAddress: string }) {
  return (
    <ol className="connect-steps">
      <li className="connect-step">
        <h3 className="connect-step__title">Paste the address</h3>
        <div className="connect-step__body">
          <p className="connect-text">
            On claude.ai or in Claude’s desktop app, open Customize, then Connectors. Choose Add, then Add custom
            connector. Name it VideoLens, paste this address, and keep the settings Claude suggests.
          </p>
          <CodeBlock label="Address" code={mcpAddress} />
        </div>
      </li>
      <li className="connect-step">
        <h3 className="connect-step__title">Sign in</h3>
        <div className="connect-step__body">
          <p className="connect-text">
            Claude brings you to VideoLens. Sign in or create a free account, check what Claude will be able to do, and
            press Connect.
          </p>
        </div>
      </li>
      <li className="connect-step">
        <h3 className="connect-step__title">Ask away</h3>
        <div className="connect-step__body">
          <p className="connect-text">
            Paste a video link in a chat and ask. If Claude doesn’t use VideoLens, turn it on under the plus button,
            Connectors. It works in Claude’s phone app too.
          </p>
        </div>
      </li>
    </ol>
  );
}

/** The key setup, folded away under Claude's steps. */
export function OtherApps({ apiBaseUrl, children }: { apiBaseUrl: string; children: ReactNode }) {
  const { othersOpen, openOthers } = useContext(ClientContext);
  return (
    <details
      id="other-apps"
      className="connect-others"
      open={othersOpen}
      onToggle={(event) => openOthers(event.currentTarget.open)}
    >
      <summary>
        <span>
          Other apps
          <small>Claude Code, Cursor, Codex and more, with an API key</small>
        </span>
        <ChevronDown aria-hidden="true" />
      </summary>
      {children}
      <ClientSetup apiBaseUrl={apiBaseUrl} clients={KEY_CLIENTS} />
    </details>
  );
}

/** The other apps' steps, once Claude is connected. Claude's own stay folded
 *  underneath: removing VideoLens inside Claude leaves the approval here, and
 *  then the address is needed again. */
export function OtherAppsFirst({ apiBaseUrl, mcpAddress }: { apiBaseUrl: string; mcpAddress: string }) {
  return (
    <>
      <ClientSetup apiBaseUrl={apiBaseUrl} clients={KEY_CLIENTS} />
      <details className="connect-others">
        <summary>
          <span>
            Removed VideoLens from Claude?
            <small>How to add it back</small>
          </span>
          <ChevronDown aria-hidden="true" />
        </summary>
        <ClaudeSteps mcpAddress={mcpAddress} />
      </details>
    </>
  );
}

/* The install step prints the path as a quoted, escaped string, which is valid
   as it stands in JSON, TOML and a shell. So the placeholder has no quotes. */
const PATH = "PATH_FROM_STEP_1";

function settings(apiBaseUrl: string): [string, string][] {
  return [
    ["VIDEOLENS_API_KEY", "YOUR_VIDEOLENS_KEY"],
    ["VIDEOLENS_API_BASE_URL", apiBaseUrl],
  ];
}

/* No `--` before `node`: PowerShell drops it when `claude` is npm's .ps1
   wrapper. `--scope` sits between the last --env and the name because --env
   takes every value that follows it. */
function claudeCodeCommand(apiBaseUrl: string) {
  const env = settings(apiBaseUrl).map(([name, value]) => `--env ${name}=${value}`);
  return `claude mcp add ${env.join(" ")} --scope user videolens node ${PATH}`;
}

function jsonConfig(apiBaseUrl: string, withType: boolean) {
  const env = settings(apiBaseUrl).map(([name, value]) => `        "${name}": "${value}"`);
  return `{
  "mcpServers": {
    "videolens": {
${withType ? '      "type": "stdio",\n' : ""}      "command": "node",
      "args": [${PATH}],
      "env": {
${env.join(",\n")}
      }
    }
  }
}`;
}

/* Codex stops a tool after 60 seconds by default and a run can take longer;
   660 is just over the server's own 600-second wait (mcp/src/poll.ts). */
function codexConfig(apiBaseUrl: string) {
  const env = settings(apiBaseUrl).map(([name, value]) => `${name} = "${value}"`);
  return `[mcp_servers.videolens]
command = "node"
args = [${PATH}]
tool_timeout_sec = 660

[mcp_servers.videolens.env]
${env.join("\n")}`;
}

const MERGE_NOTE = (
  <>
    If the file already lists other servers, add only the <code className="acct-inline-code">videolens</code> part
    inside <code className="acct-inline-code">mcpServers</code>.
  </>
);

const FILL_IN = "Swap in the path from step 1 and your VideoLens key.";

/** Step 2, the only one that differs between apps. */
function addStep(client: Client, apiBaseUrl: string): ReactNode {
  switch (client) {
    case "claude-code":
      return (
        <>
          <p className="connect-text">
            Swap in the path from step 1 and run this. Leave the key placeholder as it is, so your key does not end up
            in the terminal’s history.
          </p>
          <CodeBlock label="Terminal" code={claudeCodeCommand(apiBaseUrl)} />
          <p className="connect-text">
            With Claude Code closed, open <code className="acct-inline-code">.claude.json</code> in your home folder and
            put your VideoLens key in place of <code className="acct-inline-code">YOUR_VIDEOLENS_KEY</code>.
          </p>
        </>
      );
    case "claude-desktop":
      return (
        <>
          <p className="connect-text">
            Open Settings, then Developer, then Edit Config, and put this in the file. {FILL_IN} {MERGE_NOTE}
          </p>
          <CodeBlock label="claude_desktop_config.json" code={jsonConfig(apiBaseUrl, false)} />
        </>
      );
    case "cursor":
      return (
        <>
          <p className="connect-text">
            Put this in <code className="acct-inline-code">.cursor/mcp.json</code> in your home folder. {FILL_IN}{" "}
            {MERGE_NOTE}
          </p>
          <CodeBlock label="~/.cursor/mcp.json" code={jsonConfig(apiBaseUrl, true)} />
        </>
      );
    case "codex":
      return (
        <>
          <p className="connect-text">
            Add this to <code className="acct-inline-code">.codex/config.toml</code> in your home folder. {FILL_IN} Keep
            the timeout line: without it Codex gives up after a minute, and a video can take longer.
          </p>
          <CodeBlock label="~/.codex/config.toml" code={codexConfig(apiBaseUrl)} />
        </>
      );
    case "other":
      return (
        <>
          <p className="connect-text">
            Most apps that run local MCP servers take these settings in a JSON file. Your app’s help will say which
            one. {FILL_IN}
          </p>
          <CodeBlock label="MCP settings" code={jsonConfig(apiBaseUrl, true)} />
        </>
      );
  }
}

function startStep(client: Client): ReactNode {
  switch (client) {
    case "claude-code":
      return (
        <>
          Start Claude Code and type <code className="acct-inline-code">/mcp</code> to see videolens connected. Then
          paste a video link and ask.
        </>
      );
    case "claude-desktop":
      return "Quit Claude Desktop completely, open it again, then paste a video link and ask.";
    case "cursor":
      return "Restart Cursor, then paste a video link in the chat and ask.";
    case "codex":
      return "Restart Codex, then paste a video link and ask.";
    case "other":
      return "Restart the app, then paste a video link and ask.";
  }
}

type TabsProps<T extends string> = {
  prefix: string;
  label: string;
  tabs: { id: T; label: string }[];
  active: T;
  onChoose: (id: T) => void;
  render: (id: T) => ReactNode;
};

/** Pill tabs (roving tabindex, arrows, Home/End). They wrap on a phone. */
export function PillTabs<T extends string>({ prefix, label, tabs, active, onChoose, render }: TabsProps<T>) {
  const refs = useRef<Partial<Record<T, HTMLButtonElement | null>>>({});

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const index = tabs.findIndex((tab) => tab.id === active);
    let next = index;
    if (event.key === "ArrowRight") next = (index + 1) % tabs.length;
    else if (event.key === "ArrowLeft") next = (index - 1 + tabs.length) % tabs.length;
    else if (event.key === "Home") next = 0;
    else if (event.key === "End") next = tabs.length - 1;
    else return;
    event.preventDefault();
    onChoose(tabs[next].id);
    refs.current[tabs[next].id]?.focus();
  };

  return (
    <>
      <div className="connect-tabs" role="tablist" aria-label={label} onKeyDown={onKeyDown}>
        {tabs.map((tab) => (
          <button
            key={tab.id}
            ref={(node) => {
              refs.current[tab.id] = node;
            }}
            type="button"
            role="tab"
            id={`${prefix}-tab-${tab.id}`}
            className="connect-app"
            aria-selected={active === tab.id}
            aria-controls={`${prefix}-panel-${tab.id}`}
            tabIndex={active === tab.id ? 0 : -1}
            onClick={() => onChoose(tab.id)}
          >
            {tab.label}
          </button>
        ))}
      </div>
      {tabs.map((tab) => (
        <div
          key={tab.id}
          role="tabpanel"
          id={`${prefix}-panel-${tab.id}`}
          aria-labelledby={`${prefix}-tab-${tab.id}`}
          hidden={active !== tab.id}
        >
          {render(tab.id)}
        </div>
      ))}
    </>
  );
}

const INSTALL = `git clone https://github.com/thisisgaganbirru/videolens.git
cd videolens/mcp
npm install
npm run build
node -p "JSON.stringify(require('path').resolve('dist/index.js'))"`;

export function ClientSetup({ apiBaseUrl, clients = CLIENTS }: { apiBaseUrl: string; clients?: typeof CLIENTS }) {
  const { active, choose } = useContext(ClientContext);

  return (
    <PillTabs
      prefix="connect"
      label="Your AI app"
      tabs={clients}
      active={active}
      onChoose={choose}
      render={(client) => (
        <ol className="connect-steps">
          <li className="connect-step">
            <h3 className="connect-step__title">Install it</h3>
            <div className="connect-step__body">
              <p className="connect-text">Run these in a terminal, one line at a time.</p>
              <CodeBlock label="Terminal" code={INSTALL} />
              <p className="connect-text">The last line prints a path in quotes. Copy it, quotes included.</p>
            </div>
          </li>
          <li className="connect-step">
            <h3 className="connect-step__title">
              {client === "other" ? "Add it to your app" : `Add it to ${CLIENTS.find((c) => c.id === client)?.label}`}
            </h3>
            <div className="connect-step__body">
              {addStep(client, apiBaseUrl)}
            </div>
          </li>
          <li className="connect-step">
            <h3 className="connect-step__title">Ask away</h3>
            <div className="connect-step__body">
              <p className="connect-text">{startStep(client)}</p>
            </div>
          </li>
        </ol>
      )}
    />
  );
}
