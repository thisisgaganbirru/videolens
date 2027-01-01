# The online MCP server

`mcp/` also runs as a web service, so a person adds VideoLens to Claude as a custom connector: paste the address, sign in, press Connect. No install, no key. The tools and the rules for runs are the ones in `mcp.md`; this doc covers what is different online.

**Status**: live on dev since 2026-12-27, not in production. The order under "Setting it up" matters.

## How a call travels

1. Claude calls `https://<mcp address>/mcp` without a token and gets a 401 that names `/.well-known/oauth-protected-resource/mcp` (RFC 9728). That document names Supabase Auth as the place to sign in.
2. Claude registers itself with Supabase (dynamic client registration) and sends the person to `https://<website>/oauth/consent?authorization_id=...`.
3. The person signs in there if needed and presses Connect. Supabase sends Claude a code, and Claude trades it for an access token (OAuth 2.1 with PKCE, all inside Supabase).
4. On every call the MCP service checks the token itself, then calls the VideoLens API with a statement of its own that says who the person is.

The person's token never goes past the MCP service. It was issued for that service, and the MCP authorization spec forbids passing it on.

## Files

- `mcp/src/online/config.ts`, `main.ts`: settings and the HTTP listener. A missing setting stops the start with a message that names it and never shows a value.
- `mcp/src/online/app.ts`: `/health`, the metadata document, `/mcp`. Every request gets a new server and API client that hold only that request's person, so two people cannot mix. `Host` and `Origin` are checked, and a body is at most 64 KB.
- `mcp/src/online/tokens.ts`: `AccessTokenVerifier`. Signature (ES256 or RS256, by JWKS), issuer, expiry, this server's address as `aud`, a `client_id`, `role: authenticated`.
- `mcp/src/online/assertion.ts` and `backend/app/infrastructure/auth/mcp_assertions.py`: the two ends of the statement, `vl_mcp_<payload>.<HMAC-SHA256>`, good for 60 seconds, signed with `MCP_SERVICE_SECRET`.
- `mcp/Dockerfile`, `mcp/railway.json`: the Railway service.
- `backend/supabase/mcp_token_audience.sql`: the Supabase hook, below.
- `frontend/app/oauth/consent/page.tsx`, `components/ConnectApp.tsx`, `application/useAppConnection.ts`, `application/appConnection.ts`: the approval page. One centred card with its own sheet, `frontend/app/oauth/consent/consent.css`; no menu, tab bar or site footer, because it is one decision. At 37.5rem and below it is a full page under a VideoLens bar, with no card and the content centred in the height left. Whether it opens in a pop-up, a sheet or the browser is Claude's choice, not ours. Claude's mark shows only after the return address has been checked, which needs a signed-in person, so the signed-out page shows a plain plug instead.

## Rules it enforces

**An account, its daily runs, never a bill.** `AuthMethod.MCP` is treated like a VideoLens API key everywhere (`Principal.is_agent`): every run counts toward the account's daily runs, shared with the app, and past them it is refused with the app's message on every plan. Routes that need the person's own session (`require_person`) refuse it: deleting saved history, API keys, Checkout and Portal, account deletion.

**A connected app's token is not a session.** The API refuses any Supabase token that carries a `client_id`. Without that, Claude's token would pass as the person, who can delete the account or be billed. This is why the backend must be live before the OAuth server is switched on.

**The audience.** Supabase ignores the `resource` a client asks for (supabase/auth#2610) and gives every token `aud: "authenticated"`. The hook sets it to the MCP address on tokens that carry a `client_id`. Without the hook the MCP service refuses every token.

**No files.** `analyze_video` has no `file_path` online, so nothing can name a file on the server. The local version keeps it.

### Who can be connected

Anyone can register an app with Supabase under any name, "Claude" included, so the approval page goes by where the access is delivered: `https://claude.ai/api/mcp/auth_callback`, or `http://localhost:<port>/callback` and `http://127.0.0.1:<port>/callback` for Claude Code, which get an extra warning. Everything else is refused, both before the question and again on the address Supabase answers with. Add an app in `appConnection.ts` and nowhere else.

The list protects people who use our page. A Supabase access token also works on Supabase's own user endpoints, which is why it is kept this short.

### What a connected app gets

Privacy says this under "AI apps you connect". Change both when a tool or the token changes.

- Through the tools: full results of the runs it makes, their pictures on request, the last hour's runs of `mcp:<account_id>` (every connected app of the account, never the website's), and public Instagram reel lists.
- Through the token itself: the email address, and Supabase's `user_metadata`, which for a Google sign-in holds the name and picture link (Supabase's OAuth docs show the claim; not checked on a real token). The approval page says so too.
- Saved History, read only: `search_saved_runs` (`GET /api/history`; title and short summary, not the transcript) and `get_saved_run` (`GET /api/history/{run_id}`). Every saved run, the website's too (owner, 2026-12-28). `require_history_reader` lets `AuthMethod.MCP` in and still refuses API keys, so the local server does not have these two tools. The backend must be deployed before the MCP service, or they answer with the API's refusal.
- Never: deleting anything, runs kept only in a browser, the Gemini key, billing. Its own runs are saved to the account.
- An app connected before this change gets History without being asked again. Only the owner's own Claude on dev was connected then.

### Showing what is connected

`/mcp` and Account tell a signed-in person which apps they have already allowed, instead of asking them to connect again (owner, 2026-12-27). `application/useConnectedApps.ts` asks Supabase (`auth.oauth.listGrants`, behind `AuthSession.allowedApps`), which lists approvals that have not been revoked.

- It is an approval, not activity. Removing VideoLens inside Claude does not revoke it, so it can still show; the page gives the date it was allowed.
- Nothing is shown unless Supabase says so. An error, an answer after 5 seconds, or the OAuth server being off leaves the ordinary page. A VideoLens API key is never counted as a connection.
- Asked again when the person returns to the tab, which is how they come back from Claude. A failed re-check keeps the last confirmed answer.
- One line per app name, newest approval: an app registers again each time it is added. The name is the app's own, and the grant list carries no return address to check it against (approvals only happen on our page, which does check).

### Disconnecting

"Disconnect" on `/mcp` asks first, then revokes every approval under that app's name (`auth.oauth.revokeGrant`, behind `AuthSession.disallowApp`). Supabase marks the approval revoked and deletes the app's sessions and refresh tokens, so the app cannot renew. The access token it already holds keeps working until it expires, because `tokens.ts` checks tokens by signature and never asks Supabase: up to an hour at Supabase's default token lifetime, which is what the page says. If a project's "Access token expiry" is raised, change that wording. VideoLens stays in Claude's own connector list until removed there. Connecting again makes a new approval.

## Long videos

Claude gives up on a tool call after 240 seconds. Online, `analyze_video` waits 180 (`VIDEOLENS_POLL_TIMEOUT_SECONDS`), then answers that the video is still being analyzed and to call again. The second call picks up the same run and does not take another one.

## Setting it up

One environment at a time, in this order.

1. Deploy the backend and the website from a branch that has this code.
2. Create the Railway service: root directory `/mcp`, that environment's branch, a public domain, and the settings below.
3. Set `MCP_SERVICE_SECRET` on the backend service to the same value. Generate a random one of 64 characters straight into Railway, put the reference to it (`${{<backend service>.MCP_SERVICE_SECRET}}`) on the MCP service, and never paste it in a chat, a file or Git.
4. In Supabase, run `backend/supabase/mcp_token_audience.sql` with the MCP address filled in, then switch it on under Authentication, Hooks, Customize Access Token (JWT) Claims. Sign in on the website once to see that it still works: every sign-in runs through the hook.
5. Check that the project signs tokens with ES256 (JWT Keys) and that the Site URL is the website's address.
6. Under Authentication, OAuth Server: switch it on, set the authorization path to `/oauth/consent`, allow dynamic registration.
7. In Claude: Customize, Connectors, Add, Add custom connector, and the address ending in `/mcp`.
8. Set `NEXT_PUBLIC_MCP_URL` on the frontend service to that same address and rebuild it. Only now does the website's `/mcp` page say that claude.ai works; blank, it says it doesn't.

| Setting on the MCP service | Value |
|---|---|
| `MCP_PUBLIC_URL` | its own public address, `https://<domain>/mcp`. The same to the letter in the hook and in Claude |
| `AUTH_ISSUER` | `https://<ref>.supabase.co/auth/v1`, as on the backend |
| `VIDEOLENS_API_BASE_URL` | the backend's address |
| `MCP_SERVICE_SECRET` | at least 32 characters, shared with the backend only |
| `VIDEOLENS_POLL_TIMEOUT_SECONDS` | optional, 180 |

Blank `MCP_SERVICE_SECRET` on the backend turns the whole path off. To stop it in a hurry, blank it there. To replace it, change it on both; calls fail in between.

## Known limits

- **Not checked live**: that Supabase keeps `client_id` in the hook when a token is refreshed. Checked on dev on 2026-12-27 from Claude: connecting, listing reels, one 9-second reel with its six frames, recent runs, and that it counted one daily run and no paid extra.
- Retry memory is per process. After a redeploy, "call again" for a video still being analyzed starts a new run.
- Supabase's OAuth server is in beta.
- The image is not in the Grype scan; `npm audit` in the `mcp` CI job covers its packages, and the Alpine floors are copied from the frontend's.

## Tests

`mcp/test/online.test.mjs` (real HTTP, a stub API and a stub sign-in service), `tests/infrastructure/auth/test_mcp_assertions.py`, and cases in `test_identify_caller.py`, `test_create_run.py`, `test_billing.py`, `test_delete_account.py` and `test_startup.py`. The approval page and the SQL have no automated test; both were checked by hand on 2026-12-27, the page in Chromium with Supabase mocked and the SQL on a local Postgres 16.

## Changelog
- 2026-12-27 · Claude (MCP online thread) · first version: the online server, the API's MCP statement, the approval page, the audience hook, the Railway build files
- 2026-12-27 · frontend agent · approval page moved off `.legal-page` onto its own `.consent-page` column (43.5rem, nav-centred, clamp() top padding): measured 372-1068 at 1440 and 16-374 at 390, the same as Gemini key; Privacy unchanged
- 2026-12-27 · Claude (MCP online thread) · approval page redesigned at the owner's request: a centred card in place of the full site frame; first live test on dev recorded
- 2026-12-27 · Claude (MCP online thread) · owner: on a phone the approval page is an ordinary full page, not a floating card; the expired notice no longer links to the website
- 2026-12-27 · Claude (MCP online thread) · owner compared it with Figma's connect page: marks joined by a dotted arrow, the sign-in form without its own title (`SignInCard plain`), full-width buttons on a phone with Connect first; content centred top to bottom on phones too
- 2026-12-27 · Claude (UX audit thread) · merged into the UX audit branch: this page's own card and sheet replace the short-lived `.consent-page` column, whose styles are removed from globals.css
- 2026-12-27 · Claude (connected apps thread) · `/mcp` and Account show the apps an account has already allowed (`useConnectedApps`, `AuthSession.allowedApps`)
- 2026-12-27 · Claude (connected apps thread) · Disconnect on `/mcp`, and `NEXT_PUBLIC_MCP_URL` as the last setup step
- 2026-12-27 · Claude (project thread) · "What a connected app gets", and the Privacy section that says it
- 2026-12-27 · Claude (project thread) · the approval page names the name and profile picture beside the email, as Privacy does
- 2026-12-27 · Claude (project thread) · Privacy section rechecked against the routes: an API key also reads the plan's renewal date, the saved count, pictures and Instagram reels
- 2026-12-28 · Claude (project thread) · connected apps can search and open saved History (`search_saved_runs`, `get_saved_run`); the approval page, Privacy and `/mcp` say so; API keys have their own Privacy section
- 2027-01-01 · Claude (code review fixes) · one person's failing calls no longer lock the whole server out of the API (per-IP failed-credential limit)
