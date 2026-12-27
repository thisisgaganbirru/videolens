import type { Metadata } from "next";
import { ExternalLink } from "lucide-react";
import AppBackLink from "@/components/AppBackLink";
import { ClientSetup, CodeBlock } from "@/components/ConnectSetup";
import RouteNav from "@/components/RouteNav";
import RouteTabBar from "@/components/RouteTabBar";
import SiteFooter from "@/components/SiteFooter";
import { API_BASE_URL } from "@/infrastructure/apiBase";
import "./connect.css";

/* Hallmark · theme: editorial (tokens.css) · macrostructure: Long Document
 * (the legal pages' column and heads) with numbered steps
 *
 * `/mcp`: how to connect the MCP server in `mcp/` to an AI app. It describes
 * only what works today: a server the visitor builds and runs on their own
 * computer. When it is on npm, or hosted, steps 1 and 2 are what changes. */

export const metadata: Metadata = {
  title: "Connect your AI app",
  description:
    "Use VideoLens from Claude, Cursor, Codex or any app that runs MCP servers. Give it a video link and get the transcript, on-screen text and notes in the chat.",
  alternates: { canonical: "/mcp" },
};

const INSTALL = `git clone https://github.com/thisisgaganbirru/videolens.git
cd videolens/mcp
npm install
npm run build
node -p "JSON.stringify(require('path').resolve('dist/index.js'))"`;

export default function ConnectPage() {
  return (
    <div className="shell" data-view="connect">
      <RouteNav activeTab={null} />

      <main className="view-scroll" data-view="connect" aria-labelledby="connect-title">
        <div className="legal-page connect">
          <AppBackLink everywhere />
          <header className="view-head">
            <h1 id="connect-title" className="view-title">
              Use VideoLens in your AI app
            </h1>
            <p className="connect-lede">
              Connect it once, then paste a video link into Claude, Cursor or Codex and ask about it. The transcript,
              the text on screen and the notes come back in the chat.
            </p>
          </header>

          <section className="connect-section" aria-labelledby="connect-need">
            <h2 id="connect-need" className="legal-heading">
              What you need
            </h2>
            <ul className="connect-list">
              <li>
                A computer with{" "}
                <a className="text-link" href="https://nodejs.org" target="_blank" rel="noreferrer">
                  Node.js
                </a>{" "}
                22 or newer and{" "}
                <a className="text-link" href="https://git-scm.com" target="_blank" rel="noreferrer">
                  Git
                </a>
                . The connection runs on your computer, so it does not work in a phone app or on a chat website.
              </li>
              <li>
                Your own Gemini key, free from{" "}
                <a
                  className="text-link"
                  href="https://aistudio.google.com/apikey"
                  target="_blank"
                  rel="noreferrer"
                >
                  Google AI Studio
                </a>
                . Every video you analyze this way uses it.
              </li>
              <li>
                Only for listing an Instagram account&apos;s reels: a VideoLens API key. Sign in and create one under{" "}
                <a className="text-link" href="/app?view=account">
                  Account
                </a>
                , VideoLens API access.
              </li>
            </ul>
          </section>

          <section className="connect-section" aria-labelledby="connect-install">
            <h2 id="connect-install" className="legal-heading">
              1. Install it
            </h2>
            <p className="connect-text">Run these in a terminal, one line at a time.</p>
            <CodeBlock label="Terminal" code={INSTALL} />
            <p className="connect-text">
              The last line prints a path in quotes. Copy it with the quotes: it replaces{" "}
              <code className="acct-inline-code">PATH_FROM_STEP_1</code> below.
            </p>
          </section>

          <section className="connect-section" aria-labelledby="connect-app">
            <h2 id="connect-app" className="legal-heading">
              2. Add it to your app
            </h2>
            <ClientSetup apiBaseUrl={API_BASE_URL} />
            <p className="connect-text">
              Using something else? Most apps that run local MCP servers take the same settings as Cursor.
            </p>
          </section>

          <section className="connect-section" aria-labelledby="connect-try">
            <h2 id="connect-try" className="legal-heading">
              3. Ask for something
            </h2>
            <ul className="connect-asks">
              <li>Analyze this reel with VideoLens and give me the steps as a checklist: [link]</li>
              <li>Look at the slides in this carousel and tell me what makes the first one work: [link]</li>
              <li>List the latest reels from @duolingo and tell me what the top three have in common.</li>
            </ul>
            <p className="connect-text">
              A video can take a minute or more. The last example needs the VideoLens API key, and the account has to
              be a public business or creator account.
            </p>
          </section>

          <section className="connect-section" aria-labelledby="connect-tools">
            <h2 id="connect-tools" className="legal-heading">
              What your app can do with it
            </h2>
            <dl className="connect-tools">
              <div>
                <dt>analyze_video</dt>
                <dd>Reads a public link or a file on your computer: transcript, on-screen text, summary and notes.</dd>
              </div>
              <div>
                <dt>get_run_media</dt>
                <dd>Shows your app up to six frames of the video, or every slide of a carousel.</dd>
              </div>
              <div>
                <dt>list_instagram_reels</dt>
                <dd>Lists an account&apos;s recent reels with captions, views, likes and comments.</dd>
              </div>
              <div>
                <dt>list_recent_runs</dt>
                <dd>Lists what you analyzed in the last hour.</dd>
              </div>
            </dl>
          </section>

          <section className="connect-section" aria-labelledby="connect-keys">
            <h2 id="connect-keys" className="legal-heading">
              Your keys
            </h2>
            <p className="connect-text">
              They are saved in your AI app&apos;s settings on your computer, so keep that file out of Git and out of
              shared folders. Your Gemini key is sent to VideoLens with each video, used for that run and then
              discarded. More in{" "}
              <a className="text-link" href="/privacy">
                Privacy
              </a>
              .
            </p>
          </section>

          <section className="connect-section" aria-labelledby="connect-trouble">
            <h2 id="connect-trouble" className="legal-heading">
              If it does not connect
            </h2>
            <ul className="connect-list">
              <li>
                Run <code className="acct-inline-code">node --version</code>. It has to say 22 or higher.
              </li>
              <li>
                Check that the path is the one step 1 printed, and that you have not moved or deleted the videolens
                folder since.
              </li>
              <li>
                If the app says it cannot find <code className="acct-inline-code">node</code>, put the full path to Node
                in its place.
              </li>
              <li>If you left a placeholder in for a key, replace it. A VideoLens key starts with vl_live_.</li>
            </ul>
            <a
              className="key-guide-link"
              href="https://github.com/thisisgaganbirru/videolens/tree/dev/mcp"
              target="_blank"
              rel="noreferrer"
            >
              Source code and full reference on GitHub
              <ExternalLink aria-hidden="true" />
            </a>
          </section>
        </div>
      </main>

      <SiteFooter current="mcp" />
      <RouteTabBar activeTab={null} />
    </div>
  );
}
