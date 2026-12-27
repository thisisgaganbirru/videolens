"use client";

import type { MouseEvent, Ref } from "react";
import Link from "next/link";
import { ChevronRight, FileText, KeyRound, Mail, Shield, SunMoon, Tag, type LucideIcon } from "lucide-react";
import { isPlainLeftClick } from "@/components/navClick";
import RouteLink from "@/components/RouteLink";
import { mainTabHref, type MainTab, type SelectTab } from "@/application/useMainTab";
import type { ThemePreference } from "@/components/theme";

/* Hallmark · theme: editorial · component: bottom sheet (installed-app shell)
 * states: default · hover · focus · active · current · checked (theme choice)
 *
 * The More sheet from the App boards: everything the bottom tab bar has no
 * room for. A native modal <dialog>, opened with showModal() by BottomTabBar —
 * the platform supplies the top layer, the inert page behind it (focus stays
 * inside), Escape, and ::backdrop; this component adds the backdrop click.
 *
 * Account is not a row here (2026-11-14): when sign-in is available it is a
 * dock item, and the sheet is only reachable from that same dock, so a row
 * would only ever duplicate it.
 */

/** Which `LegalShell` route this is, when it is one — so its row can be marked current. */
export type LegalRoute = "privacy" | "terms" | "contact";

/**
 * One row. Three kinds, because the sheet holds three kinds of thing: a tab
 * that lives on `/app` (in-place navigation), a standalone route (a
 * client-side page link; plain `<a>` on the offline page), and the
 * theme choice (System / Light / Dark).
 */
export type MoreSheetRow =
  | { kind: "tab"; tab: MainTab; label: string; icon: LucideIcon }
  | { kind: "route"; route: LegalRoute; href: string; label: string; icon: LucideIcon }
  | { kind: "theme"; label: string; icon: LucideIcon };

/** The three theme options, in the order the segmented control draws them. */
const THEME_OPTIONS: { value: ThemePreference; label: string }[] = [
  { value: "system", label: "System" },
  { value: "light", label: "Light" },
  { value: "dark", label: "Dark" },
];

/**
 * The sheet's contents, as data. Each inner array is a group; groups are
 * separated by a rule. A later tier (YouTube / Instagram connect) adds rows or
 * a group here — no markup changes needed for the common case.
 */
export const MORE_SHEET_GROUPS: MoreSheetRow[][] = [
  [
    { kind: "tab", tab: "api-key", label: "Gemini key", icon: KeyRound },
    { kind: "tab", tab: "releases", label: "Releases", icon: Tag },
    { kind: "theme", label: "Theme", icon: SunMoon },
  ],
  [
    { kind: "route", route: "privacy", href: "/privacy", label: "Privacy", icon: Shield },
    { kind: "route", route: "terms", href: "/terms", label: "Terms", icon: FileText },
    { kind: "route", route: "contact", href: "/contact", label: "Contact", icon: Mail },
  ],
];

/** True when the current location is one of the sheet's own destinations. */
export function sheetOwnsLocation(activeTab: MainTab | null, currentRoute?: LegalRoute): boolean {
  if (currentRoute) return true;
  return MORE_SHEET_GROUPS.some((group) =>
    group.some((row) => row.kind === "tab" && row.tab === activeTab)
  );
}

type MoreSheetProps = {
  ref: Ref<HTMLDialogElement>;
  activeTab: MainTab | null;
  currentRoute?: LegalRoute;
  onSelectTab?: SelectTab;
  /** The stored preference when the sheet opened, kept current by
   *  `onChooseTheme`. "system" = nothing stored, the device decides. */
  themePreference: ThemePreference;
  onChooseTheme: (preference: ThemePreference) => void;
  /** Fired by the dialog's own `close` event, however it closed. */
  onClose: () => void;
  /** Page rows as plain `<a>` (document loads). /offline only. */
  plainLinks?: boolean;
};

export default function MoreSheet({
  ref,
  activeTab,
  currentRoute,
  onSelectTab,
  themePreference,
  onChooseTheme,
  onClose,
  plainLinks = false,
}: MoreSheetProps) {
  /* The dialog has no padding of its own (it is on `.sheet-body`), so the only
     click whose target is the <dialog> element itself is one on ::backdrop. */
  const handleDialogClick = (event: MouseEvent<HTMLDialogElement>) => {
    if (event.target === event.currentTarget) event.currentTarget.close();
  };

  const handleTabClick = (tab: MainTab) => (event: MouseEvent<HTMLAnchorElement>) => {
    event.currentTarget.closest("dialog")?.close();
    if (!onSelectTab || !isPlainLeftClick(event)) return;
    event.preventDefault();
    /* A sheet row is a step deeper, like Privacy and Terms (pushed page
       links): push, so Android hardware Back returns to the view the
       sheet was opened over (2026-11-26, Android QA run 25; a plain switch
       replaces the entry there, and Back from Releases went to Analyze).
       From one sheet view to another, replace: Back still skips to the view
       under both, not through each page visited in the sheet. */
    onSelectTab(tab, { push: !sheetOwnsLocation(activeTab) });
  };

  const renderRow = (row: MoreSheetRow) => {
    const Icon = row.icon;
    const icon = (
      <span className="sheet-icon" aria-hidden="true">
        <Icon />
      </span>
    );

    if (row.kind === "theme") {
      /* Refinement 4 (THM-01): a three-way choice, not a switch. A switch
         could only ever store light or dark, so once used there was no way
         back to following the device. Native radios in a fieldset: arrow
         keys, one tab stop and the group name come from the platform. Each
         segment is a 44px label around a visually hidden radio. */
      return (
        <fieldset className="theme-choice">
          <legend className="theme-choice__legend">
            <span className="theme-choice__head">
              {icon}
              <span className="sheet-label">
                {row.label}
                <span className="sheet-sublabel">
                  {themePreference === "system" ? "Following your device" : "Set in this app"}
                </span>
              </span>
            </span>
          </legend>
          <div className="segmented">
            {THEME_OPTIONS.map((option) => (
              <label key={option.value} className="segmented__option">
                <input
                  type="radio"
                  name="theme-preference"
                  value={option.value}
                  checked={themePreference === option.value}
                  onChange={() => onChooseTheme(option.value)}
                />
                <span>{option.label}</span>
              </label>
            ))}
          </div>
        </fieldset>
      );
    }

    if (row.kind === "tab") {
      return (
        <Link
          className="sheet-row"
          href={mainTabHref(row.tab)}
          aria-current={activeTab === row.tab ? "page" : undefined}
          onClick={handleTabClick(row.tab)}
        >
          {icon}
          <span className="sheet-label">{row.label}</span>
          <ChevronRight className="sheet-chevron" aria-hidden="true" />
        </Link>
      );
    }

    /* A client-side link (2026-12-27), so the page changes without a reload;
       plain `<a>` only on /offline (`plainLinks`), which is served from the
       service-worker cache where it must not depend on the client router.
       The row closes the sheet itself: a client-side navigation does not
       dispose of an open modal the way a document load did. */
    return (
      <RouteLink
        className="sheet-row"
        href={row.href}
        plain={plainLinks}
        aria-current={currentRoute === row.route ? "page" : undefined}
        onClick={(event) => event.currentTarget.closest("dialog")?.close()}
      >
        {icon}
        <span className="sheet-label">{row.label}</span>
        <ChevronRight className="sheet-chevron" aria-hidden="true" />
      </RouteLink>
    );
  };

  return (
    <dialog
      ref={ref}
      id="more-sheet"
      className="sheet"
      aria-modal="true"
      aria-labelledby="more-sheet-title"
      onClick={handleDialogClick}
      onClose={onClose}
    >
      <div className="sheet-body">
        <span className="sheet-handle" aria-hidden="true" />
        <h2 id="more-sheet-title" className="sheet-title">
          More
        </h2>
        {MORE_SHEET_GROUPS.map((group, index) => (
          <ul key={index} className="sheet-list">
            {group.map((row) => (
              <li key={row.label}>{renderRow(row)}</li>
            ))}
          </ul>
        ))}
      </div>
    </dialog>
  );
}
