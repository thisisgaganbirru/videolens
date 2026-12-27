import type { LegalRoute } from "@/components/MoreSheet";
import RouteLink from "@/components/RouteLink";

/* The web shell's footer, one copy for every route (it was three identical
 * blocks in HomeScreen, LegalShell and /offline). Hidden only in the
 * phone-width installed-app shell (<= 37.5rem), where Privacy, Terms and Contact are
 * rows in the More sheet; a wider installed window shows it.
 *
 * Client-side links (`RouteLink`, 2026-12-27), so moving between pages does
 * not reload the site. `plainLinks` makes them plain `<a>`: only /offline sets
 * it, because that page is served from the service-worker cache with the
 * network down, where it must not depend on the client router.
 */
const FOOTER_LINKS: { href: string; label: string; id: LegalRoute | "mcp" }[] = [
  { href: "/mcp", label: "MCP", id: "mcp" },
  { href: "/privacy", label: "Privacy", id: "privacy" },
  { href: "/terms", label: "Terms", id: "terms" },
  { href: "/contact", label: "Contact", id: "contact" },
];

export default function SiteFooter({
  current,
  plainLinks = false,
}: {
  current?: LegalRoute | "mcp";
  /** Plain `<a>` (document loads) instead of client-side links. /offline only. */
  plainLinks?: boolean;
}) {
  return (
    <div className="page-end">
      <footer className="foot">
        <span>VideoLens AI</span>
        <nav className="foot-legal" aria-label="Footer">
          {FOOTER_LINKS.map((link) => (
            <RouteLink
              key={link.id}
              href={link.href}
              plain={plainLinks}
              aria-current={current === link.id ? "page" : undefined}
            >
              {link.label}
            </RouteLink>
          ))}
        </nav>
      </footer>
    </div>
  );
}
