import Link from "next/link";
import type { ReactNode } from "react";
import { ArrowRight, ChevronDown } from "lucide-react";
import RouteNav from "@/components/RouteNav";
import RouteTabBar from "@/components/RouteTabBar";
import SiteFooter from "@/components/SiteFooter";
import SampleResult from "@/components/SampleResult";
import SampleTimeline from "@/components/SampleTimeline";
import LandingAllowance from "@/components/LandingAllowance";
import ClosingBlock from "@/components/ClosingBlock";
import LinkStart from "@/components/LinkStart";
import SaidAndShown from "@/components/SaidAndShown";
import { MoreLink, PLATFORM_PAGES } from "@/components/PlatformLinks";
import { ACCOUNT_FREE_RUNS_PER_DAY } from "@/application/accountAllowance";

/* Hallmark · macrostructure: owner board (design/shots/Landing.png, LandingWeb.png)
 * genre: editorial · theme: custom (app/tokens.css — the owner's handoff)
 * sections (round five, 2026-12-27): hero (paste box) + sample card · said /
 *   on screen (tint) · how it works (green) · what you get (tint) · what it’s
 *   good for (paper) · works with (tint) · questions (paper) · closing band.
 *   Full-width bands alternate with paper so the sections tell apart;
 *   `.landing-bleed` paints them edge to edge (app/landing.css).
 * pre-emit critique: P5 H5 E4 S5 R5 V4
 *
 * The landing page at `/` (Phase 5c). The tool moved to `/app`; every call to
 * action goes there.
 *
 * Chrome is the app's chrome, not a marketing variant: the same `.shell`,
 * `<AppNav />`, `<SiteFooter />` and `<BottomTabBar />` every route renders
 * (through `RouteNav` / `RouteTabBar`, which add the Account entry where
 * sign-in is available, 2026-11-14),
 * and the same `.view-scroll` band, so the nav and footer stay put and only
 * the content scrolls. None of the four tabs is current here (none of them is
 * where you are); the brand link is. The installed app never shows this page
 * — `/` sends it straight to `/app` (application/landingRedirect.ts) — but the
 * dock is rendered anyway so the page is correct if that redirect is ever
 * skipped.
 *
 * Copy is held to what the product does today: free runs with no account,
 * your own Gemini key for more, History kept in this browser, files deleted
 * from the server once a run finishes. The only numbers are the server's own
 * (free runs, video length; LandingAllowance, client-side after the reads
 * land) and the account allowance constant. No testimonials.
 *
 * The questions (2026-12-27) follow the same rule: each answer was checked
 * against the code and docs named beside it, and the only number in them is
 * the account allowance constant. They also carry the three facts that sat
 * under "What you get" until the owner moved them here the same day (your
 * files, your history, when today's runs are used), merged with the answer
 * that already covered each, so nothing is said twice. */
const FAQ: { q: string; a: ReactNode }[] = [
  {
    // README (any public link yt-dlp supports), docs/backend/media-validation.md
    // (playlists refused), UploadForm.tsx and config.py (.mp3, .mp4, .mov).
    q: "Which links work?",
    a: "Public videos from YouTube, TikTok and Instagram, and from many other video sites. Private videos and playlists don’t work. You can also add an MP3, MP4 or MOV file.",
  },
  {
    // docs/backend/free-runs.md (device and account runs per UTC day), application/accountAllowance.ts,
    // docs/backend/byok.md (an own key is exempt from the free-run count).
    q: "What does it cost?",
    a: (
      <>
        Nothing to start. You get free runs every day without an account, and {ACCOUNT_FREE_RUNS_PER_DAY} a day when
        you sign in. Used runs come back every day. To keep going sooner,{" "}
        <Link href="/app?view=api-key" className="text-link">
          use your own Gemini key
        </Link>
        . Google’s prices and limits for that key then apply.
      </>
    ),
  },
  {
    // app/privacy ("Signing in is optional"), docs/backend/free-runs.md (account runs per UTC day).
    q: "Do I need an account?",
    a: "No. You can analyze videos without one. Signing in is optional and gives you more free runs each day.",
  },
  {
    // app/privacy (media deleted, about one hour on the server, History in
    // this browser, Plus saved runs), CLAUDE.md (RUN_TTL_SECONDS),
    // infrastructure/historyStore.ts (HISTORY_LIMIT recent runs).
    q: "How long are my results kept?",
    a: (
      <>
        Your video is deleted when the run finishes. Our server keeps the result for about an hour, or longer if your
        plan saves it to your account. Your History saves your recent runs in this browser, so you can come back to
        your notes anytime. The details are in{" "}
        <Link href="/privacy" className="text-link">
          Privacy
        </Link>
        .
      </>
    ),
  },
  {
    // backend/app/infrastructure/ai/gemini_engine.py (the analysis prompt).
    q: "What languages does it handle?",
    a: "Videos don’t have to be in English. The transcript and the text on screen stay in the language of the video. The title, summary and notes are always in English.",
  },
];

/* "What it’s good for" (2026-12-27). Kinds of video the product handles, not
 * reports of who uses it: no names, quotes or counts, and the heading does
 * not say "people use". Each line names only an output that exists:
 * on-screen text (`screen_text`, the On-screen tab), Copy on a result
 * (ResultsView), notes (`markdown`), History in this browser
 * (historyStore.ts), timestamped transcript lines (`transcript_segments`). */
const USES: { title: string; text: string }[] = [
  { title: "Recipes", text: "Keep the amounts and steps, even the ones only shown on screen." },
  { title: "Tutorials", text: "Get the commands and code from the screen as text you can copy." },
  { title: "Study", text: "Turn a short lesson into notes you can read again later." },
  { title: "Research", text: "Quote what was said in a clip, with the time each line starts." },
];

export default function LandingScreen() {
  return (
    <div className="shell" data-view="landing">
      {/* Signed out, the account entry says what it gets you ("Get 10 free
          runs"), so it invites new visitors without reading like a second
          "Start analyzing". Outlined: the hero's green CTA is the view's one
          green fill. Other routes keep "Sign in". Between 48rem and 50rem
          the inline bar is 13px too narrow for it, so the pill says "Sign up
          free" there (measured; app/globals.css). */}
      <RouteNav
        activeTab={null}
        landing
        signedOutLabel={`Get ${ACCOUNT_FREE_RUNS_PER_DAY} free runs`}
        signedOutShortLabel="Sign up free"
      />

      <main className="view-scroll" data-view="landing" aria-label="VideoLens AI">
        <div className="landing">
          <div className="landing-hero">
            <div className="landing-intro">
              <p className="eyebrow">Notes from short video</p>
              <h1 className="landing-title">Turn any short video into a transcript and clean notes.</h1>
              {/* The headline says transcript and notes; "What you get" lists
                  all four outputs. The lede adds only what neither says first:
                  which links, the screen text and the summary. Sites: the
                  "Which links work?" answer below. */}
              <p className="landing-lede">
                Paste a public link from TikTok, Instagram or YouTube. You also get the text on screen and a
                short summary.
              </p>
              {/* The two hero buttons gave way to the paste box (owner,
                  2026-12-27): it opens Analyze with the link filled in and
                  starts nothing. Files have no box here, only the quiet link. */}
              <LinkStart
                className="landing-start"
                label="Paste a video link"
                placeholder="https://…"
                buttonLabel="Start analyzing"
                next={null}
                emptyHint="Paste a video link here first. In most apps it’s under Share, then Copy link."
                after={
                  <p className="link-start__file">
                    <Link href="/app" className="text-link">
                      Or add an MP3, MP4 or MOV file
                    </Link>
                  </p>
                }
              />
              <LandingAllowance />
            </div>

            <SampleResult timeline={<SampleTimeline />} />
          </div>

          <SaidAndShown />

          {/* "How it works" and "What you get" share one screen on desktop
              (owner, 2026-12-27): `.landing-pair` fills the band between the
              top bar and the footer and the two split the room (landing.css).
              Elsewhere it is a plain box. */}
          <div className="landing-pair">
            {/* Only the background changed on 2026-12-27: the green now runs the
                scrolling band's full width with square ends. The steps and their
                words are as before; their edges are the page's (128 to 1312 at
                1440), as every other section's. */}
            <section id="how" className="landing-section landing-bleed landing-how" aria-labelledby="how-title">
              <h2 id="how-title" className="landing-h2">
                How it works
              </h2>
              <ol className="landing-steps">
                <li className="landing-step">
                  <span className="landing-step-num" aria-hidden="true">
                    01
                  </span>
                  <h3 className="landing-step-title">Paste or drop</h3>
                  <p className="landing-step-text">
                    Paste a YouTube, TikTok or Instagram link, or add an audio or video file.
                  </p>
                </li>
                <li className="landing-step">
                  <span className="landing-step-num" aria-hidden="true">
                    02
                  </span>
                  <h3 className="landing-step-title">VideoLens reads it</h3>
                  <p className="landing-step-text">
                    It listens to the speech and reads the text on screen.
                  </p>
                </li>
                <li className="landing-step">
                  <span className="landing-step-num" aria-hidden="true">
                    03
                  </span>
                  <h3 className="landing-step-title">Read and keep</h3>
                  <p className="landing-step-text">
                    Get a summary, notes and a transcript you can copy or download.
                  </p>
                </li>
              </ol>
            </section>

            <section className="landing-section landing-bleed landing-get" aria-labelledby="landing-wyg-title">
              <h2 id="landing-wyg-title" className="landing-h2">
                What you get
              </h2>
              <dl className="landing-wyg-list">
                <div className="wyg-row">
                  <dt className="chip">TL;DR</dt>
                  <dd>A short read of what the video says.</dd>
                </div>
                <div className="wyg-row">
                  <dt className="chip">Notes</dt>
                  <dd>Structured notes to copy or download.</dd>
                </div>
                <div className="wyg-row">
                  <dt className="chip">Transcript</dt>
                  <dd>Timestamped, with speakers when clear.</dd>
                </div>
                <div className="wyg-row">
                  <dt className="chip">On-screen</dt>
                  <dd>Text, code and charts from the frames.</dd>
                </div>
              </dl>
            </section>
          </div>

          {/* "What it’s good for" and "Works with" share the next screen on
              desktop, both on paper (owner, 2026-12-27): `.landing-pair` as
              above, with `--paper` keeping the two together in the middle of
              the band rather than splitting it (landing.css). */}
          <div className="landing-pair landing-pair--paper">
            <section className="landing-section landing-uses" aria-labelledby="landing-uses-title">
              <h2 id="landing-uses-title" className="landing-h2">
                What it’s good for
              </h2>
              <ul className="landing-uses__list">
                {USES.map((use) => (
                  <li key={use.title}>
                    <h3 className="landing-uses__title">{use.title}</h3>
                    <p className="landing-uses__text">{use.text}</p>
                  </li>
                ))}
              </ul>
            </section>

            {/* The three platform pages as short cards, name and arrow only
                (owner, 2026-12-27, from the Stitch design). Their sentences stay
                on the platform pages' "Also works with". */}
            <section className="landing-section landing-works" aria-labelledby="landing-works-title">
              <h2 id="landing-works-title" className="landing-h2">
                Works with
              </h2>
              <ul className="landing-links">
                {PLATFORM_PAGES.map((page) => (
                  <MoreLink key={page.href} href={page.href} title={page.title} />
                ))}
              </ul>
            </section>
          </div>

          {/* The MCP page as one wide card on paper; the whole card is the
              link. A white card like the Works with ones, with a green label
              naming the apps (owner, 2026-12-27; no accent bar).
              The apps are the ones /mcp sets up today (app/mcp/page.tsx,
              ConnectSetup.tsx, docs/mcp.md); not ChatGPT, claude.ai or phones,
              because the online connector (docs/mcp-online.md) is not live.
              It needs an account, a free one is enough (/mcp, "Do I need a
              VideoLens account?"), so the line says so. */}
          <section className="landing-section landing-ai" aria-labelledby="landing-ai-title">
            <Link href="/mcp" className="landing-ai__card">
              <span className="landing-ai__text">
                <span className="landing-ai__label">Works with Claude, Cursor and Codex</span>
                <h2 id="landing-ai-title" className="landing-h2">
                  Use it from your AI assistant
                </h2>
                <span className="landing-ai__line">Ask about a video in your chat. It needs a free account.</span>
              </span>
              <span className="landing-ai__go">
                See how to connect
                <ArrowRight aria-hidden="true" />
              </span>
            </Link>
          </section>

          <section className="landing-section landing-faq" aria-labelledby="landing-faq-title">
            <h2 id="landing-faq-title" className="landing-h2">
              Questions
            </h2>
            <div className="faq-list">
              {FAQ.map(({ q, a }) => (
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

          {/* The closing block (ClosingBlock, shared with the platform
              pages): the question, centred, with a second paste box under it.
              Its screen-reader label differs from the hero's. */}
          <ClosingBlock
            id="landing-close-title"
            title="Have a video in mind?"
            label="Paste your video link"
            placeholder="https://…"
            buttonLabel="Start analyzing"
            emptyHint="Paste a video link here first. In most apps it’s under Share, then Copy link."
          />
        </div>
      </main>

      <SiteFooter />
      <RouteTabBar activeTab={null} />
    </div>
  );
}
