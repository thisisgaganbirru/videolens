/* The finished run Analyze was showing, remembered while another page is open
   (2027-01-01, Android test run 28). Privacy, Terms and the other pages are
   client-side navigations that unmount the app shell, and its state with it,
   so Back from them used to land on an empty form.

   Only what it takes to open the run again, never its content: `openRun` and
   `openSavedRun` still decide whether whoever is signed in may see it.

   Tied to the history entries the shell was on, by their Navigation API keys.
   Going Back returns to one of them; opening Analyze from a link is a new
   entry, and starts on a fresh form as it always has. A browser without that
   API keeps nothing. In memory, so a reload forgets it too. */

import type { SavedRunSummary } from "@/domain/entities";

export type KeptScreen =
  | { kind: "sample" }
  | { kind: "run"; runId: string; fromHistory: boolean; openedSaved: boolean }
  | { kind: "saved"; summary: SavedRunSummary };

let kept: KeptScreen | null = null;
let entries = new Set<string>();

function entryKey(): string | null {
  const { navigation } = window as Window & { navigation?: { currentEntry?: { key?: string } | null } };
  return navigation?.currentEntry?.key || null;
}

/** Note the history entry the shell is on now. */
export function noteShellEntry(): void {
  const key = entryKey();
  if (key) entries.add(key);
}

/** What is finished and on Analyze now; null when nothing is. */
export function keepScreen(screen: KeptScreen | null): void {
  kept = screen;
}

/** Called once as the shell mounts: what to put back, if the person came Back
 *  to an entry the last one was on. Starts the next shell's record. */
export function takeKeptScreen(): KeptScreen | null {
  const key = entryKey();
  const screen = key !== null && entries.has(key) ? kept : null;
  kept = null;
  entries = new Set();
  return screen;
}
