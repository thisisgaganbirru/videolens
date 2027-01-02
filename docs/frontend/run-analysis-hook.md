# Run analysis hook (useAnalysisRun)

The core client-side state machine: submit a run, poll it to completion, or open a past run from history. Everything else in the "Analyze" tab renders off this hook's state.

**Files**
- `frontend/application/useAnalysisRun.ts` - the hook.
- `frontend/infrastructure/runsGateway.ts` - `FetchRunsGateway`, what the hook actually calls.
- `frontend/components/HomeScreen.tsx` - the only consumer.

**State tracked**: `status` (`"idle" | RunStatus`), `stage`, `sourceKind` (`"file" | "url"`, used for `RunStatusView`'s copy and frame count), `sourceName`, `retrySource`, `reconnectIn`, `reconnecting`, `reconnectAttempt`, `result`, `completeness` (`"full" | "captions_only"` — what the finished analysis was actually able to look at; see `results-view.md`), `sourceMetadata` (yt-dlp's platform post metadata for URL runs — title, uploader, caption, engagement counts — `null` for file uploads; see `docs/backend/media-validation.md`), `error`.

**submit(source)**: resets state, sets status to queued, calls `runsGateway.createRun`, then starts polling the returned run id. On failure, reverts to idle with the error message (unwraps `ApiError` if that's what was thrown, otherwise a generic fallback message is shown).

`completeness` is set **only alongside `result`**, in the two places a run is
observed complete (the poll tick and `openRun`), never on a `processing` tick.
It describes a finished analysis, so it is meaningless before there is one and
would otherwise sit at `full` — the wire default — while the run was still
deciding. `run.completeness ?? "full"` on read: the field is optional because a
backend older than the caption fallback omits it, and the gateway casts rather
than validates. Reset to `"full"` by `submit`, `reset` and `openRun` alongside
`result`.

**Polling**: a `setInterval` every 3 seconds calling `getRun`. Stops itself (clears the interval) once the run reaches complete or failed, or if the poll request itself throws. Cleaned up on component unmount via a `useEffect` cleanup function.

**Reconnect (Phase 2, 2026-11-01).** A throwing poll no longer ends the screen.
It sets `error` (so `HomeScreen`'s `connectionLost` — error while queued or
processing — flips on) and schedules a reconnect on the backoff
`RECONNECT_DELAYS_S = [4, 8, 16, 30]` (30s repeating, never giving up: the run
may still be finishing server-side). The wait is held as a wall-clock deadline
and `reconnectIn` (whole seconds) is recomputed by a 1s ticker, so a throttled
background tab does not drift. Each attempt is one `getRun`: success clears
`error`, applies the run and resumes the 3s poll (or settles if it is now
complete/failed); failure bumps `reconnectAttempt` and schedules the next wait.
`reconnectNow()` ("Retry now") skips the countdown and is a no-op unless a
reconnect is actually pending, so a double press cannot put two requests on
the wire. `reconnecting` is true while an attempt is on the wire.
`reconnectDelayFor(attempt)` is exported so the view can announce each
attempt's wait once, without reading the ticking value. All timers are cleared
by `reset`, `submit`, `openRun` and unmount, and every callback checks the
generation counter. `scheduleReconnect` is reached through a ref (assigned in
an effect) because `startPolling` and `attemptReconnect` need it and it needs
them.

**Retry a failed run (Phase 2).** `submit` records `sourceName` (the file name,
or the URL minus scheme and `www.`) and `retrySource` (the original
`MediaSource`). `retry()` resubmits it as a brand-new run; `canRetry` is true
only when there is a source to resubmit — a run reopened from History has none,
so its failed view shows only "Analyze another". While the resubmission is
in flight the failed view stays up with its button reading "Starting…".

**Free runs (Phase 5b).** In `submit`, a 401 with `ApiError.code === "device_token_invalid"` calls `refreshFreeRuns()` (which stores the fresh token) and sends the same `createRun` once more. A 402 `free_runs_used` calls `markFreeRunsUsed(limit, used)`, sets no error (the limit banner says it), and returns the screen to idle if the submit came from the failed view's retry. An accepted run calls `noteRunAccepted()` to re-read the count. See `free-runs.md`.

**Retried starts (2026-12-27).** `FetchRunsGateway.createRun` sends an `idempotency_key` with every start (`docs/backend/run-intake.md`, "Retried starts"). It keeps the key until a run id arrives, so pressing Analyze again after a dropped connection gets the first run back instead of a second one. Once the id has arrived the key is gone, so "Try again" on a failed run, or analyzing the same link again, is a new run. The key belongs to the source (link, or file name, size and date) and to whether the person's own Gemini key is used. It lives in memory only: a page reload between the drop and the retry loses it. A run handed back may have ended already; `submit` shows it as processing until the first poll brings its result.

**History writes (Phase 5a).** `submit` calls `recordSubmitted` right after the 202 (even if the screen has since moved on — the run exists); `applyRun` calls `recordRunResponse(run)` for every response it applies. Both live in `application/historySync.ts` and never throw. See `run-history.md`.

**openRun(runId)** — Phase 5a: reads `historyStore.get(runId)` first. A `complete` record with a `result`, or a `failed` record, is applied straight from the store (status, result, completeness, source_metadata, sourceKind, error) with **no request** — this is what makes reopening work offline. Otherwise (still running, or no usable store) it continues as follows: used by the History panel to resume viewing a past run. Clears any active poll first, optimistically sets status to processing, fetches the run once - if it's still in progress, starts polling it like a normal submit; if it's already complete or failed, just shows the result or error directly without polling.

**reset()**: returns every field to its idle value **and clears the poll interval**. Clearing it was missing until 2026-08-21, which made `reset` a lie: the interval kept calling `setStatus(run.status)` every 3 seconds, so `analyze another file` during a live run bounced back to the pipeline on the next tick. It surfaced when `HomeScreen` started calling `reset` to clear the screen for an incoming shared link (`share-intake.md`).

**Superseded requests are dropped**: `submit`, `openRun` and `reset` each bump a `generationRef` counter, and the two async ones capture it and return early if it changed while they were awaiting. Without this, a request already on the wire resolves into a screen that has moved on — a link shared mid-submit was undone a moment later by the 202 for the run the user had just abandoned. A run created by an abandoned submit still exists server-side and stays reachable from History; only the screen ignores it.

Beyond those, this is a straightforward state machine that mirrors the backend's status/stage contract exactly.

**`sourceKind` for reopened runs (fixed Phase 3, 2026-11-01).** The backend
now stores `source_kind` (`"link" | "file"`) on every new run and returns it on
both `GET /api/runs` and `GET /api/runs/{id}`. It is the authority:
`openRun(runId, sourceKindHint?)` seeds `sourceKind` from the History
summary's `source_kind` (so the right frames show before the first response),
and `applyRun` sets it from the detail response's `source_kind` when present —
in either direction. Only when `source_kind` is null/absent (runs stored before
the field existed) does the old heuristic apply: `source_metadata` or a
`downloading` / `analyzing_captions` stage → `"url"`, never back. The residual
known issue is therefore limited to legacy link runs with no metadata reopened
after the download stage.

No frontend test runner is configured for this project; verification here has relied on `tsc --noEmit` plus `next build` plus manual review, not automated unit tests.

## Expired runs (refinement 1, #7)

`openRun` sets `expired` (and `againUrl`) when the History record's `error` is
`EXPIRED_MESSAGE` (`historySync.ts`), i.e. the server forgot the run before its
result reached this browser. `againUrl` is `record.source_url` (new optional
`HistoryRecord` field, written by `recordSubmitted` for link runs; IndexedDB
only, nothing new is sent to the server), else `source_metadata.source_url`.
`submit`, `reset` and `openRun` clear it. `HomeScreen` turns it into the
expired view and an "Analyze it again" that returns to the intake with the
link filled (see `run-status-pipeline.md`).

### A 404 on any path means expired (refinement 3, #1)

Before this, only `bootHistory`'s startup reconcile turned a 404 into
"expired". A server restart mid-run (in-memory store) left the live screen on
"Connection lost" forever (the poll and every reconnect treated the 404 as a
network blip) and a reopen from History showed the intake with a bare
"Run not found." while the row stayed "Processing".

Now `historySync.isRunGone(err)` (`ApiError` with `status === 404`) is checked
on all three paths in the hook, and each calls `expireRun(runId, generation,
knownUrl)`:

| Path | Condition | `knownUrl` |
|---|---|---|
| `startPolling` catch | any 404 | `liveUrlRef` (the link submitted in this session, else null) |
| `attemptReconnect` catch (also "Retry now") | any 404 | same |
| `openRun` server fallback | 404 **and** this browser has a History record for the id | `record.source_url ?? source_metadata.source_url` |

`expireRun` stops every timer, clears the reconnect state, sets `status:
"failed"`, `error: EXPIRED_MESSAGE` and `expired`, then awaits
`historySync.recordExpired(runId)` (upserts `failed` + `EXPIRED_MESSAGE`, the
same write the startup reconcile now uses, and resolves to the stored link).
If the caller had no link but History has one, `againUrl` is filled in when
the write lands. File runs get the expired view's "Choose the file again".
A 404 for an id this browser has never seen keeps the old idle + "Run not
found." behaviour. Network errors and 5xx keep the reconnect countdown.

## Refinement 6 (2026-11-02)

- **RUN-06 web, resume after reload.** New port `ActiveRunStore`
  (`domain/ports.ts`), adapter `SessionStorageActiveRunStore`
  (`infrastructure/activeRunStore.ts`, key `videolens-active-run`, per tab,
  every access in try/catch so blocked storage just means no resume),
  registered as `activeRunStore` in `container.ts`. `startPolling` writes the
  run id; `applyRun` clears it on `complete`/`failed`, as do `expireRun`,
  `submit` and `reset`. `resume()` reads it and calls
  `openRun(id, null, { resumed: true })`; `HomeScreen` calls it once on mount.
  It does nothing unless the URL has no `view` (or `view=analyze`) and
  `sharedUrlSource.pending()` is empty — a share or another tab in the URL
  wins. A resumed open treats the run as known (so a 404 is the expired view
  even without a History record), restores the link on the source chip and
  for Try again / Analyze it again, clears the marker if History already has
  the run settled, and on a non-404 failure goes to the connection-lost
  screen and reconnects instead of dropping to the intake. The hook's unmount
  cleanup now also bumps the generation, so a response landing after unmount
  cannot write History or the marker.
- **RUN-08, server trouble vs no connection.** New `lostCause: "network" |
  "server"` (exported type `LostCause`), set from `classifyGatewayError` on
  every poll/reconnect failure and reset by `clearReconnect`. A 5xx (or an
  unreadable body) is `server`; a thrown fetch is `network`; a 404 stays the
  expired path. Backoff, countdown and Retry now are unchanged; only
  `RunStatusView`'s words differ.

## Review fixes (2026-11-20)

- **Cancel aborts the upload.** `submit` gives `createRun(source, signal)`
  an `AbortController` (`uploadRef`); `reset` and unmount abort it.
  `ApiClient.sendAs` rethrows the `AbortError` itself instead of calling it
  a network failure; the generation check drops it.
- **Owner from the request.** `createRun` returns `AsOwner<RunCreateResponse>`
  and `recordSubmitted(runId, status, source, owner)` files the run under
  the identity that create request went out as.
- **Polling stops on 401/403/410.** `accessEnded(err)` in the poll, a
  reconnect and `openRun`: the run is refused for who is asking, which
  retrying cannot change. Timers stop, no reconnect, nothing is written to
  History, no "Try again" (retrySource cleared), and the failed view says
  either "This server no longer accepts your sign-in, so this run can’t be
  followed here. Sign in again from Account, then open it from History."
  (401/403) or "Your account is scheduled for deletion, so this run can’t
  be shown. Restore your account from Account to see it." (410; the
  deletion-hold listener in `ApiClient` also fires as before).
- **Saved open.** See saved-history.md, "Review fixes (2026-11-20)".
- **Run failure advice.** `recoveryAdvice` (RunStatusView) matches two new
  backend sentences: "took too long to download" (link) says to try the
  same link again or upload the file; "was interrupted before it finished"
  (BYOK) says to try the same link or file again. Neither says "try a
  different link".

## Re-review fixes (2026-11-20)

- **Sign-out clears the screen.** A subscription to the session (not an
  effect body, so no `set-state-in-effect`) calls `reset()` when the person
  signs out by any path or another person signs in, but only if the run on
  screen may be an account's (`accountScreenRef`: true from submit until
  the create answers with an anonymous owner, from History's record on
  open, true for a saved run) and only after an account was seen during
  this mount. A stored session that could not be recovered is not a
  sign-out.
- **One 401 retry.** A poll or reopen refused with 401 waits about a second
  and tries once more through the reconnect path (`retryUnauthorized`), so
  a just-refreshed token is used; a second 401 ends the run as before. The
  allowance resets on every successful poll and every new run.
- **Create errors.** Only a failure of fetch itself (`FetchFailedError`)
  becomes the file upload's cut-off message; `SignInUnconfirmedError`
  becomes its own message (error-messaging.md).

## Sign-out hides History rows (2026-11-21)

- **Screen rule unchanged.** Signing out still clears an account's run from
  Analyze (`accountScreenRef`); an anonymous run stays. Only History changed:
  the row is hidden, not removed (run-history.md).
- **Hidden rows are never opened.** `openRun` reads History's record and, if
  it is hidden from the account signed in now (`isVisibleNow`), resets to
  the intake without fetching or writing.
- **`holdsSignIn`.** Returned by the hook; HomeScreen passes it to the
  Account panel as `runInProgress`. True while `submitting`, or while the
  status is queued/processing with no `error` and the server has answered
  for the run on screen (`live`: set on an accepted submit and in
  `applyRun`; cleared by submit start, `openRun`, `reset` and a saved
  open). So the connection-lost screen, a reconnect and a reopen still
  reading History or waiting for its first answer never hold sign-in or
  sign-out.

## Sign-out held after the run finished (2026-11-22)

- **Symptom.** Owner, signed in, on Account: Sign out stayed held with the
  RUN_GUARD note after a link run had finished server-side; the backend saw
  no `GET /api/runs/{id}` after the run settled.
- **What the code rules out.** Polling is not tied to the view: tabs are a
  `pushState` query param and HomeScreen is never unmounted by a tab switch,
  and the 3 s interval has no view or visibility check. A view change cannot
  stop it.
- **The defect.** `live` was set once (accepted submit, `applyRun`) and never
  expired, so `holdsSignIn` trusted the last queued/processing reading for as
  long as nothing replaced it. Anything that left the screen without new
  answers and without an error held sign-out forever. Paths that do that:
  a tick that never reaches `fetch` (it awaits `ApiClient.bearer`, which
  awaits supabase-js `getSession()` with no bound,
  `infrastructure/authSession.ts`), the 401 quiet retry stuck the same way
  (`reconnecting` true, no error), or a browser-frozen background tab.
  Which one the owner hit was not confirmed (no access to that tab).
- **Fix.** `markAnswered()` sets `live` and (re)arms a `HOLD_FRESH_MS`
  (15 s, five polls) timer that clears it. Called from `applyRun` and the
  accepted submit. `stopTimers` leaves that timer alone on purpose, so the
  hold lapses whatever stopped the poll; unmount clears it. Healthy runs:
  every 3 s answer re-arms it, so the hold is unchanged. A long-hidden tab
  whose timers Chrome throttles to once a minute may release and re-take
  the hold between answers; nobody can press anything in a hidden tab.

## Starts that were never answered (2027-01-02)

`submit` notes each start in `unansweredStartStore` (localStorage, an id and a
time, never the link or file name) before the request goes out. It is cleared
when the run is filed, or when the server refuses with a 4xx. It stays when the
app closes, the connection drops, the upload is cancelled or the server answers
5xx, because none of those says whether a run exists. The next app load looks
for the run: `run-history.md`, the `findUnansweredStarts` row. Before this, such a run
counted and finished without ever reaching History.

## Changelog

- 2026-08-21 · main session · made reset() clear the poll interval, and added the generation counter that drops a superseded submit/openRun response
- 2026-08-21 · main session · dropped the errorKind state, which existed only to feed a data-error-kind attribute that nothing styled or read
- 2026-08-29 · frontend agent · added `completeness` to the hook's state, set only alongside `result` and defaulted to `full` when the field is absent
- 2026-08-29 · frontend agent · reconciled the capability strip and caption-only note against the dev-side results-view restructure
- 2026-11-01 · frontend agent · Phase 2: reconnect-with-countdown after a failed poll (4/8/16/30s backoff, wall-clock deadline, `reconnectNow`), `retry()`/`canRetry` resubmitting the original source, `sourceName` for the progress chip
- 2026-11-01 · frontend agent · `applyRun` infers `sourceKind: "url"` from `source_metadata` or a link-only stage, so a reopened link run no longer gets the upload-only File received frame; known issue narrowed
- 2026-11-01 · frontend agent (Phase 3) · `source_kind` from the summary/detail is now authoritative for `sourceKind` (`openRun` takes a hint; `applyRun` honours the detail); heuristic kept as the legacy fallback
- 2026-11-01 · frontend agent (Phase 5a) · `submit`/`applyRun` file runs into the browser History (`historySync.ts`); `openRun` reopens complete/failed runs from IndexedDB with no network, falling back to the server only when the record lacks a result
- 2026-11-01 · frontend agent (Phase 5b) · `submit` retries once on 401 `device_token_invalid`, marks the limit on 402 `free_runs_used` (no error line; back to idle from a failed-view retry), and refreshes the free-run count after a 202
- 2026-11-01 · frontend agent (refinement 1) · `expired` / `againUrl` for runs the server forgot; `source_url` stored on submit (IndexedDB only)
- 2026-11-02 · frontend agent (refinement 3) · a 404 on the live poll, a reconnect or openRun's server fallback now expires the run (History row failed + EXPIRED_MESSAGE, expired view) instead of "Connection lost" / "Run not found."; `liveUrlRef` for the link
- 2026-11-02 · frontend agent (refinement 6) · RUN-06 web resume via sessionStorage ActiveRunStore; RUN-08 lostCause (network vs server) exposed for the lost screen
- 2026-11-14 · frontend agent · button label "Analyze another" (UX fix spec batch a)
- 2026-11-20 · Claude (frontend agent) · upload aborted on reset/unmount (`createRun(source, signal)`); owner returned with the create response; poll stops on 401/403/410 with its own message; saved open keeps the live run; recovery advice for slow-download and interrupted runs
- 2026-11-20 · Claude (frontend agent) · Analyze reset on sign-out via session subscription (account-owned runs only); one 401 retry; create errors split by cause
- 2026-11-21 · Claude (frontend agent) · `openRun`: a sign-out (or another person signing in) during the History read is deferred until the record's owner is known (`ownerPendingRef`/`deferredLeaveRef`), so a resumed anonymous run is not cleared on the provisional guess
- 2026-11-21 · Claude (frontend agent) · `holdsSignIn` (submit in flight, or a server-confirmed run with no error) replaces HomeScreen's `runInProgress` expression; `openRun` refuses a History row hidden from the viewer
- 2026-11-22 · frontend agent · `live` lapses 15 s (`HOLD_FRESH_MS`) after the last server answer (`markAnswered`), so `holdsSignIn` never rests on a stale queued/processing reading
- 2026-12-27 · claude (project thread) · starts carry an `idempotency_key`, so a retry after a dropped connection finds the first run
- 2027-01-02 · Claude (project thread) · starts are noted until answered, so a closed app no longer loses the run
