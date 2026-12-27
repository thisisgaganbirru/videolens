import AppBackLink from "@/components/AppBackLink";
import RouteNav from "@/components/RouteNav";
import RouteTabBar from "@/components/RouteTabBar";
import type { LegalRoute } from "@/components/MoreSheet";
import SiteFooter from "@/components/SiteFooter";

/* Hallmark · theme: editorial (tokens.css) · macrostructure: Long Document
 * (design/phase4-boards/Privacy*.png, Terms*.png: serif title, a muted date
 * line right under it, then serif section heads over Hanken body at a reading
 * measure — no rules between sections, and no crumb bar: the boards drop it,
 * the shared nav above is the way back). That holds on phones and narrow
 * windows. From 60rem (owner, 2026-12-27: "full width, not a narrow
 * column") the page runs the nav's full width and each section is a row
 * between hairlines: heading left, text filling the rest (globals.css).
 *
 * Shared frame for /privacy, /terms and /contact. They are one document type, so they
 * share a shape rather than each inventing one; the page files hold only copy.
 *
 * Chrome is the app's chrome, not a legal-page variant: the same `.shell`
 * frame, the same `<AppNav />`, and the same `<SiteFooter />` (browser tab) or
 * `<BottomTabBar />` (installed app; both through `RouteNav` / `RouteTabBar`,
 * which add the Account entry where sign-in is available) — literally the components HomeScreen
 * renders. A standalone route is still the same application, so it does not
 * get its own furniture. The tabs work here because they address the URL
 * (`/app?view=history`), not HomeScreen's React state; none of them is
 * `aria-current` on a legal route, because none of them is where you are.
 *
 * Scrolling is HomeScreen's model (Phase 4): the section is a `.view-scroll`
 * band — from 32rem up it scrolls between the fixed nav and footer, only when
 * the document is taller than the band; below, `.viewport` scrolls under the
 * sticky bar. `data-frame="fixed"` and the inner `.legal-doc` scroller went,
 * so the scrollbar sits at the window edge on every route alike.
 */

type LegalShellProps = {
  title: string;
  /** The muted line under the title: an effective date, or what the page is for. */
  subtitle: string;
  /** Which of these routes this is — marks the footer link / More-sheet row. */
  current: LegalRoute;
  children: React.ReactNode;
};

export default function LegalShell({ title, subtitle, current, children }: LegalShellProps) {
  return (
    <div className="shell" data-view="legal">
      <RouteNav activeTab={null} />

      <main className="view-scroll" data-view="legal" aria-label={title}>
        <div className="legal-page">
          <AppBackLink everywhere />
          <article className="select-text">
            <header className="view-head">
              <h1 className="view-title">{title}</h1>
              <p className="legal-meta">{subtitle}</p>
            </header>
            <div className="legal-copy">{children}</div>
          </article>
        </div>
      </main>

      <SiteFooter current={current} />
      <RouteTabBar activeTab={null} currentRoute={current} />
    </div>
  );
}

/** A single titled clause. Kept here so both routes get identical section rhythm.
 *  `children` is one paragraph. A long clause passes `paragraphs` instead
 *  (2026-12-27), one entry per paragraph, each its own `<p>`: children with
 *  their own `<p>` would nest a paragraph in a paragraph, which is invalid
 *  HTML and a hydration error. */
export function LegalSection({
  heading,
  children,
  paragraphs,
}: {
  heading: string;
  children?: React.ReactNode;
  paragraphs?: React.ReactNode[];
}) {
  return (
    <section className="legal-section">
      <h2 className="legal-heading">{heading}</h2>
      {/* The text column of the two-column layout from 60rem (globals.css). */}
      <div className="legal-body">
        {paragraphs ? (
          paragraphs.map((paragraph, index) => (
            <p key={index} className="legal-text">
              {paragraph}
            </p>
          ))
        ) : (
          <p className="legal-text">{children}</p>
        )}
      </div>
    </section>
  );
}
