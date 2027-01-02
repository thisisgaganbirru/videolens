"use client";

import type { MouseEvent } from "react";
import type { LegalRoute } from "@/components/MoreSheet";
import RouteLink from "@/components/RouteLink";
import { isPlainLeftClick } from "@/components/navClick";
import { mainTabHref } from "@/application/useMainTab";
import { useCopyrightYear } from "@/application/useCopyrightYear";

/* The web shell's footer, one copy for every route (it was three identical
 * blocks in HomeScreen, LegalShell and /offline). Hidden only in the
 * phone-width installed-app shell (<= 37.5rem), where Privacy, Terms and Contact are
 * rows in the More sheet; a wider installed window shows it.
 *
 * Client-side links (`RouteLink`, 2026-12-27), so moving between pages does
 * not reload the site. `plainLinks` makes them plain `<a>`: only /offline sets
 * it, because that page is served from the service-worker cache with the
 * network down, where it must not depend on the client router.
 *
 * No "All rights reserved" in the copyright line: the code is public under the
 * AGPL-3.0 (LICENSE), which grants rights.
 *
 * MCP moved to the menu (owner, 2026-12-27; AppNav).
 *
 * Releases is a view of `/app` with no place in the menu (owner, 2026-12-27).
 * `/app` passes `onSelectReleases` to switch to it in place, as the nav does.
 */
type FooterLink = LegalRoute | "releases" | "pricing";

const FOOTER_LINKS: { href: string; label: string; id: FooterLink }[] = [
  { href: "/pricing", label: "Pricing", id: "pricing" },
  { href: mainTabHref("releases"), label: "Releases", id: "releases" },
  { href: "/privacy", label: "Privacy", id: "privacy" },
  { href: "/terms", label: "Terms", id: "terms" },
  { href: "/contact", label: "Contact", id: "contact" },
];

export default function SiteFooter({
  current,
  plainLinks = false,
  onSelectReleases,
}: {
  current?: FooterLink;
  /** Plain `<a>` (document loads) instead of client-side links. /offline only. */
  plainLinks?: boolean;
  /** Set only by `/app`: shows Releases without leaving the page. */
  onSelectReleases?: () => void;
}) {
  const year = useCopyrightYear();
  const selectReleases = (event: MouseEvent<HTMLAnchorElement>) => {
    if (!onSelectReleases || !isPlainLeftClick(event)) return;
    event.preventDefault();
    onSelectReleases();
  };

  return (
    <div className="page-end">
      <footer className="foot">
        <span>© {year} VideoLens AI</span>
        <nav className="foot-legal" aria-label="Footer">
          {FOOTER_LINKS.map((link) => (
            <RouteLink
              key={link.id}
              href={link.href}
              plain={plainLinks}
              aria-current={current === link.id ? "page" : undefined}
              onClick={link.id === "releases" && onSelectReleases ? selectReleases : undefined}
            >
              {link.label}
            </RouteLink>
          ))}
        </nav>
      </footer>
    </div>
  );
}
