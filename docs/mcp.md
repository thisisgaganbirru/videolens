# MCP server

Lets terminal AI agents (Claude Code, Cursor, Codex, Antigravity, ...) call VideoLens directly instead of going through the web UI.

**Files**
- `mcp/src/index.ts` — server entry; registers `analyze_video`, `get_run_media`, `list_instagram_reels` and `list_recent_runs`, serves over stdio with the MCP TypeScript SDK v2 (`@modelcontextprotocol/server`), which answers both older clients and the 2026-07-28 protocol. Needs Node 22 or newer.
- `mcp/src/config.ts`: reads and checks `GEMINI_API_KEY`, `VIDEOLENS_API_KEY` and `VIDEOLENS_API_BASE_URL` once at start.
- `mcp/src/client.ts` — `VideoLensClient`, a thin REST client over `POST /api/runs` / `GET /api/runs` / `GET /api/runs/{run_id}` / `GET /api/runs/{run_id}/media` / `GET /api/instagram/accounts/{username}/reels` — the same endpoints `frontend/infrastructure/runsGateway.ts` calls, different transport.
- `mcp/src/poll.ts` — `pollUntilFinished`, polls a run every 5s up to `VIDEOLENS_POLL_TIMEOUT_SECONDS` (default 600s, matching the backend's `WORKER_JOB_TIMEOUT_SECONDS` default).
- `mcp/src/clientId.ts` — `getOrCreateClientId`, persists a random `mcp:<uuid>` to `~/.videolens/client_id` on first run.
- `mcp/src/mediaFile.ts`: `readMediaFile`, the check every local file passes before it is sent.
- `.mcp.json` (repo root) — auto-registers this repo's local build for contributors; references `${GEMINI_API_KEY}`, never a literal value.

**Why BYOK is mandatory here, unlike the web app's optional BYOK panel**: agent-driven traffic can loop or batch far more easily than a human clicking upload once, so there's no shared-quota fallback — every `analyze_video` call requires the caller's own Gemini key.

**The VideoLens key (`VIDEOLENS_API_KEY`, optional)**: sent as `X-Api-Key` on every call when set. The Instagram lookup requires it (`backend/instagram-accounts.md`); without it that tool says how to set one and sends nothing. With it, runs belong to the key instead of the machine's client id, so runs made before setting it no longer show in `list_recent_runs`. The Gemini key stays mandatory either way: an agent looping on an account's own runs could use up its daily runs or, on the paid plan, bill extra ones.

**Instagram lookup**: `list_instagram_reels` looks through 5 posts by default because Meta's quota is shared by the whole product. The API's `video_url` is left out of the result: it is a signed, temporary link. Captions are strangers' text, and the tool description tells the model to treat them as data.

**Frames and slides**: `analyze_video` returns text only unless `include_media` is true. Then the API keeps the pictures (`backend/run-media.md`), the result carries `run_id`, and `get_run_media` returns them as MCP images, each after a line with its time or slide number. Two steps, so an agent spends image tokens only when it needs to look. The API it talks to must have the media call: an older one ignores `include_media` and answers 404.

**Lengths**: `analyze_video` returns `duration_seconds`, read by the API from the run; it is left out when unknown (a post of images only). For a YouTube link it is an estimate in whole seconds (`backend/youtube-links.md`), and the tool description says so. `list_instagram_reels` cannot give one, because Instagram's API has no length for a reel, and its description says so. Before this, Claude guessed lengths from transcript timestamps.

**Credential handling**: `GEMINI_API_KEY` is read once from `process.env` at server startup — supplied via the calling MCP client's `env` config block, never as a tool-call argument (which would put it in the model's context on every call) and never written to any file. This matches how every major MCP server (GitHub's, Slack's, Sentry's, Anthropic's own reference servers) handles credentials — it's the protocol's designated mechanism, not a project-specific choice.

**Keeping the keys in**: a malformed key stops the server at start with a message that names the setting and not the value (`fetch` would otherwise quote it in an error the model sees). The API address must be https, except on localhost, and redirects are refused, because `fetch` would repeat the key headers to the new address.

**Local files**: the model chooses `file_path`, and text in a video or caption can talk a model into naming a private file. So only a regular `.mp3`, `.mp4` or `.mov` of at most 500 MB (the API's largest limit) whose first bytes are those of audio or video is read and sent; links are resolved before the check. Anything else is refused on this machine. It does not stop a private *video* from being named: that is what the client's own approval prompt and the tool description are for.

**Results are untrusted**: a transcript or on-screen text is a stranger's words, so `analyze_video`'s description tells the model to treat the result as data, like the other tools' do. That lowers the risk of prompt injection and does not remove it.

**`~/.videolens/client_id` is private**: without a VideoLens key it is all the API asks for to read this machine's runs from the last hour. The folder is 0700 and the file 0600, corrected on every start; Windows ignores those modes and relies on the user profile being private. It is plaintext because the server has to send it.

**Known issues**:
- `list_recent_runs` only sees the last hour: the backend forgets a run `RUN_TTL_SECONDS` (default 3600) after its last write (`docs/backend/run-storage.md`).
- Not published to npm yet — deliberately held, not just unfinished. `videolens-mcp` is confirmed available on the registry, but publishing under a name tied to the still-unresolved product branding (see `research/council/council-transcript-20260810.md` — "Jotlens" is the provisional leading candidate, unverified) risks an orphaned/renamed package later. Decision: wait for the real name, keep `mcp/README.md`'s local-build instructions as the only path until then. Revisit once branding is locked.
- `analyze_video` uploads local files by reading them into memory (`readFile` + `Blob`) before sending — fine for the existing `MAX_FILE_SIZE_MB` ceiling, would need streaming if that limit ever grows substantially.
- Sleep-on-idle caveat noted in `DEPLOYMENT.md`: if pointed at the Railway `dev` backend, the `videolens-worker` service's scale-to-zero behavior is unverified for non-HTTP (arq) wake-up — an `analyze_video` call could stall waiting for a sleeping worker to wake. Untested until a real deploy happens.

**Tests**: `npm test` in `mcp/` runs `mcp/test/server.test.mjs`: the built server over stdio against a stub API. CI runs it on every PR that touches `mcp/` and on promotions into `main`, with an `npm audit` for high and critical findings (a warning into `dev`, enforced into `main`); Dependabot covers the packages.

## Changelog
- 2026-12-26 · Claude (MCP branch agent) · merged `dev` into `feature/mcp-server` (everything outside the MCP files taken from `dev`), `mcp/` un-ignored on this branch, recorded the one-hour run retention and the missing API key support; no MCP code changed
- 2026-12-26 · Claude (MCP branch agent) · dependencies to latest: SDK v1 (`@modelcontextprotocol/sdk`) replaced by v2 (`@modelcontextprotocol/server` 2.6), zod 4, TypeScript 7, Node 24 types; minimum Node 18 -> 22 (18 and 20 are end of life); `npm audit` 10 findings -> 0. Tools and their inputs unchanged
- 2026-12-26 · Claude (MCP branch agent) · added `list_instagram_reels` and the optional `VIDEOLENS_API_KEY`; settings checked in `config.ts`; https required off localhost, redirects refused; first tests
- 2026-12-26 · Claude (run media) · merged `feature/run-media` (with the latest `dev`); added `get_run_media` and `include_media` on `analyze_video`
- 2026-12-26 · Claude (MCP branch agent) · refusals show the API's own sentence instead of its JSON, a refused VideoLens key says what to do, and `list_instagram_reels` takes a pasted profile link (all from a ten-case live test on dev)
- 2026-12-26 · Claude (MCP branch agent) · ready for `dev`: the "parked" notes removed from `CLAUDE.md`, `README.md`, `.gitignore` and the docs
- 2026-12-27 · claude (project thread) · `analyze_video` returns `duration_seconds`; the reel list says it has no lengths (from a live test inside Claude Code)
- 2026-12-27 · Claude (security check) · local files are checked to be audio or video before upload, `analyze_video` marks its result as untrusted, `client_id` is readable by its owner only, `mcp/` has a CI job, a package audit and a Dependabot entry
- 2026-12-27 · claude (project thread) · added the public connect page at `/mcp` (`frontend/connect-page.md`); update it when install or tools change
- 2026-12-27 · claude (project thread) · the description says a YouTube length is approximate; Claude had presented one as exact
