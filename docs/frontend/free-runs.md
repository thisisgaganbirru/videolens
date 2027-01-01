# Free runs (frontend)

Anonymous devices get a few free runs per UTC day. Without a saved Gemini key,
the intake shows how many are left, and once they are spent it blocks
submitting until a key is saved. With a key saved there is no banner and no
limit. The server half (signing, counters, the IP backstop, how easy it is to
bypass) is `docs/backend/free-runs.md`.

**Files**
- `frontend/domain/entities.ts`: `FreeRunsStatus`.
- `frontend/domain/errors.ts`: `ApiError` now carries `code`, `limit` and `used` from the error body, so callers branch on `code` and never on message text.
- `frontend/domain/ports.ts`: `FreeRunsGateway`, `DeviceTokenStore`, and `ApiKeyStore.subscribe`.
- `frontend/infrastructure/freeRunsGateway.ts`: `FetchFreeRunsGateway` (`GET /api/free-runs`). Normalises the body, and writes back any token that differs from the stored one.
- `frontend/infrastructure/deviceTokenStore.ts`: `LocalStorageDeviceTokenStore`, key `videolens-device-token`. Every access is wrapped in try/catch.
- `frontend/infrastructure/clientId.ts`: `getClientId()`, moved out of `runsGateway.ts` now that two adapters send `X-Client-ID`.
- `frontend/infrastructure/runsGateway.ts`: `createRun` sends `X-Device-Token`, and passes the body's `code`/`limit`/`used` into the `ApiError`.
- `frontend/infrastructure/apiKeyStore.ts`: `subscribe()` covers same-tab writes and other tabs' `storage` events.
- `frontend/application/useFreeRuns.ts`: a module-level store plus `useFreeRuns()`, `refreshFreeRuns()`, `markFreeRunsUsed()` and `noteRunAccepted()`.
- `frontend/application/useAnalysisRun.ts`: the 401 retry and the 402 handling in `submit`.
- `frontend/components/FreeRunsBanner.tsx`: the banner.
- `frontend/components/HomeScreen.tsx`: the always-present `.free-runs-slot` (`role="status"`) above the eyebrow, and `blocked` passed to `UploadForm`.
- `frontend/components/UploadForm.tsx`: the `blocked` prop.
- `frontend/app/globals.css`: `.free-runs*`, plus a short-desktop tightening.
- `frontend/components/panels/ApiKeyPanel.tsx`: the lede.
- `frontend/app/privacy/page.tsx`: one sentence about the device token.

## Contract used

- `GET /api/free-runs` (sends `X-Device-Token` when stored, plus `X-Client-ID`) returns `{device_token, limit, used, remaining, resets_at, enabled}`.
- `POST /api/runs` sends `X-Device-Token` alongside `X-Gemini-Api-Key`, and both go on run creation only.
  - 401 `code: "device_token_invalid"`: `refreshFreeRuns()` (which stores the new token), then the same `createRun` again, **once**. A second refusal is shown like any other error.
  - 402 `code: "free_runs_used"`: `markFreeRunsUsed(limit, used)` puts up the limit state straight away, even if the cached count still said runs were left, then confirms with a fresh read. No intake error line, because the banner says it. If the 402 came from "Try again" on the failed view, the screen returns to idle so the banner is visible. With a key saved, the banner is hidden, so the server's sentence is shown instead (unreachable in practice).

## When the status is read

- On mount of the shell (`HomeScreen`, which a tab switch never unmounts), if no key is saved.
- When the saved key is removed (`ApiKeyStore.subscribe`).
- After every accepted run made without a key (`noteRunAccepted`).
- On a 402, and on a 401 (to replace the token).
- When the allowance is spent, once just after `resets_at` (capped at 24h), so a tab left open overnight unblocks itself.

Concurrent reads share one request.

## Staying quiet

The banner shows only when there is no key, the read succeeded, and `enabled`
is true. A failed or offline read clears it rather than leaving a stale count
up. The one exception: after a 402, a failed confirm read keeps the limit state
up (`refusedSinceLastRead`), because the refusal is hard evidence. A saved key
hides the banner in the same render, through `useSyncExternalStore` over
`apiKeyStore`. The server snapshot is "no key", so prerendered HTML and
hydration agree.

## UI (IntakeFreeApp.png, IntakeLimitApp.png, IntakeWeb.png)

- One plain sentence, the first of two lines beside "New analysis" (owner, 2026-12-27; see "Analyze head" below). It was a white strip above the title, then a pill at the title's right. Since 2026-11-14 (UX fix spec) it has **no button**: the "Add key" pill is gone from every branch, and the way out of a spent allowance is offered in the intake card (see "Strip and out-of-runs offer (UX fix spec)" below).
- Copy: see the table in that section. The words are "runs", "today" and the local reset time; never "free runs", "tomorrow" or "midnight". When spent the bold sentence is `--color-danger` (6.0:1 light, 6.9:1 dark on paper); the words say the state too. Nothing else turns red.
- Blocked: Analyze link uses the existing `.btn-primary:disabled` grey. **Browse files is disabled too, and drop is refused** (`dropEffect = "none"`, no highlight). The board draws Browse looking normal, but a control that cannot succeed should not look pressable. The link field and the terms box stay usable, so a typed link survives saving a key and coming back.
- Accessibility: the `.free-runs-slot` wrapper is always rendered with `role="status"` (implicitly polite), so the count and the switch to "used" are announced without moving focus. It is `display: none` while empty. Since 2026-12-27 it holds the sentence only: "Sign in for 10 a day" is on the links line outside it, so no link is announced.
- Large text (refinement 15): the size container that stacked the "Add key" pill under the sentence went with the pill (2026-11-14). The slot's font-size stays pinned to 1rem; the strip is all rem and wraps like any paragraph.
- Short desktop windows (`min-width: 60rem` and `max-height: 50rem`): the intake's padding and the card's margin tighten. The sentence has no box of its own since 2026-12-27, so nothing of it changes there.

## Known issues

- At 1536×674 the intake already scrolls without the banner (587 vs 540 px content band; `upload-form.md`'s 2026-11-01 "no overflow at 1536×674" no longer holds). The banner adds about 46px there. Not addressed here.
- No frontend test runner. Verified with Playwright against mocked `/api/*` (see the mem entry).

## Unreachable server on launch (refinement 4, LCH-06)

A failed read still hides the pill, but it is no longer the only thing that
knew. `refreshFreeRuns` reports each result to
`application/serverReachability.ts` (`noteReadResult`), which flags
"unreachable" on a `NetworkError` only. `HomeScreen` shows a calm
`ReachabilityNotice` in the capability slot ("Can't reach the server right
now. You can still open past runs in History.", or "You're offline right now.
..." when `navigator.onLine` is false). `useFreeRuns` registers with
`onReconnectChance`: while the notice is up, `online`, window `focus` and
`visibilitychange` to visible re-read the allowance if it is still unknown, so
the pill appears on its own. Nothing is blocked. See
`capability-reporting.md` for the other half.

**Refinement 10: a 5xx counts as unreachable.** With the backend down,
Railway's edge answers every path with a 502/503, so the read did get "an
answer", the flag was cleared, and the intake showed nothing at all (no pill, no
notice). `noteReadResult` now flags unreachable for a `NetworkError` **or** an
`ApiError` whose `status` is 500 or above. A 4xx is the server itself refusing
and keeps clearing the flag. `capabilitiesGateway.ts` now passes `res.status`
into its `ApiError` too, so the two launch reads agree (otherwise a later
capabilities 503 without a status would clear what the free-runs 503 set).
Verified in `scratchpad\refine10\verify.py` with route interception: 500/502/503
on every `/api` path show "Can't reach the server"; 400 shows no notice; a
healthy reply on the next window `focus` clears it and the pill appears.

## Refinement 9 (2026-11-02) — staying current, and proving a refund

**Re-reads.** `revalidateFreeRuns()` (a no-op on the user's own key) runs:
- on `visibilitychange` to visible, on Capacitor `resume` (via the new
  `NativeShell.onResume`, throttled to 1.5s), and (2026-11-26) on the window
  `online` event, from `useFreeRuns` (see "Coming back online" below);
- whenever a run completes or fails (`useAnalysisRun.settleFreeRuns`);
- whenever the intake comes back (`status === "idle"` in HomeScreen), so
  "Analyze another" after a refunded run shows the refunded count.
`refreshFreeRuns` already dedupes in-flight reads.

**Refund line, only with proof.** On submit, `useAnalysisRun` keeps the
allowance it saw (`currentFreeRuns()`, null on an own key). When a run fails it
reads again. If `remaining` is back to the pre-submit value with the same
`resetsAt` (`provesRefund`), the failed view says "This didn't use one of your
free runs." Otherwise it says nothing. The backend stores `failed`
(`set_error`) before `_settle_free_run` refunds, so a poll can see the failure
before the refund lands. The client therefore re-reads once more after 2.5s
(`REFUND_RECHECK_MS`). Settling before `set_error` in `process_run` would remove
the race at its source. That is a backend decision, left to the owner.

Verified (mocked `/api/*`): refund visible immediately → line shown; refund
landing after the first failed poll → line shown after the recheck; no refund →
no line; BYOK → no line and zero `/api/free-runs` reads.

**Refinement 11: a partial outage shows the notice (D-R10-1).** Web QA round
8 found that with only one of the two launch reads failing (free-runs 503,
capabilities 200, or the other way round) no notice showed: the module held
one shared boolean, and whichever read answered last set it, so the healthy
read's success cleared the other's failure. `serverReachability.ts` now keeps
a per-read set of failing sources (`ReadSource = "free-runs" |
"capabilities"`); `noteReadResult(source, error?)` adds or removes only that
read, and the notice is up while **any** read's latest result is a
`NetworkError` or 5xx. It clears only when every read has since come back
healthy: a later launch, resume or refocus round re-reads the failing ones
(`useCapabilities` re-reads until it has a report; `useFreeRuns`' reconnect
listener now also re-reads when `isReadFailing("free-runs")`, since after a
402 the status is kept and "status is null" alone would miss it). A 4xx
counts as healthy for that read, as before. When a key is saved the free-runs
read stops, so `forgetReadResult("free-runs")` drops its entry (otherwise a
failure from before the key could hold the notice up with nothing to retry
it). Copy unchanged. Verified in `scratchpad\refine11\verify.py` by holding
both launch responses and releasing them in each order, three trials each:
free-runs 503 alone, capabilities 503 alone and both 503 all show the notice
(18/18); a refocus with one read still failing keeps it; a fully healthy
refocus clears it and the pill appears; 400 on either or both shows nothing.

## Account allowance (2026-11-13)

**Superseded:** the free account counts 10 a **day** since 2026-11-14
("Daily account allowance" below); the code has no monthly free allowance.
`period: "month"` is still read if an older server sends it.

Owner decision: a signed-in account gets **10 free shared-key runs per UTC
calendar month**, tied to the account across devices, used *instead of* the
device's 3 per day while signed in. A saved Gemini key is still exempt.
Backend contract: `GET /api/free-runs` gains `"scope": "device" | "account"`
(account: `limit` 10, `resets_at` the first of next month 00:00Z); the 402
`free_runs_used` body gains `scope` too.

- **Bearer.** Nothing new in the gateway: `FetchFreeRunsGateway` already goes
  through the shared `ApiClient`, which adds `Authorization: Bearer` when
  someone is signed in and the server's `auth` capability is `ok` (the same
  path `/api/me` and run creation use). Verified in Chrome that the read
  carries it when signed in.
- **Scope.** `FreeRunsStatus.scope` (`domain/entities.ts`, `FreeRunsScope`).
  The gateway reads only a literal `"account"` as account; missing (an older
  server) or anything else is `device`. `ApiError.scope` carries the 402's,
  and `markFreeRunsUsed(limit, used, scope)` uses it (falling back to the last
  read's scope, then device).
- **Re-read on sign-in / sign-out.** `useFreeRuns(identity)` takes
  `authUser.ready ? (user?.id ?? "") : null` from `HomeScreen`. A change after
  the first known value calls `noteIdentityChanged()`: bumps an
  `identityEpoch`, clears the cached count and any 402 limit state, publishes
  `null` (the strip goes quiet rather than showing the other identity's
  number), and re-reads unless a key is saved. A read that was in flight under
  the old identity is not published; `refreshFreeRuns` notices the epoch moved
  and reads again. The first known value does not re-read: the launch read
  already waits for a stored session (`ApiClient`).
- **Refund proof** (`provesRefund`) now also requires the same `scope` before
  and after, so a sign-in between the two reads cannot pose as a refund.
- **Spent timer.** Unchanged code; for an account the reset is weeks out, so
  the 24h cap simply re-reads once a day.

**Copy** (only the scope changes the words; layout unchanged):

| Where | device (unchanged unless noted) | account |
|---|---|---|
| Analyze strip, runs left | "**3 free runs left today.** Add your own key for more." Signed out where sign-in is offered (`showAccount`, 2026-11-14): "**3 free runs left today.** [Sign in] for 10 a day, or add your own key." | "**7 free runs left this month.** Add your own key for more." |
| Analyze strip, spent | "**You have used your free runs.** Add your own key to keep going." | "**You have used this month's free runs.** Add your own Gemini key to keep going." (the server's 402 `detail`, word for word) |
| Analyze strip, spent, signed out where sign-in is offered (`showAccount`) | "**You have used your free runs.** Add your own key, or [sign in] for 10 free runs a day." (new; inline `.text-link` to `/app?view=account`, ink + 600 like the blocked note's link) | n/a |
| Blocked note in the intake card | "No free runs left today, so analyzing is paused." | "No free runs left this month, so analyzing is paused." (`UploadForm` `blockedScope`) |
| Account panel, Plan and usage card (2026-11-14; was the identity line) | "Runs left today" → "N of L on this device" | "Runs left today" → "N of L" (`limit` from the server; "this month" only if `period` says so), and "Resets at" → `resets_at` as a local clock time. See `auth-sign-in.md`, "Account refinement (2026-11-14)" |

The sign-in nudge is only on the spent device strip: that is where signing in
actually unblocks someone, and it adds no chrome. The "10" there is a
constant (`ACCOUNT_FREE_RUNS_PER_MONTH` in `FreeRunsBanner.tsx`) because a
signed-out caller has no account read to take it from; change it with the
backend's limit. No reset date is shown in the Account panel (kept short).
With a key saved, a 402 still shows the server's sentence verbatim as the
intake error (unchanged path).

Not verified in a browser: the signed-out spent strip with the sign-in link
(it needs signing the owner out, which was off limits); typecheck and build
cover it.

## Daily account allowance (2026-11-14)

Owner decision: a signed-in **free** account gets **10 runs per UTC day**,
not 10 a month (3 a day anonymous against 10 a month signed in made signing
in look like a downgrade). Anonymous devices stay at 3 a day; the paid plan
was unchanged that morning (100 a month), and became daily the same day (see
"Paid daily allowance": 60 a day since 2026-12-26).

- **Contract.** `GET /api/free-runs` gains `period: "day" | "month"` on
  every response: device `day`, free account `day` (`limit: 10`,
  `resets_at` next UTC midnight), paid `month` at the time (paid is `day`
  too since later that day). `FreeRunsStatus.period` and
  `FreeRunsBanner.period` (`domain/entities.ts` `FreeRunsPeriod`). A server
  that does not send it was read by plan then (paid `month`); today
  `freeRunsGateway.normalise` reads a missing `period` as `day` for every
  plan and only a literal `"month"` as a month. A 402 `free_runs_used` is only ever the
  free plan, so `markFreeRunsUsed` publishes `day`.
- **Copy follows `period`, not `scope`.** The strip, the blocked note
  (`UploadForm` prop renamed `blockedScope` -> `blockedPeriod`), the Account
  identity line and the landing allowance line say "today" / "a day" for
  `day` and "this month" / "a month" for `month`.
- **Constant.** `ACCOUNT_FREE_RUNS_PER_MONTH` -> `ACCOUNT_FREE_RUNS_PER_DAY`
  (10) in `application/accountAllowance.ts`; importers: `FreeRunsBanner`,
  `LandingAllowance`, `LandingScreen`, `AccountPanel`.

| Where | free account (supersedes the "account" column above) |
|---|---|
| Analyze strip, runs left | "**7 free runs left today.** Add your own key for more." |
| Analyze strip, spent | "**You have used today's 10 free runs.** They reset tomorrow. Add your own Gemini key to keep going[, or upgrade]." (`limit` from the server; "today's free runs" if a 402 carried no limit) |
| Signed-out hints | "[Sign in] for 10 a day, or add your own key." / "...or [sign in] for 10 free runs a day." |
| Blocked note | "No free runs left today, so analyzing is paused." |
| Account identity line | "Free runs left today: N of 10" |
| Paid strip / identity | superseded the same day: see "Paid daily allowance" below |

The spent account sentence is the frontend's own, not the 402 `detail`: the
strip only renders from a status read or a 402, and "They reset tomorrow" is
a fixed fact of the daily period. The "account reset is weeks out" note on
the spent timer no longer applies to free accounts; their reset is hours
out, the same path as the device.

## Paid daily allowance (2026-11-14, owner)

The paid plan's included runs are **60 per UTC day** (30 until 2026-12-26, 100 a month before 2026-11-14).
Tiers: anonymous 3 a day, free account 10 a day, paid 60 a day with videos
up to 10 minutes and no Gemini key needed; extra runs past the 60 are billed
per run with a hard cap of 200 extra runs a calendar month.

- **Contract.** `GET /api/free-runs` and `GET /api/billing` `runs.period`
  answer `day` (limit 60) for paid. Both adapters now read a missing
  `period` as `day` for every plan (`freeRunsGateway.normalise`,
  `billingGateway.normalise`); only a literal `"month"` reads as a month.
  `BillingDetails.runs.period` is new.
- **Constants.** `PAID_RUNS_PER_DAY` (60) and `PAID_EXTRA_RUNS_PER_MONTH`
  (200) next to `ACCOUNT_FREE_RUNS_PER_DAY` in
  `application/accountAllowance.ts`. Quoted only where no paid read exists
  (the free plan's pitch, the "upgrade" hint, the extra-run cap, which no
  status body carries). `PAID_RUNS_PER_MONTH` in `AccountPanel` is gone.

| Where | Paid copy |
|---|---|
| Analyze strip, runs left | "**N of 60 runs left today.**" (no pill) |
| Analyze strip, past the 60 (`overage`) | "**You have used today's 60 runs.** Extra runs are billed at $X each, up to 200 a month." (no price known: "Extra runs are billed per run, up to 200 a month.") |
| Free account spent, billing on | "...Add your own Gemini key to keep going, or [upgrade] for 60 a day." |
| Account identity line | "Runs left today: N of 60" |
| 402 `extra_runs_cap` | "You’ve reached this month’s limit of N extra runs. Your included runs come back tomorrow." (was "Runs reset next month.", wrong once the included runs are daily) |

## Strip and out-of-runs offer (UX fix spec, 2026-11-14)

The tables in the dated sections above are history; this is the current copy.
`FreeRunsBanner` reads `banner.resetsAt` and formats it with the Account
formatters (`formatClockTime` for a day, `formatDay` for a month). When the
time is unknown the reset sentence is left out. The first sentence is
`<strong>`; "run" when the limit is 1.

| State | Text |
|---|---|
| Free, runs left, signed out, sign-in offered | **3 of 3 runs left today.** Resets at 7:00 PM. (and, on the head's links line, [Sign in for 10 a day] · See a sample result; until 2026-12-27 "[Sign in] for 10 a day." ended this sentence) |
| Free, runs left, otherwise | **7 of 10 runs left today.** Resets at 7:00 PM. |
| Free, spent | **You've used today's 3 runs.** They reset at 7:00 PM. ("today's runs" when the limit is unknown; "this month's" / "They reset on Dec 1, 2026." only if an older server sends `period: "month"`; every allowance is daily today) |
| Paid, runs left | **12 of 60 runs left today.** Resets at 7:00 PM. |
| Paid, past the 60 (`overage`) | **You've used today's 60 runs.** Extra runs are billed at $X each, up to 200 a month. |
| Paid, spent, no overage | **You've used today's 60 runs.** They reset at 7:00 PM. |

The spent sentence flows like the others at every width (2026-12-27; it used
to break after the headline below 32rem): one line at 360 and up, two at 320.

**Out-of-runs block** (`UploadForm` `blockedOffer`, computed in
`HomeScreen`): `#intake-blocked` is a `div` with "Analyzing is paused until
your runs reset." and one way out. Since 2026-12-27 it sits under the link
box, before the "or" divider (it was above the field; see `upload-form.md`):

| `blockedOffer` | When | Actions |
|---|---|---|
| `sign-in` | sign-in offered, nobody signed in | green pill "Sign in for 10 runs a day" (`/app?view=account`), then text link "Use your own Gemini key" |
| `upgrade` | billing read says the free plan | green pill "Upgrade for 60 runs a day" (`/app?view=account`), then the same text link |
| `key` | otherwise | outline pill "Use your own Gemini key", the only action |

Both links switch tabs in place on a plain left click and keep a real href.
Every link and button in the block is 44px tall (measured); below 32rem the
button is full width.

**Waiting for the sign-in answer.** The strip and the block both depend on
whether sign-in is offered, known only once the capabilities read has
settled and the session is ready. Until then (`stripKnown` in `HomeScreen`)
the slot keeps its stand-in and `blocked` stays false, so the strip never
lands short and then grows a "Sign in" sentence (measured 0.037 at 412 before
this). The stand-in now carries a valid `resetsAt`, so it is as long as the
real strip.

Measured (Playwright, mocked `/api/`, CLS from `layout-shift` entries):
runs left, signed out: 0 at 320 and 412 (web and app shell), 0.0016 at 1280
(the nav's account pill, not the strip). Spent: one shift inside the card
(0.08 to 0.11 on phones, 0.019 at 1280); nothing above the card moves.

## Analyze head (2026-12-27, owner)

Owner: keep "New analysis" as it is on the left; on the right, level with
it, two right-aligned lines ending on the card's right edge: the runs
sentence, then "Sign in for 10 a day" next to "See a sample result".
Nothing sits on its own line under the title, so the card moves up by that
row (56px at 1440x900).

- **Markup** (`HomeScreen`): `.intake-head` = `h1.intake-title` +
  `.intake-head-aside` (the `role="status"` slot with `FreeRunsBanner`, then
  `.intake-head-links`). The links line is `FreeRunsSignInLink` (exported
  from `FreeRunsBanner.tsx`) and a muted middle dot when sign-in is offered,
  then the sample button, always last so it never moves when the sign-in
  link comes or goes. `offerSignIn` = count known, device scope, free plan,
  runs left, sign-in offered, nobody signed in. Spent, the way out is in the
  card, so the link is not shown.
- **Stand-ins.** While the count is pending the slot keeps its three
  sentence stand-ins and the links line an invisible `.intake-signin-ghost`
  ("Sign in for 10 a day ·"), dropped pre-paint by `data-session`,
  `data-byok` or `data-runs-spent`.
- **Desktop (60rem up):** grid `max-content | 1fr`, `align-items: last
  baseline` (the links line sits on the title's baseline), the aside
  right-aligned, max 28rem, `text-wrap: balance`. With a mouse outside the
  installed app the links are 24px tall and the block (~43px) fits inside
  the title's height; touch and the installed app keep 44px targets, so
  there the row is 13px taller (1024x768: card top 273 against 260), the
  same with the stand-in and with the count, so nothing jumps.
- **Narrow:** the two lines stack under the title, left-aligned, 14px, 44px
  link targets, each link `nowrap`.
- **Measured** (headless Chromium, `/api/free-runs` stubbed; card top /
  head height):

  | State | 1440x900 | 1024x768 | 390x844 | 320x640 |
  |---|---|---|---|---|
  | Signed out, 3 or 1 left | 353 / 53 | 260 / 50 | 227 / 110 | 227 / 110 |
  | Signed in free, Plus | 353 / 53 | 260 / 50 | 227 / 110 | 227 / 110 |
  | Plus past 60 (2 lines) | 370 / 70 | 279 / 69 | 246 / 129 | 246 / 129 |
  | Spent (red) | 353 / 53 | 260 / 50 | 227 / 110 | 246 / 129 |
  | Installed app, signed out (390/360/320) | | | 227 / 110 | 227 / 110 |
  | Monthly (older server) | 353 / 53 | 260 / 50 | 227 / 110 | 246 / 129 |
  | Own key (no sentence) | 353 / 53 | 259 / 49 | 209 / 92 | 209 / 92 |
  | Count pending (stand-in) | 353 / 53 | 260 / 50 | 227 / 110 | 227 / 110 |
  | Server down | the "Can't reach the server" notice above; head 53, sample link on the right | | head 92 | head 91 |

  Before: card top 409 at 1440x900; phone head 138px at 390 and 189px at
  360/320. No sideways scroll; no link wraps. Still moves once: the Plus
  past-60 sentence (two lines against a one-line stand-in, 17-19px; measured
  with the no-price fallback, the priced sentence is longer; it cannot fit in
  the title's height, owner's call), and at
  320 a spent or monthly sentence without its stamp (19px); on phones a
  failed read drops the sign-in stand-in and the sample link moves left.

## Reserved strip height (2026-11-14, Android QA run 22)

The strip used to be inserted when the read landed, with no space reserved,
pushing the eyebrow, title, lede and intake card down ~93 css px at 412 and
~115 at 320 (CLS 0.079-0.118). Now, like `LandingAllowance`:

- `useFreeRuns` returns `pending`: no key saved and no read has answered for
  the current identity yet (`Snapshot.settled`, set by a successful read, a
  failed read or a 402; cleared on launch and by `noteIdentityChanged`).
- While `pending`, `HomeScreen` renders an invisible, `inert`, `aria-hidden`
  stand-in `FreeRunsBanner` (`FREE_RUNS_GHOST`: device, 3 of 3 left, sign-in
  offered: the first-visit sentence and the longest "runs left" one) inside
  the slot (`data-pending`). `.free-runs-ghost { visibility: hidden }`, so no
  skeleton text is ever seen and the slot is sized by the real strip markup
  at every width and font scale. The live region does not announce it.
- A saved key never shows the strip, but the prerender cannot know that, so
  a new pre-paint script (`BYOK_INIT_SCRIPT` in
  `infrastructure/apiKeyStore.ts`, last in `PRE_PAINT_SCRIPT`) stamps
  `<html data-byok>` when the key exists (presence only), and
  `:root[data-byok] .free-runs-slot[data-pending] { display: none }`.
  `useFreeRuns` keeps the stamp in step after hydration (never on the first
  render, which always reads "no key"). Its CSP hash is computed by
  `inject-csp.mjs` like the others (checked in `out/app.html`).

Measured (Playwright, chromium-1217, dev server, `/api/free-runs` mocked with
a 1.5 s delay, CLS summed from `layout-shift` entries):

| Case | 412 web / app | 320 web / app |
|---|---|---|
| Device, runs left (first visit) | 0.0000 / 0.0021 | 0.0000 / 0.0015 |
| Free account, runs left | 0.0000 / 0.0021 | 0.0179 / 0.0163 |
| Paid, runs left (one line, shorter) | 0.0194 / 0.0185 | 0.0566 / 0.0489 |
| Paid, past the 30 | 0.0000 / 0.0021 | 0.0179 / 0.0163 |
| Key saved | 0.0034 / 0.0074 | 0.0041 / 0.0027 |
| Free account spent (taller) | 0.1062 / 0.0912 | 0.1317 / 0.1099 |
| Read failed (reservation collapses) | 0.0842 / 0.0738 | 0.1223 / 0.1045 |

Known residue: a spent strip is taller than the stand-in, and a failed read
gives the reserved space back. Both are rarer than the runs-left states and
no worse than before; keeping a blank band up after a failure, or guessing a
spent state before the read, would each be wrong more often than it helps.
Not yet re-measured on the device (the QA run's own numbers were on Android).

## Remembered spent state (2026-11-14)

The out-of-runs block appears inside the card only once the allowance is
read, which pushed the card's contents down (0.094 at 412, 0.025 at 1280).
The prerender cannot know, so the last answer is remembered:

- `useRememberRunsSpent` (HomeScreen) writes `videolens-runs-spent` =
  `"<reset ms> <offer>"` when the block is shown (`resetsAt`, or the next
  UTC midnight when unknown; offer `sign-in` / `upgrade` / `key`), and
  removes it as soon as a read says runs can be started (runs left, billed
  overage, or a saved key). A failed read leaves it to expire.
- `LAYOUT_HINTS_INIT_SCRIPT` (last in the pre-paint script) stamps
  `<html data-runs-spent="<offer>">` while the reset is in the future; an
  expired or malformed value is removed instead. A `sign-in` hint with a
  stored session (`data-session`), or an `upgrade` one without, was written
  by the other identity and is dropped the same way.
- While the block may still appear (`pending`, or blocked but `stripKnown`
  not yet), `UploadForm` gets `blockedHeld` and renders an inert, unseen
  copy of the block in each shape (one outline button / button + link);
  CSS shows the stamped one and nothing without a stamp. The strip slot
  renders three stand-ins (signed out two-line, signed in one-line, spent)
  and CSS shows one: spent when stamped, else signed in when
  `data-session`, else signed out. `:root[data-byok]` never reserves.

Measured (mocked `/api/`, light web, CLS on load):

| Case | 412 | 1280 |
|---|---|---|
| First spent visit (no hint; the old behaviour) | 0.0938 | 0.0254 |
| Returning spent visit | 0.0000 | 0.0016 (nav pill) |
| Stale hint, runs available (unexpired) | 0.0938, one collapse | 0.0254 |
| Expired hint | 0.0000 | 0.0016 |
| `sign-in` hint, now signed in | 0.0000 | 0.0009 |
| Key saved with a hint | 0.0041 (key effect, pre-existing) | 0.0027 |
| Signed in, runs left: before / after | 0.0164 / 0.0000 | 0.0022 / 0.0009 |

Still shifts: the first spent visit on a device (no hint yet); a hint whose
offer differs from the one shown (for example `key` stamped, sign-in shown:
0.027 at 412); an unexpired hint after runs came back early. Each happens
once, then the hint is rewritten or removed.

## Coming back online (2026-11-26, Android QA run 25)

Repro on the 2.3.0 APK: Wi-Fi and data off, reload, network on, wait 15 s.
The strip stayed empty until the app was left and reopened (resume re-read
it). The only path that answered `online` was `serverReachability`'s
reconnect retry, and it was gated on `navigator.onLine` reading true at the
moment of the event, which the Android WebView does not promise.

- `useFreeRuns` now listens for `online` in the same effect as
  `visibilitychange` and Capacitor `resume`, through the same 1.5 s throttle,
  ungated. `refreshFreeRuns` shares one request when the reachability retry
  fires too (verified: exactly one `GET /api/free-runs` after `online`).
- `useServerReachability` keeps the `navigator.onLine` gate for `focus` and
  `visibilitychange` but not for `online` itself, so the capabilities read is
  retried as well and "Can't reach the server" clears beside the returning
  strip (without this the strip came back under a stale notice).

Verified in Chromium at 412 px with `/api/*` mocked
(`scratchpad\run25\verify_run25.py`): `navigator.onLine` overridden to false
and every API request aborted with `internetdisconnected` for the load, then
the flag cleared and `online` dispatched with no focus or visibility change.
"Synced" (`onLine` already true at the event) and "lagging" (`onLine` flips
just after) both show "3 of 3 runs left today." and no notice. Against the
pre-fix code the same script showed the strip in the synced case (the old
gated path) and nothing, with zero reads, in the lagging case. That the
device fires `online` with `onLine` lagging is a hypothesis that fits the
QA repro, not something observed on the device; the `online` listener is
the ungated path either way. Re-check on the next APK.

Run 25b (android-64, code559) passed the strip but found the Account tab and
the strip's "Sign in for 10 a day." still missing after reconnect: the
capabilities read had no `online` path of its own, and the reachability
retry's `online` listener is removed by its own `[state]` effect when a real
event flips the state. It now has one (`capabilitiesReport.ts`, see
`capability-reporting.md`, "Shared read, retried on `online`"). The
synthetic-event checks above could not show this; `verify_run25b.py` adds a
real-event case.

## Changelog

- 2026-11-01 · frontend agent (Phase 5b) · created: device token store, free-runs gateway/port, `useFreeRuns` store, 401 retry-once and 402 limit state in `useAnalysisRun`, `FreeRunsBanner` on all shells, `UploadForm` `blocked`, API key lede and Privacy sentence
- 2026-11-01 · frontend agent (Phase 5c) · Add key now links to /app?view=api-key (via mainTabHref)
- 2026-11-02 · frontend agent (refinement 4) · free-runs read reports reachability; re-read on online/focus/visible while the unreachable notice is up (LCH-06)
- 2026-11-02 · frontend agent (refinement 9) · re-read on visibilitychange, Capacitor resume, run settle and intake return; failed view states "This didn't use one of your free runs." only when the re-read count proves the refund (2.5s recheck for the backend's set_error-before-refund ordering)
- 2026-11-02 · frontend agent (refinement 10) · 5xx from the free-runs (and capabilities) read now counts as unreachable, so a Railway 502/503 shows the "Can't reach the server" notice; 4xx unchanged
- 2026-11-02 · frontend agent (refinement 11) · per-read reachability (`noteReadResult(source, err)`, `forgetReadResult`, `isReadFailing`): the notice shows when ANY launch read is unreachable and clears only once every read is healthy again, so a partial 5xx outage is no longer hidden by the other read's success; 4xx and copy unchanged (D-R10-1)
- 2026-11-02 · frontend (refinement 15) · `.free-runs-slot` is an em size container; below 17em the strip stacks (pill under the sentence), so the sentence is never one word a line at large text; 320/100% unchanged
- 2026-11-13 · frontend agent · account allowance: `scope` on `FreeRunsStatus`/`ApiError` (missing = device), re-read on sign-in/sign-out with an identity epoch so a stale read is never published, scope-aware copy on the strip, blocked note and Account panel, and a quiet "sign in for 10 free runs a month" link on the spent device strip where sign-in is offered
- 2026-11-13 · frontend agent · `plan`/`overage` on `FreeRunsStatus`; paid strip "N of L runs left this month." (no pill), past the allowance with overage "Extra runs are billed at $X each." (not blocked); a spent free account adds ", or upgrade." (link to Account) when billing is on. See `billing.md`
- 2026-11-14 · frontend agent · device strip says "today"; signed out where sign-in is offered it adds one inline "Sign in for 10 a month, or add your own key." so the device and account tiers read as two tiers (Android QA); `ACCOUNT_FREE_RUNS_PER_MONTH` moved to `application/accountAllowance.ts`
- 2026-11-14 · frontend agent · free account allowance is daily (10/day): `period` (`day`|`month`) on `FreeRunsStatus`/`FreeRunsBanner`, inferred by plan when the server omits it; copy keyed on period ("N free runs left today", spent "You have used today's 10 free runs. They reset tomorrow.", hints "Sign in for 10 a day"); `blockedScope` -> `blockedPeriod`; `ACCOUNT_FREE_RUNS_PER_MONTH` -> `ACCOUNT_FREE_RUNS_PER_DAY`
- 2026-11-14 · frontend agent · paid plan is 30 runs a day: missing `period` reads as `day` for every plan; paid strip "N of 30 runs left today.", past the 30 "Extra runs are billed at $X each, up to 200 a month."; spent free account "...or upgrade for 30 a day."; 402 `extra_runs_cap` "Your included runs come back tomorrow."; `PAID_RUNS_PER_DAY` / `PAID_EXTRA_RUNS_PER_MONTH` in `accountAllowance.ts`
- 2026-11-14 · frontend agent · Android QA run 22: strip height reserved before the first read (invisible inert stand-in, `useFreeRuns().pending`, `Snapshot.settled`) and dropped pre-paint for key holders (`BYOK_INIT_SCRIPT` stamps `data-byok`); CLS at 412/320 ~0 for runs-left states, numbers and residue under "Reserved strip height"
- 2026-11-14 · frontend agent · copy table corrected to the code: the signed-out strip says "10 a day" and "10 free runs a day" (the table still said a month); `FreeRunsBanner.resetsAt` added for the Account panel's Plan and usage card, which replaces the identity line's count
- 2026-11-14 · frontend agent · refund line reads "This didn't use one of your runs." (UX fix spec batch a)
- 2026-11-14 · frontend agent · UX fix spec batch b: strip is text only (no "Add key" pill, container query removed), "N of L runs left today. Resets at <local time>." with the inline Sign in where offered, spent "You've used today's L runs. They reset at <time>."; out-of-runs offer moved into the intake card (`blockedOffer`: sign-in / upgrade / key); strip and block wait for `stripKnown`; ghost has a valid `resetsAt`; 402 `extra_runs_cap` no longer says "tomorrow"
- 2026-11-14 · frontend agent · desktop (60rem up): the strip sits at the right end of the "New analysis" row (`.intake-head` grid, `justify-self: end`, max 26rem, 0.875rem/1.35 with 8px block padding so two lines stay shorter than the h1 and the card never moves); ghost stand-in and `data-byok` rule unchanged; below 60rem the stacked strip is as before
- 2026-11-14 · frontend agent · out-of-runs and signed-in strip shifts: `data-runs-spent` pre-paint hint (`infrastructure/layoutHints.ts`, `application/useLayoutHints.ts`) reserves the spent strip and the out-of-runs block (`UploadForm` `blockedHeld`) for a returning spent visitor; three strip stand-ins chosen by `data-session` / `data-runs-spent`. Numbers under "Remembered spent state"
- 2026-11-26 · frontend agent · Android QA run 25: re-read on the `online` event in `useFreeRuns` (same throttled path as resume), and `useServerReachability` no longer gates its `online` retry on `navigator.onLine`, so after an offline launch the strip comes back and the "Can't reach the server" notice clears without leaving the app
- 2026-11-26 · frontend agent · Android QA run 25b: note on the capabilities reconnect fix (the strip's sign-in hint depends on the `auth` row) and why the run 25 synthetic `online` check missed the real-event race
- 2026-12-26 · claude (project thread) · the paid plan includes 60 runs a day (`PAID_RUNS_PER_DAY`, was 30)
- 2026-12-27 · frontend agent · Analyze head (owner): allowance sentence and "Sign in for 10 a day · See a sample result" as two right-aligned lines beside the title (stacked under it on phones); sentence is plain text, red when spent; sign-in link moved out of the live region (`FreeRunsSignInLink`); stale monthly wording marked superseded against the code
- 2026-12-27 · frontend agent · out-of-runs block now under the link box (upload-form.md)
