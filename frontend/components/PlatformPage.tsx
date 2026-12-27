import Link from "next/link";
import type { ReactNode } from "react";
import { ArrowRight, Check, ChevronDown, X } from "lucide-react";
import RouteNav from "@/components/RouteNav";
import RouteTabBar from "@/components/RouteTabBar";
import SiteFooter from "@/components/SiteFooter";
import LandingAllowance from "@/components/LandingAllowance";
import LandingStartDock from "@/components/LandingStartDock";
import LinkStart from "@/components/LinkStart";
import { ACCOUNT_FREE_RUNS_PER_DAY } from "@/application/accountAllowance";

/* Hallmark · macrostructure: one shared frame, each page's own middle · genre: editorial
 * theme: custom (app/tokens.css) · type, hero, questions and closing band from app/landing.css
 *
 * The frame of the three platform pages (2026-12-27): /tiktok-transcript,
 * /instagram-reel-transcript, /youtube-shorts-transcript. What is shared is
 * only the frame: paste box, example card, link list, questions, ways on. All
 * the words come from the page, and each page brings its own sections as
 * `children`, because three pages with the platform's name swapped would be
 * near-copies, which search engines hold against a site and which help nobody.
 *
 * Copy rules are the landing page's: only what the app does today, examples
 * labelled as examples, no numbers nobody checked. Where each claim comes
 * from: docs/frontend/platform-pages.md. */

export type Platform = "tiktok" | "instagram" | "youtube";

export type Moment = {
  time: string;
  said?: string;
  /** The text on screen, one entry per line. */
  screen?: string[];
};

type PlatformPageProps = {
  platform: Platform;
  eyebrow: string;
  title: string;
  lede: string;
  field: { label: string; placeholder: string };
  example: { title: string; moments: Moment[]; note: string };
  children: ReactNode;
  links: { title: string; items: { ok: boolean; what: string; detail: ReactNode }[] };
  questions: { q: string; a: ReactNode }[];
  bandTitle: string;
  /** Who we are not. The brand owner's name as they write it. */
  notAffiliated: string;
};

const PAGES: { platform: Platform; href: string; title: string; text: string }[] = [
  {
    platform: "tiktok",
    href: "/tiktok-transcript",
    title: "TikTok transcript",
    text: "What was said, plus the captions and labels on the video.",
  },
  {
    platform: "instagram",
    href: "/instagram-reel-transcript",
    title: "Instagram Reel transcript",
    text: "Reels, and carousels read slide by slide.",
  },
  {
    platform: "youtube",
    href: "/youtube-shorts-transcript",
    title: "YouTube Shorts transcript",
    text: "Shorts and other short videos, with or without captions.",
  },
];

export default function PlatformPage({
  platform,
  eyebrow,
  title,
  lede,
  field,
  example,
  children,
  links,
  questions,
  bandTitle,
  notAffiliated,
}: PlatformPageProps) {
  return (
    <div className="shell" data-view="platform">
      <RouteNav
        activeTab={null}
        signedOutLabel={`Get ${ACCOUNT_FREE_RUNS_PER_DAY} free runs`}
        signedOutShortLabel="Sign up free"
      />

      <main className="view-scroll" data-view="platform" aria-labelledby="platform-title">
        <div className="landing pp">
          <div className="landing-hero">
            <div className="landing-intro">
              <p className="eyebrow">{eyebrow}</p>
              <h1 id="platform-title" className="landing-title pp-title">
                {title}
              </h1>
              <p className="landing-lede">{lede}</p>
              <LinkStart {...field} />
              <LandingAllowance />
            </div>

            <article className="sample-card" aria-labelledby="pp-example-title">
              <p className="sample-label">Example</p>
              <h2 id="pp-example-title" className="sample-title">
                {example.title}
              </h2>
              <ol className="pp-moments">
                {example.moments.map((moment) => (
                  <li key={moment.time}>
                    <span className="pp-moment__time">{moment.time}</span>
                    <dl>
                      {moment.said && (
                        <div>
                          <dt>Said</dt>
                          <dd>{moment.said}</dd>
                        </div>
                      )}
                      {moment.screen && (
                        <div data-screen>
                          <dt>On screen</dt>
                          {moment.screen.map((line) => (
                            <dd key={line}>{line}</dd>
                          ))}
                        </div>
                      )}
                    </dl>
                  </li>
                ))}
              </ol>
              <p className="pp-example-note">{example.note}</p>
            </article>
          </div>

          {children}

          <section className="landing-block" aria-labelledby="pp-links-title">
            <h2 id="pp-links-title" className="landing-h2">
              {links.title}
            </h2>
            <ul className="pp-links">
              {links.items.map((item) => (
                <li key={item.what} data-ok={item.ok ? "true" : "false"}>
                  {item.ok ? <Check aria-hidden="true" /> : <X aria-hidden="true" />}
                  <div>
                    <h3>
                      <span className="sr-only">{item.ok ? "Works: " : "Doesn’t work: "}</span>
                      {item.what}
                    </h3>
                    <p>{item.detail}</p>
                  </div>
                </li>
              ))}
            </ul>
          </section>

          <section className="landing-block pp-faq" aria-labelledby="pp-faq-title">
            <h2 id="pp-faq-title" className="landing-h2">
              Questions
            </h2>
            <div className="landing-faq-list">
              {questions.map(({ q, a }) => (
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

          <section className="landing-block" aria-labelledby="pp-more-title">
            <h2 id="pp-more-title" className="landing-h2">
              Also works with
            </h2>
            <ul className="pp-more">
              {PAGES.filter((page) => page.platform !== platform).map((page) => (
                <MoreLink key={page.href} {...page} />
              ))}
              <MoreLink
                href="/mcp"
                title="Claude, Cursor and Codex"
                text="Connect VideoLens with MCP and ask about a video in the chat."
              />
            </ul>
          </section>

          <section className="landing-band" aria-labelledby="pp-band-title">
            <h2 id="pp-band-title" className="landing-band-title">
              {bandTitle}
            </h2>
            <Link href="/app" className="btn btn-primary btn-pill landing-btn" data-landing-start>
              Start analyzing
            </Link>
          </section>

          <p className="pp-independent">
            VideoLens AI is an independent tool. It is not affiliated with or endorsed by {notAffiliated}.
          </p>

          <LandingStartDock />
        </div>
      </main>

      <SiteFooter />
      <RouteTabBar activeTab={null} />
    </div>
  );
}

function MoreLink({ href, title, text }: { href: string; title: string; text: string }) {
  return (
    <li>
      <Link href={href} className="pp-more__link">
        <span>
          <b>{title}</b>
          <span>{text}</span>
        </span>
        <ArrowRight aria-hidden="true" />
      </Link>
    </li>
  );
}

/** The green band of numbered steps, for the pages that have some. */
export function Steps({ id, title, steps }: { id: string; title: string; steps: { title: string; text: string }[] }) {
  return (
    <section className="landing-block pp-steps" aria-labelledby={id}>
      <h2 id={id} className="landing-h2">
        {title}
      </h2>
      <ol>
        {steps.map((step, index) => (
          <li key={step.title}>
            <span aria-hidden="true">{String(index + 1).padStart(2, "0")}</span>
            <h3>{step.title}</h3>
            <p>{step.text}</p>
          </li>
        ))}
      </ol>
    </section>
  );
}
