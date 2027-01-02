# Run history panel

Shows this browser's own past runs (newest first, capped at 20) and lets them reopen one — **offline too**. Since Phase 5a (2026-11-01) History lives in the browser (IndexedDB), not on the server.

**Files**
- `frontend/domain/entities.ts` — `HistoryRecord` (the stored shape, below), `HistoryPatch`, `RunSummary` (+ `width`/`height`), `RunStatusResponse` (+ `thumbnail`/`width`/`height`/`orientation`), `RunSourceKind`, `RunPlatform`, `RunOrientation`.
- `frontend/domain/ports.ts` — `HistoryStore` (`list`, `get`, `upsert`, `subscribe`).
- `frontend/domain/errors.ts` — `ApiError` (now carries the HTTP `status`), `NetworkError`, `StorageUnavailableError`.
- `frontend/infrastructure/historyStore.ts` — `IndexedDbHistoryStore`, `HISTORY_LIMIT = 20`. Hand-written wrapper, no dependency. Registered in `infrastructure/container.ts` as `historyStore`.
- `frontend/application/historySync.ts` — every History **write**, React-free: `recordSubmitted`, `recordRunResponse`, `bootHistory` (one-time import + re-check of unfinished runs), `patchFromRun`, `dataUrlToBlob`, `snippetOf`, `EXPIRED_MESSAGE`, `isRunGone`, `recordExpired` (refinement 3: the one expiry write, used by the startup reconcile and by `useAnalysisRun` on a 404 while the run is on screen).
- `frontend/application/useRunHistory.ts` — reads the store, re-reads on `subscribe`, owns the poster object URLs (created per read, revoked on the next read and on unmount); exports `useHistoryBoot()` (mounted once in `HomeScreen`). Returns `HistoryEntry` = `RunSummary` + `thumbnail_url`.
- `frontend/application/useAnalysisRun.ts` — writes on submit and on every applied status response; `openRun` reads the store first.
- `frontend/infrastructure/runsGateway.ts` — `FetchRunsGateway`; `listRuns()` is called by the one-time import and by the search for a start that was never answered, nothing else.
- `frontend/components/history.ts` — **pure** helpers, no React: `posterTint` (FNV-1a of `run_id` → 1..5), `platformLabel`, `isAudio`, `isLandscape`, `formatDuration`, `posterBadge`, `posterTitle`, `dayBucket`, `posterDate`, `matchesFilter`, `matchesQuery`, `sortRuns`, `buildHistory`, `posterLabel`.
- `frontend/components/panels/HistoryPanel.tsx` — renders the page header, the four states, the controls and the poster grid. Props: `onOpenRun(runId, sourceKind?)`, `onAnalyze()`.
- `frontend/components/HomeScreen.tsx` — renders `<section data-view="history">` (no `.col-label`/`.surface`/`.pane` any more) and passes the summary's `source_kind` on to `openRun`.
- `frontend/app/globals.css` — the HISTORY block (`.history*`, `.filter-pill`, `.sort-select`, `.poster*`), hover rules in `@media (hover: hover)`, and the History section scroller next to Analyze's.

**Ownership**: History is whatever this browser stored — per-browser by construction. The server still scopes `GET /api/runs/{id}` by the caller's `Principal` (`X-Client-ID` for anonymous callers). Filtering (pills, search, sort) is client-side over the stored ≤20.

## Where History comes from (Phase 5a, 2026-11-01) — supersedes the fetch-on-mount model

The server keeps a run for `RUN_TTL_SECONDS` (default 3600) and then forgets
it, so the browser files each run itself:

| when | written by | what |
| --- | --- | --- |
| the server accepts a run (202) | `recordSubmitted` (from `useAnalysisRun.submit`) | `run_id`, `status: queued`, client `created_at`, `source_kind`; for uploads `platform` = `audio_file` (audio/* or .mp3) else `video_file` |
| every status response the screen applies (poll, reconnect, reopen) | `recordRunResponse` → `patchFromRun` | status, platform, duration, width/height/orientation, `source_metadata` (+ its title), the server `thumbnail` (data URL → Blob); on `complete` the full `result`, `completeness`, title, `summary_snippet` (same 160-char word-boundary rule as the backend); on `failed` the `error` |
| first app load ever (flag `videolens-history-imported` in localStorage) | `bootHistory` → `importOnce` | `GET /api/runs`, then `GET /api/runs/{id}` for each, so runs made before 5a are kept. The flag is set only once the list came back (an offline first load retries next time). Failures are silent. After this the app calls `GET /api/runs` again only for the next row. |
| an app load with a run start noted as unanswered (`videolens-unanswered-starts` in localStorage) | `bootHistory` → `findUnansweredStarts` | `GET /api/runs`, up to three times (at 0, 5 and 25 s, because the server may still be taking the run in). Files the runs History lacks that were created since the oldest noted start, less 2 minutes for clock differences; older ones are left out, or a run just removed from this device would come back. Starts older than an hour are dropped, since the server no longer holds the run. Offline leaves them noted for the next load. It only reads: no start is ever sent again. |
| every app load | `bootHistory` → `reconcileUnfinished` | each stored `queued`/`processing` run is asked about **once**; a 404 (`ApiError.status`) marks it `failed` with `EXPIRED_MESSAGE` ("This run expired on the server before its result reached this browser."). Unreachable → left alone |
| a 404 while the run is on screen (refinement 3) | `useAnalysisRun` → `recordExpired` | the live poll, a reconnect attempt, or reopening the row from History meets a 404: the row is marked expired at once, not on the next app load |

Writes only include fields the response actually carries, so a later response
without a field never erases an earlier one. A per-run signature
(status/thumbnail/width/platform/result) skips identical 3-second poll writes.
Every write swallows its own failure — History is never the reason an analysis
does not show.

**Thumbnails are the server's** (links and uploads alike). There is **no
browser-side frame grab**: owner decision 2026-11-01 — the server cuts a poster
from the normalised file for uploads too, and nothing on screen shows a poster
before a run is done (`RunStatusView` draws none), so a client grab would be a
second, throw-away thumbnail. Audio and failed runs have none (tint placeholder).

**Reopening** (`useAnalysisRun.openRun`): the store first — a `complete` record
with a `result`, or a `failed` record, is shown with no network at all. Anything
else (still running, or no usable store) falls through to `GET /api/runs/{id}`
and polls as before.

**Cap**: `upsert` enforces it inside the same readwrite transaction — after the
put, `count()`; if over 20, walk the `created_at` index oldest-first and delete
the excess. Verified by importing 22 runs: 20 kept, the two oldest gone.

**Persistence**: `navigator.storage.persist()` is asked once (feature-detected,
not awaited) the first time History is written. Without it Safari can evict
after 7 days without a visit, Chrome under storage pressure.

**Cross-tab**: writes post on a `BroadcastChannel("videolens-history")`; the
store's subscribers in other tabs re-read.

### The stored record

`HistoryRecord` in IndexedDB database `videolens` v1, store `runs`, keyPath
`run_id`, index `created_at`:

`run_id`, `created_at` (ISO), `status`, `title`, `source_kind`, `platform`,
`duration_seconds`, `width`, `height`, `orientation`, `summary_snippet`,
`thumbnail` (JPEG `Blob`, longest side ≤320px, ~10–14 KB, or null), `slides` (optional, 2026-11-27: `[{ slide, kind, thumbnail: Blob | null }]` for a multi-slide post), `result`
(`VideoAnalysis`), `source_metadata`, `completeness`, `error`, `updated_at`.
Everything except `run_id`/`created_at`/`status`/`updated_at` is nullable.

### Poster thumbnail

`<img class="poster-img" alt="" decoding="async">` absolutely filling
`.poster-thumb` with `object-fit: cover` (and `max-width: none` against the
preflight `img` rule), under the chips, play disc and hover veil; the tint stays
behind it. Plain `<img>` because the source is a `blob:` URL that `next/image`
cannot optimise (one `eslint-disable-next-line @next/next/no-img-element`, with
the reason inline). **Landscape** = `width > height` when both are known, else
`orientation === "landscape"`, else portrait (`components/history.ts`
`isLandscape`). `sortRuns`/`buildHistory`/`HistoryGroup` are generic over
`T extends RunSummary` so the entries keep their `thumbnail_url`.

### States, revised

- Loading (`runs === null`), empty, populated and no-matches are unchanged.
- **`storage`** — `StorageUnavailableError` (no `indexedDB`, or open refused/
  blocked, e.g. some private modes). Rendered in the calm `.history-empty`
  voice (`data-error-kind="storage"`, `role="status"`), not the red ladder:
  "History can't be saved in this browser." + why + an "Analyze a video"
  button. The app still works; verified a link run completes with `indexedDB`
  removed.
- **`unknown`** — any other read failure: the existing `.error-inline` + retry.
- The `unreachable`/`server` kinds described further down no longer apply to
  History (it makes no request to list); that text is kept for history.

## Layout — poster grid (Phase 3, 2026-11-01)

Source of truth: `design/shots/HistoryA.png`, `HistoryADark.png`,
`HistoryMobile.png` (installed app), `HistoryWeb.png` (phone browser).

- **Header**: `h1.history-title` "History" in Newsreader (36→48px; shares the `.view-title` rule with API key, Releases and the legal pages since Phase 4), lede
  "Your last {HISTORY_LIMIT} runs, saved in this browser. Not synced." (since 2026-11-14, UX fix spec batch d)
- **Controls** (populated state only): filter tabs All / Instagram / TikTok /
  YouTube / Files (`button[aria-pressed]` in a `role="group"`; active = ink with an
  underline), search (`input[type=search].field.field-pill`, matches title +
  `summary_snippet`, every whitespace term must match), sort (native `<select>`
  styled as a pill: Newest / Oldest). From 48rem: pills left, search (260px) +
  sort right. Phone (below 48rem, Phase 4): search alone, full width, on its own
  row, then the pill row, which scrolls sideways and bleeds off the right
  edge; **sort is hidden** (`HistoryWeb.png`, `HistoryMobile.png`). A visually hidden polite
  status announces "N runs shown" only once something has narrowed the list.
- **Sort hidden ⇒ Newest** (superseded by "Sort on every width" below):
  sort is now drawn on every width and `HistoryGrid` orders by the `sort`
  state directly, with no width check.
- **Groups**: `h2.history-group-label` eyebrows TODAY / EARLIER THIS WEEK /
  EARLIER (+ UNDATED for an unparseable `created_at`, always last). "This
  week" = the previous six calendar days, the window where a bare weekday
  ("Thu") is unambiguous. Oldest-first reverses the group order too.
- **Grid**: `ul.poster-grid`, 2 columns → 3 (40rem) → 4 (52rem) → 5 (64rem),
  `grid-auto-flow: row dense`, `align-items: start`. Landscape runs
  (`orientation === "landscape"`) `grid-column: span 2` with a 16:9 thumb;
  everything else (including null orientation) is a 3:4 portrait.
- **Poster**: the whole card is one `<button class="poster">` whose
  accessible name starts with the title (`posterLabel`). Thumb = flat
  `--poster-N` tint picked by a stable hash of `run_id`; platform chip top-left
  (surface pill), round play disc centred (waveform `AudioLines` for
  `audio_file`), badge bottom-right. Under it: title (600, wraps) and date
  ("Today, 9:41 PM", "Yesterday, …", "Thu, 7:02 PM", "Oct 12, 7:02 PM", year
  added outside the current one). Focus: 2px green ring, 4px offset, around the
  whole card. Hover: 4% ink veil + play disc scale 1.06 (opacity/transform
  only; the global reduced-motion rule collapses them).
- **Fallbacks for legacy rows** (every new field is optional and nullable):
  no platform → "Link"/"File" chip from `source_kind`, else no chip; no
  duration → no badge; no orientation → portrait; no title → muted "Untitled
  run". **Run state outranks duration** in the badge slot: `failed` → "Failed"
  (danger-soft fill, danger text, danger-border hairline — muted, red only
  because it is an error), `queued`/`processing` → "Processing" (surface
  pill). Failed and in-progress runs still count toward the backend's 20.
- **Files filter** = `source_kind === "file"` or platform `audio_file` /
  `video_file`.
- **Scrolling**: like Analyze, from 32rem the History section (`section.view-scroll`, Phase 4) is the
  scroller between the fixed nav and footer (full-bleed so its scrollbar is at
  the window edge); below 32rem `.viewport` scrolls. In the installed-app shell
  the dock's footprint is already reserved by `.shell`'s bottom padding —
  measured at 390×844 scrolled to the end: last poster bottom 700, dock top 764.

**Retired**: `.history-list`, `.history-row`, `.h-*` (status dot list from the
Terminal redesign) and the "Render only what `RunSummary` carries" rule — the
backend now sends platform, duration, snippet and orientation.

## The four states, and how a failure is worded

Three of them keep their semantics, restyled in Phase 3: `runs === null` →
a muted `.pending-note` "Loading your runs…" (`role="status"`),
`runs.length === 0` → `.history-empty` (serif "No runs yet.", one line, and an
"Analyze a video" secondary button that goes to the intake) — **the empty case
is a 200 with `{"runs": []}` and is not an error**, and a populated response →
the poster grid. A fifth, client-side state: filters/search that match nothing
→ `.history-empty` "No runs match." with a "Show all runs" button that resets
the filter and the query (the sort is kept).

The fourth used to collapse every failure into one red box reading "Could not
load history." That string was reachable *only* when the request never reached
a server at all (see the diagnosis in
`mem/20260815-terminal-redesign-implementation.md`), so the one case it
described was the one case it got wrong. It now splits three ways:

| what happened | where it's decided | what the user sees |
| --- | --- | --- |
| `fetch` itself rejected — backend down, DNS, offline, blocked CORS preflight | `FetchRunsGateway.send` throws `NetworkError` | "Can't reach the server. It may be offline, or your connection dropped." |
| the server answered non-2xx | `ApiError(body.detail …)` — unchanged | the backend's own `detail`, verbatim |
| a 2xx whose body will not parse | `FetchRunsGateway.parse` throws `ApiError` | "The server replied with something this app could not read." |

`useRunHistory` maps those to `{ kind: "unreachable" | "server" | "unknown",
message }` **by domain error class, never by inspecting the raw error's shape
or text** — `err instanceof TypeError` in a hook or a component is exactly the
layering violation the two error classes exist to prevent. The panel renders
`message` as-is and puts `kind` on `data-error-kind` for tests; it writes no
copy of its own.

**Retry.** The effect is keyed on an `attempt` counter, so `retry()` re-runs the
same code path the mount uses. While a retry is in flight the error stays on
screen with the button labelled "Retrying…" and marked `aria-disabled` — it is
deliberately *not* `disabled`, because a focused element that becomes
`disabled` is blurred to `<body>` and a keyboard user loses their place
mid-retry. The guard against double-submit is in the hook. There is also no
flip back to the "Loading…" note on retry, for the same reason: the control the
user is standing on has to survive a second failure.

**Presentation — `.error-inline`, not `.error-block`.** `.error-block` is the
one deliberately bordered object in a boxless system and is sized for a whole
view having failed (bold lead, explanatory paragraph, and a button its
`p:last-of-type` reserves bottom margin for). Rendered around a single sentence
inside a panel it carried full-view weight *plus* dead space where the missing
button should be. `.error-inline` (`globals.css`, next to `.error-block`) is the
panel-scoped treatment: no box and no fill, a 2px `--color-danger` left rule,
`max-width: var(--measure)`, and 0.8rem body text — the same size
`.history-row`'s title uses, one notch above `.pending-note`'s 0.74rem because a
failure outranks "Loading…", and well below the 0.92rem of a failed view.
`.error-block` is untouched and still correct for `RunStatusView.tsx`'s
`data-view="failed"` state. **`VersionLogPanel` had the same one-bare-`<p>`
misuse of `.error-block` and has since moved to `.error-inline`**
(`components/panels/VersionLogPanel.tsx`), with `role="alert"` (not
`role="status"` — the earlier reasoning for `status` was "nothing to act on,"
which the retry retires) and a real retry via `application/useVersionLog.ts`,
which mirrors this hook's shape: an `attempt` counter, a `retrying` flag, a
guarded `retry()`, and `setError(null)` on success.

The retry control is the project's own `.btn .btn-secondary`; it needs no
bespoke touch rule because `@media (pointer: coarse)` already sizes every
`.btn`.

**The failure ladder, four rungs, documented in `globals.css` at
`.pending-note`.** Pick by what the thing *is*, not by how bad it feels:
`.pending-note` (one neutral line — nothing is wrong, content is absent or
pending) → `.error-note` (**the same line at `--color-danger`** — something was
rejected and the control that caused it is right there, so no box and no
recovery control of its own) → `.error-inline` (a panel-scoped failure region
with a retry control) → `.error-block` (the whole view failed). `.error-note`
was added in the same pass at the request of the agent working on
`HomeScreen`/`VersionLogPanel`: the recipe already existed inlined at
`UploadForm.tsx:258` (`text-[0.74rem] leading-[1.6]
text-[var(--color-danger)]`), and a rejection shipped on plain `.pending-note`
measured **5.26:1** (light) / **5.53:1** (dark) against paper — lighter than the
terms copy beside it, so it landed as a footnote. On `.error-note` the same
line measures **6.89:1** / **6.99:1**, above both the 4.5:1 floor and the
neutral note it sits among. Rendered and compared side by side at 390px in both
themes, not just computed.

**The classifier is now shared.** What `useRunHistory` did inline above has
been lifted to `application/gatewayError.ts`'s `classifyGatewayError(err,
fallback)` — same by-domain-error-class rule (`NetworkError` → `"unreachable"`,
`ApiError` → `"server"`, anything else → `"unknown"` plus a caller-supplied
fallback sentence), same refusal to inspect the raw error's shape or text.
It lives in `application/`, not `domain/`, on purpose: `domain/errors.ts` owns
the error *classes* — the contract between a gateway and its callers — while
this maps those classes onto a UI-shaped `{ kind, message }` plus a
feature-specific fallback sentence, which is orchestration and copy, not a
contract. It stays free of React and of `fetch` so any hook in the layer can
call it. `useRunHistory` re-exports its two types as `RunHistoryErrorKind` /
`RunHistoryError` so `HistoryPanel`'s public vocabulary didn't have to change
when the classifier moved out.

`useAnalysisRun.ts` now uses the same helper and exposes `errorKind` alongside
`error`, so a backend that is *down* is reported with the honest connectivity
sentence instead of `"Could not submit media."` / `"Could not load that
run."` — those two strings are now fallbacks only, reached when a failure is
neither a `NetworkError` nor an `ApiError`. One asymmetry is deliberate, not a
gap: when a run's own `status` comes back `"failed"`, `error` is set from the
backend's own reason but `errorKind` is left `null` — that failure came from
the run itself, not from a transport classification, so there is no `kind` to
report.

One real bug was fixed during the redesign —
`groupByDay` emits a group per *contiguous* run of equal labels, and an
unparseable `created_at` yields `"Undated"`, which can appear in multiple
non-adjacent groups and produced duplicate React keys. Now keyed by index.

**Tests**: none (see `run-analysis-hook.md` — no frontend unit tests currently).
All four states have now been exercised in a real browser (Playwright against a
mock `:8000` — stopped for the transport case, 503-with-`detail`, `{"runs":[]}`,
and populated) at 1440x900 and 390x844 in both themes: retry recovers the list,
the empty state is still a muted note, the retry target measures exactly 44px
on touch, and there is no horizontal overflow.

**One app-wide fix fell out of that measurement** and lives outside this
feature: `.btn` carries `all: unset`, which also resets `box-sizing` to
`content-box`, so `@media (pointer: coarse)`'s `min-height: 2.75rem` was
painting 66.8px buttons (44 content + 20.8 padding + 2 border) instead of the
44px it reads as. `.btn` now re-declares `box-sizing: border-box`, the way
`.history-row` already did for exactly this reason. Every `.btn` in the app is
44px tall on touch as intended; verified on the analyze intake as well as here.

## Sort on every width (refinement 4, HIS-03)

Supersedes "sort is hidden" / "Sort hidden => Newest" above. Portrait had no
sort while landscape (48rem and up) showed "Newest", so the same app offered
different controls by rotation. `.history-sort` is no longer `display: none`
below 48rem: the phone grid is `minmax(0, 1fr) auto` with areas
`search sort / filters filters`, so the select shares the search row and no
row is added. `HistoryGrid` dropped the `useMediaQuery` gate and orders by the
`sort` state directly (the `useMediaQuery` hook was later deleted). Measured with four seeded IndexedDB runs (today, 1, 3, 10 days ago) at
360x640, 390x844 light/dark, 844x390 dark, 1280x800: Newest = Alpha, Bravo,
Charlie, Delta with groups Today / Earlier this week / Earlier; Oldest =
reversed, groups reversed; YouTube + Oldest = Alpha only; no page or section
horizontal scroll (the pill row still scrolls sideways inside itself, as drawn).

## Refinement 6 (2026-11-02)

**RUN-13, Expired rows.** A run that expired on the server is stored as
`status: "failed"` with `error === EXPIRED_MESSAGE`. `useRunHistory`'s
`HistoryEntry` now carries `expired` (that test), `posterBadge` returns
`{ kind: "expired" }` before the failed check, and the row renders an
"Expired" badge in the neutral (processing) style rather than red "Failed".
The poster's accessible name says "Expired" and the row has
`data-run-status="expired"`. Reopening it still lands on the expired view.

## Refinement 9 (2026-11-02) — naming a link run that failed early

`components/history.ts`'s `PLATFORM_LABELS` is gone. The chip uses
`knownPlatformName` from `domain/platforms.ts`, the same names as the result
screen. Before, a link run that failed before any metadata arrived (an
Instagram download refusal, for example) showed "Untitled run" under a bare
"Link" chip, even though this browser stored the link. `useRunHistory`'s
`toEntry` now falls back, for display only:
- platform: the server's, else `platformFromUrl(source_url)` (youtube.com and
  youtu.be → YouTube, instagram.com → Instagram, tiktok.com → TikTok, other
  hosts → `other`, which the chip shows as "Link");
- title: the server's, else the upload's file name, else "<Platform> link",
  else the link's host (`linkHost`, without `www.`/`m.`). From 2026-11-27 a
  server title of yt-dlp's "Video by <user>" goes through `sourceTitle`
  (`domain/slides.ts`) with the record's `slides`/`slide_count`: "Photo by"
  for one image slide, "Post by" for a multi-slide post, unchanged without
  slide facts. A saved run's `source_title` fallback (`HistoryPanel`
  `savedEntry`) does the same with `source.slide_count`. A complete run
  usually lists the result's own title, so this shows mainly on runs that
  never finished. See results-view.md.
The stored record is unchanged, and real metadata replaces these when it
arrives. The Failed badge is kept. Verified: an instagram.com reel shows
"Instagram" / "Instagram link" / Failed, and example.org shows
"Link" / "example.org" / Failed.

## Refinement 11 (2026-11-02) — search row at large text

Device QA: at 320 px with font scale 1.3 the search placeholder clipped to
"Search your". The placeholder is now "Search runs" (the field's label stays
"Search your runs" for screen readers), and the phone toolbar is a wrapping
flex row instead of the two-row grid: search (`flex: 1 1 8.5rem`, a floor that
scales with the text), sort (`flex: 0 0 auto`), then the pills
(`order: 1; flex-basis: 100%`). When the field and the sort cannot both fit,
the sort drops under the field; at normal sizes the row is unchanged. From
48rem the toolbar is the same one-row grid as before (`display: grid` is now
set there explicitly). Verified at 320/360/390 at 130% and 390/1280 at 100%:
placeholder fits, no overlap, no page scroll.

## Refinement 12 (2026-11-02) — search floor from the placeholder, not rem

Device QA: at 320 px with Android font scale 1.5 the placeholder clipped to
"Search ru" while the sort still sat beside the field (it wrapped only by
2.0). The 8.5rem floor did not track the field's text there. The floor on
`.history-search` is now **`flex: 1 1 calc(12ch + 2rem)`**: "Search runs" is
11 characters, `ch` follows the field's own font size (the wrapper sets
`font-size: 1rem`, the same as `.field`, so its `ch` is the field's), and
2rem is the pill's 1rem + 1rem inline padding. If the field and the sort
cannot both meet their content widths, flex-wrap drops the sort under the
field; alone on its row the field takes the full width. No breakpoint.

At 100% text the floor is ~140px, so the phone row is unchanged (search and
sort share a row at 320, 360 and 390); from 48rem the grid takes over as
before. If the placeholder copy changes, change the `12ch` with it.

Verified in `scratchpad\refine12\verify.py`: "Search runs" fits fully at 320
and 360 with 100/115/130/150/200% root font (light, plus dark at 150/200),
no overlap, no page scroll; 390 and 1280 at 100% (light and dark) produce
identical search/sort/pill boxes to the refinement 11 rule re-injected for
comparison. A text-only zoom emulation (font sizes scaled, rem lengths not,
the way WebView text zoom can behave) also passes at 115–200%; with the old
rule the same emulation clips at 360/2.0 and is 1.4px from clipping at
320/1.3. The exact device case (sort beside a clipped field at 1.5) did not
reproduce in desktop Chromium, so it needs a device recheck.

## Back to History (UX fix spec, 2026-11-14)

`HomeScreen` keeps `fromHistory`: true in `handleOpenRun`, false in
`startOver`, `analyzeAgain` and every new submit (`submitFresh` wraps
`submit`). The shared-link reset does not clear it: that effect returns to the
intake, where the flag shows nothing, and the next submit clears it (a
setter in that effect would be a new lint finding). While true, the result view and the expired
view offer "Back to History", which is `goToMainTab("history")`.

## UX fix spec, batch d (2026-11-14)

- Lede: "Your last 20 runs, saved in this browser. Not synced." (`HISTORY_LIMIT`), on every state. Signed in without saved history: "Your last 20 runs on this device." (owner, 2026-12-27).
- The empty state and the storage state's "Analyze a video" is the filled `btn btn-primary` (the one way forward); "Show all runs" and the read-failure "Try again" stay outline.
- Measured: below the lede the populated grid is unchanged at 320, 412 and 1280 (every control, label and poster at the same offset from the lede's bottom); at 412 the lede is now one line, so the grid starts 24px higher.

## Latest run first, grid or list (2026-12-27)

The owner's choice from drawn options. Both Histories (this browser's runs
and a Plus account's) use the same parts, all in `HistoryPanel.tsx`.

- **`LatestRun`**: the run that finished last, on a large card with its picture, title,
  summary and one "Open notes" button. The whole card presses that button
  (its `::after` covers the card, so `.btn`'s own `:active` transform is off
  there: it would pull the cover away mid-press). Only while everything is
  shown newest first; under a filter, a search or "Oldest" the page is just
  the runs. Runs still going (there can be several) and failed ones stay
  below; a run takes the card only when it finishes (owner, 2026-12-27), so
  the card is never empty and never leaves while something is processing.
  "Last" is `finished_at`, the time this browser saw the run finish. Runs it
  learns of together share one time, and then (as for older records and
  another device's saved runs, which have none) the start time decides. The
  runs below stay in start order.
- **Runs still going** (`useFollowUnfinished`, `followUnfinished`): while
  History is on screen it asks the server about each of them every 5 seconds or slower
  (not while the tab is hidden), because Analyze watches one run at most and
  stops at "Stop watching". Without it a card read "Processing" until a
  reload.
- **`Runs`**: the rest, without the run on the card. As a **grid** they are
  one unbroken `.poster-grid` with no day headings (each card has its date).
  As a **list** (`data-layout="list"`) they are rows under the day headings,
  with platform, length or state, and date as words (`.run-facts`).
- **The switch** (`LayoutSwitch`): two buttons from 40rem up, one button that
  goes to the other layout below it. Kept per device in localStorage
  (`videolens-history-layout`, `HistoryLayoutStore`, `useHistoryLayout`).
- **Filter kept**: opening a run remembers the filter, search and sort until
  History next mounts, for the same person, in memory only (`leftFor`).
- **Plain tabs** (the owner's pick of three drawings, replacing the white
  card with pills): the sources are words on one line across the page, the
  chosen one in ink with an underline on that line. No green here, so "Open
  notes" is the only green on the page. All five fit on a phone from 320px
  and spread across it; from 40rem they sit together at the left. With large
  text the row scrolls sideways. Search and sort are tinted with no border.
  The class is still `.filter-pill`.
- **Bar width**: all controls share one row from 56rem (was 48rem).

Laws of UX (owner, same day), where they changed something: with a mouse the
bin or cross shows only on the card under the pointer or focus (Occam's
razor); the phone card is short enough for the next runs to show under it
(Zeigarnik); "Load more" is full width on phones (Fitts); the Plus list ends
with "That's every saved run." instead of only "Delete all" (peak-end). A
filter over loaded runs repaints in about 30 ms (Doherty).

## Paid saved history (2026-11-14)

While the signed-in account saves its runs (`saving`) or its plan ended and
they are kept until a date (`window`), this page lists the account's runs
instead, a page at a time with "Load more runs", and moves what only this
browser has into a quieter "Only in this browser" group. Filters, search and
sort are not drawn there. Every other case (anonymous, free, an older
backend, sign-in or billing off) is this page exactly as described above.
The whole design is in `saved-history.md`.

## Leaving this device (review fix, 2026-11-20)

A run made signed in used to stay in this browser's History after sign-out,
so a borrowed device kept someone's results. Now:

- **What goes, and when.** Whenever this device ends up signed out, every
  row whose `owner` is `user:<id>` (any id) is removed: an explicit Sign
  out, account deletion (which signs out), "Continue signed out" on an
  unconfirmed session, "Sign out everywhere", and a sign-out seen from
  another tab or ended by the provider (`useHistoryBoot` sees the user go to
  null with no session stored). Rows owned `anonymous`, and rows with no
  owner (written before accounts existed), stay: they were never an
  account's. "Any id" rather than "the one who just left" because nobody is
  signed in here afterwards, a stuck session may not know its id, and it
  also sweeps rows an older build left behind. The first settle of a load
  with nobody signed in and no session stored runs the same sweep. A session
  that is stored but could not be recovered (an outage) is **not** a
  sign-out and removes nothing.
- **Consequence worth knowing.** A free signed-in person's own runs leave
  this device's History when they sign out (they exist nowhere else); a
  Plus person's saved copies stay on the account. The Account page's "On
  this device" note and the Privacy page say so.
- **Mechanics.** `historySync.forgetAccountHistory()` waits for an identity
  import in flight, records the ids it is about to remove in an in-memory
  `forgotten` set (so a poll or import already in flight cannot file the row
  again during this page load), then calls
  `HistoryStore.removeOwnedBy(owner => owner.startsWith("user:"))`.
  `useAuthSession.signOut()` runs the provider sign-out and this side by
  side and awaits both (`Promise.allSettled`): the removal is local and runs
  even when the provider's network call fails. A sign-out in another tab is
  covered twice: that tab's removal broadcasts on `videolens-history`, and
  this tab's own `useHistoryBoot` runs the sweep.
- **Remove from this device.** Every browser-only History card (the plain
  grid, and the "Only in this browser" group on the saved view) has a cross
  button, aria "Remove {title} from this device", in the `poster-delete`
  slot saved cards use for their bin. It opens `ConfirmDialog`: title
  "Remove from this device?", confirm "Remove from this device", busy
  "Removing…", body "“{title}” is removed from this browser’s
  History. Nothing saved anywhere else changes." (on the saved view: "Runs
  saved to your account are not touched."). A failure says "That run could
  not be removed from this browser. Nothing changed." The saved card keeps
  its bin and "Delete from your account"; the cross never appears on it.
- **Port.** `HistoryStore.remove(runId)` and `removeOwnedBy(match)` resolve
  (a no-op, 0) when IndexedDB is missing or blocked; a real transaction error
  still rejects. Both notify and broadcast. Cap and ordering are unchanged.
- **Owner from the request.** `recordSubmitted` and the server import now
  take the owner the request itself went out as (`ApiClient.sendAs`,
  `AsOwner<...>` from `RunsGateway`), not `callerIdentity.lastOwner()`,
  which another request may have moved on since.

## Re-review fixes (2026-11-20): nothing outlives the sweep

The sign-out sweep (`forgetAccountHistory`) removes an account's rows, but
answers still on the network, and other tabs, used to write them back with
`upsert`, sometimes with no owner, which no later sweep could remove. Now
there are two kinds of History write (`application/historySync.ts`):

- **Create** (`HistoryStore.upsert`): only a run's first filing, on submit
  (`recordSubmitted`) and when an import meets a run this browser has no
  row for. It always carries an owner. An account's row (`user:<id>`) is
  created only while that same account is signed in on this device, read
  right before the write (`mayCreate`). A null owner is never created.
- **Update** (`HistoryStore.update`, new on the port): every later write
  (`recordRunResponse` from any tab, `recordExpired`/`recordGone`, the
  `reconcileUnfinished` refresh, the import's detail fetch). It merges into
  a row that is still there and never creates one. The check and the write
  share one IndexedDB readwrite transaction, so a row the sweep removed,
  in this tab or another, stays removed.

Cross-tab: `AuthSession` now listens for the `storage` event, so a sign-out
in another tab clears this tab's session in memory too. That tab's
`mayCreate` then refuses its own late creates, and its `useHistoryBoot`
runs its own sweep. `signOut()` sweeps twice: at once, and again once the
provider's sign-out has settled, for a submit filed in between.

Remaining gap: the "Remove from this device" tombstones (`forgotten`) are
per tab. Another tab still open on History can re-import a run the person
removed here, while the server still holds it (up to an hour, or for as
long as it is saved on Plus).

`forgetRun` now clears its tombstone and rethrows when the removal fails,
so the row keeps updating and the dialog shows the failure.

On Plus, a run saved to the account is drawn as its saved card, so this
browser's own copy had no control of its own. The saved view's foot now has
"Remove this browser's copies" (shown only when such copies exist). It opens
a confirm dialog ("Remove this browser's copies?", confirm "Remove from this
device") and removes only the local copies; the saved runs stay. A partial
failure says "Some copies could not be removed from this browser. The ones
still here are unchanged; try again."

## Second re-review fixes (2026-11-21)

- **A failed submit create is retried by its own tab.** When
  `recordSubmitted`'s `upsert` rejects (quota, a transient IndexedDB error),
  the patch is kept in memory in that tab only (`unfiledCreates`). The next
  status that tab observes (`recordRunResponse`) creates the row, merged
  with that status, as the owner it was submitted as and only if
  `mayCreate` still allows it; a sign-out since drops it for good, and a
  run removed in this tab (`forgotten`) is skipped. Every other follow-up
  write stays update-only. Residual, narrow: if another tab imported the
  same run in the seconds between the failed create and this tab's next
  poll, and the person removed it there, this tab's retry would file it
  again.
- **"Remove this browser's copies" covers the saved runs listed.** A local
  row whose saved run is on a page not loaded yet cannot be told, from the
  row alone, from a run made before Plus (nothing on the row says it was
  saved), so removing it would risk deleting a run kept nowhere else. The
  control keeps covering copies of the loaded saved runs; Load more extends
  it. Privacy now says "this browser's copies of the saved runs listed
  there, all at once".
- `ANONYMOUS_OWNER` moved to `domain/entities.ts` (was
  `infrastructure/apiClient.ts`), so `historySync` no longer imports an
  adapter module.

## Sign-out hides, it does not delete (owner decision, 2026-11-21)

Replaces "Leaving this device" and the sweep parts of the two 2026-11-20
sections above. Free accounts have no server copy, so removing their rows
at sign-out lost those runs for good.

- **Nothing stored changes at sign-out.** Every path (Sign out, "Continue
  signed out", "Sign out everywhere", another tab via `storage`, a failed
  refresh, a different account signing in) leaves the rows in IndexedDB with
  their `owner`. `forgetAccountHistory` and both its callers in
  `useHistoryBoot` and the double sweep in `signOut()` are gone.
- **Who sees what** (`isVisibleOwner(owner, viewer)` in
  `domain/entities.ts`; `historyViewer()` / `isVisibleNow()` in
  `historySync.ts`). `viewer` is `user:<id>` of the account signed in here,
  or null (also while a stored session is unconfirmed). Rows owned
  `anonymous`, and legacy rows with no owner, are visible to everyone, as
  before (they were never swept either); `user:<id>` rows only to that
  account. Signed out: anonymous + legacy. Account B: those plus B's, never
  A's.
- **List.** `useRunHistory` filters by viewer, keeps the newest
  `HISTORY_LIMIT`, and re-reads when the viewer changes (an
  `authSession.subscribe` that skips token refreshes). Counts, filters,
  search and the Plus "Remove this browser's copies" all read this list, so
  they see only visible rows. Per-row Remove and copies removal work as
  before, on the signed-in account's own rows.
- **Open.** `openRun` resets Analyze to the intake, fetching and writing
  nothing, when History's record is hidden from the viewer (stale list, a
  resumed tab after a sign-out elsewhere).
- **Writes.** Creates are unchanged (`mayCreate`: anonymous, or the account
  signed in now). Every update goes through `updateVisible`, i.e.
  `HistoryStore.update(patch, when)` with `when` checked inside the write's
  transaction: a late poll, reconcile, import detail or expiry for a hidden
  row writes nothing. No write sets or changes `owner` except an import
  claiming a legacy row, as before. The boot reconcile waits for
  `authSession.load()` and asks only about visible rows.
- **Coming back.** When an account signs in, `importServerRuns` imports what
  the server holds for it and then reconciles that account's own
  still-unfinished rows (hidden while it was away, so never updated).
- **Cap.** Per viewer (`historyStore.write`): the cap counts the rows the
  written row's owner can see and drops the oldest of those, so another
  person's runs never push a hidden account's runs out. Total storage is up
  to 20 visible rows per viewer.
- **Removal happens only when the account cannot come back here.**
  `signOutAndForgetRuns()` (`useAuthSession.ts`) removes `user:<id>` rows of
  the account signed in now (`forgetAccountRuns`, `removeOwnedBy` with an
  exact match), twice like the old sweep. Used by account deletion and by
  Sign out on the held card once the restore window has closed. Held but
  restorable: plain sign-out (it can be restored). Residual: an account
  deleted from another device, or purged later, leaves its rows hidden here
  until the site data is cleared; copy tells people on a shared computer to
  remove runs under History while signed in.

## Multi-slide posts (2026-11-26)

`slide_count` rides along like `duration_seconds`: on `RunStatusResponse` and `RunSummary` (patched into the record by `patchFromRun`/`patchFromSummary` only when present), on `HistoryRecord` (optional, so older records read as none), and on a saved run's `source` (`savedEntry`). `posterBadge` shows `formatSlides` ("7 slides", or "Photo" for one image) ahead of the duration, as a `slides` badge kind with the default badge style.

**No play disc on a photo-only post (2026-11-27).** `hasNothingToPlay`
(`components/history.ts`) drops `.poster-play` when the card has nothing to
play. `toEntry` copies each slide's kind into `HistoryEntry.slide_kinds`;
with kinds known, the disc goes only when every slide is an image. Without
them (saved runs, records written before `slides`), it goes only when the
badge itself says "Photo" (`slide_count` 1). Any video slide, a multi-slide
post of unknown kinds, and every reel, upload or older run keep it. The
disc is absolutely positioned, so nothing else moves.

## Slide pictures (2026-11-27)

`patchFromRun` stores a run's `slides` (read through `readSlides`) with each
thumbnail converted to a Blob, like the poster, so `list()`'s `getAll` keeps
them as lazy Blob references rather than copying base64 strings. The write
signature counts `slides`, so the response that first carries them is not
skipped as identical. **No IndexedDB version bump**: the store is schemaless
past its key and `created_at` index; records written earlier simply have no
`slides` and reopen as before. `openRun` reads the Blobs back to `data:`
URLs (`slidesOfRecord`, FileReader) before any check, so nothing is set
across a later await and there are no object URLs to revoke.

**Never uploaded to the server.** The frontend uploads no History record:
the account's saved runs are written by the server from the run itself, and
the backend keeps only the poster there (`docs/backend/saved-history.md`).
The comment on `HistoryRecord.slides` says so. A saved run opened on a
device without its own copy therefore shows text only. Since 2026-12-05
(owner decision) a reopened run's pictures do leave the app when the user
asks: Share attaches them beside the report text and post link, and
Download bundles them in a `.zip` (`results-view.md`, "Slide pictures").
Copy stays text-only.

## Own-key token counts (2026-11-27)

Two new optional fields on `HistoryRecord`, with no `DB_VERSION` bump (the
store is schemaless past its key and `created_at` index). `EMPTY` defaults
both to null, so a record written before them loads unchanged and reads as
"not known to be own-key, no counts".

- **`byok: boolean | null`.** Filed by `recordSubmitted(..., byok)` from
  `CreatedRun.byok`: whether the create request carried this browser's key.
  The `unfiledCreates` retry spreads the same patch, so a late filing keeps
  it. Reconcile (`patchFromRun`) never sets it, so an imported run is never
  own-key.
- **`usage: TokenUsage | null`.** `patchFromRun` adds it on the complete
  branch when the server sent a valid one, and `signature()` counts it so a
  first poll with usage is written. The guard lives in the store:
  `IndexedDbHistoryStore.write` sets `usage` to null on every write whose
  merged record is not `byok === true`. The server sends usage for every
  run; only an own-key record keeps it.
- **Who reads it.** The result view's token line when a run is reopened
  (results-view.md) and Account's 7-day total (auth-sign-in.md). The poster
  grid shows nothing about tokens.

## Smaller posters, summary line, one toolbar card (2026-12-27, owner)

Max compared the page with a version made by Google Stitch and kept this
grid. This section supersedes what the Phase 3 layout above says about the
controls, the column counts, the play disc and the remove button.

- **Toolbar.** Pills, search and sort sit in one `--color-surface` card
  (`.history-controls`), the one part taken from Stitch's look. Pills are
  borderless `--color-tint`, 36px drawn with a 44px press area; the chosen
  one is `--color-accent`. Search and sort are filled with `--color-paper`;
  search has a magnifier. The five filters are unchanged. On a phone the pill
  row slides under the card's edge, not the page's. The card is a wrapping
  flex row at every width (no grid): with large text the search and sort drop
  to a second row from 48rem up too. The search floor is `12ch + 3rem` (icon).
- **Grid.** 2 columns, then 4 (40rem), 5 (52rem), 6 (64rem). Pictures are
  square below 40rem and 3:4 above; landscape runs still span two at 16:9.
- **Summary.** `summary_snippet` under the title, clamped to two lines
  (`.poster-summary`), and the button's `aria-describedby`. Runs without one
  (failed, unfinished) show nothing there. Search already matched it.
- **No play disc.** A card opens the notes, not the video. `hasNothingToPlay`
  and `HistoryEntry.slide_kinds` existed only for the disc and are gone.
  Audio without a picture keeps a bare waveform.
- **Remove and delete.** The cross (and Plus's bin) is a 24px dim disc on
  `--color-picture-scrim`, the same in both themes because it sits on the
  picture; hover turns it surface and red. The press area is still 44px.
- **Empty states** are centered, and "No runs yet." says that notes and the
  transcript will appear there.

- **Width.** `.history` is `--frame-content` wide, like the legal pages, so
  the toolbar ends where the nav does beside a classic scrollbar.
- **"Show all runs"** moves focus to the "All" pill, because the button
  itself disappears. Not to the search field, which would open a phone's
  keyboard over the runs.

Checked with made-up runs at nine widths, text sizes up to 200%, both themes
and the Plus page. Not checked: Safari, the installed app, real runs.

## Changelog

- 2026-08-15 · frontend agent · ported HistoryPanel to day-grouped rows with status dots; fixed duplicate React keys on non-adjacent "Undated" groups
- 2026-08-15 · frontend agent (history error handling) · split transport from server failures (`NetworkError`), added a keyboard-reachable retry, replaced the panel's `.error-block` with a new `.error-inline`, added `.error-note`, and fixed `.btn`'s `content-box` touch targets (66.8px → 44px)
- 2026-08-15 · doc-accuracy agent · corrected two stale claims against live code: `VersionLogPanel` has moved to `.error-inline` with a real retry (was recorded as not-yet-done), and `useAnalysisRun.ts` now classifies via the shared `application/gatewayError.ts` (`classifyGatewayError`) and exposes `errorKind` (was recorded as an open follow-up); documented the shared classifier itself
- 2026-11-01 · frontend agent (Phase 3) · replaced the day-grouped row list with the editorial poster grid (filters, search, sort, day buckets, landscape spans, tint hash, legacy fallbacks, Failed/Processing badges); pure helpers in components/history.ts; History section is now its own scroller; empty + no-matches states restyled
- 2026-11-01 · frontend agent (Phase 4) · phone controls: search full width on its own row above the pills, sort hidden below 48rem and ordering forced to Newest there via `useMediaQuery` (desktop choice preserved); scroller selector is now `.view-scroll`
- 2026-11-01 · frontend agent (Phase 4, boards) · title size follows the shared `.view-title`/`.history-title` change to clamp(2.25rem, 1.75rem + 1.6vw, 3rem) made for the Phase 4 boards (36px phone, 48px at 1280); no other History change
- 2026-11-01 · frontend agent (Phase 5a) · History moved into the browser: `HistoryStore` port + `IndexedDbHistoryStore` (cap 20, oldest dropped, persist() once, cross-tab), writes from `useAnalysisRun` via `application/historySync.ts`, one-time import from `GET /api/runs`, unfinished runs re-checked once per load (404 → expired), reopen from IndexedDB offline, server thumbnails as Blobs in the poster grid (landscape by width>height), calm storage-unavailable state; no client-side frame grab (owner decision)
- 2026-11-02 · frontend agent (refinement 3) · `isRunGone` + `recordExpired` shared by the startup reconcile and the live/reopen paths, so a row never stays "Processing" after a 404 on screen
- 2026-11-02 · frontend agent (refinement 4) · sort select shown on phones too, sharing the search row; removed the 48rem Newest-only gate (HIS-03)
- 2026-11-02 · frontend agent (refinement 6) · RUN-13 expired runs badge "Expired" (neutral), data-run-status="expired"
- 2026-11-02 · frontend agent (refinement 9) · platform chip uses the shared domain/platforms.ts names; link runs that failed before metadata show a platform from the URL host and a title like "Instagram link" or the host
- 2026-11-02 · frontend agent (refinement 11) · History placeholder "Search runs"; phone toolbar wraps the sort under the search when large text leaves no room (device QA)
- 2026-11-02 · frontend agent (refinement 12) · search field floor is now `calc(12ch + 2rem)` (the placeholder's own width) instead of 8.5rem, so the sort wraps under the field before "Search runs" can clip at large text (device QA, 320 / font scale 1.5)
- 2026-11-14 · frontend agent · storage-blocked body: "This browser isn't letting VideoLens save anything, which private browsing often does. You can still analyze videos; their results just won't be kept here afterwards." (UX fix spec batch a)
- 2026-11-14 · frontend agent · UX fix spec batch c: "Back to History" on a result or expired run opened from History (`fromHistory` in HomeScreen)
- 2026-11-14 · frontend agent · UX fix spec batch d: lede names the limit and this browser; empty and storage states get the filled "Analyze a video"
- 2026-11-14 · frontend agent · UX fix spec follow-up: the shared-link effect no longer clears `fromHistory` (lint: setter used before its declaration); the next submit clears it
2026-11-14 · frontend agent · paid saved history: while the account saves runs (or the plan ended) History lists the account's runs with Load more, browser-only runs in a quieter second group, no filters/search/sort; free and anonymous unchanged (see saved-history.md)
- 2026-11-20 · Claude (frontend agent) · History: account-owned rows (`owner` `user:*`) leave this device on every sign-out path; anonymous and legacy rows stay; "Remove from this device" on browser-only cards; `HistoryStore.remove`/`removeOwnedBy`; owner taken from the request (`sendAs`); stale useMediaQuery reference marked superseded
- 2026-11-20 · Claude (frontend agent) · update-only follow-up writes (`HistoryStore.update`), creates only for the signed-in account (`mayCreate`), cross-tab sign-out heard via `storage`, double sweep on sign-out, `forgetRun` failure clears the tombstone, Plus "Remove this browser's copies"; remaining gap: per-tab tombstones
- 2026-11-21 · Claude (frontend agent) · submitting tab retries its own failed create (in-memory `unfiledCreates`, `mayCreate`-checked); copies removal scope stated (listed saved runs) and Privacy softened; `ANONYMOUS_OWNER` moved to domain
- 2026-11-21 · Claude (frontend agent) · sign-out hides account rows instead of deleting them (viewer filter on list and open, guarded updates, per-viewer cap, reconcile on sign-in); only account deletion and a closed-hold sign-out remove that account's rows
- 2026-11-26 · Claude (session ccr-3d42b168) · `slide_count` on run, summary, record and saved source; slides badge on the poster
- 2026-11-27 · Claude (frontend agent) · `HistoryRecord.slides` (carousel slide pictures as Blobs, browser-only, no schema bump); reopened from History as data URLs
- 2026-11-27 · Claude (frontend agent) · list titles: yt-dlp's "Video by <user>" reads "Photo by" / "Post by" from the record's slide facts (`sourceTitle`); records without them unchanged
- 2026-11-27 · Claude (frontend agent) · poster drops the centre play disc for photo-only posts (`hasNothingToPlay`: all slide kinds image, or `slide_count` 1 when kinds are unknown); `HistoryEntry.slide_kinds` from the record
- 2026-11-27 · frontend agent · `HistoryRecord.byok` (filed at submit from `CreatedRun.byok`) and `HistoryRecord.usage` (from the complete poll); store keeps usage only on `byok === true` records; no schema bump, old records read as not own-key
- 2026-12-05 · frontend agent · slide pictures: "Never sent anywhere" reworded to "Never uploaded to the server"; a reopened run's pictures go out only in the user's own Share and Download (owner decision 2026-12-05). Doc only
- 2026-12-27 · Claude (project thread) · toolbar card with tinted pills and green selection, smaller posters (up to 6 across), summary under the title, no play disc, quieter remove and delete, centered empty states (owner)
- 2026-12-27 · Claude (project thread) · the filter bar is shared (`HistoryControls`, `useHistoryView`) with the saved page, see `saved-history.md` (owner)
- 2026-12-27 · Claude (project thread) · latest run on a large card, grid or list switch, filter kept after opening a run, Laws of UX pass (owner)
- 2026-12-27 · Claude (project thread) · the filter bar is plain tabs, no card and no green (owner)
- 2026-12-27 · Claude (project thread) · the large card keeps the newest finished run while others are processing; History follows unfinished runs by itself; shorter line under the title when signed in (owner)
- 2026-12-27 · Claude (project thread) · signed in, the account's saved runs show for free accounts too, with a counter in place of "Your last 20 runs on this device." (saved-history.md); that line stays only where the server saves nothing (owner)
- 2026-12-27 · Claude (project thread) · the large card goes by finish time (`finished_at`), not start time (owner)
- 2027-01-02 · Claude (project thread) · a run whose start was never answered here (app closed or connection dropped first) is looked up on the next load and filed
