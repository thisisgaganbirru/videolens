"use client";

import { useEffect } from "react";
import { followUnfinished } from "@/application/historySync";

const FOLLOW_INTERVAL_MS = 5000;
/* No more than about one request a second however many runs are going, well
   inside the server's read limit (120 a minute). */
const PER_RUN_MS = 1000;

/** Keeps the runs still going up to date while History is on screen. Analyze
 *  watches one run at a time and stops at "Stop watching", so without this a
 *  run would read "Processing" until the page was loaded again. `key` names
 *  the unfinished runs (empty: nothing to ask); each answer is written to
 *  History, which redraws from there. */
export function useFollowUnfinished(key: string): void {
  useEffect(() => {
    if (!key) return;
    const ids = key.split(",");
    let stopped = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const tick = async () => {
      if (!document.hidden) await followUnfinished(ids);
      if (!stopped) timer = setTimeout(tick, Math.max(FOLLOW_INTERVAL_MS, ids.length * PER_RUN_MS));
    };
    void tick();
    return () => {
      stopped = true;
      if (timer) clearTimeout(timer);
    };
  }, [key]);
}
