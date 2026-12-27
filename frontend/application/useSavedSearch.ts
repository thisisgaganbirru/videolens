"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { SavedRunSummary, SavedRunView } from "@/domain/entities";
import { SAVED_PAGE_SIZE } from "@/application/useSavedHistory";
import { savedHistoryGateway } from "@/infrastructure/container";

/* History's filters, search and sort over an account's whole saved list
   (2026-12-27, docs/frontend/saved-history.md). The list arrives a page at a
   time, so what is loaded cannot answer for the runs that are not: the server
   is asked instead. Kept apart from useSavedHistory's one list, which other
   screens read and which must stay "everything, newest first". */

/** A person types faster than a list is worth asking for. */
const TYPING_PAUSE_MS = 300;

type Answer = {
  /** The view this answers, so an answer never shows under a newer one. */
  key: string;
  items: SavedRunSummary[];
  nextCursor: string | null;
  failed: boolean;
  loadingMore: boolean;
  loadMoreFailed: boolean;
};

export type SavedSearch = Omit<Answer, "key"> & {
  /** `idle`: not asked. `searching`: no answer to this view yet. */
  state: "idle" | "searching" | "answered" | "failed";
  loadMore: () => void;
  retry: () => void;
  /** Drops a run that was just deleted. */
  forget: (runId: string) => void;
};

/** The runs `view` asks for, or nothing while it is null (nothing to narrow,
 *  or everything is loaded and the page can answer by itself). */
export function useSavedSearch(view: SavedRunView | null): SavedSearch {
  const key = view ? JSON.stringify([view.source, view.query, view.sort]) : null;
  const [answer, setAnswer] = useState<Answer | null>(null);
  const [attempt, setAttempt] = useState(0);
  const askedQuery = useRef("");

  useEffect(() => {
    if (key === null) {
      askedQuery.current = "";
      return;
    }
    const [source, query, sort] = JSON.parse(key) as [SavedRunView["source"], string, SavedRunView["sort"]];
    let stale = false;
    // Only typing waits; a filter or the sort is asked for at once.
    const pause = query === askedQuery.current ? 0 : TYPING_PAUSE_MS;
    const timer = window.setTimeout(() => {
      askedQuery.current = query;
      const blank = { key, items: [], nextCursor: null, loadingMore: false, loadMoreFailed: false };
      savedHistoryGateway.list(SAVED_PAGE_SIZE, null, { source, query, sort }).then(
        (page) => {
          if (!stale) setAnswer({ ...blank, items: page.items, nextCursor: page.next_cursor, failed: false });
        },
        () => {
          if (!stale) setAnswer({ ...blank, failed: true });
        }
      );
    }, pause);
    return () => {
      stale = true;
      window.clearTimeout(timer);
    };
  }, [key, attempt]);

  const current = key !== null && answer?.key === key ? answer : null;

  const loadMore = () => {
    if (!view || !current?.nextCursor || current.loadingMore) return;
    const update = (change: (was: Answer) => Answer) =>
      setAnswer((was) => (was && was.key === current.key ? change(was) : was));
    update((was) => ({ ...was, loadingMore: true, loadMoreFailed: false }));
    savedHistoryGateway.list(SAVED_PAGE_SIZE, current.nextCursor, view).then(
      (page) =>
        update((was) => {
          const seen = new Set(was.items.map((item) => item.run_id));
          return {
            ...was,
            items: [...was.items, ...page.items.filter((item) => !seen.has(item.run_id))],
            nextCursor: page.next_cursor,
            loadingMore: false,
          };
        }),
      () => update((was) => ({ ...was, loadingMore: false, loadMoreFailed: true }))
    );
  };

  const retry = () => {
    setAnswer(null);
    setAttempt((n) => n + 1);
  };

  const forget = useCallback((runId: string) => {
    setAnswer((was) => (was ? { ...was, items: was.items.filter((item) => item.run_id !== runId) } : was));
  }, []);

  return {
    state: key === null ? "idle" : !current ? "searching" : current.failed ? "failed" : "answered",
    items: current?.items ?? [],
    nextCursor: current?.nextCursor ?? null,
    failed: current?.failed ?? false,
    loadingMore: current?.loadingMore ?? false,
    loadMoreFailed: current?.loadMoreFailed ?? false,
    loadMore,
    retry,
    forget,
  };
}
