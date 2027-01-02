/* "Back", for the installed app's pages that have no other way back.

   In an installed app on iOS there is no browser back button, and API key,
   Releases, Privacy and Terms are reached from the More sheet, so each of them
   carries a small Back link (`components/AppBackLink.tsx`). What "back" means
   is orchestration over the browser's history, so it lives here, beside
   `useMainTab`, rather than in the component.

   The rule: if the entry before this one is part of the app, go back to it, so
   the user lands on the view they came from (a tab on `/app` or a legal route).
   Otherwise (a cold start straight onto the page, a link from outside) there is
   nothing in the app to go back to, and the destination is Analyze, the tool's
   home. */

/** History-state key `goToMainTab` stamps on the entries it pushes. */
export const IN_APP_ENTRY_KEY = "videolensInApp";

type NavigationEntryLike = { index: number };
type NavigationLike = { currentEntry: NavigationEntryLike | null };

/**
 * Whether the history entry before this one belongs to the app.
 *
 * Three signals, most reliable first:
 * 1. The Navigation API (Chromium; Safari 26+): `navigation.entries()` holds
 *    only this origin's entries, so any index above 0 is an in-app entry.
 * 2. The marker `goToMainTab` writes into each entry it pushes: an entry that
 *    was pushed in place by a tab switch has, by construction, an app view
 *    under it. Covers older iOS standalone for API key and Releases.
 * 3. A same-origin referrer: a page reached by a document navigation (a
 *    reload, a link from /offline) names the page that linked to it. Since
 *    2026-12-27 the footer, the More sheet and the text links to Privacy and
 *    Terms navigate client-side (`RouteLink`), which leaves the referrer
 *    unchanged, so those entries get the marker of signal 2 instead
 *    (`noteInAppNavigation` + `stampInAppEntry`).
 */
export function hasInAppPrevious(): boolean {
  const navigation = (window as Window & { navigation?: NavigationLike }).navigation;
  const index = navigation?.currentEntry?.index;
  if (typeof index === "number") return index > 0;

  const state: unknown = window.history.state;
  if (state && typeof state === "object" && (state as Record<string, unknown>)[IN_APP_ENTRY_KEY]) {
    return true;
  }

  if (!document.referrer) return false;
  try {
    return new URL(document.referrer).origin === window.location.origin;
  } catch {
    return false;
  }
}

/* ---- Client-side page links (2026-12-27) --------------------------------

   `RouteLink` opens another page without a document load. Without a Navigation
   API (older iOS), `hasInAppPrevious` would then have neither the referrer nor
   the marker on that new entry, and the Back link on Privacy and Terms would
   go to Analyze instead of the page the user came from. So the click notes
   where it is going, and the page it opens stamps its own entry once it is
   on screen. A module variable, not storage: it only has to live through one
   client-side navigation in this document, and a document load (including
   Next's fallback when a client navigation fails) clears it. */

let pendingInAppEntry: string | null = null;

/** A `RouteLink` was clicked: the next entry is reached from inside the app. */
export function noteInAppNavigation(href: string): void {
  pendingInAppEntry = href;
}

/** Mark the current entry as in-app if a `RouteLink` click opened it. */
export function stampInAppEntry(): void {
  const pending = pendingInAppEntry;
  pendingInAppEntry = null;
  if (!pending) return;
  try {
    const target = new URL(pending, window.location.href);
    if (target.pathname !== window.location.pathname || target.search !== window.location.search) return;
    const state: unknown = window.history.state;
    const current = state && typeof state === "object" ? (state as Record<string, unknown>) : {};
    if (current[IN_APP_ENTRY_KEY]) return;
    window.history.replaceState({ ...current, [IN_APP_ENTRY_KEY]: true }, "");
  } catch {
    /* No marker: Back falls back to Analyze, as on a cold open. */
  }
}

/* ---- Android hardware back (refinement 1, #4) ---------------------------

   On the Capacitor shell a tab switch *replaces* the history entry (see
   `goToMainTab`), so the WebView's history holds only the moves that are real
   "go deeper" steps: opening a run from History, and the page links
   to Privacy/Terms (pushed entries, client-side since 2026-12-27). Back then
   reads, in order: */

export type BackAction = "close-dialog" | "close-result" | "history-back" | "go-analyze" | "exit";

export type BackContext = {
  /** A modal (More sheet, Welcome) is open. */
  dialogOpen: boolean;
  /** Analyze is showing a finished run (a result, the sample, a failed or
   *  expired run) instead of the form. Not a run still going. */
  resultOpen: boolean;
  /** That run was opened from History, which pushed an entry: the list is
   *  under it. */
  resultFromHistory: boolean;
  /** The WebView has an entry to go back to. */
  canGoBack: boolean;
  /** On the tool's home: `/app`, Analyze tab. */
  atRoot: boolean;
};

/** Pure, so it can be unit-tested without a WebView. */
export function decideBack({
  dialogOpen,
  resultOpen,
  resultFromHistory,
  canGoBack,
  atRoot,
}: BackContext): BackAction {
  if (dialogOpen) return "close-dialog";
  /* 2027-01-01: a result replaces the form without a history entry, so Back
     used to fall through to "exit" and close the app. It goes back to the
     form first, whatever entry is underneath; only a run opened from History
     still steps back to the list. */
  if (resultOpen && !(resultFromHistory && canGoBack)) return "close-result";
  if (canGoBack) return "history-back";
  if (!atRoot) return "go-analyze";
  return "exit";
}
