# Release notes / version log panel

Shows the "Releases" view (`/app?view=releases`): one line per released
version, newest first. Reached from the footer, or the More sheet in the
installed app; not in the menu since 2026-12-27. The
current layout is "One line per version" below.

**Why this comes from our own backend, not GitHub and not a static file**: GitHub
limits unauthenticated calls to a few per hour and IP (and the repo was private
when this was built, so they 404'd; it is public now). A token cannot ship
in client-side JavaScript — so the read has to happen somewhere that can hold a
credential.

For a long time that place was CI: the job that publishes the release already
holds the ambient token every GitHub Actions run gets for free, so it wrote the
answer into `frontend/public/releases.json` and **committed it back to `dev`**,
and the browser read it same-origin. That bot commit is what forced the move.
GitHub does not trigger workflows for `GITHUB_TOKEN` pushes, so the commit
carried no checks, and Railway's `Wait for CI` then either deployed it ungated
(no PR open) or skipped the deploy entirely (PR open, checks stuck at
`action_required`) — see `../railway-environments.md`.

The read now happens server-side, in `GET /api/releases`
(`../backend/releases.md`). The token stays on the server, the client asks its
own backend, and nothing writes to git. The trade is that the tab is no longer
same-origin: it depends on the backend being reachable and on `ALLOWED_ORIGINS`
including the frontend's origin, the same as every other API call this app
makes.

**Files**
- `frontend/infrastructure/versionLogGateway.ts` — `FetchVersionLogGateway`, does `fetch("${API_BASE_URL}/api/releases")` and maps the endpoint's snake_case rows (`published_at`) to `VersionLogEntry`'s camelCase (`publishedAt`), so `domain/` never sees the wire shape. A body whose `releases` is not an array is rendered as empty rather than raised as an error.
- `frontend/application/useVersionLog.ts` — fetches on mount; owns the retry (an `attempt` counter the effect is keyed on, mirroring `useRunHistory`).
- `frontend/components/panels/VersionLogPanel.tsx` — renders loading/error/empty/list states.
- `frontend/components/releases.ts` — pure helpers: which releases become rows, and in what order.
- `frontend/components/releaseNotes.ts` — the plain line per version, written by hand.
- `GET /api/releases` — the producer, documented in `../backend/releases.md`. Reads GitHub with a server-held token, caches 300s, serves the last good answer if a refresh fails, and returns `{"releases": []}` rather than an error when no token is configured.

**Shared with** `frontend/infrastructure/updateCheck.ts` (native-Android in-app
update banner), which reads the *same* endpoint for its `latest` field. The two
consumers used to read two separate CI-written static files
(`releases.json` and `version.json`); one endpoint now answers both, and the
`releases[]` / `latest` split in the response is exactly that division —
`releases[]` is the changelog this panel renders, `latest` is the single build
number an installed APK compares itself against.

**Design status — superseded the same day by the boards (next section); kept for history.** *(Historical:)* No shot draws
this page, so it is built in the ApiKey board's language: the same centred
43.5rem column (`.releases`), serif `.view-title` "Releases" and the lede "What
changed in each version of VideoLens. Each one opens on GitHub.", then
`ul.release-list` of hairline-ruled rows. Each row is one `<a.release-row>`
(new tab, sr-only "(opens on GitHub in a new tab)", min-height 4rem): name
(600, wraps), `tag · <time>` meta via `formatDay` (`components/format.ts`,
"Oct 30, 2026"), and a lucide `ArrowUpRight`. Hover (pointer devices only)
recolours the name to the accent and nudges the arrow 2px up-right. There is
**no "Latest" badge**: `/api/releases` does not promise an order, and a badge
on the wrong row is worse than none. The Terminal-era `.h-text`/`.h-sub`/
`.surface`/`.pane` vocabulary is gone; loading/empty are `.pending-note`
lines in `.view-state`, the error keeps `.error-inline` with its retry.

## One line per version (owner, 2026-12-27, current)

The owner picked this from seven designs ("Occam's razor", option D). Each row
is the version in serif, one plain line on what changed, and the date, with a
hairline under it. The newest version is in the accent. The whole row links to
that version's notes on GitHub (new tab, said in sr-only text). On a phone the
line sits under the version and date. The page runs the nav's full content
width, and seven rows fit a 1529 x 726 window without scrolling.

- **Adding a version: write its line in `releaseNotes.ts`** in the same pull
  request that bumps `package.json`. The endpoint has no release text, and
  GitHub's notes are pull request titles. A version with no line shows "See
  what changed on GitHub.", which is also what an installed app shows for a
  release newer than itself.
- **One row per version** (`listVersions`). Each build publishes a release, so
  2.5.0 has four; the newest build gives the row its link, the first build its
  date (the day the version came out, so a rebuild never moves it; Max,
  2026-12-27). `dev-`
  tags (builds from the dev branch, up to 2.1.0) are left out.
- **The sentence under the title** says "You're on the latest version, X." only
  when that is true. Behind the newest release it is "You're on version X. The
  latest is Y."; ahead of it, or while loading or failed, "You're on version X."

## Layout — `design/phase4-boards/Releases*.png` (2026-11-01, superseded 2026-12-27)

Lede: "What changed in each version. You are on version X." — X is
`NEXT_PUBLIC_APP_VERSION`, inlined by `next.config.mjs` from `package.json`'s
`version` (the field Android's versionName also reads); if it is ever absent the
second sentence is dropped rather than guessed. Then `ol.release-list` of
white `.release-card`s (16px apart; 28px padding from 40rem, 20px on phones):
`h2.release-title` "Version X.Y.Z" in Newsreader 26px, a **Latest** pill
(`.release-latest`, accent-strong on accent-soft) on the first card, and the
date (`formatDay`, muted 14px).

- **Order and Latest are decided client-side** in `components/releases.ts`
  (`orderReleases`): publish date newest first, semver as the tie-break, API
  order last; undated rows sink. The backend passes GitHub's order through
  without promising it, so the badge is only placed after this sort.
- **Version** comes from the tag (`v2.1.1-build412`, `dev-` prefix allowed,
  bare `v2.1.1`), else from a version in the name; with neither, the card
  title is the release name.
- **Deviation: no bullet notes.** The boards draw each release's changes as
  bullets; `/api/releases` returns name, tag, date and url only — no body —
  and the backend is out of scope for this pass. Each card instead shows the
  release name when it says more than the version (`releaseSubtitle`) and a
  "Read the notes on GitHub" link (`.release-link`, ArrowUpRight, new tab,
  sr-only note). Adding `body` to the endpoint would let the cards render
  the boards' bullets.
- The boards' "Sample entries, for layout only." caption is a board
  annotation and is not rendered.
- The earlier hairline-row classes (`.release-row/.release-item/.release-name/
  .release-arrow/.release-meta/.release-text`) are deleted.

## The error state — `.error-inline` with a retry

`useVersionLog` sets its one error string when the `fetch` of
`/api/releases` rejects or answers non-2xx: the device is offline, the backend
is down or unreachable, or the origin is not in its `ALLOWED_ORIGINS`. (Before
2026-08-29 the same string covered a same-origin `fetch("/releases.json")`
failing because the device was offline or the manifest was missing from the
build.)

That state has now been on all four rungs of the ladder `globals.css` documents
above `.pending-note`, so the reasoning is worth writing down once.

- It started as `.error-block` — the one bordered object in a boxless system,
  which the locked mockup draws exactly once, for a *failed run*, around a bold
  lead, an explanatory paragraph and a retry button. Around a single bare `<p>`
  it wore full-view weight plus the dead space `p:last-of-type` reserves for the
  button that wasn't there.
- It was then demoted to `.pending-note`, deliberately as a stopgap: the rung it
  wanted did not exist yet and that agent was correctly barred from adding CSS.
  The cost was measured rather than assumed — a rejection on plain
  `.pending-note` is **5.26:1** light / **5.53:1** dark against paper, *lighter*
  than the neutral copy beside it, so a failure read as a footnote.
- It is now **`.error-inline`**, the panel-scoped failure region, **and it is
  that rung because it now carries a retry.**

**Why not `.error-note`,** the rung below, which would also have fixed the
contrast. Read literally, `.error-note` is defined as a rejection sitting
*beside the control that caused it* — which is why it needs no box and no
recovery control of its own (`UploadForm`'s terms note is the shape it was
written for). Nothing here was user-triggered; the fetch happens on mount. So
`.error-note` describes this state no better than `.error-inline`-without-retry
does. Both rungs were a fit only if something changed, and the honest change is
the one that supplies what was actually missing: **recovery**. The named cause
is being offline, and being offline ends. Before this, the only way back was a
full reload or the accident of switching tabs and back (which remounts the panel
and refetches) — a path the user has to discover rather than one the app offers.

The second argument is consistency. Releases and History are the same object one
tab apart: a fetch-on-mount gateway list with loading / empty / error / list
states. `HistoryPanel` already renders `.error-inline` with a
`.btn .btn-secondary` retry. Two identical shapes with different recovery
affordances is exactly the drift the written-down ladder exists to stop.

**`role="alert"`, not `role="status"`.** The earlier `status` was justified by
"nothing is lost and there is nothing to act on"; the retry retires the second
half of that, and `HistoryPanel` — same object, same region, same control — is
already `alert`. Both roles are implicit live regions; `alert` is assertive,
which costs nothing here because the region appears on tab-open rather than
mid-reading.

**The retry mechanics are `useRunHistory`'s, deliberately.** The effect is keyed
on an `attempt` counter so `retry()` re-runs the mount path rather than a second
async callback that has to be kept in step with it. While a request is in flight
the button reads "Retrying…" and is marked `aria-disabled` — **not** `disabled`,
because a focused element that becomes `disabled` is blurred to `<body>` and a
keyboard user loses their place. The double-submit guard lives in the hook. The
error stays on screen during a retry (no flip back to "Loading…") so the control
the user is standing on survives a second failure.

**Known gap this does not fix.** `FetchVersionLogGateway` throws a plain
`Error` for both a rejected `fetch` and a non-2xx, so the hook writes one
generic string ("Could not load the releases."; was "…the version log." until 2026-11-14) rather than the honest
wording `useRunHistory` gets from `NetworkError` / `ApiError` (see
`run-history.md`). Still open after the move to `/api/releases`: the endpoint
swap was deliberately kept behaviour-neutral, and `capabilitiesGateway.ts` is
the sibling to copy when someone closes it. It also means retry is offered for
causes it cannot fix — a backend with no GitHub token, or an origin the backend
does not allow — which is the same trade `HistoryPanel` already accepts for a
repeatable 5xx, and is why repeated failure is designed to leave the control in
place rather than to promise success.

**Empty is not an error.** A backend with no `GITHUB_TOKEN` configured answers
`{"releases": []}`, which renders the empty state, not the error state. That is
deliberate and matches what the static file did before CI had ever written to
it — "nothing to show" is a real answer for a changelog.

**Tests**: none — this is a static file maintained by CI shell/Node, not
application code with meaningful unit-testable logic. See `run-analysis-hook.md`
for the project's general test-coverage stance on frontend gateways.

All four panel states have been exercised in a real browser (Playwright/Chromium
against the static export, the response **forced** with `page.route` rather than
reasoned about) at 1440x900 and 390x844 with `hasTouch`, light and dark. That
run predates the move to `/api/releases`, so the route it intercepted was
`/releases.json`; the panel, the hook and the four states are unchanged, but
anyone re-running it must now intercept `${API_BASE_URL}/api/releases` and
return the endpoint's snake_case shape:

- error region `role="alert"`, 2px `--color-danger` left rule, 0.8rem (12.8px)
  body text; zero `.error-block` and zero `.error-note` in the view
- contrast from painted sRGB (computed style returns `lab()` for these tokens,
  so each colour is repainted as a swatch and the pixel read back): region text
  **10.80:1** light / **10.83:1** dark, danger rule **6.89:1** / **6.99:1** —
  versus the 5.26 / 5.53 the same sentence measured on `.pending-note`
- retry button **107.9 x 44.0** under `pointer: coarse` (exactly 44, i.e. the
  `.btn` `box-sizing` fix holds here too — 66.8 would be the regression) and
  42px on desktop; horizontal overflow 0 everywhere
- retry recovers: one failed fetch, then a fulfilled one, renders both fixture
  rows; during flight the label is "Retrying…" with `aria-disabled="true"`, no
  `disabled` attribute, and focus stays on the button
- retry that fails again: focus still on the button, label back to "Try again",
  `aria-disabled` cleared, error still on screen; a second click while busy is
  swallowed by the hook's guard
- loading and empty are unchanged and stay visually distinct — muted
  `.pending-note` at 11.84px, no rule and no control

One trap worth recording for the next person who does this: the service worker
precached `/releases.json`, and a SW-served fetch bypasses Playwright's
`page.route` entirely. The first load is uncontrolled so the forced failure
works, but the *retry* silently hit the real file and the test looked like the
retry did nothing. Contexts must be created with `serviceWorkers: "block"`. The
cross-origin `/api/releases` call is not precached, so the specific trap is
gone — but `serviceWorkers: "block"` stays the right default for this harness.
Separately, `next.config.mjs` currently sets `output: "standalone"`, so
`next start` cannot serve this build (it logs the warning and 500s on the RSC
routes) — the export in `out/` served over a plain static server is the working
harness.

## UX fix spec 6.3 (2026-11-14, superseded 2026-12-27)

The Releases lede is "Each version and its date. Release notes open on
GitHub." followed by the existing " You are on version X.Y.Z." when the build
knows its version.

## Changelog

- 2026-08-15 · frontend agent · ported VersionLogPanel by analogy — no drawn spec, needs a design review pass
- 2026-08-15 · frontend agent (error block weight) · demoted the error state from .error-block to a role="status" .pending-note, matching its loading/empty siblings
- 2026-08-15 · frontend agent (version log error) · promoted the error state to `.error-inline` and gave `useVersionLog` a real retry (attempt counter + `retrying`), so it earns that rung rather than borrowing it; `role="status"` → `role="alert"`
- 2026-08-15 · main session · updated release-manifest ownership after the Android dev workflow was split from monolithic CI
- 2026-08-15 · main session · updated the release-manifest workflow path to the descriptive naming convention
- 2026-08-29 · frontend agent · repointed the panel's gateway from the CI-committed `/releases.json` onto `GET /api/releases`; `StaticVersionLogGateway` → `FetchVersionLogGateway`, snake_case→camelCase mapped at the adapter boundary
- 2026-11-01 · frontend agent (Phase 4) · restyled as the editorial Releases page (view-title + lede, hairline release rows with ArrowUpRight, `formatDay` dates replacing `formatDate`); no board, built in the ApiKey board's language; no Latest badge (endpoint order not guaranteed)
- 2026-11-01 · frontend agent (Phase 4, boards) · rebuilt as per-release cards to design/phase4-boards/Releases*.png: "Version X.Y.Z" serif title, Latest pill on the newest, date; client-side newest-first sort (components/releases.ts) because the endpoint does not guarantee order (supersedes the earlier "no Latest badge" call); lede names the running version via NEXT_PUBLIC_APP_VERSION from next.config.mjs; no bullet notes (endpoint has no body) — release name + GitHub link instead
- 2026-11-14 · frontend agent · error string "Could not load the releases." (UX fix spec batch a)
- 2026-11-14 · frontend agent · UX fix spec batch e: Releases lede says what the list holds and where the notes open
- 2026-12-27 · cloud session · one line per version instead of a card per build (owner's pick, option D): `releaseNotes.ts`, `listVersions`, whole-row links, full content width; the version sentence only says "latest" when it is
- 2026-12-27 · Claude (project thread) · reached from the footer, no longer in the menu (Max)
- 2026-12-27 · Claude (project thread) · Back link above the title in every shell (Max)
- 2026-12-27 · Claude (project thread) · each version shows the day it first came out, not its latest rebuild (Max)
- 2027-01-01 · Claude (code review fixes) · the repository is public now; says why the backend still does the read
