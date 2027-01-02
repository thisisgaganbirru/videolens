"use client";

import { useRef, useState, type MouseEvent } from "react";
import Link from "next/link";
import { CircleDot, CircleUserRound, Clock, Ellipsis } from "lucide-react";
import MoreSheet, { sheetOwnsLocation, type LegalRoute } from "@/components/MoreSheet";
import { TAB_LABEL } from "@/components/AppNav";
import { isPlainLeftClick } from "@/components/navClick";
import { setThemePreference, themePreference, type ThemePreference } from "@/components/theme";
import { mainTabHref, type MainTab, type SelectTab } from "@/application/useMainTab";
import { useHardwareBack, type OpenResult } from "@/application/useHardwareBack";
import { useSoftKeyboard } from "@/application/useSoftKeyboard";

/* Hallmark · theme: editorial · component: bottom tab bar (installed-app shell)
 * states: default · hover · focus · active · current · expanded (More)
 *
 * Analyze, History, Account, More — the App boards' dock. Account (2026-11-14)
 * is drawn only when `showAccount` (sign-in enabled and the server's `auth`
 * capability ok, computed in HomeScreen); otherwise the dock is three items.
 * Rendered on every route and shown only when `<html data-shell="app">` (see
 * components/shell.ts); in a browser tab it is display:none, so it is not in
 * the tab order or the accessibility tree there.
 *
 * Analyze, History and Account are the same addressable tabs the top bar uses
 * (`mainTabHref` / `goToMainTab`). More is a button, not a route: it opens the
 * sheet, and owns the sheet's open state so it can be `aria-expanded` and take
 * focus back when the sheet closes.
 */

const DOCK_TABS: { tab: MainTab; icon: typeof Clock }[] = [
  { tab: "analyze", icon: CircleDot },
  { tab: "history", icon: Clock },
];

/* The More sheet used the same glyph for its old Account row; it is the
   circle-framed outline that sits with CircleDot and Clock. */
const ACCOUNT_TAB: { tab: MainTab; icon: typeof Clock } = { tab: "account", icon: CircleUserRound };

type BottomTabBarProps = {
  activeTab: MainTab | null;
  /** On a legal route, which one — marks its sheet row and lights up More. */
  currentRoute?: LegalRoute;
  /** Supplied only on `/app`, where a tab switch can update the URL in place. */
  onSelectTab?: SelectTab;
  /** Draw the Account dock item (auth phase 2); off unless `/app` says
   *  sign-in is available. */
  showAccount?: boolean;
  /** The More sheet's page rows as plain `<a>`. Set by /offline only, which
   *  must not depend on the client router (see `RouteLink`). */
  plainLinks?: boolean;
  /** The finished run Analyze is showing, if any: what Android's Back button
   *  closes before it leaves the app. Supplied only on `/app`. */
  openResult?: OpenResult | null;
};

export default function BottomTabBar({ activeTab, currentRoute, onSelectTab, showAccount = false, plainLinks = false, openResult = null }: BottomTabBarProps) {
  const sheetRef = useRef<HTMLDialogElement>(null);
  const moreRef = useRef<HTMLButtonElement>(null);
  const [sheetOpen, setSheetOpen] = useState(false);
  /* Read from storage (theme.ts) when the sheet opens, not mirrored
     continuously: storage plus <html data-theme> are the one source of truth,
     and while the sheet is open nothing but its own control can change the
     preference — the rest of the page, header toggle included, is inert. */
  const [preference, setPreference] = useState<ThemePreference>("system");

  /* Both mounted here because every route renders exactly one tab bar
     (refinement 1): the hardware back button (Android shell only) and the
     keyboard flag that hides this bar while typing. */
  useHardwareBack(activeTab, onSelectTab, openResult);
  useSoftKeyboard();

  const openSheet = () => {
    setPreference(themePreference());
    sheetRef.current?.showModal();
    setSheetOpen(true);
  };

  /* However it closed — Escape, a backdrop tap, a row — focus goes back to the
     control that opened it. */
  const handleSheetClose = () => {
    setSheetOpen(false);
    moreRef.current?.focus();
  };

  const handleChooseTheme = (next: ThemePreference) => {
    setThemePreference(next);
    setPreference(next);
  };

  const handleTabClick = (tab: MainTab) => (event: MouseEvent<HTMLAnchorElement>) => {
    if (!onSelectTab || !isPlainLeftClick(event)) return;
    event.preventDefault();
    onSelectTab(tab);
  };

  return (
    <>
      <nav className="tabbar" aria-label="Main">
        {(showAccount ? [...DOCK_TABS, ACCOUNT_TAB] : DOCK_TABS).map(({ tab, icon: Icon }) => (
          <Link
            key={tab}
            className="tabbar-item"
            href={mainTabHref(tab)}
            aria-current={activeTab === tab ? "page" : undefined}
            onClick={handleTabClick(tab)}
          >
            <Icon aria-hidden="true" />
            {TAB_LABEL[tab]}
          </Link>
        ))}
        <button
          ref={moreRef}
          type="button"
          className="tabbar-item"
          aria-haspopup="dialog"
          aria-expanded={sheetOpen}
          aria-controls="more-sheet"
          data-active={sheetOwnsLocation(activeTab, currentRoute) ? "true" : undefined}
          onClick={openSheet}
        >
          <Ellipsis aria-hidden="true" />
          More
        </button>
      </nav>

      <MoreSheet
        ref={sheetRef}
        activeTab={activeTab}
        currentRoute={currentRoute}
        onSelectTab={onSelectTab}
        themePreference={preference}
        onChooseTheme={handleChooseTheme}
        onClose={handleSheetClose}
        plainLinks={plainLinks}
      />
    </>
  );
}
