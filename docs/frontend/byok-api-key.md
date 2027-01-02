# BYOK API key management

Lets someone paste their own Gemini API key so their runs spend their own quota instead of the shared one. See `backend/docs/byok.md` for the server-side half.

**How people reach it (2026-12-27):** Account, the link under the Analyze
card when signed out, the out-of-runs block, the landing and platform pages,
and the installed app's More sheet. Not the menu (owner).

**Files**
- `frontend/application/useGeminiApiKey.ts`: `{ stored, name, refused, save, rename, remove }`, read through the store's subscription. `save` and `rename` return false when the browser refused to store.
- `frontend/infrastructure/apiKeyStore.ts` — `LocalStorageApiKeyStore`, implements the `ApiKeyStore` port.
- `frontend/components/panels/ApiKeyPanel.tsx` — the UI ("One row per question", below).
- `frontend/application/historySync.ts` — `noteKeyOutcome` tells the store when a run says Google refused the key.
- `frontend/infrastructure/runsGateway.ts` — reads the stored key **only in `createRun`** to set the `X-Gemini-Api-Key` header (see below).
- `frontend/components/CapabilityNotice.tsx` — `CapabilityCallout`, the `daily_budget` notice this panel renders. See `capability-reporting.md`.

**Storage**: `localStorage` only, key `videolens-gemini-api-key`. Never sent anywhere except as that one header on run creation (`POST /api/runs`) — no server-side persistence of the raw key beyond the transient single-use Redis entry described in `backend/docs/byok.md`.

## The header goes on run creation only (Phase 4, 2026-11-01)

Until Phase 4 `FetchRunsGateway.requestHeaders()` attached `X-Gemini-Api-Key`
to **every** request — run polling, history, releases, capabilities — so the
key crossed the wire dozens of times per run although the backend reads it in
exactly one handler (`create_run` in `backend/app/interface/api/routes.py`; the
rate limiter and every other route ignore it). That contradicted the panel's
own copy. Now `requestHeaders({ withGeminiKey })` adds it only when asked and
`send(path, init, { withGeminiKey })` defaults to `false`; only `createRun`
passes `true`. `X-Client-ID` still goes on every request (it scopes history).
Verified with Playwright request interception: `POST /api/runs` carries the
key; `GET /api/runs/{id}` and `GET /api/runs` carry none; all three carry
`X-Client-ID`. If a future endpoint genuinely needs the key, opt it in
explicitly — never flip the default.

## One row per question (owner, 2026-12-27, design H)

This replaces the form card beside a tinted guide; later sections are history
where they describe that layout. The owner picked design H (it matches
Releases) and asked for the whole life of a key on the page: how to create
one, what Save says, naming it, deleting it.

Rows with a hairline under each, the nav's full content width: **Your key**,
**Get one** (Google's steps and the AI Studio link), **Keep it safe**, **What
changes**. CSS is `.byok-*`, this page only; `.key-label`, `.key-field`,
`.key-help` and the other `.key-*` pieces are shared with Account.

| State | What shows |
|---|---|
| No key | optional name, paste field, Save key, the consent paragraph; all four rows |
| Empty save | "Paste your key first, then save it.", focus on the field |
| Storage refused | "This browser didn't save it. Allow site data for VideoLens, then try again." |
| Saved | green notice "Your key is saved" / "It's in this browser only. Google checks it when you analyze your next video." with Analyze a video; the key's name and last four characters with Rename, Replace, Remove |
| Rename | name field in place; an empty name goes back to "My key" |
| Replace | new-key field; the old key stays until the new one is saved, the name is kept |
| Remove | asks first; Keep it has the focus |
| Removed | "Key removed", with the reminder that the key still works at Google |
| Refused | "Not accepted", the backend's own sentence, and the new-key field |

Escape closes Rename, Replace and Remove. When a control goes away, focus
moves to what replaced it: the notice's heading, or the button that opened
the form. One key at a time, agreed with the owner.

**The name and the refusal** live in `localStorage` under
`videolens-gemini-api-key-info` (`{ name, refused, savedAt }`), beside the key
and removed with it. No part of the key is in it and nothing sends it. A key
saved before this has no entry and shows as "My key".

**Token use** (owner, 2026-12-27). With a key saved, a line under it says
"39.6K tokens in · 18.1K tokens out. Last 7 days in this browser."
Same total as Account (`useOwnKeyTokens`, read once
in `HomeScreen`, passed down). It works signed out too, covers only runs
History still keeps, and can include an earlier key, which is why it does not
say "this key". Nothing to count, or a form open: no line, never zeros.

**Nothing checks a key on save**, and the page says so. A run's failure has no
code, so `KEY_REFUSED_MESSAGE` must match the backend's
`INVALID_GEMINI_KEY_MESSAGE` word for word (both carry a comment). It counts
only for a run filed as `byok`, the first time that run is seen settled, and
only if it started after the stored key was saved, so a late failure from the
old key never marks its replacement. A finished run clears it.

**Spending wording.** Google AI Studio caps spending per project, not per key
(ai.google.dev, Gemini API billing, read 2026-12-27), hence "on its project".

Checked with Playwright on the production build against a mocked API: all
eight owner-approved states fit 1529x726 and 1280x720 without scrolling, light
and dark; 800, 390 and 320 wide and the installed-app shell have no sideways
overflow; save, rename, replace, remove, refused, cleared and storage-refused
paths work. Not checked: Safari, a real device, a real refused key.

## Layout before design H (owner, 2026-12-27: left-aligned, two columns, one screen)

The owner overrode the Phase 4 board's centred 43.5rem column ("move it to
left alignment and do two columns so that it fits one screen"). At 1917x913
the old column scrolled and the guide was cut off by the footer.

- **Wide web windows (from 60rem, `html[data-shell]` not `app`).** The page
  (`.key-page.key-page--split`) runs the nav's full content width, logo edge
  to header edge, like History and Privacy/Terms. It reuses the shared frame
  rule rather than a new width: `--frame-measure: var(--frame-content)` makes
  the column the whole frame with a start of 0 and the written-out end
  margin, so the scrollbar is never counted as sideways overflow. Title and
  lede on top, left-aligned, the head as wide as the form column so the lede
  ends where the card does. The `daily_budget` notice stays above the
  columns. Then `.key-split`, a grid of form card (7 parts) and guide
  (5 parts), `--space-lg` apart, `align-items: stretch`: tops and bottoms
  level. The guide is a flex column with its link pushed to the bottom
  (`margin-top: auto`), so "Open Google AI Studio" sits across from Save
  key; the guide's padding matches the card's 1.75rem.
- **Phones, windows under 60rem and the installed app shell at any width**
  keep the single centred 43.5rem column described below; `.key-split` is a
  plain block there and every measurement matches the pre-change page.
  Note the installed shell on a wide window shows the web chrome but stays
  single column by brief, so it still scrolls at 1280x800 (841/666).
- **Account** also wears `.key-page` (`key-page acct-page`) and is untouched:
  the split rules key on `.key-page--split`.
- **Guide step 3** is "Paste the key and press Save key." (was "Paste it
  above ..."): beside the form there is no "above"; the neutral wording is
  right in both layouts and no longer than before, so phones do not wrap
  more. All other copy is verbatim.

Measured (headless Chromium 1217 with a 15px classic scrollbar, dev server
on :3005, fake key `FAKE-TEST-KEY-...` in a clean profile). Page left/right
equal the logo's left and the nav's content right to 0px at every
two-column size (366.5-1550.5 at 1917, 91-1275 at 1366, 48-1232 at 1280,
38.4-921.6 at 960); `document.documentElement` never scrolls; `main`
scrollWidth equals clientWidth. `main.view-scroll` scrollHeight/clientHeight:

| State | 1917x913 | 1366x768 | 1280x800 | 960x800 |
|---|---|---|---|---|
| Default (sign-in line shown) | 779/779 | 634/634 | 666/666 | 666/666 |
| Sign-in line held (ghost) | 779/779 | 634/634 | — | 666/666 |
| Budget notice | 779/779 | 634/634 | 666/666 | 666/666 |
| Empty-save error | 779/779 | 634/634 | 666/666 | 666/666 |
| Key stored (Remove + pill) | 779/779 | 634/634 | 666/666 | 666/666 |
| Budget + stored + cleared, error | 779/779 | 634/634 | 666/666 | 678/666 |

Least room under the columns: 56px (including the 48px bottom padding) at
1366x768 in the last row; at 960x800 that row overflows by 12px, which is
the bottom padding. The ghost and resolved sign-in line give identical card
and guide boxes, so it still lands without a shift. At 959 (single column)
and 390 the numbers equal the pre-change page (390 web 881/881; app shell
904/687 as before).

### Single column (phones, narrow windows, installed app; Phase 4 boards)

Centred `.key-page` column (43.5rem, the board's 696px): serif `.view-title`
"API key", lede, the `daily_budget` callout when present, then a white
`.key-card` form — visible label, 3rem password field with an eye toggle
(`aria-pressed`, "Show key"/"Hide key"), help line, **Save key** (primary pill)
and **Remove key** (grey `--color-input-border` edge, shown only while a key is
stored), and a `role="status"` slot: "Saved in this browser" (accent-soft pill),
"Removed from this browser", or "Not saved yet". Saving an empty field shows
`.error-note` "Paste your key first, then save it." and focuses the field;
saving re-masks the field. Below, a tint "Where to get a key" panel with three
numbered steps and a link to Google AI Studio (new tab, sr-only note, no
icon — the boards draw none). Desktop, phone web and phone app each have a
board (`ApiKey.png`, `ApiKeyWeb.png`, `ApiKeyMobile.png`); on phones the status
pill wraps under the buttons as drawn.

**Copy deviations from the boards (truth over fidelity).** Since Phase 5b the
lede is the boards' verbatim, "Optional. You get a few free runs. Add your own
Gemini key to keep going. It is stored in this browser only.", because the
per-device free-run allowance now exists (`free-runs.md`). The help line is
the *phone* boards' sentence on every size — "Your key is stored in this
browser. It is sent with your own runs and held briefly on the server while a
run is processed." — because the desktop board's "We never store it on a
server" is not quite true: in distributed mode the key waits in a single-use
Redis entry until the worker reads it (see BYOK in the root CLAUDE.md).

**Label is visible, not `sr-only`.** An earlier accessibility audit added an
`sr-only` `<label htmlFor="gemini-api-key">` because the field was identified
only by a placeholder. The Terminal redesign promoted it to a visible
`.card-label`, matching the mockup — strictly stronger, since the field is no
longer placeholder-identified for sighted users either. The programmatic
`htmlFor`/`id` association is unchanged; keep it through any restyle.

The BYOK explanatory copy says where the key lives ("stored in this
browser") and when it travels ("sent with your own runs" — it rides only on
`POST /api/runs`, never polls or history) — both literally true. The header
name is no longer printed; the boards drop it. That's a deliberate user-trust statement — don't trim it for
visual tidiness.

**The `daily_budget` capability notice.** The panel takes an optional
`budgetCapability` prop — the deployment's `daily_budget` row, handed down by
`HomeScreen`. When it is `unavailable` (the shared budget is spent for the UTC
day) a line renders directly under the lede, above the form:

> Today's shared run budget is exhausted. Bring-your-own-key runs are unaffected.

That is the backend's `detail` **verbatim, with no frontend lead** — unlike the
URL-field notice, this sentence already says both halves on its own, and the
rule this codebase follows for server-written sentences is to show them rather
than paraphrase them.

This is the one screen where that row changes what the user should do: an
exhausted shared budget does not stop a BYOK run, so the panel holding the key
field *is* the answer to it. It sits above the prose rather than below because
in that state it is the reason to act, and the prose is the explanation of how.
The `Optional` label is deliberately left alone — relabelling it off backend
state is a bigger claim than one notice line.

## Key hardening (2026-11-07)

The storage model is unchanged (`localStorage`, header on `createRun` only).
What changed around it, all in `security-headers.md`: a CSP whose
`connect-src`/`img-src` allow only this origin and the backend, with
hash-locked inline scripts, on the web (headers + meta) and in the APK (meta);
and Android backup rules that keep the WebView's Local Storage, i.e. this key,
out of cloud backups and device transfers.

The guide panel gained one line under the steps (`.key-guide-note`, ink-2 at
0.875rem on the tint): "Use a key made only for VideoLens, with a spending
limit set in Google AI Studio, so a leaked key costs little." It names no AI
Studio menu, since those move. A "don't remember this key" toggle was
deliberately **not** added; that is an owner decision.

**Known issue**: none — this is intentionally minimal (no key format validation client-side; an invalid key just surfaces as a Gemini error on the resulting run).

**Tests**: none (see `run-analysis-hook.md`).

## Refinement 6 (2026-11-02)

**A11-07.** The "Get a key from Google AI Studio" link (`.key-guide-link`) is
`--color-accent-strong` (hover `--color-ink`) instead of `--color-accent`:
6.14:1 on the guide's tint in light, 10.1:1 in dark (was under 4.5:1 in
light). Existing tokens only.

## Consent line and sign-in prompt (2026-11-13, owner-approved copy)

The help line under the field (`helpId`, `.key-help`) is now the owner's
consent wording, replacing the phone boards' "held briefly on the server"
sentence:

> Your key is saved only on this device. VideoLens passes it to Google for
> your own runs and never stores it. You're responsible for your key and any
> usage on your Google account. By saving a key you agree to the Terms and
> Privacy Policy.

"Terms" and "Privacy Policy" are plain `<a className="text-link">` to
`/terms` and `/privacy`, the same pattern as the intake's terms row. Saving
is the agreement: no checkbox, no new chrome. It is still the field's
`aria-describedby`.

**Truth note for the next editor.** The old line said the key is "held
briefly on the server" because in distributed mode it waits in the
single-use Redis vault until the worker reads it. The approved copy says
"never stores it" and the Privacy page says "held in memory only until the
run calls Gemini ... never written to our database or logs". Redis is an
in-memory store and the entry is single-use, so the owner accepted this; do
not put a contradicting sentence next to it.

**Sign-in prompt.** A second `.key-help.key-signin` line, "Signed in with
your own key, you can analyze videos up to N minutes. Sign in", with "Sign in"
linking `mainTabHref("account")` and a plain left click going through
`goToMainTab("account")` (same as the nav and `FreeRunsBanner`). `HomeScreen`
passes `signInForMinutes = showAccount && authUser.ready && !authUser.user ?
mediaLimits.upgradeMinutes : null`: the nav's rule for offering Account, plus
nobody signed in. N comes from `useMediaLimits` (`signedInByok`
`maxDurationSeconds`); `upgradeMinutes` is null when the server reports no
larger tier (also before or without `GET /api/limits`, whose fallback makes
both tiers equal), which hides the line. Unlike the intake hint it does not
require a saved key, since this page is where the key goes in. It never says
signing in makes the key safer.

**Held space (2026-11-14).** The line used to arrive after the session,
capabilities and limits had all answered and push Save key and the guide
down (CLS 0.0235 at 412 web, 0.0196 at 412 app, measured; 0.0385 with a key
saved). `HomeScreen` now passes `signInPending` (`keySignInPending`): true
while it is not yet known whether the line applies, false as soon as
anything settles it (no provider in this build, someone signed in, the
server not offering sign-in). While pending the panel renders the same
sentence in the same place as `.key-help.key-signin.key-signin-ghost`
(`visibility: hidden`, `aria-hidden`, `inert`, "Sign in" a plain span), sized
with `signInStandInMinutes` (`byokMinutes`, else 10). Element order and the
consent paragraph are unchanged.

A signed-in visit must not hold the line either, but the prerendered page
cannot know the session. Two pieces cover that: the pre-paint
`SESSION_INIT_SCRIPT` (`infrastructure/authSessionStamp.ts`, appended to the
layout's pre-paint script like `BYOK_INIT_SCRIPT`) stamps `<html
data-session>` when the provider's stored-session key exists (presence
only), and `:root[data-session] .key-signin-ghost { display: none }`; after
hydration `useStoredSessionHint()` (`useSyncExternalStore` over
`authSession.hasSession()`) keeps the ghost unrendered until the provider
loads. `providerStorageKey(url)` is shared with `SupabaseAuthSession`, so the
two cannot disagree on the key. The build hashes the inline script like any
other pre-paint snippet.

Measured after (6 loads each, read timings varied, light and dark): signed
out 0.0000 at 412 web, 0.0018 at 412 app (the tab bar's own icon swap),
0.0027 at 320, 0.0016 at 1280; signed in 0.0000 / 0.0018 / 0.0027 / 0.0009.
Still moving once: (1) a build with a provider on a server whose `auth`
capability is not `ok`: the held line collapses when the report lands
(0.0235 at 412 web, 0.0173 at 412 app, 0.0044 at 1280); (2) `/api/limits`
failing; (3) a stored session that has expired. Separate and pre-existing:
with a key saved, "Remove key" and the status pill appear after hydration
(the deliberate read-after-hydration effect in `useGeminiApiKey`), 0.0130 at
412 web and 0.0096 at 412 app.

## UX fix spec 6.2 (2026-11-14)

- h1 "Gemini key"; field label "Gemini key".
- Lede: "Optional. VideoLens works without a key. Runs on your own Gemini key
  don't count toward your daily runs. The key is saved in this browser only."
- The consent paragraph (`.key-help`) is byte-identical (checked against the
  previous commit). The guide keeps Google's own button names ("Get API key",
  "Create API key"): they are what AI Studio shows.

## Review fixes (2026-11-20)

- **No password-manager save prompt.** Where the engine supports
  `-webkit-text-security` (Chromium, WebKit, the Android WebView), the hidden
  key is a `type="text"` field masked by CSS (`input.key-field[data-masked]`),
  which browsers and managers do not treat as a password. Elsewhere it stays
  `type="password"`. Both carry `autocomplete="off"` and the managers'
  opt-outs (`data-1p-ignore`, `data-lpignore`, `data-bwignore`,
  `data-form-type="other"`). Support is read with `useSyncExternalStore`
  (server snapshot false), so the prerendered field is the password field and
  hydration matches. Trade-off: on the masked text field a screen reader may
  speak the characters, where a password field says only "secure text"; the
  label, Show/Hide toggle and help text are unchanged. Not verified in a
  browser in this pass.
- **`useGeminiApiKey` follows the store.** It reads the key through
  `apiKeyStore.subscribe` (`useSyncExternalStore`), so a key saved or
  removed in another tab shows here; typing keeps a local draft until Save or
  Remove. This also retired the hook's `react-hooks/set-state-in-effect`
  lint finding.

## Own-key runs are remembered as such (2026-11-27)

`FetchRunsGateway.keyHeaders` reads the key once per create request, and
`createRun` returns `byok`: true exactly when `X-Gemini-Api-Key` went out.
That flag, not the key store's current state, is what marks a run as
own-key for the token counts (results-view.md, run-history.md,
auth-sign-in.md). The key itself still travels only on `POST /api/runs` and
is never written into History.

## Changelog

- 2026-08-15 · frontend agent · ported ApiKeyPanel; promoted the sr-only label to a visible .card-label, kept the programmatic association
- 2026-08-15 · frontend agent · restructured ApiKeyPanel to place Optional on top label line, started body paragraph on next line, and fixed input field height to 2.5rem single-line bar
- 2026-08-29 · frontend agent · added the optional `budgetCapability` prop and the `daily_budget` callout under the Optional label (backend sentence verbatim, no lead) — see `capability-reporting.md`
- 2026-11-01 · frontend agent (Phase 4) · `X-Gemini-Api-Key` now sent only on `createRun` (was every request); rebuilt the panel as the editorial ApiKey page (reveal toggle, empty-save error, status slot, Remove key, Where-to-get-a-key panel); hook state unified
- 2026-11-01 · frontend agent (Phase 4, boards) · rebuilt to design/phase4-boards/ApiKey*.png: lede and help copy per boards except two truth deviations (no "few free runs"; phone boards' "held briefly on the server" sentence on every size instead of desktop's "never store it on a server"), header name no longer printed, ExternalLink icon dropped from the AI Studio link, `.key-header` wrapper removed
- 2026-11-01 · frontend agent (Phase 5b) · lede now the boards' "You get a few free runs" sentence; `ApiKeyStore` gained `subscribe()` so saving or removing a key updates the free-run banner at once; `X-Device-Token` now rides on `createRun` beside the key (see `free-runs.md`)
- 2026-11-02 · frontend agent (refinement 6) · A11-07 AI Studio link uses --color-accent-strong (6.14:1 light, 10.1:1 dark)
- 2026-11-07 · frontend agent · added the dedicated-key/spending-limit line to the guide panel; key now covered by the CSP and excluded from Android backups (see `security-headers.md`)
- 2026-11-13 · frontend agent · a saved key plus sign-in now raises the upload limits to 10 min / 500 MB (`useMediaLimits` watches `apiKeyStore`); see `upload-form.md`, "Upload limits per tier"
- 2026-11-13 · frontend agent · owner-approved consent help line under the key field (Terms/Privacy links, replaces "held briefly on the server"); sign-in prompt for the 10-minute tier when sign-in works and nobody is signed in (`signInForMinutes` prop from HomeScreen)
- 2026-11-14 · frontend agent · status strings say "Saved in this browser" / "Removed from this browser" (UX fix spec batch a); tab label "Gemini key" in the nav and More sheet
- 2026-11-14 · frontend agent · UX fix spec batch e: panel h1 and field label "Gemini key"; lede says the app works without a key and what a key changes
- 2026-11-14 · frontend agent · sign-in line's space held while it is unknown whether it applies (`signInPending`, inert ghost); pre-paint `data-session` stamp + `useStoredSessionHint` so a signed-in visit holds nothing; CLS at 412 web 0.0235 -> 0.0000 signed out, 0 signed in; consent paragraph untouched
- 2026-11-20 · Claude (frontend agent) · masked text field (where supported) plus manager opt-outs so the key is not offered as a password; `useGeminiApiKey` subscribes to the key store (one known lint finding gone)
- 2026-11-27 · frontend agent · `createRun` returns `CreatedRun.byok` (whether the key header went out) so own-key runs can show their token counts; key handling unchanged
- 2026-12-27 · frontend agent · wide web windows (60rem+): page runs logo edge to header edge via the frame rule, title and lede on top, form card and guide side by side with level tops and bottoms (`.key-page--split`, `.key-split`); phones, narrow windows and the installed app keep the single column; guide step 3 now "Paste the key and press Save key."; measured fits at 1917x913, 1366x768, 1280x800 in every state
- 2026-12-27 · Claude (project thread) · page no longer in the menu; entry points listed
- 2026-12-27 · Claude (project thread) · owner's design H: one row per question, Google's steps on the page, optional key name, Rename / Replace / Remove (asks first), saved and removed notices, "Not accepted" after Google refuses the key; new `videolens-gemini-api-key-info` entry; `.key-split`, `.key-guide*`, `.key-steps`, `.key-signin*` removed
- 2026-12-27 · Claude (project thread) · token use of the last 7 days under the saved key (Max)
- 2026-12-27 · Claude (project thread) · Back link above the title on the website too, as on Releases
