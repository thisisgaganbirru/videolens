"use client";

import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { Check, Copy } from "lucide-react";

/* Hallmark · component: copyable code + client tabs (/mcp) · genre: editorial
 * theme: custom (app/tokens.css)
 * states: code: default · copied · copy blocked (text selected instead);
 *         tabs: default · hover · focus-visible · selected;
 *         VideoLens key: left out · included
 *
 * The interactive half of the connect page. The visitor never types a key
 * here: the snippets carry placeholders, and the keys go straight into the AI
 * app's own config. `apiBaseUrl` is this build's own API address, so the dev site hands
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

type Client = "claude-code" | "claude-desktop" | "cursor" | "codex";

const CLIENTS: { id: Client; label: string }[] = [
  { id: "claude-code", label: "Claude Code" },
  { id: "claude-desktop", label: "Claude Desktop" },
  { id: "cursor", label: "Cursor" },
  { id: "codex", label: "Codex" },
];

/* The install step prints the path as a quoted, escaped string, which is valid
   as it stands in JSON, TOML and a shell. So the placeholder has no quotes. */
const PATH = "PATH_FROM_STEP_1";

type Options = { withKey: boolean; apiBaseUrl: string };

function settings({ withKey, apiBaseUrl }: Options): [string, string][] {
  return [
    ["GEMINI_API_KEY", "YOUR_GEMINI_KEY"],
    ...(withKey ? ([["VIDEOLENS_API_KEY", "YOUR_VIDEOLENS_KEY"]] as [string, string][]) : []),
    ["VIDEOLENS_API_BASE_URL", apiBaseUrl],
  ];
}

/* No `--` before `node`: PowerShell drops it when `claude` is npm's .ps1
   wrapper. `--scope` sits between the last --env and the name because --env
   takes every value that follows it. */
function claudeCodeCommand(options: Options) {
  const env = settings(options).map(([name, value]) => `--env ${name}=${value}`);
  return `claude mcp add ${env.join(" ")} --scope user videolens node ${PATH}`;
}

function jsonConfig(options: Options, withType: boolean) {
  const env = settings(options).map(([name, value]) => `        "${name}": "${value}"`);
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
function codexConfig(options: Options) {
  const env = settings(options).map(([name, value]) => `${name} = "${value}"`);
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

function clientSteps(client: Client, options: Options): ReactNode {
  switch (client) {
    case "claude-code":
      return (
        <>
          <p className="connect-text">
            Put in the path from step 1 and run this in a terminal. Leave the key placeholders as they are, so your keys
            do not end up in the terminal&apos;s history.
          </p>
          <CodeBlock label="Terminal" code={claudeCodeCommand(options)} />
          <p className="connect-text">
            With Claude Code closed, open <code className="acct-inline-code">.claude.json</code> in your home folder,
            find <code className="acct-inline-code">YOUR_GEMINI_KEY</code>
            {options.withKey && (
              <>
                {" "}
                and <code className="acct-inline-code">YOUR_VIDEOLENS_KEY</code>
              </>
            )}{" "}
            and replace {options.withKey ? "each with your key" : "it with your key"}.
          </p>
          <p className="connect-text">
            Start Claude Code and type <code className="acct-inline-code">/mcp</code>. It should list videolens as
            connected.
          </p>
        </>
      );
    case "claude-desktop":
      return (
        <>
          <p className="connect-text">
            Open Settings, then Developer, then Edit Config. Put this in the file it opens. {MERGE_NOTE}
          </p>
          <CodeBlock label="claude_desktop_config.json" code={jsonConfig(options, false)} />
          <p className="connect-text">Quit Claude Desktop completely and open it again.</p>
        </>
      );
    case "cursor":
      return (
        <>
          <p className="connect-text">
            Put this in <code className="acct-inline-code">.cursor/mcp.json</code> in your home folder. {MERGE_NOTE}
          </p>
          <CodeBlock label="~/.cursor/mcp.json" code={jsonConfig(options, true)} />
          <p className="connect-text">Restart Cursor.</p>
        </>
      );
    case "codex":
      return (
        <>
          <p className="connect-text">
            Add this to <code className="acct-inline-code">.codex/config.toml</code> in your home folder. The timeout
            line matters: Codex gives up after a minute otherwise, and a video can take longer.
          </p>
          <CodeBlock label="~/.codex/config.toml" code={codexConfig(options)} />
          <p className="connect-text">Restart Codex.</p>
        </>
      );
  }
}

export function ClientSetup({ apiBaseUrl }: { apiBaseUrl: string }) {
  const [active, setActive] = useState<Client>("claude-code");
  const [withKey, setWithKey] = useState(false);
  const tabRefs = useRef<Partial<Record<Client, HTMLButtonElement | null>>>({});

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const index = CLIENTS.findIndex((client) => client.id === active);
    let next = index;
    if (event.key === "ArrowRight") next = (index + 1) % CLIENTS.length;
    else if (event.key === "ArrowLeft") next = (index - 1 + CLIENTS.length) % CLIENTS.length;
    else if (event.key === "Home") next = 0;
    else if (event.key === "End") next = CLIENTS.length - 1;
    else return;
    event.preventDefault();
    const id = CLIENTS[next].id;
    setActive(id);
    tabRefs.current[id]?.focus();
  };

  return (
    <div className="key-card connect-card">
      <div className="tab-list connect-tabs" role="tablist" aria-label="Your AI app" onKeyDown={onKeyDown}>
        {CLIENTS.map((client) => (
          <button
            key={client.id}
            ref={(node) => {
              tabRefs.current[client.id] = node;
            }}
            type="button"
            role="tab"
            id={`connect-tab-${client.id}`}
            className="tab"
            aria-selected={active === client.id}
            aria-controls={`connect-panel-${client.id}`}
            tabIndex={active === client.id ? 0 : -1}
            onClick={() => setActive(client.id)}
          >
            {client.label}
          </button>
        ))}
      </div>

      {CLIENTS.map((client) => (
        <div
          key={client.id}
          role="tabpanel"
          id={`connect-panel-${client.id}`}
          aria-labelledby={`connect-tab-${client.id}`}
          hidden={active !== client.id}
        >
          {clientSteps(client.id, { withKey, apiBaseUrl })}
        </div>
      ))}

      <label className="connect-option">
        <input type="checkbox" checked={withKey} onChange={(event) => setWithKey(event.target.checked)} />
        <span>I have a VideoLens API key too</span>
      </label>
    </div>
  );
}
