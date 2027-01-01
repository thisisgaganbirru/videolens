import type { Metadata } from "next";
import { socialCard } from "@/infrastructure/socialCard";
import type { ReactNode } from "react";
import { ChevronDown } from "lucide-react";
import { BrandMark } from "@/components/AppNav";
import ConnectExamples from "@/components/ConnectExamples";
import { HeroCarousel, HeroReel, Shot } from "@/components/ConnectHeroArt";
import {
  AppButtons,
  BandButton,
  ClaudeSteps,
  ClientSetup,
  ConnectedApps,
  ConnectProvider,
  DisconnectedNote,
  OtherApps,
  OtherAppsFirst,
  WhenConnected,
} from "@/components/ConnectSetup";
import RouteNav from "@/components/RouteNav";
import RouteLink from "@/components/RouteLink";
import RouteTabBar from "@/components/RouteTabBar";
import SiteFooter from "@/components/SiteFooter";
import { API_BASE_URL } from "@/infrastructure/apiBase";
import { MCP_ADDRESS } from "@/infrastructure/mcpAddress";
import "./connect.css";

/* Hallmark · theme: editorial (tokens.css) · macrostructure: product page
 * sections: centred hero, an example each side · connect (tabs, three steps) · examples ·
 *           what it can do · questions · closing band (one button to the steps)
 *
 * `/mcp`: what the MCP server in `mcp/` is for and how to connect it. The
 * three steps are for the server a visitor builds and runs on their own
 * computer. Where this deployment also runs it online (`MCP_ADDRESS`), the
 * steps are Claude's (paste the address, sign in), and that setup, the only
 * one with an API key, folds into "Other apps" (owner, 2026-12-28). */

const DESCRIPTION =
  "Use VideoLens from Claude, Cursor, Codex or any app that runs MCP servers. Paste a video link and ask about it: transcript, on-screen text and notes, in the chat.";

export const metadata: Metadata = {
  title: "MCP for Claude, Cursor and Codex",
  description: DESCRIPTION,
  alternates: { canonical: "/mcp" },
  ...socialCard({
    title: "MCP for Claude, Cursor and Codex · VideoLens AI",
    description: DESCRIPTION,
    path: "/mcp",
    image: "/og/mcp.png",
    alt: "VideoLens MCP server. Let your AI watch the video, in Claude Code, Claude Desktop, Cursor or Codex.",
  }),
};

const ABILITIES: { title: string; text: string; ask: string; picture: ReactNode }[] = [
  {
    title: "Read a video",
    text: "What is said, the text on screen, a summary and notes, from a link or a file on your computer.",
    ask: "Summarize this in five lines.",
    picture: (
      <dl className="mini-lines">
        <div>
          <dt>0:03</dt>
          <dd>Most people start with a hot pan.</dd>
        </div>
        <div>
          <dt>0:07</dt>
          <dd>Start cold, and leave it alone.</dd>
        </div>
        <div data-screen>
          <dt>On screen</dt>
          <dd>SKIN SIDE DOWN · 6 MIN</dd>
        </div>
      </dl>
    ),
  },
  {
    title: "See the pictures",
    text: "Up to six frames of a video, or every slide of a carousel, so your AI can judge the design too.",
    ask: "Which slide is hardest to read?",
    picture: (
      <div className="mini-frames">
        <Shot photo="salmon-herbs" corner="0:02" />
        <Shot photo="salmon-plate" corner="0:19" />
        <Shot photo="fruit" corner="0:34" />
      </div>
    ),
  },
  {
    title: "List an account’s reels",
    text: "Recent reels of a public Instagram business or creator account, with captions, views, likes and comments.",
    ask: "Which of their last reels did best?",
    picture: (
      <ul className="mini-list">
        <li>
          <Shot photo="pizza" />
          <span>One dough, five pizzas</span>
          <b>412K views</b>
        </li>
        <li>
          <Shot photo="pancakes" />
          <span>Why yours turn out flat</span>
          <b>96K views</b>
        </li>
      </ul>
    ),
  },
  {
    title: "Look back",
    // Saved History is for apps connected by signing in, not for API keys.
    text: MCP_ADDRESS
      ? "In Claude, it searches your saved History and opens any result again. On your computer, it lists the last hour."
      : "A list of what you analyzed in the last hour, newest first.",
    ask: "What did we look at earlier?",
    picture: (
      <ul className="mini-list">
        <li>
          <Shot photo="pasta" />
          <span>Seven pasta mistakes</span>
          <b>Done</b>
        </li>
        <li>
          <Shot photo="salmon-plate" />
          <span>Salmon from a cold pan</span>
          <b>Done</b>
        </li>
      </ul>
    ),
  },
];

/* Outside links open a new tab; links to this site's own pages navigate
   client-side, without reloading it (`RouteLink`, 2026-12-27). */
const link = (href: string, text: string) =>
  href.startsWith("http") ? (
    <a className="text-link" href={href} target="_blank" rel="noreferrer">
      {text}
    </a>
  ) : (
    <RouteLink className="text-link" href={href}>
      {text}
    </RouteLink>
  );

const QUESTIONS: { q: string; a: ReactNode }[] = [
  {
    q: "What is MCP?",
    a: "A standard way for AI apps to use other tools. Once VideoLens is connected, your AI can call it by itself when you ask about a video.",
  },
  {
    q: "Does it work in ChatGPT, on claude.ai or on my phone?",
    a: MCP_ADDRESS ? (
      <>
        In Claude, yes. Add <code className="acct-inline-code">{MCP_ADDRESS}</code> once, as in the steps above, and it
        works on claude.ai, in the desktop app and in the phone app. It takes links there; to use a file from your
        computer, set it up in Claude Code under Other apps. ChatGPT can’t be connected yet.
      </>
    ) : (
      "Not today. The server runs on your computer, so it needs an app that can start it there, such as Claude Code, Claude Desktop, Cursor or Codex."
    ),
  },
  {
    q: "What does it cost?",
    a: (
      <>
        Connecting is free. Each video counts as one of your account’s daily runs, the same ones you use in the app,
        whether you are on the free plan or Plus. When they are used up, your AI is told so, and you can go on the next
        day. It never starts a paid extra run.
      </>
    ),
  },
  {
    q: "Do I need a VideoLens account?",
    a: (
      <>
        Yes, a free one is enough. {MCP_ADDRESS && "In Claude you only sign in. For the other apps, "}
        {MCP_ADDRESS ? "sign" : "Sign"} in and create a VideoLens API key under{" "}
        {link("/app?view=account", "Account")}. The key tells VideoLens which account your AI is working for. You do not
        need a Gemini key.
      </>
    ),
  },
  {
    q: "Where do my key and videos go?",
    a: (
      <>
        {MCP_ADDRESS && "In Claude there is no key. For the other apps, your "}
        {MCP_ADDRESS ? "" : "Your "}key stays in your AI app’s settings file and is sent only to VideoLens, so keep that file out of Git
        and shared folders. If it gets out, revoke it under Account. The video is deleted when the run finishes, and the
        result is kept for about an hour. It is also saved to your account, which keeps your last 50 runs, or all of them on
        Plus. More in {link("/privacy", "Privacy")}.
      </>
    ),
  },
  {
    q: "It does not connect. What should I check?",
    a: (
      <>
        {MCP_ADDRESS && "In Claude, remove VideoLens under Connectors and add it again. For the other apps, run "}
        {!MCP_ADDRESS && "Run "}
        <code className="acct-inline-code">node --version</code>: it has to say 22 or higher. Check that the path is
        the one the install step printed and that the videolens folder is still there. If the app cannot find{" "}
        <code className="acct-inline-code">node</code>, use the full path to it. Your VideoLens key starts with
        vl_live_. The {link("https://github.com/thisisgaganbirru/videolens/tree/dev/mcp", "full reference")} is on
        GitHub.
      </>
    ),
  },
];

const LOCAL_NEEDS = (
  <>
    You need a computer with {link("https://nodejs.org", "Node.js")} 22 or newer and{" "}
    {link("https://git-scm.com", "Git")}, and a VideoLens API key: sign in and create one under{" "}
    {link("/app?view=account", "Account")}.
  </>
);

export default function ConnectPage() {
  return (
    <div className="shell" data-view="connect">
      <RouteNav activeTab={null} mcp />

      <main className="view-scroll" data-view="connect" aria-labelledby="connect-title">
        <ConnectProvider>
          <div className="connect">
            <div className="connect-hero">
              <div className="connect-intro">
                <p className="connect-badge">
                  <BrandMark />
                  videolens <span>MCP</span>
                </p>
                <h1 id="connect-title" className="connect-title">
                  Let your AI watch the <mark>video</mark>
                </h1>
                {/* A signed-in person who has allowed an app sees that
                    instead of being asked to connect again (2026-12-27). */}
                <WhenConnected connected={<ConnectedApps />}>
                  <p className="connect-lede">
                    Connect VideoLens to Claude, Cursor or Codex. Paste a link and ask: it answers from what was said and
                    what was on screen.
                  </p>
                </WhenConnected>
                <DisconnectedNote />
              </div>
              <HeroReel />
              <HeroCarousel />
              <div className="connect-choose">
                <p className="connect-choose__label">
                  <WhenConnected connected="Connect another app">Connect your AI</WhenConnected>
                </p>
                <AppButtons label="Choose your AI app" online={!!MCP_ADDRESS} />
                <p className="connect-fine">
                  Free to connect with your VideoLens account.{!MCP_ADDRESS && " Runs on your computer."}
                </p>
              </div>
            </div>

            <section id="connect" className="connect-block" aria-labelledby="connect-steps-title">
              {MCP_ADDRESS ? (
                <WhenConnected
                  app="Claude"
                  connected={
                    <>
                      <h2 id="connect-steps-title" className="connect-h2">
                        Connect another app in three steps
                      </h2>
                      <p className="connect-sub">These run VideoLens on your computer. {LOCAL_NEEDS}</p>
                      <OtherAppsFirst apiBaseUrl={API_BASE_URL} mcpAddress={MCP_ADDRESS} />
                    </>
                  }
                >
                  <h2 id="connect-steps-title" className="connect-h2">
                    Connect Claude in three steps
                  </h2>
                  <p className="connect-sub">Nothing to install and no key. A free VideoLens account is enough.</p>
                  <ClaudeSteps mcpAddress={MCP_ADDRESS} />
                  <OtherApps apiBaseUrl={API_BASE_URL}>
                    <p className="connect-sub">These run VideoLens on your computer. {LOCAL_NEEDS}</p>
                  </OtherApps>
                </WhenConnected>
              ) : (
                <>
                  <h2 id="connect-steps-title" className="connect-h2">
                    <WhenConnected connected="Connect another app in three steps">Connect in three steps</WhenConnected>
                  </h2>
                  <p className="connect-sub">{LOCAL_NEEDS}</p>
                  <ClientSetup apiBaseUrl={API_BASE_URL} />
                </>
              )}
            </section>

            <section className="connect-block" aria-labelledby="connect-examples-title">
              <h2 id="connect-examples-title" className="connect-h2">
                One question, the whole job
              </h2>
              <p className="connect-sub">Your AI decides which VideoLens tools to use. You just ask.</p>
              <ConnectExamples />
            </section>

            <section className="connect-block" aria-labelledby="connect-can-title">
              <h2 id="connect-can-title" className="connect-h2">
                What it can do
              </h2>
              <ul className="connect-cards">
                {ABILITIES.map((ability) => (
                  <li key={ability.title} className="connect-card">
                    <div className="connect-card__picture" aria-hidden="true">
                      {ability.picture}
                    </div>
                    <h3 className="connect-card__title">{ability.title}</h3>
                    <p className="connect-card__text">{ability.text}</p>
                    <p className="connect-card__ask">“{ability.ask}”</p>
                  </li>
                ))}
              </ul>
            </section>

            <section className="connect-block" aria-labelledby="connect-faq-title">
              <h2 id="connect-faq-title" className="connect-h2">
                Questions
              </h2>
              <div className="faq-list">
                {QUESTIONS.map(({ q, a }) => (
                  <details key={q}>
                    <summary>
                      {q}
                      <ChevronDown aria-hidden="true" />
                    </summary>
                    <p>{a}</p>
                  </details>
                ))}
              </div>
            </section>

            <section className="connect-band" aria-labelledby="connect-band-title">
              <h2 id="connect-band-title" className="connect-h2">
                Got a video you keep meaning to watch?
              </h2>
              {/* One button, not a third row of the five apps (2026-12-27): the
                  hero and the steps already offer them, and this goes to the
                  steps, where the app is chosen. */}
              <BandButton />
            </section>
          </div>
        </ConnectProvider>
      </main>

      <SiteFooter />
      <RouteTabBar activeTab={null} />
    </div>
  );
}
