# Saved history and the account deletion hold (frontend)

The client half of two owner decisions from 2026-11-14. The backend half,
with the full contract, is `docs/backend/saved-history.md`.

- **Signed-in accounts save every successful run** to the account: on every
  device, the result text and the poster thumbnail, never the media. Plus
  keeps all of them, a free account its newest 50 (owner, 2026-12-27; the
  server's `limit`). Signed out, History is the last 20 runs in this browser,
  not synced (`run-history.md`).
- **After a paid plan ends**, everything saved stays until `expires_at` (30
  days) and new runs are saved too; then the newest 50 stay. Resubscribing
  keeps them all.
- **Deleting an account holds it for 30 days.** It stops working at once.
  Signing in again with the same email during the hold offers "Restore
  account", which brings the account and its saved runs back on the free
  plan. During the hold the same email cannot start a new account. After
  30 days everything is purged and the same sign-in starts a new account.

With sign-in off, billing off, or a backend without the routes, nothing on
screen changes.

Complimentary Plus (2026-11-14, `billing.md`) saves runs exactly like a
subscription. Nothing here is gated on billing being enabled: the mode
comes from `saved_history` / `GET /api/history`.

## Contract used

| Call | Used for |
|---|---|
| `GET /api/me` → `saved_history: {saving, expires_at}` | typed on `AccountResponse`; the History page reads the same two fields from the list instead |
| `GET /api/history?limit=20&cursor=&source=&q=&sort=` | `{saving, expires_at, limit, used, items[], next_cursor}`, newest first |
| `GET /api/history/{run_id}` | the summary plus `result` |
| `DELETE /api/history/{run_id}` | 204; a 404 counts as already gone |
| `DELETE /api/history` | `{deleted: n}` |
| `DELETE /api/me` | **200** `{status: "pending_deletion", purge_at}` (was 204) |
| `POST /api/me/restore` | `{restored: true|false}`; 410 `restore_window_closed` |
| any route, held account | 410 `{code: "account_pending_deletion", purge_at}` |

Each history item carries `thumbnail` at the top level: a
`data:image/jpeg;base64,...` string (at most about 20 KB) or `null`, the
same value as a finished run's `thumbnail`. The gateway keeps it only when it
starts with `data:image/`; the CSP already allows `img-src data:`.

## Layers

| Layer | File | Role |
|---|---|---|
| domain | `domain/entities.ts` | `SavedHistoryStatus`, `SavedRunSource`, `SavedRunSummary`, `SavedRunPage`, `SavedRunDetail`, `AccountDeletionOutcome`; `AccountResponse.saved_history` |
| domain | `domain/errors.ts` | `ApiError.purgeAt` |
| domain | `domain/ports.ts` | `SavedHistoryGateway`; `AccountGateway.deleteAccount()` returns the outcome, `restoreAccount()`; `AccountHoldSource` |
| infrastructure | `infrastructure/savedHistoryGateway.ts` | `FetchSavedHistoryGateway`, tolerant parsing (unknown fields dropped, a missing `items` array is an error) |
| infrastructure | `infrastructure/apiClient.ts` | every response passes `noticeHold`: a 410 `account_pending_deletion` is told to `AccountHoldSource` listeners with the identity it went out as |
| infrastructure | `infrastructure/accountGateway.ts` | 200 or legacy 204 on delete; restore |
| application | `application/useSavedHistory.ts` | one module store (like `useBilling`): first page, load more, forget, delete one, delete all; `mode` |
| application | `application/useSavedSearch.ts` | the filter bar's answer from the server, apart from the one list above: 300 ms pause while typing, its own Load more, Try again |
| application | `application/accountHold.ts` | holds heard per `user:<id>`; `useAccountHold`, `useAccountRestore`, `useRestoredEpoch` |
| application | `application/useAccount.ts` | `held` problem kind; deletion hands on `purgeAt`; re-reads after a restore |
| application | `application/useAnalysisRun.ts` | `openSavedRun(summary)` and `expiredReason` |
| components | `panels/HistoryPanel.tsx`, `ConfirmDialog.tsx`, `RunStatusView.tsx`, `HomeScreen.tsx`, `panels/AccountPanel.tsx` | the screens below |

## How History decides what to show (`SavedHistoryMode`)

`useSavedHistory(userId, enabled)` is called once, in HomeScreen.
It asks for the first page as soon as someone is signed in where sign-in
works, again when the History tab opens, after a run of this session
finishes while saving, and after a restore.

| Mode | When | History shows |
|---|---|---|
| `off` | nobody signed in; sign-in off; 404/401/403/405 (older backend); `saving: false` and no `expires_at` | today's browser-only page, unchanged |
| `pending` | signed in, first read not back | one row of blank posters the size of real ones |
| `saving` | `saving: true`, no `expires_at` | the account's runs; the counter when `limit` is set |
| `window` | `expires_at` set | the account's runs and the plan-ended notice |
| `failed` | first read failed | the failure line with Try again, then everything local under "Only in this browser" |
| `held` | a 410 hold | today's page plus a calm notice linking to Account |

### The saved page

- Lede: "Every run is saved to your account, so it is here on any device
  where you sign in." (`window`: "Runs saved to your account, on any device
  where you sign in.")
- **Free account: the counter** (owner, 2026-12-27, in place of the "Your
  last 20 runs on this device." line). Small, at the right end of the title's row:
  "32 saved, 18 left" over a thin bar, and an "Upgrade" link to Account,
  only where the server sells Plus. Full, it says "50 saved. New runs replace
  the oldest."; that and a 320 px screen drop it under the title. Not shown
  on Plus, in the window, or over the limit. Deleting a run moves it at once.
- Plan ended, `limit` set: "Your Plus plan has ended. Every saved run stays
  until <date>. From then on your account keeps your last 50, and older ones
  are deleted. Resubscribe before then and they all stay." With an older
  backend: a quiet surface card, "Your plan has ended, so new runs are no
  longer saved. These are kept until <date>, then deleted. Resubscribe before
  then and they stay." and a "Go to Account" link.
- The newest run on a large card, then the rest as a grid or a list
  (`run-history.md`, "Latest run first, grid or list"). "Load more runs" (secondary pill) appends the next page by
  `next_cursor`; no infinite scroll. A failed page keeps the list and turns
  the control into "Try again" with a line under it.
- **The same filter bar as the browser-only page** (owner, 2026-12-27; until
  then it was left out). It covers every saved run, loaded or not:
  - Everything loaded (no `next_cursor`): the page answers by itself.
  - More on the server: `useSavedSearch` asks for the filtered list. Until it
    answers, the loaded matches show (newest first they are how the answer
    begins); with none, or oldest first, blank posters. Never an early "No
    runs match".
  - The search failed: the loaded matches, a line saying the rest could not
    be searched, and Try again.
  - An older backend ignores the parameters and sends everything. The page
    filters what arrives, so no wrong card shows; Load more reaches the rest.
  - "Delete all saved runs" and "Remove this browser's copies" are hidden
    under a filter or search, where "all" could be read as "all of these".
  - "Only in this browser" takes the same filter. A local run missing from
    the server's filtered answer is browser-only by the same rule as below.
- Runs this account has going (`saving` only) sit with the saved runs, not in
  the group below. One that finishes while History is open stays in place
  until `addNewlySaved` brings the account's copy, which keeps the pages
  already loaded.
- "Only in this browser": local runs whose id is not among the loaded server
  runs and, while more pages remain, no older than the oldest loaded one (so
  a run on a later page is not mislabelled). After a top rule, a muted label
  and one line ("Not saved to your account: runs from before your plan, and
  runs that did not finish. Not synced."). They open exactly as before.
- Empty (`saving`): "No saved runs yet." with the one filled "Analyze a
  video". Empty (`window`): no action.

### Opening a saved run

`openSavedRun(summary)` in `useAnalysisRun`:

1. If this browser has a finished copy (IndexedDB), it opens that with no
   network, as History always did.
2. Otherwise `GET /api/history/{id}` runs **before** anything on screen
   changes. While it does, the poster's date line says "Opening…" and the
   button is `aria-busy`.
3. Success: the result is set (`status: complete`, completeness, source card
   from `source`), HomeScreen pushes to Analyze with "Back to History".
4. 404: the run is marked gone (`markSavedRunGone`) and the expired view
   shows with
   `expiredReason: "saved"`: pill "Unavailable", title "This run is no
   longer saved", "It may have been deleted on another device." plus the
   usual "Analyze it again" (with the link when there is one) and "Back to
   History". The card is not pulled from the grid while it is still on
   screen (that shifted the page as it left); History drops it the next time
   it mounts (`goneSavedRuns()` read once at mount), and the next read from
   the server no longer has it.
5. Anything else: nothing changes on screen; History shows the reason in a
   reserved alert slot above the grid.

### Deleting

- Per run: a 2rem surface disc with a trash glyph in the thumb's empty
  top-right corner, inside a 44px target, a sibling of the card button (so
  it is its own tab stop), labelled "Delete <title> from your account".
  The platform chip's max width shrinks on those cards so they never meet.
- "Delete all saved runs": a muted underlined text control at the end of the
  list, opposite Load more.
- Both open `ConfirmDialog`: a native modal `<dialog>` on the update prompt's
  card, focus on Cancel, one solid-danger confirm, "This cannot be undone."
  It cannot be dismissed while the delete is on the wire; a failure shows
  inside it and the confirm can be pressed again.
- Deleting from the account does **not** remove this browser's own IndexedDB
  copy; the dialog says "A copy this browser keeps on its own stays here",
  and such a run then appears under "Only in this browser" (product call).

## Elsewhere

- **Result line** (`.result-saved`): "Saved to your account. Open it from
  History on any device where you sign in." for a run just finished while
  saving (free or Plus), or opened from the account's runs. Anything else keeps "History
  keeps your last 20 runs in this browser. Not synced."
- **Analyze retention line**: while saving, "…The result is saved to your
  account until you delete it." instead of "kept for up to an hour"; free:
  "Your account keeps the results of your last 50 runs."
- **Account, the Plus offer** (2026-12-27): "...and every run saved, not just
  your last 50" (was "history on every device", which free accounts now have).
- **MCP page and landing FAQ** (2026-12-27): the last 50, or every run on Plus.
- **Account** (the History row and the comparison table below left the page
  2026-12-27; the plan-ended date is on History): the row read "History · Saved to your
  account · On every device" (or "until <date>" after the plan ended); the
  note becomes "Your Gemini key is not synced. It stays in this browser when
  you sign out."
- **Account, Upgrade comparison**: a History row, "Last 20 in this browser"
  against "Saved to your account, on every device".
- **Landing**: "Your files" and "Your history" each gain the paid-plan clause.
- **Privacy / Terms**: see `legal-offline-routes.md`.

## Account deletion and the hold

- The delete form explains the hold: stops now, kept 30 days, removed after;
  the list names saved runs and the subscription ("cancelled now"); the note
  says how to restore and that the email cannot start a new account meanwhile.
- `useAccountDeletion` hands `purgeAt` to the panel. A 410
  `account_pending_deletion` on a retry (the 200 was lost) also counts as
  done. The deleted card then says: "Sign in again with the same email
  before <date> to restore it. After that it is removed for good." A legacy
  204 keeps the old card.
- **Held** (signed in, any read answered 410 `account_pending_deletion`): the
  Account page shows one card, "This account is scheduled for deletion",
  with the email, the date, "It comes back on the free plan, with its saved
  runs.", a primary "Restore account" and a secondary "Sign out", then On
  this device and Information. Nothing else that would fail is drawn.
- Restore success: the hold is cleared, `restoredEpoch` bumps (useAccount
  and saved history re-read), billing and free runs are re-read, and a plan
  notice says "Your account is back, on the free plan. Your saved runs are
  intact."
- `restore_window_closed`: "This account can no longer be restored", with
  Sign out as the one action.
- Signing out leaves the app fully usable anonymously; the hold is keyed by
  `user:<id>`, so the anonymous identity never inherits it.

## Known limits

- The list is re-read on tab entry, not pushed: a run deleted on another
  device stays until then (and opening it gives the honest 404 view).
- Search reads titles and the summary shown on the card, not transcripts.
- The Terms acceptance key and the effective dates were not bumped for the
  draft text (owner's call, as in earlier draft edits).

## Review fixes (2026-11-20)

- **A failed saved open no longer freezes the live run.** `openSavedRun`
  took a new generation before fetching, so when the fetch failed the run on
  Analyze kept polling but dropped every answer. It now keeps its own token
  (`savedOpenRef`) for "a newer saved open came along" and moves the
  generation only once the detail arrives (or a 404 says it is gone), right
  before it redraws the screen. On any other error nothing on screen
  changes, the live run keeps updating, and History shows the message.
- **Remove from this device** on the "Only in this browser" cards (a cross,
  not the bin); its dialog says "Runs saved to your account are not
  touched." Saved cards keep "Delete from your account". See run-history.md,
  "Leaving this device".
- **Sign-out.** (2026-11-21, owner decision.) The local copies of account
  runs stay in this browser at sign-out, hidden until that account signs in
  here again; the saved copies stay on the account. Deleting the account
  from this browser removes the local copies. The Account note says so
  (auth-sign-in.md, "Sign-out hides runs").
- **Left open:** a run that is both saved and kept in this browser shows
  only as the saved card, so its local copy has no Remove control of its own
  (the foot's "Remove this browser's copies" covers it).

## Re-review fixes (2026-11-20)

- "Remove this browser's copies" in the saved view's foot removes this
  browser's local copies of runs saved to the account, never the saved
  runs. See run-history.md, "Re-review fixes (2026-11-20)".
- Opening a saved run marks Analyze as showing an account's run, so a
  sign-out clears it (run-analysis-hook.md).

## Changelog

- 2026-11-14 · frontend agent · created: saved-history client (gateway, store, hold source, restore), History saved page with Load more / browser-only group / plan-ended and held notices / per-run and delete-all confirmations, opening a saved run and its 404 view, result and retention lines, Account History row / Upgrade History row / delete copy / deleted card date / held and restored states, landing and legal copy
- 2026-11-14 · frontend agent · Load more reserves the next page at click time (20 ghost posters appended to the last group while `loadingMore`), so the control moves with the press and nothing jumps on arrival: 0.0297 -> 0.0018 at 412 (tabbar baseline). Restore-window-closed card keeps the height it had while restoring (closed text over an inert copy of the held text and "Restoring" line, one grid cell): 0.0664 -> 0.0000 at 412 web; it can show blank space under Sign out. Remaining: a short last page collapses the unused ghosts (below the fold in the mock), and a page that starts a new date group inserts its label
- 2026-11-14 · frontend agent · checked complimentary Plus: no billing gate on saved History; verified with mocked responses (Stripe on and off) that the account's runs show as for a subscriber
- 2026-11-20 · Claude (frontend agent) · saved open keeps the live run alive on failure (own token; generation moves only when the detail is in); Remove from this device on browser-only cards; sign-out note
- 2026-11-20 · Claude (frontend agent) · "Remove this browser's copies" for local copies of saved runs; a saved run on Analyze is cleared on sign-out
- 2026-11-21 · Claude (frontend agent) · "Remove this browser's copies" covers copies of the saved runs listed (loaded pages); a copy of a run on an unloaded page cannot be told from a pre-Plus run locally, so Privacy now says "the saved runs listed there" (see run-history.md)
- 2026-11-21 · Claude (frontend agent) · sign-out keeps this browser's copies of account runs, hidden until that account signs in here again (run-history.md)
- 2026-12-27 · Claude (project thread) · saved cards show the summary line and a quieter bin; "No saved runs yet." is centered and reworded (run-history.md, "Smaller posters")
- 2026-12-27 · Claude (project thread) · filters, search and sort on the saved page, answered by the server while pages are not loaded (`useSavedSearch`) (owner)
- 2026-12-27 · Claude (project thread) · large card for the newest run, grid or list, end line (see run-history.md) (owner)
- 2026-12-27 · Claude (project thread) · Account no longer has a History row (owner); see auth-sign-in.md
- 2026-12-27 · Claude (project thread) · runs still going are listed with the saved runs and swapped for the saved copy when they finish (owner)
- 2026-12-27 · Claude (project thread) · free accounts use the saved page: counter beside the title with Upgrade, `limit`/`used`, plan-ended and "Only in this browser" wording, Privacy and Terms (drafts for the owner), Plus offer, MCP page and landing FAQ; `paidHint` is gone (owner)
- 2026-12-27 · Claude (project thread) · the counter and Upgrade sit at the right end of the title's row (owner)
