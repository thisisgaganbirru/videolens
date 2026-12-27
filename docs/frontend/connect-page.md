# Connect page (`/mcp`)

Public page that explains how to connect the MCP server (`docs/mcp.md`) to an
AI app: what you need, install, add to the app, example questions, tools,
keys, troubleshooting.

**Files**
- `frontend/app/mcp/page.tsx`: the copy and the install commands. Server component; passes `API_BASE_URL` down.
- `frontend/app/mcp/connect.css`: code block, steps and lists; everything else reuses the legal pages' and key page's classes.
- `frontend/components/ConnectSetup.tsx`: `CodeBlock` (copy, or select the text when copying is blocked) and `ClientSetup` (tabs for Claude Code, Claude Desktop, Cursor, Codex; a checkbox that adds `VIDEOLENS_API_KEY`).

**Reached from** the footer ("MCP") and Account, Information, "Connect your AI app". Also in `app/sitemap.ts` and in `landingRedirect.ts`'s `EXPORTED_ROUTES`, which the installed app needs to open it. Not in the service worker's offline list: every step needs the network.

**Decisions**
- Describes only what works today: clone, build, run locally. When the server is on npm or hosted, steps 1 and 2 and "What you need" change.
- The API address in the snippets is the build's own, so dev shows dev's and production shows production's. A VideoLens key belongs to one deployment, so the two must match.
- Visitors never type a key into the page.
- `PATH_FROM_STEP_1` has no quotes because step 1 prints the path quoted and escaped, which is valid in JSON, TOML and a shell, Windows backslashes included.
- The Claude Code command is run with the key placeholders left in, and the keys are then put in `~/.claude.json` by hand, so no key reaches the shell history.
- The Claude Code command has no `--`: PowerShell drops it for npm's `.ps1` wrappers. `--scope` sits between the last `--env` and the name because `--env` takes every value after it.
- `tool_timeout_sec = 660` for Codex: its default is 60 seconds and `mcp/src/poll.ts` waits up to 600.

**Known issues**
- Install clones the default branch (`dev`).
- The steps have not been followed end to end inside Claude Desktop, Cursor or Codex. Checked: the install commands (also on Windows, Git Bash), that the server connects in Claude Code there with its four tools, that Claude Code accepts the add command, that the snippets parse, and that the built server lists its four tools.

## Changelog
- 2026-12-27 · claude (project thread) · created: page, footer and Account links, sitemap entry
- 2026-12-27 · claude (project thread) · Claude Code step keeps keys off the command line
