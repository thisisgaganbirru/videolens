# Landing page and the `/app` route (Phase 5c)

The tool moved from `/` to `/app`. `/` is now a landing page for people who
arrive from a browser. The installed app (PWA standalone or Capacitor) never
shows it: it goes straight to `/app`.

Boards: `design/shots/Landing.png` (phone, 390) and `LandingWeb.png` (desktop, 1280).

## Files

| File | Role |
|---|---|
| `frontend/app/page.tsx` | `/`: inlines `LANDING_REDIRECT_SCRIPT`, then `<LandingScreen />`; imports `landing.css` |
| `frontend/app/app/page.tsx` | `/app`: the tool (Suspense, fallback `<HomeScreen activeTab="analyze" />`, then `<RoutedHomeScreen />`), plus the 5d splash and Welcome (see `first-run.md`) |
| `frontend/components/LandingScreen.tsx` | Server component: hero (two buttons since 2026-12-27; a paste box for one round before), sample card, said / on screen, How it works + What you get (`.landing-pair`), What it’s good for (`USES`) + Works with (`.landing-pair--paper`), the AI assistant card, Questions (`FAQ`), closing block (one "Start analyzing" button), footer |
| `frontend/components/LinkStart.tsx` | Client: the platform pages' paste box (top and closing block); props for the label, placeholder, next line and a screen-reader-only label; ids from `useId`. Not on the home page since the two buttons came back |
| `frontend/components/ClosingBlock.tsx` | The closing block that ends the home and platform pages: centred question on a full-width tint band down to the footer (`.landing-close`), with either one button (`start`, the home page) or a second `LinkStart` (`field`, screen-reader-only label, the platform pages) |
| `frontend/components/SaidAndShown.tsx` | Server: "It reads the screen as well as the sound", two columns read from `SAMPLE_ANALYSIS` (2026-12-27) |
| `frontend/components/PlatformLinks.tsx` | `PLATFORM_PAGES` and the `MoreLink` card, shared with the platform pages (2026-12-27) |
| `frontend/application/useScrollEdges.ts` | Shared hook: which ends of the sample's tab row have more (edge fades) |
| `frontend/components/SampleResult.tsx` | Client: the sample results card with working ARIA tabs (TL;DR, Notes, Transcript, On-screen); takes a `timeline` slot under the title |
| `frontend/components/SampleTimeline.tsx` | Server: the sample's length and three marked moments, read from `SAMPLE_ANALYSIS.transcript_segments` (2026-12-27) |
| `frontend/components/LandingAllowance.tsx` | Client: the two allowance lines under the hero actions (fallback prerendered; server numbers after the reads) |
| `frontend/application/accountAllowance.ts` | `ACCOUNT_FREE_RUNS_PER_DAY` (plain module, readable from the server-component landing; the name in this row was `_PER_MONTH` until 2026-12-27, stale since 2026-11-14) |
| `frontend/app/landing.css` | Landing-only styles, unlayered; `:root[data-redirecting] body { visibility: hidden }` |
| `frontend/application/landingRedirect.ts` | `LANDING_REDIRECT_SCRIPT` (inline, blocking) and `TOOL_QUERY_PARAMS` |
| `frontend/application/useMainTab.ts` | `APP_PATH = "/app"`, `isAppPath()`, `mainTabHref(tab, base)`; `goToMainTab` pushes onto `/app` |
| `frontend/components/AppNav.tsx` | Brand is a link in a browser tab, a static `<span>` in the installed shell (CSS picks one); `landing` prop. The link goes to `/`, or to Analyze (`/app`, the Analyze tab's own click) when a session is stored (2026-12-27) |
| `frontend/app/tokens.css` | `--color-band` / `--color-band-ink` for the platform pages' closing band; `--color-band-green*` for the How it works band |
| `frontend/app/globals.css` | `.faq-list`: the questions list, shared with `/mcp` (2026-12-27) |

## Redirects on `/` (before paint)

`LANDING_REDIRECT_SCRIPT` runs inline in the **root layout's `<head>`**
(`app/layout.tsx`, concatenated after the theme, shell and session-stamp scripts), before
anything paints. Until refinement 1 it was rendered by the landing page itself;
a client-side navigation to `/` then made React re-create the `<script>`, which
never runs and logs "Encountered a script tag while rendering React component".
The head is only hydrated, never re-created, so the script now gates itself on
the path instead. The `data-redirecting` hide rule moved from `landing.css` to
`globals.css` for the same reason (it must apply on any document). It sets `<html data-redirecting>` (which hides the body)
and calls `location.replace()`, so no history entry is left behind:

| Arrives at | Goes to | Why |
|---|---|---|
| `/?view=X` (old tab URLs, old bookmarks, old shortcuts) | `/app?view=X` | The tabs live on `/app` now |
| `/?share-target=1&…`, `/?url=…`, `/?text=…`, `/?title=…` | `/app` + the same query | Share links from older installs, which still have the old `share_target.action` |
| `/` in the installed shell (`data-shell="app"` or Capacitor native) | `/app` + the same query | The installed app is the tool, not a website |
| `/` in a browser with a session stored (`<html data-session>`, 2026-12-27) | `/app` + the same query and hash | Owner: people who have signed in go straight to Analyze |
| `/` in a browser | stays, shows the landing | |

The installed check is repeated once at `DOMContentLoaded`, because the shell
script in `app/layout.tsx` does the same (Capacitor's bridge can arrive late).

`TOOL_QUERY_PARAMS = ["view", "share-target", "url", "text", "title"]`. Any
other query (`?utm_source=…`) stays on the landing, unless a session is stored.

### Signed-in visitors skip the landing (2026-12-27)

Owner: someone who has signed in in this browser should not see the home
page again; `/` takes them straight to Analyze.

- **How it knows.** `SESSION_INIT_SCRIPT` (`infrastructure/authSessionStamp.ts`)
  stamps `<html data-session>` when the provider's storage key is present.
  It now runs before the redirect, which reads the attribute. Presence only:
  the token is never read. No cookie, no server change. With sign-in
  unconfigured the stamp script is empty, so nothing changes.
- **Only `/`.** Every other route (`/mcp`, the three transcript pages,
  `/privacy`, `/terms`, `/contact`, `/oauth/consent`, `/app?view=releases`)
  stays open to signed-in people.
- **No flash, no history entry.** The same `data-redirecting` +
  `location.replace` as the other rules. Measured on :3005 with CDP lifecycle
  events: the `/` document records no paint event at all, `/app` paints;
  history holds `/app` only, and Back from it goes to the page before `/`.
- **Client-side navigation** never runs the script, so the brand link
  (AppNav) follows `useStoredSessionHint()`: signed in, it is the Analyze
  tab's own link (same href, same in-place switch on `/app`, nothing at all
  on Analyze itself, so a run or a typed link is left alone); otherwise `/`.
  Prerendered as `/`; only the href changes after hydration. A click before
  hydration is a full load of `/`, which redirects. The hint also listens to
  `storage` (another tab signing in or out) and `pageshow` (back/forward
  cache). `aria-current="page"` stays only on the signed-out landing.
- **404.** Its "Home page" button is hidden while `data-session` is set
  (`globals.css`, next to the installed shell's rule); "Open the app" stays.
- **Back to an already loaded home page** after signing in (home page, then
  Account by client navigation, sign in, Back): left as is. The page shows the
  landing with the brand link already pointing at Analyze. Replacing it with
  `/app` would not trap Back either (a replace leaves no entry), but it could
  only happen after paint, as a visible jump, on a page the person just asked
  to go back to. Their next full load of `/` goes to Analyze.
- **Expired or broken session.** Never a loop: nothing on `/app` sends anyone
  to `/`. Expired with the provider reachable: one hop to `/app`, the provider
  drops the session, Account shows the sign-in form, and `/` shows the landing
  again. Provider unreachable: they land on Analyze, which works as usual;
  the provider retries the refresh for about 25 seconds (Account says
  "Loading…" meanwhile), then the bar shows "Sign in" and Account shows "We
  can’t confirm your sign-in right now" with Retry and Continue signed out.
  A stored value the provider cannot read goes straight to that card. In both
  cases `/` keeps going to `/app` until Retry or Continue signed out settles
  it.
- **Signed out**, here or in another tab: the stored session is removed, the
  brand link goes back to `/`, and `/` shows the landing.
- **Unchanged:** search engines (no stored session; the prerendered HTML is
  the same, only the head script's text differs and the build hashes it for
  the CSP), the installed app, old `/?view=` links, the Google return
  (`/app?view=account&code=…`) and Stripe's (`/app?view=account&billing=…`).

### Capacitor: extensionless paths

The static export (`CAPACITOR_BUILD=true`, `output: "export"`, no
`trailingSlash`) writes `/app` as `out/app.html`. Capacitor's Android local
server serves `index.html` for a path it cannot find, so a request for `/app`
would get the landing page back. The same script handles that: if the landing
page is running at a path other than `/` or `/index.html`, and that path is one
of `/app`, `/mcp`, the three platform pages, `/privacy`, `/terms`, `/contact`, `/offline`, **and** Capacitor reports native
**and** the origin is `localhost` with no port (the asset server; live reload
on `http://localhost:3005` and `next start` never take this branch), it replaces the location with
`<path>.html` plus the query and hash. `isAppPath()` accepts `/app.html`, and
`goToMainTab` keeps whichever spelling the page is on, so tab switches stay on
`/app.html` there. This also covers `/privacy` and `/terms` in Capacitor, which
had the same problem before.

**Unknown paths in the installed app (refinement 8, NF-01).** The asset server
answers *every* extensionless path it has no file for with `index.html`, so
`/nope`, `/nope/deeper` or `/app/zzz` used to show the landing page, dock and
all, at the bad address (android-66, API 35; `out/404.html` never loaded). The
same branch now sends any such path to `/404.html` (the export's not-found
page, from `app/not-found.tsx`; constant `NOT_FOUND_DOCUMENT`). The test is the
asset server's own rule: it substitutes `index.html` only when the last path
segment has no `.`, so on the asset-server origin with native reported:

| Path (trailing `/` ignored) | Result |
|---|---|
| `/`, `/index.html` | rule 2 below (to `/app`) |
| `/app`, `/mcp`, `/privacy`, `/terms`, `/offline` | `<path>.html` + query + hash |
| any other path whose last segment has no `.` | `/404.html` (query and hash dropped) |
| last segment has a `.` (`/app.html`, `/404.html`, …) | nothing: the real file is running |

The last row is also what keeps `/404.html` from looping. A dotted path with no
file (`/nope.txt`) gets an empty 404 from Capacitor and no document runs, so it
cannot be caught here. Web is unchanged (no native report, or a port): a browser
tab, `next start`, a static host and live reload all keep their own 404
handling. On the 404 page itself "Go to the home page" is hidden in the
installed shell (`.not-found-action--web`): the home page is the landing, and a
client-side navigation to `/` would render it without this script.

**Not verified on a device.** Agents do not run the native build. See Known issues.

## Content and honesty

The copy claims only what the app does today:

- The free-run line under the hero actions (`LandingAllowance`). The
  prerendered HTML says "Free runs to start. No account needed.", true on any
  deployment; once the server has answered, it states the server's own
  numbers (free runs per device per day, video length). The only number not
  read from the server is the account allowance (10 a day since 2026-11-14,
  `ACCOUNT_FREE_RUNS_PER_DAY`), as everywhere else signed-out copy quotes it.
- What you get: the four result tabs, in the intake's own words (`.wyg-row`,
  `.chip`), so the two pages say it the same way.
- The details at the foot of "What you get" explain: files are deleted from the servers when a
  run finishes; History stays in this browser; when the free runs are used up,
  add your own Gemini key. All three are true (see `CLAUDE.md` "How a run
  flows", `run-history.md`, `byok-api-key.md`).
- No testimonials, user counts, logos or ratings. None exist.

## Where it differs from the boards

- **The foot of "What you get"** adds the History and own-key sentences. The
  board says only that files are deleted. The brief asked for those three
  points to be made, and this is the quietest place for them.
- **The sample card's tabs work.** On the board they are a picture. Here they
  are real ARIA tabs (roving tabindex, arrow keys, Home and End), because a tab
  row that does nothing when clicked reads as broken.
- **The nav on the landing** is the shared `AppNav` with no tab marked current.
  The brand carries `aria-current="page"` on `/`.
- **The dark closing band** is near-black in light mode as drawn. Dark mode has
  no board, so it uses the raised tint `#212522`. It is a card on the page, like
  the step cards, not a contrast band (1.23:1 against the dark paper).

## Chrome

The landing renders the shared chrome like every other route
(`project_shared_app_chrome`): `AppNav` at the top, `SiteFooter`, and
`BottomTabBar activeTab={null}` (hidden in a browser tab by CSS; the installed
shell never sees `/`). Top-bar links go to `/app`, `/app?view=history`,
`/app?view=api-key`, `/app?view=releases`. They are plain links on `/`, because
the tabs are not mounted there.

## Hero fills the first screen (desktop)

At `min-width: 60rem` and `min-height: 40rem` the landing section (the scroller
between the fixed nav and footer) becomes a `container-type: size` container.
`.landing` drops its top padding there, and `.landing-hero` gets
`min-height: 100cqb`, i.e. exactly the visible band, so "How it works" starts
below the fold instead of peeking in, cut off, above the footer. The intro and
card are centred vertically in it (`align-items: center`). No nav or footer
height is subtracted from `100dvh`. Shorter windows and phones keep the natural
height, so the CTAs are never pushed off-screen. Measured in dev (iframe
probes): 1366×768, 1440×900, 1920×1080 and 1024×700, hero = band and `#how`
below the band; 1280×600 and 390×844 unchanged.

### Narrow or short wide windows (2026-12-27)

Full test of ff69f82: around 1024px wide and short, the hero's text touched
the top bar, and at 640px tall "Start analyzing" sat under the footer. The
intro column beside the 30.5rem card is only 390 to 560px wide at 1024 to
1279px, so the 54px headline took three or four lines, and the hero had no
padding of its own; the sample card alone is about 508px, more than the
506px band at 640px tall. Rules on the home page's hero only
(`main[data-view="landing"]`, so the platform pages are untouched):

- 60rem to 79.99rem wide: gap between intro and card 3rem (was 4rem); the
  headline eases from 40px at 960px to the full 54px at 1280px
  (`clamp(2.5rem, 0.6rem + 3.6vw, 3.375rem)`: 46.5px at 1024, 49px at 1100,
  52px at 1180).
- 60rem to 79.99rem wide, or under 41.5rem (664px) tall, from 40rem tall:
  `padding-block: 1.5rem` on the hero. It is centred in the band, so this
  moves nothing that already fitted.
- Measured with classic scrollbars, two-button markup (top / bottom
  clearance of the hero text and card inside the band): 1024x700 29 / 29,
  1024x768 63 / 63, 1180x700 29 / 29. At 640px tall (1024, 1100, 1280) the
  card cannot fit with room to spare, so the hero keeps its natural height
  (about 556px): 24px under the bar, the buttons 75 to 110px above the
  footer, the card's foot under the footer until a scroll. Before: 0px under
  the bar at all three, and with the paste box the button 25px under the
  footer at 1024x640.
- 1529x726, 1440x900, 1366x768, 1280x720, 1920x1080, 768, 390 and 320
  unchanged: 0px in every hero rect, measured on the two-button markup with
  these rules and with them removed in the page, and earlier the same on the
  paste-box markup.
- The other full-band parts (said, the two pairs) were checked at the same
  sizes: their text keeps the sections' 44px padding from both edges; where
  the band is shorter than their content they grow to it and scroll. No
  change needed.
- A first pass also shrank the headline under 41.5rem tall and went to
  40px at 1024; with the two buttons the intro is shorter than the card at
  every size, so that was dropped.

### Very short wide windows (under 40rem tall, 2026-12-27)

Below 640px tall the full-band rules stop, and the page used to fall back to
the old 5rem top padding with the text centred beside the card: "Start
analyzing" went under the footer from about 600px tall at 1024 and 1093, and
from 580 at 1280 and wider. One block in `landing.css`,
`@media (min-width: 60rem) and (max-height: 39.99rem)`, home page only:

- `.landing` top padding 0 and the hero's 1.5rem padding, as at 640px.
- `.landing-intro` moves up with the window: `position: relative;
  top: max(100vh - 40rem, -2.5rem)`, 1px per px, at most 2.5rem (that lines
  it up with the card's top at 1024 and 1093). No effect on layout.
- `.landing-title`: the smaller of today's size and
  `max(2.5rem, 3.375rem + (100vh - 40rem) * 0.15)`, so it reaches the phone
  size (2.5rem) by about 547px tall.

Both equal their 640px values at 640px, so nothing jumps there (the buttons
move at most 2px per 1px of height). At 1093 the headline drops from three
lines to two near 570px, which moves the buttons 22px in one step: a text
reflow, as when the width changes. The card runs under the footer; the free
runs line under the buttons can too. Measured with classic scrollbars,
resizing one page:

| Width | Buttons fully visible down to | 16px clear down to | 540 / 500 tall |
| --- | --- | --- | --- |
| 1024 | 511 | 527 | 29 / -11 |
| 1093 | 490 | 506 | 50 / 10 |
| 1280 to 1920 | 475 | 491 | 65 / 25 |

Unchanged (0px, hero and every later part): 1529x726, 1440x900, 1366x768,
1280x720, 1920x1080, 1024x768, 1024x700, every width at 640, 768x1024,
390x844, 320x640, 844x390, and /tiktok-transcript at the short sizes.

`#how` now uses its natural content height, with a modest top inset and
scroll margin. The hero still fills the first desktop screen, but the process
steps no longer reserve another entire screen before the benefits.

## Landing clarity refinement (2026-11-14)

Codex's pass (ab351ad) made `#how` content-sized, put a reassurance line under
the hero actions and turned the "What you get" footnote into a three-part
definition list. The frontend agent's refinement on top kept those structural
changes and brought the new pieces into the editorial system:

- **Allowance line** (`components/LandingAllowance.tsx`, client). Replaces
  Codex's 600-weight ink "Free runs to start. No account needed." and the
  muted "Check your available runs and video-length limits in Analyze before
  you begin." (read as a disclaimer in Android QA). Two lines in the Analyze
  free-runs strip's own vocabulary: an ink-2 0.9375rem sentence with the count
  in a 600-weight ink `strong`, then a muted 0.875rem line.

  | State | Line one | Line two |
  |---|---|---|
  | Prerender, before the reads, server unreachable, limit off | Free runs to start. No account needed. | (blank, height reserved) |
  | Signed out, device allowance known | **3 free runs a day**, no account needed. | Videos up to 3 minutes. [Sign in] for 10 a day. |
  | Signed in, account allowance | **10 free runs a day** with your account. | Videos up to N minutes. |
  | Paid plan | **60 runs a day** on your plan. (2026-12-26; was 30, before that 100 a month) | Videos up to N minutes. |
  | Key saved in this browser | Runs use the Gemini key saved in this browser. | Videos up to N minutes. |

  "3 a day" and "10 a day" side by side make the two tiers read as two
  tiers (both daily since 2026-11-14, so signing in reads as more; the period
  word comes from the server's `period`, by plan when absent) (Android QA: newcomers saw 3 on Analyze and 10 on Account and could
  not tell which was true). Numbers come from the same reads `/app` makes:
  `useFreeRuns` (`GET /api/free-runs`), `useMediaLimits` (`GET /api/limits`,
  new `known` flag so a failed read never quotes the fallback minutes) and the
  auth gate (`useAccountEntry`); the "Sign in" clause shows only where sign-in
  is available and nobody is signed in. Line two has `min-height: 1lh` (2lh
  below 30rem, where it wraps), so filling it in moves nothing: measured
  allowance height identical before and after at 320, 390, 412 and 1536.
  Visiting the landing now issues the free-run device token (the same read
  `/app` makes on load).
- **Phone account entry.** Below 48rem the bar pill is hidden and the entry
  was only the last menu row. The inline ink "Sign in" link in line two is the
  phone's visible entry: a text link under the CTAs, not a third button, so the
  green "Start analyzing" stays the one call to action. Chosen over making
  "See how it works" an account button (it would lose the page's own
  explainer jump) and over a separate link line (repeats the tier sentence).
- **Nav label** "Get 10 free runs" (signed out), "Sign up free" from 48rem to
  50rem; see `auth-sign-in.md`, "Landing label, final".
- ~~**Details list** (`.landing-details`).~~ Removed 2026-12-27 with the
  lower row of "What you get"; its three facts are in the questions now (see
  "Website pass" below).
- `#how` keeps Codex's natural height (top inset `--space-lg`, scroll margin
  `--space-md`): "See how it works" lands the heading 24px under the bar and
  "What you get" starts 48px below the steps.
- The sample remains an illustrative, labelled example. No verified source
  video/result pair is in the repository; a real one needs owner-supplied media.

## Measured (2026-11-01, `next build` + `next start -p 3015`, Playwright, `/api/*` mocked)

- `/` at 1366×900 and 390×844, light and dark: no horizontal scroll; CTAs
  `/app`, `#how`, `/app`; "See how it works" scrolls `#how` into view; the
  sample tabs change on click and arrow keys.
- `/app`: the free-runs banner is there ("3 free runs left…", Add key →
  `/app?view=api-key`); tab switches push `/app?view=history`.
- `/?view=history` → `/app?view=history` (History); `/?view=api-key` →
  `/app?view=api-key`; `/?share-target=1&text=look https://youtu.be/abc` →
  `/app` with the field filled and the query stripped.
- Installed shell (`videolens_shell=app` override, and a fake Capacitor bridge
  with `isNativePlatform() → true`): `/` → `/app`. Chrome headless shell does
  not honour CDP `display-mode: standalone` emulation, so the real standalone
  media query was not exercised.
- Offline: see `legal-offline-routes.md`.

## Website pass (2026-12-27)

Owner-approved, from the UX audit. Measured on the dev server at 1440x900
(classic 15px scrollbar), 1024, 768, 390, 360 and 320, light and dark.

- **Edges.** `.landing` is the frame's content width (`--frame-content`, see
  `app-shell-layout.md`, "One frame, one narrow column"), so the hero, sample,
  steps, What you get, questions and band run 128 to 1312 at 1440, the nav's
  own content edges. Before: 169 to 1257 (the boards' 68rem plus a 48px
  inset), and 7px off-centre because of the scrollbar. The end margin is
  written out (`calc(100% - var(--frame-content))`): left implicit, Chrome
  counted the scrollbar into the scroller's overflow and the band scrolled
  15px sideways.
- **One inner inset.** `--landing-inset` (24px on phones, 32px from 48rem) is
  the padding of the sample card, every step card, What you get and the
  closing band. They had 20 to 48px each, so their text started on different
  lines.
- **What you get is the four outputs only** (owner, same day). The lower row
  (Your files, Your history, When today's runs are used), its hairline and
  `.landing-details` / `.landing-wyg-foot` are gone; the outputs stay one
  column on phones and two from 48rem. Nothing linked to the removed row; its
  one link (`/app?view=api-key`) is in the cost answer now. The interim
  "shared column lines" grid for the two rows was dropped with them.
- **Questions** (`FAQ` in `LandingScreen.tsx`), between What you get and the
  band: native `details`/`summary`, laid out exactly like `/mcp`'s (owner,
  2026-12-27; it was left-aligned): heading centred, list in the shared
  46rem column (`--column-width`) on the page's centre line. Both pages use
  one rule set, `.faq-list` in `globals.css`; the two copies
  (`.connect-faq`, `.landing-faq-list`) are deleted, and `.landing-faq > .landing-h2`
  only centres the heading. Measured, the two pages identical: 1440 list 352
  to 1088 (centre 720), heading text 641 to 799, 16px heading-to-list gap,
  rows 56px, open answer 352 to 992; 390 list 16 to 374.4, heading 134 to
  256. `/mcp` measured the same before and after.
  Each answer names its source in a comment beside it. The only number is
  `ACCOUNT_FREE_RUNS_PER_DAY`. Plus is not named: it is not on sale in
  production yet, so the answers say "if your plan saves it to your account",
  the wording the page already used. MCP is not mentioned.
  | Question | Answer (short) | Checked against |
  |---|---|---|
  | Which links work? | Public videos from YouTube, TikTok, Instagram and many other sites; not private videos or playlists; or an MP3, MP4 or MOV file | `README.md`, `docs/backend/media-validation.md`, `UploadForm.tsx`, backend `config.py` |
  | What does it cost? | Free runs every day without an account, N a day signed in; used runs come back every day; to keep going sooner, use your own Gemini key (link `/app?view=api-key`), where Google's prices and limits apply | `accountAllowance.ts`, `docs/backend/free-runs.md` (both counters per UTC day), `docs/backend/byok.md` |
  | Do I need an account? | No, you can analyze videos without one; signing in is optional and gives more free runs each day | `/privacy` ("Signing in is optional"), `docs/backend/free-runs.md` |
  | How long are my results kept? | Video deleted when the run finishes; result kept about an hour, or longer if your plan saves it to your account; History saves recent runs in this browser so you can come back anytime; link to Privacy | `/privacy`, `CLAUDE.md` (`RUN_TTL_SECONDS`), `historyStore.ts` |
  | What languages does it handle? | Transcript and on-screen text stay in the video's language; title, summary and notes always English | backend `gemini_engine.py` prompt |
- **Phone call to action** (`LandingStartDock`): removed later the same day
  (owner: "we don't need the sticky button"). See "Round six" below.
- **Stacked buttons share one width.** When the hero pair cannot share a row
  (the column is narrower than 21.5rem, the pair's own 340.4px rounded up), both take the
  column's width. A container query, so it follows the text size. Measured:
  320 both 288px, 360 both 328px (stacked before too), 390 unchanged on one
  row (156 + 172px). Height stays 50px, text one line.
- **Sample tab row** fades at the edge that has more (`useScrollEdges`, the
  same hook and mask as the results view; `results-view.md`). At 100% text it
  overflows below 360px: at 320 the end fades, and at the end the start fades
  instead.

## Deep green "How it works" band (2026-12-27, owner)

`#how` is now a band (`.landing-how`): `--color-band-green`, rounded like the
closing band, same outer edges (128 to 1312 at 1440, 16 to 374 at 390) and
the same `--landing-inset`. The steps are raised green tiles
(`--color-band-green-raised`), text and serif titles at the same sizes.
Tokens, contrast and why there are two bands: `design-direction-editorial.md`.
Spacing: 32px under the hero on desktop (the old padding is now margin
outside the band), 48px to What you get, like the band to the closing band.
"See how it works" lands with the band 24px under the scroller's top at
1440 and 19px under the nav at 390. Nothing on it takes focus. (The phone's
sticky button, with its 2px `--color-paper` ring over this band, was removed
in round six.)

## Sample timeline (2026-12-27, owner)

Between the sample's title and its tabs, outside the tab panels:
a slim track with three marks at their true positions over the video's
length, the length at its end, then the three moments as time and label in
tabular figures. All times come from `SAMPLE_ANALYSIS.transcript_segments`
(the `/app` sample): length is the last segment's end (0:52), moments are
the starts of segments 1 to 3 (0:07 "Rice first", 0:15 "Chickpeas in",
0:26 "Vegetables in", each said in that segment's line). Marks measured at
13.5, 28.9 and 50.1% of the track.

- Not a player: no button, no pointer, nothing focusable. The track and the
  length beside it are `aria-hidden`; screen readers get "Video length 0:52.
  Marked moments:" and a three-item list.
- `SampleTimeline` is a server component passed into the client
  `SampleResult`, so `sampleAnalysis.ts` (3.4KB source) is read at render,
  not shipped to the client. Checked on the dev server only (no production
  build was allowed): none of the 21 scripts on `/` nor the HTML contains a
  string found only in that file. Not added to the `/app` sample or to real
  results.
- The three moments are equal columns, so labels never meet; under 360px the
  gap and label size step down (8px, 12px) to keep each label on one line.
- Card height, all four tabs equal: 1440 508px, 1024 507, 768 452, 390 542,
  360 542, 320 595. The timeline adds 63px plus 16px margin. At 1440x900 the
  card ends at 714 and the hero still fills the first screen.
- `public/og/home.png` does not show the card; not redrawn.

## Round five (2026-12-27): paste box, said / on screen, full-width bands

**Measured** on a production build of this code (scratch clone, served on
127.0.0.1, free-runs count faked in the browser, no runs started):

- No sideways scroll: `scrollWidth - clientWidth` is 0 on the scroller, the
  frame and the document at 1440 (classic 15px bar), 1024, 768, 390, 360 and
  320, light and dark, on `/`, the three platform pages and `/mcp`.
- Band edges: sampled pixels at x = 0 and the last column (under the
  scrollbar too) are the band's colour on every band, at 1440 and 390,
  light and dark. Light: paper, tint, green, tint, paper, tint, paper. Dark:
  the same, with a 1px rule line on the green's top and bottom edges (the
  48px paper strips it had were removed on 2026-12-27).
- Headline: 1440 three lines (last line "and clean notes."), 1024 four
  (two words last), 768 two (four last), 390 three (three last), 360 and 320
  four (two last). No lone last word.
- Fold: 1440x900, box 592 to 644 and button beside it, footer at 843.
  390x844, box 412 to 464, button 472 to 524, footer at 771. At 320x640 the
  box shows but the button (540 to 592) sits under the footer (558); not
  asked for, noted.
- Allowance: no move when the count lands 1.8 s late (1440, 390, 320).
- Closing band button 156 x 50 at every width (padding 24px, nowrap).
- Hero submits (1440 and 390): a full link, one without `https://` and a
  caption with a link all open `/app` with the link filled in and the Terms
  box still ticked; no `POST /api/runs`. Empty shows the hint (not an
  alert); plain text shows the alert with `aria-invalid`.
- Phone dock (390, 320): hidden at the top, shown at How it works, hidden at
  the closing band, hidden again back at the top. Button 358 x 50 / 288 x 50.
- Focus: 2px accent outline on the box button, the file link (44px tall),
  the four link cards and the band button. Reduced motion: transitions off.
- Steps, old inset layout (tiles 32px in from the band) against now, width x
  height, gap 16px in both:

  | Width | Before | After | Lines (text) before / after |
  | --- | --- | --- | --- |
  | 1440 | 363 x 188 (160 to 1280) | 384 x 188 (128 to 1312) | 2,2,2 / 2,2,2 |
  | 1024 | 282 x 213 | 303 x 213 | 3,2,3 / 3,2,3 |
  | 768 | 204 x 296, titles on 2 lines | 225 x 245, titles on 1 (middle 2) | 5,3,4 / 4,3,4 |
  | 390 | 310 x 197/172/197 | 358 x 172 | 3,2,3 / 2,2,2 |
  | 320 | 240 x 197/229/197 | 288 x 197/172/197 | 3,3,3 / 3,2,3 |

  Same height or shorter at every width; no line gets longer.
- Screenshots (DPR 2, whole inner scroller): home-desktop, home-desktop-dark,
  home-phone, home-top, tiktok-desktop, kept outside the repo.

Owner brief after comparing the page with a test page. Order now: hero ·
said / on screen (tint) · How it works (green) · What you get (tint) · What
it’s good for (paper) · Works with (tint) · Questions (paper) · closing band.
Full-width bands alternate with paper so the sections tell apart.

- **Headline** "Turn any short video into a transcript and clean notes." The
  page title, description and link preview follow (`app/page.tsx`,
  `public/og/home.png`, `seo-and-discovery.md`). `og.png` (the site-wide
  fallback) still has the old line, which is still true; not re-rendered.
- **Paste box** (`LinkStart`, the platform pages' box with props) replaces
  the two hero buttons. Label "Paste a video link", button "Start analyzing"
  It opens `/app?url=…` like a share: the field
  is filled, nothing runs, the terms box keeps its remembered state. An empty
  submit shows a hint in the body colour, not red and not an alert: "Paste a
  video link here first. In most apps it’s under Share, then Copy link." A
  bad link still gets the error. Under the box: "Or add an MP3, MP4 or MOV
  file" (44px link to `/app`), then the allowance lines, unchanged (their
  reserved height is untouched). "See how it works" is gone: the next band
  is one scroll away.
- **Lede** no longer lists the four outputs (the headline names two,
  What you get all four): "Paste a public link from TikTok, Instagram, YouTube
  or many other sites. You also get the text shown on screen and a short
  summary." Sites: the "Which links work?" answer.
- **Said / on screen** (`SaidAndShown`). Two plain columns on the tint band,
  deliberately not a result: no tabs, no card, no title bar (the real result
  keeps screen text in its own tab, and the owner objected to an example
  that mixed them; the hero's sample card is unchanged). Lines and times are
  read from `SAMPLE_ANALYSIS`: the first four `transcript_segments` and all
  four `screen_text_segments`. The note "The oven temperature is never said.
  It is only on screen." was checked: "400°F / 200°C" (0:31) is in no
  transcript segment.
- **How it works**: only the background changed. The green runs the
  scrolling band's full width, square ends, through `.landing-bleed`: a
  spread `box-shadow` clipped to the section's height by `clip-path`, which
  is ink overflow and so cannot add sideways scroll (a wider box did: 15px at
  1440 with a classic bar). Steps, numbers, words and sizes as before. Their
  edges moved from 160 to 1280 at 1440 (inset 32px inside the old rounded
  panel) to 128 to 1312, the nav's content edges, like every other
  section's content now.
- **What you get** is a tint band instead of the rounded tint panel; the four
  rows are unchanged. `.landing-wyg` (the panel) stays for the platform pages.
- **What it’s good for**: four kinds of video, each naming only an output
  that exists. Not testimonials or usage data, so the heading does not say
  "people use".

  | Line | Checked against |
  |---|---|
  | Recipes: amounts and steps, even ones only shown on screen | `screen_text`, the On-screen tab |
  | Tutorials: commands and code from the screen as text you can copy | On-screen tab ("Text, code and charts from the frames"), Copy on a result |
  | Study: a short lesson as notes you can read again later | `markdown` notes, History in this browser (`historyStore.ts`) |
  | Research: quote what was said, with the time each line starts | `transcript_segments` |
- **Works with** (superseded 2026-12-27 afternoon, see "Works with, Stitch layout" below; kept for history): the three
  platform pages as link cards with their own one-liners (`PLATFORM_PAGES`),
  and a fourth card "Use it from your AI assistant" to `/mcp`: "Ask about a
  video in Claude Code, Claude Desktop, Cursor or Codex, with a free
  VideoLens account." Only the four apps `/mcp` sets up today
  (`app/mcp/page.tsx`, `ConnectSetup.tsx`, `docs/mcp.md`); not ChatGPT,
  claude.ai or phones (`docs/mcp-online.md` is not live). The account clause
  is there because MCP needs one (`docs/mcp.md`). Cards: `.landing-links` /
  `.landing-link` (were `.pp-more` in `platform.css`); one column on phones,
  two from 48rem, four from 60rem.
- **Dark mode**: the dark green was lifted (owner, 2026-12-27) to `#1A3D27`,
  tiles `#224931`: 1.29:1 against the tint, 1.58:1 against the page, same
  hue, so the bands touch in both themes with no line or gap. Before, at
  1.02:1, it had 48px of paper above and below (the pair 667px for a 592px
  band at 1529x726, two dark strips), then briefly 1px rule lines. Light has
  no line (10.2:1). Contrast on
  tint, computed: ink 15.02 / 13.20, ink-2 9.26 / 9.27, muted 5.27 / 5.70,
  accent icon 4.22 / 6.11 (graphic, needs 3). Surface link cards on dark
  tint are a faint step (1.13:1); their text carries them.
- **Spacing**: sections are `.landing-section` (48px top and bottom on
  phones, 64px from 48rem) and touch each other; the first band starts at
  the fold on desktop (the hero is still exactly the visible band) and 48px
  under the sample card on phones. The closing band follows the questions'
  own bottom padding.
- **Cut or merged**: the hero's two buttons (`.landing-actions` and its
  container query deleted); the output list in the lede; "See how it works";
  How it works' 32px inner inset. Not cut: the steps' words (the brief said
  only the background changes), What you get's four rows (the only place
  TL;DR and Notes are described), the questions.

## Round six (2026-12-27): smaller first screen, even tabs, round paste box

The owner found the page "enlarged" at their real window, 1529x726 at 125%
Windows scaling (dpr 1.25), and liked the result at 13:41 New York time;
the sizes below are frozen at that state.

| Value | 9a1132a | Now |
|---|---|---|
| Headline (`.landing-title`) | `clamp(2.5rem, 1.55rem + 3.6vw, 4.25rem)`, 68px, 3 lines at 1529 | `clamp(2.5rem, 1.55rem + 3.6vw, 3.375rem)`, 54px, 2 lines; phones 40px as before |
| Lede | "…YouTube or many other sites. You also get the text shown on screen and a short summary." 3 lines | "Paste a public link from TikTok, Instagram or YouTube. You also get the text on screen and a short summary." 2 lines, `text-wrap: pretty` |
| Hero left column at 1529x726 | 550px tall, eyebrow 21px under the nav | 420px, eyebrow 86px under the nav, allowance ends 86px above the footer |
| `.landing-section` padding | 48px phones, 64px from 48rem | 40px phones, 44px from 48rem |
| "It reads the screen…" | 577px at 1529; rows 12px above and below; head 12px over its rule; 24px above the columns and the note; note 2 lines | rows, head and gaps as in 9a1132a (cut to 8/8/16px at 13:40, put back at the owner's word: "that component it breaks"); note one line on desktop (no max-width); on desktop the section fills the band, see below |

Platform pages keep their own title size (`.pp-title`, 56px at 1529, 2 lines).

- **Sample tabs spread** (`.sample-tabs`, home sample and the platform
  pages' `ExampleResult`): `justify-content: space-between`, gap 8px
  (`--space-2xs`, was 1.25rem) as the least room. TL;DR starts on the card's inner left edge and On-screen ends on
  its right (902 and 1324 at 1529, inner 901 to 1325). Under 360px the labels
  are 14px and the least gap 4px so all four fit at 320 with no sliding (tabs
  41 to 279 in 40 to 280). 44px tall, the 2px green underline and the focus
  ring unchanged. The real result's tabs are left alone: `.tab-list` in
  globals.css is a left-aligned row, gap 1.75rem (1.25rem under 36rem), no
  wrap, sliding sideways with chevrons and an edge fade when it overflows.
- **On-screen tab** shows all four of the sample's screen lines (as in "What
  was on screen"); the card stays 508px on every tab at 1529.
- **Paste box** (`.link-start`, home and platform pages): field and button
  fully round (`--radius-pill`), 20px and 24px inner room at the ends.
  Analyze's own field keeps the control radius.
- **"The sample video from above."** (was "…, side by side.", wrong on phones
  where the lists stack).
- **Said / on screen rows line up** from 48rem: the grid has a heading row
  plus one row per line (`--said-rows`, set inline by `SaidAndShown` from
  the longer list), and each column and its `<ol>` are subgrids, so both
  lists end on the same hairline (row tops 859, 895, 947, 999, 1078 on both
  sides at 1529). Each column is still one `h3` and one `<ol>` in reading
  order; stacked on phones with natural rows. The quotes wrap with
  `text-wrap: balance`, so "salt." never sits alone ("…go in / the oven with
  olive oil, cumin and salt." at 1529 to 1024).
- **Desktop reads as screens** (inside the hero's `(min-width: 60rem) and
  (min-height: 40rem)` block): the hero, "It reads the screen" (`.landing-said`)
  and `.landing-pair` (a plain div round "How it works" and "What you get")
  are each at least `100cqb` tall, content centred; in the pair each section
  grows by the same share of the spare room, backgrounds edge to edge.
  Scrolled to each, its top meets the top bar and its bottom the footer
  (0.0px off at 1529x726, 1440x900, 1920x1080, 1366x768, 1280x720, 1024x768).
  Natural heights: said 513, pair 572 (592 band at 1529, 586 at 1280: both
  fit everywhere measured). `#how` and `#screen` drop the 5.5rem scroll
  margin there, so `/#how` shows the pair whole. Phones, tablets and short
  windows: natural heights, the pair does nothing. Sections after these
  unchanged (261, 374, 433, 114 at 1529).
- **Phone sticky "Start analyzing" removed** (owner). `LandingStartDock.tsx`,
  its CSS (`.landing-dock*`, `--dock-clear`) and every `data-landing-start`
  are gone; the hero's paste box and the closing band's button stay. No
  spacing had been added for it (it was zero height).
- **Footer ends the page on phones** (owner: "the footer is also sticking").
  Below 32rem `.page-end` is no longer sticky; see `app-shell-layout.md`.

Measured on the dev server (3005, API stubbed): at 390x844 and 320x640 on
`/`, the three platform pages, `/app`, `/app?view=history`, `/privacy`,
`/terms`, `/contact` and `/mcp`, the footer ends each page (bottom at 844 /
640 at the end of the scroll), no sideways scroll, nothing under it; a page
shorter than the screen (History, empty) keeps it on the bottom edge. Two
pages are only just taller than the screen at 390x844, so their footer starts
partly below it and scrolls up: `/contact` by 16px and `/app` by 46px. The
scroll range is the same with the footer set back to sticky, so the change
added no gap; sticky only hid that overflow. At 844x390 and 1529x726
it stays fixed under the scrolling band. Keyboard walk on `/` at 390: 22 stops,
all fully on screen.

## Works with, Stitch layout (2026-12-27, owner)

- **Works with** (tint band): the three platform pages as short cards,
  name and green arrow only, both centred (`MoreLink` without `text` adds
  `.landing-link--short`). Three across from 48rem, stacked on phones; 74px
  tall. On the beige band the white cards take `--color-border-strong` and
  `--shadow-card` (owner: the plain cards were "not that much clear"). One
  line titles at 1529, 1024, 390 and 320; at 768 (three 225px cards)
  "Instagram Reel transcript" and "YouTube Shorts transcript" take two.
- **Use it from your AI assistant** (paper section `.landing-ai`): one
  full-width card, the whole card a link to `/mcp`, on `--color-accent-soft`
  (the TL;DR / Notes chips' and key takeaway's green; dark mode takes the
  same token's dark value). `h2.landing-h2` (same size as the other section
  headings), the line "Ask about a video in Claude Code, Claude Desktop,
  Cursor or Codex, with a free account." in ink (shortened from "a free
  VideoLens account" so it stays one line at 1024: 642px in 674), and "See
  how to connect" with an arrow in `--color-accent-strong`, centred on the
  right from 48rem, under the line on phones. Accessible name reads heading,
  line, "See how to connect"; no nested links. Focus: 2px `--color-focus`
  ring, offset 2px. A hairline (`.landing-ai + .landing-faq`) separates it
  from Questions, both on paper.
- **Contrast** (computed, light / dark): card title on white 18.08 / 14.90;
  arrow on card 5.08 / 6.90; heading and line on the green 16.24 / 12.19;
  "See how to connect" on the green 6.64 / 9.34. The card edge against the
  band is 1.36 / 1.44: no border token reaches 3:1 on the tint without
  going to text colours, so the shadow and the white fill (1.20 / 1.13) carry
  the edge. A paper-background variant was shot (`after-works-paper.png`,
  CSS injected, not in the files) and not taken: it makes four paper sections
  in a row with only hairlines between them.
- `.landing-links--four` removed (nothing used it). The platform pages'
  "Also works with" is unchanged, sentences included.

## Lower page, one background per screen (2026-12-27, owner)

Order now: hero (paper) · said (tint) · How it works + What you get (green +
tint) · What it’s good for + Works with (paper) · AI card + Questions
(paper) · closing block (tint) · footer. Owner: after What you get the page
showed "a black background with only small height", then Works with in
another colour, small.

- **Second pair** `.landing-pair.landing-pair--paper` wraps `.landing-uses`
  and `.landing-works`; Works with lost `.landing-bleed` (no tint). In the
  desktop block (60rem wide, 40rem tall) it is `min-height: 100cqb` like the
  first pair, but the two keep their own height and sit together in the
  middle (`justify-content: center`, sections `flex: none`): splitting the
  spare room on one colour opened a wide empty middle. Between them, their
  section padding (44 + 44 = 88px). Phones and short windows: natural.
- **AI card did not fit that screen**: uses 261 + works 230 + AI 230 = 721
  for 592 at 1529x726, so it stays with Questions. No line between the
  card and Questions now (`.landing-ai + .landing-faq` removed); their
  padding is the space.
- **AI card** (owner): white like the Works with cards (`--color-surface`,
  `--color-border-strong`, `--shadow-card`), a green label "Works with
  Claude, Cursor and Codex" (`.landing-ai__label`, `--color-accent-strong`),
  the heading, and the line "Ask about a video in your chat. It needs a free
  account." (checked against `/mcp`: "Paste a link and ask", and "Yes, a
  free one is enough"). No accent bar or edge: a 3px green bar beside the
  text was tried and removed the same day (owner: "we don't need that"); the
  text starts at the card's own padding, in line with "See how to connect"
  on phones.
- **Closing block** `.landing-close`, one component `ClosingBlock.tsx`,
  shared since the same day with the three platform pages (their own
  question, their top box's placeholder and "Get transcript"; the old
  near-black `.landing-band`, `.landing-band-title` and `.landing-btn` CSS
  is removed, nothing else used it; `--color-band*` tokens stay for /mcp and
  the consent page):
  a full-width tint band (`.landing-bleed`) taken down to the footer (a
  negative bottom margin equal to `.landing`'s bottom padding), padding
  64px on phones and 88px from 48rem, heading centred in the closing
  band's serif size, the paste box centred under it (`LinkStart`, max 34rem,
  "Start analyzing", same empty hint as the hero, no file link or free-runs
  lines). Its label "Paste your video link" is screen-reader only
  (`labelHidden`, new optional prop) and differs from the hero's "Paste a
  video link" (platform pages: "Paste your TikTok / Instagram / YouTube
  link", `field.closingLabel`). 304px tall at 1529, 301 at 1024, 307 at 390 and 320. Tint over
  the near-black panel: every state of the box was already checked on tint
  tokens, and the panel would put the muted hint and the green focus ring on
  near-black.

Measured (headless Chrome against `:3005`, `/api/*` stubbed, no runs):

- Hero, said and first pair unchanged: 592 / 766 / 634 / 586 / 634 at
  1529x726, 1440x900, 1366x768, 1280x720, 1024x768, light and dark. The
  second pair is the same height as the band at all five, 0.0px from the bar
  and the footer. Natural: uses 261, works 230 (1024: 284 + 227); 390 and
  320: 630 + 393. AI section 230 at 1529, 367 at 390; Questions 433.
- No sideways scroll at 1529, 1440, 1366, 1280, 1024, 390, 320, both themes.
- Ids: no duplicates; the two fields have different ids and labels. Tab
  after the last question: closing field, "Start analyzing", footer.
- Both boxes at 1529, 1024, 390, 320, both themes: empty shows the hint
  (no alert) and keeps focus; "hello there" shows the alert with
  `aria-invalid`. A link with text around it from the closing box opened
  `/app?url=https%3A%2F%2Fwww.tiktok.com%2F%40cook%2Fvideo%2F…` (stopped
  there).
- Contrast, light / dark: AI label and "See how to connect" on white 7.39 /
  11.41, line 18.08 / 14.90, green bar 5.08 / 6.90; card and Works with
  edges on paper 1.49 / 1.78, fills 1.10 / 1.09 (the shadow helps). Closing
  block: tint against paper 1.09 / 1.23; heading 15.02 / 13.20; field
  placeholder (muted on white) 6.34 / 6.44; hint (ink-2 on tint) 9.26 /
  9.27; error 5.46 / 5.57; button text 5.08 / 6.90; button against tint
  4.22 / 6.11; focus ring (accent) against tint 4.22 / 6.11. Field edge
  (`--color-input-border`) against tint 2.98 / 3.15: just under 3:1 in
  light; the white fill against the tint (1.20) also marks the field.

## Two buttons in the hero again (owner's choice, 2026-12-27)

Max chose the two buttons over the paste box for the first screen.

- **Hero:** "Start analyzing" (`btn-primary`, to `/app`) and "See how it
  works" (`btn-secondary`, plain `<a href="#how">`), both `btn-pill
  landing-btn`, 52px tall like the paste box's button; one row while it
  fits, stacked at one width when not (`.landing-actions` is an inline-size
  container, `< 21.5rem`; only 320 stacks). The headline, sample card and
  free-runs lines with "Sign in" are as before.
- **Lede:** "Use a TikTok, Instagram or YouTube link, or your own file. You
  also get the text on screen and a short summary." Two lines at 1529, 1440,
  1366, 1280 and 768; three at 1024, 390 and 320.
- **"See how it works"** lands the How it works + What you get pair at the
  bar's bottom edge on desktop (`scroll-margin-top: 0` there; pair top = 77
  = band top at 1529x726, 1440x900, 77.2 at 1024x640) and 19px under the
  sticky bar on phones (87.9 vs 69 at 390, the 5.5rem scroll margin), by
  click, by Enter and by opening `/#how`, the same with reduced motion
  (which only turns smooth scrolling off). Focus: the browser moves its
  focus start point to `#how`; the next Tab goes to the first link after it
  ("TikTok transcript" in Works with), on screen. The section is not made
  focusable, so no outline is drawn around the green band.
- **Closing block:** one centred "Start analyzing" button to `/app`
  (`ClosingBlock start={…}`, `.landing-close__btn`), same tint, title and
  height: 304px from 48rem as before (the button is the box's 52px row);
  below 48rem the box was two rows (112px), so `.landing-close--button` puts
  the 60px back as padding, half above and half below: 306.5px at 390 and
  320, as before.
- **Removed:** the home page's `LinkStart` and its file link; LinkStart's
  `buttonLabel`, `emptyHint` and `after` props and its hint state (only the
  home page used them; the platform pages show "Paste a link first." as an
  error, as before); CSS `.link-start__next[data-hint]`, `.link-start__file`,
  `.landing-start + .landing-allowance`. Back: `.landing-actions`,
  `.landing-btn`. ClosingBlock takes `start` or `field` instead of loose
  field props.
- **Platform pages:** both paste boxes identical before and after (rects and
  pixel hashes of the hero and closing block, 1440 and 390, light and dark).
- **Copy check:** page title, description and link preview say "Paste a
  TikTok, Instagram or YouTube link, or add a file", a description of the
  product, kept. Nothing else on the page mentions a box.
- **Checked:** no sideways scroll at 1529x726, 1440x900, 1366x768, 1280x720,
  1024x768, 1024x640, 768, 390, 320, light and dark; tab order bar → "Start
  analyzing" → "See how it works" → "Sign in" → the sample tabs. A signed-in
  visit to `/` still goes to `/app`.

## Known issues

- **The Capacitor `/app` → `/app.html` hop is untested on a device.** It
  depends on the local server answering an unknown path with `index.html`. If
  it answers 404 instead, `/app` breaks in the APK. Check on a device:
  cold start, a tab switch, Privacy from the More sheet, the hardware back
  button, and a share.
- **The service worker inside Capacitor** precaches `/app`. If Capacitor
  answers `/app` with `index.html`, the cached copy of `/app` is the landing,
  whose script then hops to `/app.html`. That works, but it is a wasted hop.
  It belongs to the same pre-existing, unverified question as `/privacy`.
- ~~A blocked `localStorage` crashes the tool.~~ Fixed in refinement 1 (#5):
  `UploadForm`, `clientId` and `apiKeyStore.set` now catch storage errors.
  Verified with both storages throwing (browser and emulated native): the tool
  loads, Welcome opens once and dismisses, the terms box works, no page errors.
- **Unknown paths are only caught when they are extensionless** (refinement 8).
  `/whatever.xyz` with no file is an empty 404 from Capacitor's asset server,
  before any document runs.
- **The template-literal escape trap.** The redirect script is a template
  literal, so its regex backslashes are doubled (`/\/+$/` in source). A single
  `\/` once collapsed to `//` mid-refinement-1, commented out the rest of the
  line and made the whole `<head>` script a syntax error. On the device that
  showed as no `/` → `/app` redirect and a light landing despite a stored dark
  theme. Refinement 1's harness now `node --check`s the built head script of
  every exported page.

## Changelog

- 2026-11-01 · frontend agent (Phase 5c) · created: tool moved to `/app`, landing at `/`, pre-paint redirects, Capacitor `.html` hop, band tokens
- 2026-11-01 · videolens-ff (lead) · desktop hero fills the visible band (size container + `100cqb`) so "How it works" no longer peeks in above the footer
- 2026-11-01 · videolens-ff (lead) · "What you get" footnote (`.landing-wyg-foot`) runs the full card width (dropped `max-width: 44rem`) with `text-wrap: pretty`
- 2026-11-01 · videolens-ff (lead) · `#how` fills the band and centres its content on desktop, so "See how it works" no longer leaves "What you get" cut off above the footer
- 2026-11-01 · frontend agent (refinement 1) · redirect script moved into the root layout head (no React script warning), Capacitor hop limited to the asset-server origin, storage-crash known issue closed, escape-trap note; verified in `next start`, a separate `next dev`, and an emulated asset server over `out/`
- 2026-11-02 · frontend agent (refinement 8) · NF-01: on the asset-server origin, an unknown extensionless path goes to `/404.html` instead of showing the landing; 404's home-page link hidden in the installed shell; verified on an emulated asset server over `out/`, `node --check` on all 7 exported head scripts
- 2026-11-12 · launch-checklist session · `/` gets its own `<title>` (absolute, not templated), description and canonical; site-wide Open Graph/Twitter card and `og.png` rendered from the hero copy (`docs/frontend/seo-and-discovery.md`)
- 2026-11-14 · frontend agent · top bar and dock gain the Account entry ("Sign in" pill signed out, round initial signed in, nothing until known) via `RouteNav`/`RouteTabBar`; hero CTAs unchanged. See auth-sign-in.md
- 2026-11-14 · frontend agent · signed-out nav entry reads "Get started" (bar pill and phone-menu row) via `signedOutLabel`; outlined secondary so the hero's "Start analyzing" stays the page's one green fill; dock keeps "Account". See auth-sign-in.md

### Browser verification follow-up (2026-11-14)
LandingScreen uses literal /app route hrefs: useMainTab is a client module, so interpolating its APP_PATH export in this server component produced a serialized function URL for Set up a key. Browser verification confirmed the corrected link opens /app?view=api-key. Desktop dark hero, process and benefits sections were visually inspected; mobile not checked.
- 2026-11-14 · codex · `#how` content-sized; reassurance and limit lines under the hero actions; "What you get" foot as a three-part `<dl>`; nav back to "Sign in"
- 2026-11-14 · frontend agent · refinement on codex's pass: `LandingAllowance` states the server's free runs and video length (fallback sentence prerendered, line height reserved, no layout shift) with an inline "Sign in for 10 a month" that is also the phone's visible account entry; details terms in serif to match the page; nav "Get 10 free runs" ("Sign up free" at 48–50rem); stray blank lines tidied
- 2026-11-14 · frontend agent · daily account allowance: signed-out line two "Sign in for 10 a day.", signed-in line "10 free runs a day with your account." (period from the server's `period`); fallback and reserved height unchanged; nav label "Get 10 free runs" / short "Sign up free" kept ("Get 10 free runs a day" would not fit the measured 768-799 bar, and the hero line under it carries the period)
- 2026-11-14 · frontend agent · paid line reads "30 runs a day on your plan." from the server's `limit`/`period` (no change in `LandingAllowance`; a missing `period` now reads as a day for paid too)
- 2026-11-14 · frontend agent · UX fix spec batch a: key line "saved in this browser"; "Your files" says the video is deleted when the run finishes and the result is kept up to an hour; third card is "When today's runs are used" / "They come back every day. To keep going sooner, use your own Gemini key." with link "Use your own Gemini key"; meta description tail "Free runs every day, no account needed."
- 2026-12-26 · claude (project thread) · the paid plan includes 60 runs a day (`PAID_RUNS_PER_DAY`, was 30)
- 2026-12-27 · Antigravity · UX audit pass: `SampleResult` now defaults to `TL;DR` (with Key takeaway + summary paragraph) to match `ResultsView`; removed unlinked "on Plus" mentions from the landing "What you get" footnote (`Your files`, `Your history`)
- 2026-12-27 · claude (project thread) · "Your files" says the result is kept up to an hour, "or longer if your plan saves it to your account" ("then deleted" was untrue for Plus)
- 2026-12-27 · claude (project thread) · sample card keeps one height on every tab: the four panels share a grid cell (`.sample-panels`), inactive ones `visibility: hidden`; 1.25rem gap added under the TL;DR key takeaway
- 2026-12-27 · frontend agent · content runs the nav's content edges (128 to 1312 at 1440, was 169 to 1257) with no sideways scroll; one inner inset (`--landing-inset`) for sample, steps, What you get and band; Questions section (five answers, sources in comments); phone sticky "Start analyzing" (`LandingStartDock`); stacked hero buttons share one width; sample tab row edge fade (`useScrollEdges`)
- 2026-12-27 · frontend agent · owner: What you get keeps only the four outputs; its lower row (Your files, Your history, When today's runs are used) moved into the questions, merged with the cost and results-kept answers, the Gemini key link with it; `.landing-details` and `.landing-wyg-foot` deleted
- 2026-12-27 · frontend agent · `text-wrap: balance` on the hero title, section titles, step titles, the band title and the sample card title
- 2026-12-27 · frontend agent · questions centred like `/mcp`'s through one shared `.faq-list` (globals.css); "How it works" on a deep green band (`--color-band-green*`), steps as raised tiles; sample card timeline (length and three moments from `transcript_segments`, server component); sticky phone button ring
- 2026-12-27 · claude (project thread) · `landing.css` is also loaded by the three platform pages (`platform-pages.md`), so renaming a `.landing-*` or `.sample-*` class changes them too; their routes added to `EXPORTED_ROUTES`
- 2026-12-27 · frontend agent · round five: headline with "transcript" (title, description, `og/home.png`); paste box (`LinkStart`) in place of the hero buttons with an empty-submit hint and a file link; said / on screen section from `SAMPLE_ANALYSIS`; How it works green at full width (`.landing-bleed`), steps on the page's edges; What you get as a tint band; What it’s good for; Works with (platform cards + MCP card); sections alternate paper and tint
- 2026-12-27 · frontend agent · round five measured on a production build (overflow, band edges, headline wraps, fold, submits, dock, focus, step sizes before and after); leftover `.landing-btn` fragment and its stray brace removed from `landing.css`
- 2026-12-27 · frontend agent · link cards (`.landing-link`, home Works with and the platform pages' Also works with) start their text at the top so the titles in a row share one line; the arrow stays centred; phones unchanged
- 2026-12-27 · frontend agent · round six: headline capped at 54px (2 lines at 1529x726), shorter two-line lede, sections 40/44px padding, "It reads the screen" 577 to 461px; sample tabs spread edge to edge (`.sample-tabs`, also the platform example); four On-screen lines; paste box fully round; "The sample video from above."
- 2026-12-27 · frontend agent · phone sticky "Start analyzing" removed (`LandingStartDock.tsx`, `.landing-dock*`, `--dock-clear`, `data-landing-start`); footer ends the page on phones
- 2026-12-27 · frontend agent · "It reads the screen" spacing back to 9a1132a, rows lined up across both lists (subgrid, `--said-rows`), quotes balanced; on desktop the hero, that section and the new `.landing-pair` (How it works + What you get) each fill the band between top bar and footer
- 2026-12-27 · frontend agent · Works with as three short cards (name + arrow, strong edge and card shadow on the tint band); "Use it from your AI assistant" as a full-width green-tint card on paper linking to `/mcp`, with a hairline above Questions; `MoreLink` sentence optional; `.landing-links--four` removed
- 2026-12-27 · frontend agent · dark mode: the 48px paper strips above and below the green How it works band removed; a 1px `--color-rule` line on its top and bottom edges instead, so the bands touch and the pair fills one screen in dark as in light
- 2026-12-27 · frontend agent · dark green band lifted (`#1A3D27` / `#224931`, 1.29:1 to tint), seam lines removed; What it’s good for + Works with one paper screen (`.landing-pair--paper`), Works with off tint; AI card white with a green label and inset green bar, new line, no line above Questions; closing block on a full-width tint band with a centred heading and a second paste box (`.landing-close`, `LinkStart` `labelHidden`)
- 2026-12-27 · frontend agent · AI card's green side bar removed (owner); closing block made one shared `ClosingBlock` and used on the three platform pages, old `.landing-band` / `.landing-band-title` / `.landing-btn` CSS removed
- 2026-12-27 · frontend agent · owner's choice: green band (`--color-band-green*`) is the button green #1A7F37 in both themes, tiles #125A27 (darker than the band), band text #FFFFFF / #CFE3D4 / #7EE787 in both themes (previous values in `design-direction-editorial.md`'s changelog)
- 2026-12-27 · frontend agent · signed-in visitors skip the landing: session stamp moved before the redirect, which sends `/` with a stored session to `/app` (query and hash kept, no paint, no history entry); brand link goes to Analyze for a stored session (`useStoredSessionHint`, now also on `storage` and `pageshow`); 404's "Home page" hidden with `data-session`
- 2026-12-27 · frontend agent · narrow or short wide windows (60 to 79.99rem wide, or under 41.5rem tall): hero padding 1.5rem, gap 3rem and a headline easing 40 to 54px, home page only; 640px-tall windows keep a natural-height hero with 24px under the bar and the buttons in view; 1280 and wider at 664px+ unchanged (0px)
- 2026-12-27 · frontend agent · owner's choice: two hero buttons ("Start analyzing", "See how it works") replace the paste box; new lede; closing block's one "Start analyzing" button (`ClosingBlock start`); home-only LinkStart props (`buttonLabel`, `emptyHint`, `after`) and their CSS removed; platform pages unchanged
- 2026-12-27 · frontend agent · very short wide windows (under 40rem tall): 640px hero spacing kept, text moves up with the window (at most 2.5rem) and the headline eases to 2.5rem; buttons visible down to 511 (1024), 490 (1093), 475 (1280 and wider)
- 2026-12-27 · Claude (project thread) · the full-screen sections fill the window under the top bar (`--frame-band`, was `100cqb` between the bar and a fixed footer); at 1529x726 each is 649px, was 592; the footer comes after the closing block
- 2027-01-02 · Claude (project thread) · the cost answer links to `/pricing`
