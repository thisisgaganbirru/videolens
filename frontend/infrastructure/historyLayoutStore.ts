import type { HistoryLayout, HistoryLayoutStore } from "@/domain/ports";

const HISTORY_LAYOUT_KEY = "videolens-history-layout";

/* Storage can throw (private mode, blocked site data): then the choice lasts
   as long as the page does. */
export class LocalStorageHistoryLayoutStore implements HistoryLayoutStore {
  read(): HistoryLayout {
    try {
      return window.localStorage.getItem(HISTORY_LAYOUT_KEY) === "list" ? "list" : "grid";
    } catch {
      return "grid";
    }
  }

  write(layout: HistoryLayout): void {
    try {
      window.localStorage.setItem(HISTORY_LAYOUT_KEY, layout);
    } catch {
      /* not remembered */
    }
  }
}
