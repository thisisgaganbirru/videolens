import type { Metadata } from "next";
import type { ReactNode } from "react";
import { ChevronDown } from "lucide-react";
import ConnectExamples, { Chat } from "@/components/ConnectExamples";
import { AppButtons, ClientSetup, ConnectProvider } from "@/components/ConnectSetup";
import RouteNav from "@/components/RouteNav";
import RouteTabBar from "@/components/RouteTabBar";
import SiteFooter from "@/components/SiteFooter";
import { API_BASE_URL } from "@/infrastructure/apiBase";
import "./connect.css";

/* Hallmark · theme: editorial (tokens.css) · macrostructure: product page
 * sections: hero + example chat · connect (tabs, three steps) · examples ·
 *           what it can do · questions · closing band
 *
 * `/mcp`: what the MCP server in `mcp/` is for and how to connect it. It
 * describes only what works today: a server the visitor builds and runs on
 * their own computer. When it is hosted, the three steps become "add the link
 * and sign in"; the rest of the page stands. */

export const metadata: Metadata = {
  title: "MCP for Claude, Cursor and Codex",
  description:
    "Use VideoLens from Claude, Cursor, Codex or any app that runs MCP servers. Paste a video link and ask about it: transcript, on-screen text and notes, in the chat.",
  alternates: { canonical: "/mcp" },
};

const ABILITIES: { title: string; text: string; ask: string }[] = [
  {
    title: "Read a video",
    text: "What is said, the text on screen, a summary and notes, from a link or a file on your computer.",
    ask: "Summarize this in five lines.",
  },
  {
    title: "See the pictures",
    text: "Up to six frames of a video, or every slide of a carousel, so your AI can judge the design too.",
    ask: "Which slide is hardest to read?",
  },
  {
    title: "List an account’s reels",
    text: "Recent reels of a public Instagram business or creator account, with captions, views, likes and comments.",
    ask: "Which of their last reels did best?",
  },
  {
    title: "Look back",
    text: "A list of what you analyzed in the last hour, newest first.",
    ask: "What did we look at earlier?",
  },
];

const link = (href: string, text: string) => (
  <a className="text-link" href={href} {...(href.startsWith("http") ? { target: "_blank", rel: "noreferrer" } : {})}>
    {text}
  </a>
);

const QUESTIONS: { q: string; a: ReactNode }[] = [
  {
    q: "What is MCP?",
    a: "A standard way for AI apps to use other tools. Once VideoLens is connected, your AI can call it by itself when you ask about a video.",
  },
  {
    q: "Does it work in ChatGPT, on claude.ai or on my phone?",
    a: "Not today. The server runs on your computer, so it needs an app that can start it there, such as Claude Code, Claude Desktop, Cursor or Codex.",
  },
  {
    q: "What does it cost?",
    a: (
      <>
        Connecting is free. Videos run on your own Gemini key, so Google&apos;s limits and prices for that key apply.
        You can get a key from {link("https://aistudio.google.com/apikey", "Google AI Studio")}.
      </>
    ),
  },
  {
    q: "Do I need a VideoLens account?",
    a: (
      <>
        Only to list an Instagram account&apos;s reels. For that, sign in and create a VideoLens API key under{" "}
        {link("/app?view=account", "Account")}. Everything else works without one.
      </>
    ),
  },
  {
    q: "Where do my keys and videos go?",
    a: (
      <>
        Your keys stay in your AI app&apos;s settings file, so keep that file out of Git and shared folders. The Gemini
        key is sent to VideoLens with each video, used for that run and discarded. The video is deleted when the run
        finishes, and the result is kept for about an hour. If you add an API key from a Plus account, results are also
        saved to that account. More in {link("/privacy", "Privacy")}.
      </>
    ),
  },
  {
    q: "It does not connect. What should I check?",
    a: (
      <>
        Run <code className="acct-inline-code">node --version</code>: it has to say 22 or higher. Check that the path is
        the one the install step printed and that the videolens folder is still there. If the app cannot find{" "}
        <code className="acct-inline-code">node</code>, use the full path to it. If you added a VideoLens key, it starts
        with vl_live_. The {link("https://github.com/thisisgaganbirru/videolens/tree/dev/mcp", "full reference")} is on
        GitHub.
      </>
    ),
  },
];

export default function ConnectPage() {
  return (
    <div className="shell" data-view="connect">
      <RouteNav activeTab={null} />

      <main className="view-scroll" data-view="connect" aria-labelledby="connect-title">
        <ConnectProvider>
          <div className="connect">
            <div className="connect-hero">
              <div className="connect-intro">
                <p className="eyebrow">VideoLens MCP</p>
                <h1 id="connect-title" className="connect-title">
                  Let your AI watch the video.
                </h1>
                <p className="connect-lede">
                  Connect VideoLens to the AI app you already use. Paste a link, ask your question, and it works from
                  what was said and shown.
                </p>
                <AppButtons label="Choose your AI app" />
                <p className="connect-fine">Free to connect. Runs on your computer with your own Gemini key.</p>
              </div>
              <Chat ask="What is this reel really selling, and how? [link]" tools={["analyze_video"]}>
                <p>
                  A meal-prep course, but it never says so. For 40 seconds it teaches one real trick, then the text on
                  screen changes to “week 2 is where it gets easy”.
                </p>
                <p>That line is the pitch: it tells you there is a program without asking you to buy it.</p>
              </Chat>
            </div>

            <section id="connect" className="connect-block" aria-labelledby="connect-steps-title">
              <h2 id="connect-steps-title" className="connect-h2">
                Connect in three steps
              </h2>
              <p className="connect-sub">
                You need a computer with {link("https://nodejs.org", "Node.js")} 22 or newer and{" "}
                {link("https://git-scm.com", "Git")}, and a Gemini key from{" "}
                {link("https://aistudio.google.com/apikey", "Google AI Studio")}.
              </p>
              <ClientSetup apiBaseUrl={API_BASE_URL} />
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
              <div className="connect-faq">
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
              <AppButtons label="Choose your AI app to connect" />
            </section>
          </div>
        </ConnectProvider>
      </main>

      <SiteFooter current="mcp" />
      <RouteTabBar activeTab={null} />
    </div>
  );
}
