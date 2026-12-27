import type { ReactNode } from "react";
import { Check, ChevronDown, X } from "lucide-react";
import RouteNav from "@/components/RouteNav";
import RouteTabBar from "@/components/RouteTabBar";
import SiteFooter from "@/components/SiteFooter";
import LandingAllowance from "@/components/LandingAllowance";
import ClosingBlock from "@/components/ClosingBlock";
import LinkStart from "@/components/LinkStart";
import { MoreLink, PLATFORM_PAGES, type Platform } from "@/components/PlatformLinks";
import ExampleResult, { type Example } from "@/components/ExampleResult";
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

type PlatformPageProps = {
  platform: Platform;
  eyebrow: string;
  title: string;
  lede: string;
  /** The top box's label and placeholder; `closingLabel` is the closing
   *  box's screen-reader label, different from the top one. */
  field: { label: string; placeholder: string; closingLabel: string };
  example: Example;
  children: ReactNode;
  links: { title: string; items: { ok: boolean; what: string; detail: ReactNode }[] };
  questions: { q: string; a: ReactNode }[];
  bandTitle: string;
  /** Who we are not. The brand owner's name as they write it. */
  notAffiliated: string;
};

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
              <LinkStart label={field.label} placeholder={field.placeholder} />
              <LandingAllowance />
            </div>

            <ExampleResult example={example} />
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
            <div className="faq-list">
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
            <ul className="landing-links">
              {PLATFORM_PAGES.filter((page) => page.platform !== platform).map((page) => (
                <MoreLink key={page.href} {...page} />
              ))}
              <MoreLink
                href="/mcp"
                title="Claude, Cursor and Codex"
                text="Connect VideoLens with MCP and ask about a video in the chat."
              />
            </ul>
          </section>

          {/* The independence line sits above the closing block, which runs
              down to the footer (2026-12-27). */}
          <p className="pp-independent">
            VideoLens AI is an independent tool. It is not affiliated with or endorsed by {notAffiliated}.
          </p>

          {/* The home page's closing block (owner, 2026-12-27), with this
              page's question and its top box's placeholder and button. */}
          <ClosingBlock
            id="pp-band-title"
            title={bandTitle}
            label={field.closingLabel}
            placeholder={field.placeholder}
          />
        </div>
      </main>

      <SiteFooter />
      <RouteTabBar activeTab={null} />
    </div>
  );
}

/** The green band of numbered steps, for the pages that have some. Full
 *  width and in the home page's band colours (`.landing-bleed`, 2026-12-27). */
export function Steps({ id, title, steps }: { id: string; title: string; steps: { title: string; text: string }[] }) {
  return (
    <section className="landing-block landing-bleed pp-steps" aria-labelledby={id}>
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
