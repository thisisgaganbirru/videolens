"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { isVisibleOwner, readTokenUsage, type HistoryRecord } from "@/domain/entities";
import { historyViewer } from "@/application/historySync";
import { apiKeyStore, authSession, historyStore } from "@/infrastructure/container";

/* "Tokens on your key" on the Account page (2026-11-27, owner decision):
   the Gemini tokens this browser's own-key runs used over the last 7 days,
   as input and output counts. Never a cost. Summed from History's records
   (IndexedDB) that were filed as own-key runs (`byok`) and carry `usage`, so
   it is this browser only, and only the runs History still keeps (up to its
   cap). The copy says both. Shown only while a key is saved here. */

/** The window the total covers. */
export const OWN_KEY_TOKEN_DAYS = 7;

export interface OwnKeyTokens {
  input: number;
  output: number;
  runs: number;
}

const DAY_MS = 24 * 60 * 60 * 1000;

const subscribeKey = (onChange: () => void) => apiKeyStore.subscribe(onChange);
const hasKey = () => apiKeyStore.get() !== "";
/* Prerender and hydration: no key, so nothing is drawn until the client knows. */
const noKey = () => false;

/** The sum over `records`, or null when none of them counts. Pure. */
export function sumOwnKeyTokens(
  records: readonly HistoryRecord[],
  viewer: string | null,
  now: number = Date.now()
): OwnKeyTokens | null {
  const since = now - OWN_KEY_TOKEN_DAYS * DAY_MS;
  let input = 0;
  let output = 0;
  let runs = 0;
  for (const record of records) {
    if (record.byok !== true || !isVisibleOwner(record.owner, viewer)) continue;
    const usage = readTokenUsage(record.usage);
    if (!usage) continue;
    const at = Date.parse(record.created_at);
    if (Number.isNaN(at) || at < since) continue;
    input += usage.input_tokens;
    output += usage.output_tokens;
    runs += 1;
  }
  return runs > 0 ? { input, output, runs } : null;
}

/** Mounted once in HomeScreen (never unmounted by a tab switch), so the
 *  total is already read when the Account tab opens and its row does not
 *  arrive late. Null while no key is saved, before the read, when History is
 *  unreadable, and when no own-key run in the window has counts. */
export function useOwnKeyTokens(): OwnKeyTokens | null {
  const keySaved = useSyncExternalStore(subscribeKey, hasKey, noKey);
  const [totals, setTotals] = useState<OwnKeyTokens | null>(null);

  useEffect(() => {
    if (!keySaved) return;
    let cancelled = false;
    let sequence = 0;
    let viewer = historyViewer();
    const load = () => {
      const mine = ++sequence;
      viewer = historyViewer();
      const shownFor = viewer;
      historyStore
        .list()
        .then((records) => {
          if (!cancelled && mine === sequence) setTotals(sumOwnKeyTokens(records, shownFor));
        })
        .catch(() => {
          if (!cancelled && mine === sequence) setTotals(null);
        });
    };
    load();
    const unsubscribe = historyStore.subscribe(load);
    /* Only the rows whoever is signed in here may see (useRunHistory's rule):
       re-read when that changes, skip token refreshes. */
    const unsubscribeAuth = authSession.subscribe(() => {
      if (historyViewer() !== viewer) load();
    });
    return () => {
      cancelled = true;
      unsubscribe();
      unsubscribeAuth();
    };
  }, [keySaved]);

  return keySaved ? totals : null;
}
