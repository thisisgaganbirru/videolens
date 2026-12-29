"use client";

import { useCallback, useEffect, useRef, useState, type MouseEvent } from "react";
import Link from "next/link";
import { ChevronRight, Menu, UserRound, X } from "lucide-react";
import RouteLink from "@/components/RouteLink";
import ThemeToggle from "@/components/ThemeToggle";
import { isPlainLeftClick } from "@/components/navClick";
import { mainTabHref, navTabs, type MainTab } from "@/application/useMainTab";
import type { AccountState } from "@/application/useAccountEntry";
import { ACCOUNT_FREE_RUNS_PER_DAY } from "@/application/accountAllowance";
import { useStoredSessionHint } from "@/application/useAuthSession";

/* Hallmark · theme: editorial (app/tokens.css) · nav: flat top bar
 *
 * The top bar every route renders, in both shells. What it carries depends on
 * the display mode `<html data-shell>` names (see components/shell.ts):
 *
 *  - web, 48rem and up: brand · the destinations · theme toggle (Desktop boards)
 *  - web, below 48rem:  brand · theme toggle · menu toggle, and the
 *                       destinations in a full-screen menu (Web "Menu" board)
 *
 * The Gemini key page is a tab but not a menu entry (owner, 2026-12-27): it
 * is reached from Account, and signed out from the link under the Analyze card.
 * Releases is the same (owner, 2026-12-27): it is reached from the footer.
 *
 * MCP is a page of its own (/mcp), not a tab, and the last destination in both
 * menus, for everyone (owner, 2026-12-27; it was in the footer). The phone-width
 * installed app, which has the dock instead, does not list it.
 *
 * Account (auth phase 2) is one more destination, drawn only when `showAccount`.
 * From 48rem it is not a text tab but a control at the far right of the bar
 * (after the theme toggle): signed out, a labelled "Sign in" pill (owner,
 * 2026-11-14: the bare person glyph did not say what it did); signed in, a
 * round button with the email's initial. Until the session is known it draws
 * nothing, so neither flashes. The phone menu keeps it as a text row, labelled
 * "Sign in" while signed out.
 *  - app:               brand · theme toggle; the destinations live in the
 *                       bottom tab bar instead (BottomTabBar)
 *
 * All of it is always rendered and CSS hides what a mode doesn't use, with
 * display:none — so the hidden parts are out of the tab order and the
 * accessibility tree, not just out of sight.
 */

export const TAB_LABEL: Record<MainTab, string> = {
  analyze: "Analyze",
  history: "History",
  "api-key": "Gemini key",
  releases: "Releases",
  account: "Account",
};

type AppNavProps = {
  /** The tab this route *is*, or `null` on a route that is none of them. */
  activeTab: MainTab | null;
  /**
   * Supplied only by the route that already renders the tabs (`/app`). It swaps
   * the anchor's navigation for an in-place URL update so the shell is never
   * unmounted. Everywhere else the href *is* the navigation, which is why the
   * tabs are real links and not buttons.
   */
  onSelectTab?: (tab: MainTab) => void;
  /** Marks MCP as the current page. Set only by /mcp. */
  mcp?: boolean;
  /** True only on the landing page, where the brand link is the current page. */
  landing?: boolean;
  /** Draw the Account entry (auth phase 2): sign-in configured and the
   *  server's `auth` capability `ok`. From HomeScreen on `/app`, from
   *  `useAccountEntry` (via `RouteNav`) everywhere else. */
  showAccount?: boolean;
  /** Where the session stands, for the Account control: "loading" draws
   *  nothing in the bar (the phone menu row says "Account"), "signed-out" the
   *  "Sign in" pill, "signed-in" the round initial button. `/app` derives it
   *  in HomeScreen; every other route through `RouteNav`. */
  accountState?: AccountState;
  /** The signed-in person's initial for the Account button; null or absent
   *  draws the person glyph. */
  accountInitial?: string | null;
  /** The signed-out label of the Account bar pill. "Sign in" by default;
   *  the landing page, for new visitors, passes "Get 10 free runs"
   *  (2026-11-14). The phone-menu row ignores it and always says "Sign in
   *  for 10 runs a day" (UX fix spec 6.1). The dock keeps "Account". */
  signedOutLabel?: string;
  /** A shorter bar-pill label for the narrow end of the inline bar
   *  (48rem to 50rem), where a long `signedOutLabel` would run into the
   *  page gutter. */
  signedOutShortLabel?: string;
};

/** What the Account entry says, signed out, where it is a text label. */
const SIGN_IN_LABEL = "Sign in";

/** The ring-and-dot mark from the boards. Decorative: the word beside it is the
 *  name. Exported for the installed app's splash and Welcome (Phase 5d), which
 *  draw the same mark larger via their own class. */
export function BrandMark({ className = "brand-mark" }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 26 26" aria-hidden="true" focusable="false">
      <circle className="brand-ring" cx="13" cy="13" r="11.25" fill="none" strokeWidth="2.25" />
      <circle className="brand-dot" cx="13" cy="13" r="5" />
    </svg>
  );
}

export default function AppNav({
  activeTab,
  onSelectTab,
  mcp = false,
  landing = false,
  showAccount = false,
  accountState = "loading",
  accountInitial = null,
  signedOutLabel = SIGN_IN_LABEL,
  signedOutShortLabel,
}: AppNavProps) {
  const signedOut = accountState === "signed-out";
  /* Without Account: in the bar it is the pill or round button, and in the
     phone menu its row comes last, after MCP. */
  const inlineTabs = navTabs();
  const [menuOpen, setMenuOpen] = useState(false);
  const toggleRef = useRef<HTMLButtonElement>(null);
  const closeMenu = useCallback(() => setMenuOpen(false), []);
  /* The footer shows under the open menu, and on `/app` its Releases link
     changes the tab without going through the menu: close it then too. */
  const [menuTab, setMenuTab] = useState(activeTab);
  if (menuTab !== activeTab) {
    setMenuTab(activeTab);
    setMenuOpen(false);
  }

  /* Escape closes the phone menu and hands focus back to the button that
     opened it — the menu replaced the content band, so there is nowhere else
     sensible for focus to land. */
  useEffect(() => {
    if (!menuOpen) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      closeMenu();
      toggleRef.current?.focus();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [menuOpen, closeMenu]);

  const handleTabClick = (tab: MainTab) => (event: MouseEvent<HTMLAnchorElement>) => {
    closeMenu();
    if (!onSelectTab || !isPlainLeftClick(event)) return;
    event.preventDefault();
    onSelectTab(tab);
  };

  /* Where the brand goes: Analyze for a visitor with a stored session, the
     landing page for everyone else (see the brand link below). */
  const sessionStored = useStoredSessionHint();
  const brandHref = sessionStored ? mainTabHref("analyze") : "/";

  const menuRow = (tab: MainTab) => (
    <Link
      key={tab}
      className="menu-item"
      href={mainTabHref(tab)}
      aria-current={activeTab === tab ? "page" : undefined}
      onClick={handleTabClick(tab)}
    >
      {/* Signed out, the menu row says what signing in gets you, on
          every route (the bar pill keeps `signedOutLabel`). */}
      {tab === "account" && signedOut ? `Sign in for ${ACCOUNT_FREE_RUNS_PER_DAY} runs a day` : TAB_LABEL[tab]}
      <ChevronRight aria-hidden="true" />
    </Link>
  );

  return (
    <>
      {/* `data-menu-open` lives on the bar because the toggle that drives it
          does; the stylesheet reads it through the sibling combinator to swap
          the views for `.menu-panel` below. */}
      <header className="nav-wrap" data-menu-open={menuOpen ? "true" : "false"}>
        <div className="nav">
          {/* Two copies of the brand, CSS shows one (Phase 5c). In a browser
              tab it is a link to the landing page at `/`. In the installed app
              there is no landing page — `/` redirects straight back to
              `/app` — so it stays a plain wordmark there rather than a link
              that reloads the screen you are on. `<html data-shell>` is
              stamped pre-paint, so neither flashes.
              With a session stored here (2026-12-27, owner) the link is the
              Analyze tab's own: same href, same in-place switch on `/app`
              (which leaves a running run or a typed link alone; on Analyze
              itself it only clears a finished run, like the tab). A full load of `/` already redirects such a
              visitor; this covers client-side navigation, which never runs
              that script. Prerendered as `/`; only the href changes after
              hydration, so nothing moves, and a click before then is a full
              load of `/`, which the redirect handles. */}
          <Link
            href={brandHref}
            className="brand brand--link"
            aria-current={!sessionStored && activeTab === null && landing ? "page" : undefined}
            onClick={sessionStored ? handleTabClick("analyze") : undefined}
          >
            <BrandMark />
            videolens
          </Link>
          <span className="brand brand--static">
            <BrandMark />
            videolens
          </span>

          <div className="nav-actions">
            <nav className="nav-links" aria-label="Main">
              {inlineTabs.map((tab) => (
                <Link
                  key={tab}
                  className="nav-tab"
                  href={mainTabHref(tab)}
                  aria-current={activeTab === tab ? "page" : undefined}
                  onClick={handleTabClick(tab)}
                >
                  {TAB_LABEL[tab]}
                </Link>
              ))}
              <RouteLink className="nav-tab" href="/mcp" aria-current={mcp ? "page" : undefined} onClick={closeMenu}>
                MCP
              </RouteLink>
            </nav>

            <ThemeToggle />

            {/* Shown only where the inline tabs are (CSS, from 48rem). Same
                href and in-place switch as the text tab it replaces. Signed
                out it is a labelled pill, a call to action; signed in, the
                round initial. Nothing while the session loads: the bar is
                right-aligned, so a pill that turned into a circle (or the
                reverse) would jump the theme toggle and the tabs. */}
            {showAccount && signedOut && (
              <Link
                className="nav-account nav-account--signin"
                href={mainTabHref("account")}
                aria-current={activeTab === "account" ? "page" : undefined}
                onClick={handleTabClick("account")}
              >
                {signedOutShortLabel ? (
                  <>
                    <span className="nav-account__long">{signedOutLabel}</span>
                    <span className="nav-account__short">{signedOutShortLabel}</span>
                  </>
                ) : (
                  signedOutLabel
                )}
              </Link>
            )}
            {showAccount && accountState === "signed-in" && (
              <Link
                className="nav-account"
                href={mainTabHref("account")}
                aria-label={TAB_LABEL.account}
                title={TAB_LABEL.account}
                aria-current={activeTab === "account" ? "page" : undefined}
                onClick={handleTabClick("account")}
              >
                {accountInitial ? (
                  <span className="nav-account__initial" aria-hidden="true">
                    {accountInitial}
                  </span>
                ) : (
                  <UserRound aria-hidden="true" />
                )}
              </Link>
            )}

            <button
              ref={toggleRef}
              type="button"
              className="menu-toggle"
              onClick={() => setMenuOpen((open) => !open)}
              aria-expanded={menuOpen}
              aria-controls="site-menu"
              aria-label={menuOpen ? "Close menu" : "Menu"}
            >
              {menuOpen ? <X aria-hidden="true" /> : <Menu aria-hidden="true" />}
            </button>
          </div>
        </div>
      </header>

      {/* The phone menu. A sibling of the bar, not a child, so it sits in the
          shell's flex chain where the views do and is measured like them.
          Labelled "Main" like the inline links: below 48rem it is the main
          navigation, and the two are never on screen together. */}
      <nav id="site-menu" className="menu-panel" aria-label="Main">
        {inlineTabs.map(menuRow)}
        <RouteLink className="menu-item" href="/mcp" aria-current={mcp ? "page" : undefined} onClick={closeMenu}>
          MCP
          <ChevronRight aria-hidden="true" />
        </RouteLink>
        {showAccount && menuRow("account")}
      </nav>
    </>
  );
}
