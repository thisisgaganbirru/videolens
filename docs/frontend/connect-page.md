# Connect page (`/mcp`)

Public page that explains how to connect the MCP server (`docs/mcp.md`) to an
AI app. In order: centred hero with an example on each side and a button per app, connect
(tabs per app, three steps), example chats, what it can do, questions, closing
band with the app buttons again. The owner asked for the shape of Kittl's MCP
page (2026-12-27); the look and words are ours.

**Files**
- `frontend/app/mcp/page.tsx`: hero, abilities, questions, band. Server component; passes `API_BASE_URL` down.
- `frontend/app/mcp/connect.css`: the page's own styles, on the shared tokens.
- `frontend/components/ConnectSetup.tsx`: `ConnectProvider` (which app is chosen), `AppButtons` (pick a tab and jump to `#connect`), `ClientSetup` (the three steps and all snippets), `PillTabs`, `CodeBlock`.
- `frontend/components/ConnectExamples.tsx`: `Chat` and the example tabs. Written for the page and labelled "Example"; only real tool names, no real accounts.
- `frontend/components/ConnectHeroArt.tsx`: `Shot` (a photo with words on it) and the two hero examples. They fade in once on load; not with reduced motion.
- `frontend/public/mcp/*.webp`: 480x640 crops of free stock photos from Pixabay (Pixabay Content License; no credit needed), self-hosted because the CSP allows only our own images. Photo ids: salmon-plate 518032, pasta 3547078, spaghetti 1932466, pizza 3007395, salmon-herbs 1238248, fruit 2367029, pancakes 2291908.
- `frontend/components/ConnectIcons.tsx`: app marks from Simple Icons, one colour; Codex and Other use plain glyphs.

**Reached from** the menu ("MCP", since 2026-12-27; before that the footer) and Account, Information, "Connect your AI app". Also in `app/sitemap.ts` and in `landingRedirect.ts`'s `EXPORTED_ROUTES`, which the installed app needs to open it. Not in the service worker's offline list: every step needs the network.

**Decisions**
- Two versions, chosen at build by `NEXT_PUBLIC_MCP_URL` (`infrastructure/mcpAddress.ts`). **Set**: the three steps are Claude's (paste the address, sign in, ask), with no key, and the local install, which needs an API key, is folded into "Other apps" (`OtherApps`, `#other-apps`; owner, 2026-12-28: API keys are not for MCP). Claude Desktop has no tab there, since it connects by signing in; Claude Code keeps one for files on the computer. The hero's app buttons unfold it. **Blank**: the three steps are the local install, for five apps, and the questions say it does not work on claude.ai.
- Cursor and Codex need a key because the approval page accepts only Claude and Claude Code (`../mcp-online.md`). Claude Code could sign in too; that has not been tried, so its tab still uses the key.
- No one-click button is shown because none works. So a deployment without the online server never promises it.
- The API address in the snippets is the build's own, so dev shows dev's and production shows production's. A VideoLens key belongs to one deployment, so the two must match. It is the only key: no Gemini key since 2026-12-27.
- Visitors never type a key into the page.
- `PATH_FROM_STEP_1` has no quotes because step 1 prints the path quoted and escaped, which is valid in JSON, TOML and a shell, Windows backslashes included.
- The Claude Code command is run with the key placeholder left in, and the key is then put in `~/.claude.json` by hand, so it never reaches the shell history.
- The Claude Code command has no `--`: PowerShell drops it for npm's `.ps1` wrappers. `--scope` sits between the last `--env` and the name because `--env` takes every value after it.
- `tool_timeout_sec = 660` for Codex: its default is 60 seconds and `mcp/src/poll.ts` waits up to 600.

**Already connected (2026-12-27).** For a signed-in person who has allowed an
app, "Claude is connected" with the date takes the lede's place in the hero,
and the labels over the app buttons, the steps and the closing band say
"Connect another app". `ConnectProvider` reads it once; `WhenConnected` and
`ConnectedApps` in `ConnectSetup.tsx` draw it. Everyone else, and any failed or
slow check, gets the ordinary page. With the online server and Claude itself
connected, nothing asks for Claude again (2026-12-28): its hero button goes, the
other apps' steps lead under "Connect another app in three steps"
(`OtherAppsFirst`), and Claude's steps are folded under "Removed VideoLens from
Claude?", because removing it there leaves the approval here. Only Claude Code
signed in does not count: Claude's steps stay. Rules: `../mcp-online.md`, "Showing what
is connected". Each app has a Disconnect button
that asks first (`ConfirmDialog`); afterwards a line in the hero says
it is disconnected and can take up to an hour to lose access.

**Widths (2026-12-27).** `.connect` runs the nav's content edges
(`--frame-content`: 128 to 1312 at 1440, was 169 to 1257) and the hero no
longer needs its negative-margin bleed to reach them. The questions sit in
the shared narrow column (`--column-width`, 46rem, was 48rem): 352 to 1088,
the same edges as Analyze and the homepage questions (Privacy and Terms
moved left the same day). The list styles are the shared `.faq-list`. Headings and the hero art are
unchanged. The page has its own link preview (`public/og/mcp.png`, see
`seo-and-discovery.md`).

**Known issues**
- Install clones the default branch (`dev`).
- The steps have not been followed end to end inside Claude Desktop, Cursor or Codex. Checked: the install commands (also on Windows, Git Bash), that the server connects in Claude Code there with its four tools, that Claude Code accepts the add command, that the snippets parse, and that the built server lists its four tools.

## Closing band and quote hang (2026-12-27)

- The closing band no longer repeats the five app buttons. It has one
  "Connect your AI" button (`.connect-band__btn`, `href="#connect"`,
  `white-space: nowrap`) that goes to the setup steps. The hero's app buttons
  and the ones in the steps stay.
- `.connect-card__ask` hangs its opening quote: `text-indent: -0.42em`. At
  18px the “ glyph is 7.15 to 7.63px wide, so the first word lines up with the
  card text (within 0.4px at 1440 and 320) and wrapped lines align with it.
  Nothing clips at 320.

## Changelog
- 2026-12-27 · claude (project thread) · created: page, footer and Account links, sitemap entry
- 2026-12-27 · claude (project thread) · Claude Code step keeps keys off the command line
- 2026-12-27 · claude (project thread) · rebuilt as a product page after owner feedback: hero, app buttons, example chats, abilities, questions
- 2026-12-27 · claude (project thread) · hero laid out as in the screenshot the owner sent: centred headline, an example each side, app buttons with icons in one row
- 2026-12-27 · claude (project thread) · photos in the examples, a picture on every ability card, steps and examples in two columns, centred sections
- 2026-12-27 · frontend agent · page width is the nav's content width (hero bleed removed), questions in the shared 46rem column; own Open Graph/Twitter card and image
- 2026-12-27 · claude (project thread) · one VideoLens key instead of a Gemini key; cost and account answers rewritten
- 2026-12-27 · frontend agent · closing band: one "Connect your AI" button to #connect instead of the five app buttons; ask lines hang their opening quote
- 2026-12-27 · frontend agent · the questions list's rules moved to the shared `.faq-list` in globals.css (the homepage uses it too); `.connect-faq` deleted, page measured unchanged (1440 list 352 to 1088, 390 16 to 374.4)
- 2026-12-27 · Claude (project thread) · linked from the menu for everyone instead of the footer (app-shell-layout.md)
- 2026-12-27 · Claude (connected apps thread) · signed-in people with an allowed app see it in the hero and "Connect another app" in place of "Connect your AI"
- 2026-12-27 · Claude (connected apps thread) · Disconnect button with a confirmation; questions corrected for the online version where `NEXT_PUBLIC_MCP_URL` is set
- 2026-12-28 · Claude (project thread) · "Look back" mentions saved History when `NEXT_PUBLIC_MCP_URL` is set
- 2026-12-28 · Claude (project thread) · with the online server, the steps are "paste the address, sign in, ask" in Claude and the key setup is folded into "Other apps"
- 2026-12-28 · Claude (project thread) · on desktop the buttons that jump to the steps stop below the sticky nav instead of under it
- 2026-12-28 · Claude (connected apps thread) · with Claude connected, the online page leads with the other apps instead of "Connect Claude in three steps"
