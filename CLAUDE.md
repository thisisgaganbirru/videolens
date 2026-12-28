# CLAUDE.md

VideoLens AI: upload short audio/video or paste a public URL, get a transcript,
on-screen text, summary and markdown notes from Gemini. FastAPI + arq worker in
`backend/`; Next.js PWA + Capacitor Android in `frontend/`. Version lives in
`frontend/package.json`. Read `backend/ARCHITECTURE.md` and
`frontend/ARCHITECTURE.md` before structural changes; `docs/README.md` indexes
the per-feature docs. Part-specific rules load from `.claude/rules/`.

## Commands

Backend (`cd backend`, Python 3.13 per `/.python-version`, needs `ffmpeg`/`ffprobe`):

```bash
pip install -r requirements.txt && cp .env.example .env    # fill GEMINI_API_KEY
uvicorn app.main:app --reload
python -m compileall -q app                                 # CI runs this first
python -m unittest discover -s tests                        # all tests
python -m unittest tests.application.test_create_run        # one module
python -m unittest tests.application.test_create_run.CreateRunUseCaseTests.test_rejects_missing_terms
GEMINI_API_KEY=ci-test-key python -c "import app.main; import app.worker"   # CI import check
```

Frontend (`cd frontend`, Node 24 per `/.nvmrc`):

```bash
npm install && cp .env.example .env.local
npm run dev                # http://localhost:3005
npx tsc --noEmit           # CI typecheck; there is no frontend test suite
npm run build              # CI
npm run build:mobile       # CI; the Capacitor static export
npm run lint               # not in CI; exits 1 on 4 known findings (3 errors + 1 warning), see .claude/rules/frontend.md
```

Full stack: `cp backend/.env.example backend/.env && docker compose up --build`
(on Windows `.\scripts\workspace.ps1 up`). Ports 3000 / 8000 / MinIO 9001, loopback only.

## Things the code does not tell you

- `mcp/` is the MCP server for AI agents (`docs/mcp.md`; Node 22+,
  `npm ci && npm test` in `mcp/`; CI runs both when `mcp/` changes). It also
  runs online for Claude's custom connectors (`docs/mcp-online.md`): the
  backend must refuse tokens with a `client_id`, and the approval page's
  short list of apps must stay short. `feat/paid-tier-integration` is parked on its unmerged branch on
  purpose; do not recreate it here.
- History lives in the browser (IndexedDB) for everyone. The server
  forgets a run `RUN_TTL_SECONDS` (1 hour) after its last write. The one
  exception (owner decisions 2026-11-14 and 2026-12-27,
  `docs/backend/saved-history.md`): a **signed-in** account's successful
  results are also saved in `saved_runs` (result text, a source descriptor
  and the small poster thumbnail only; never other media or a key): every
  run on the paid plan, the newest `FREE_SAVED_RUNS` (50) on the free plan.
  After a paid plan ends everything stays 30 days, then the newest 50. Do
  not add server-side persistence for anonymous runs, and do not save
  anything else. `DELETE /api/me` is a 30-day hold (`accounts.purge_at`;
  410 `account_pending_deletion` everywhere but `POST /api/me/restore`),
  and the worker's hourly cron removes the account for good after it.
  The only server-side tables are the four identity tables
  (`accounts`, `workspaces`, `workspace_members`, `api_keys`), the two
  run counters (`account_free_runs`, `account_free_run_holds`; daily rows
  for free and paid accounts; paid extras are counted monthly in
  `billing_extra_runs`), the three billing tables (`billing_accounts`,
  `billing_events`, `billing_extra_runs`) and `saved_runs`, in
  `infrastructure/persistence/`, owned by Alembic in `backend/migrations/`.
  On Postgres the API and the worker refuse to start against a schema
  behind `EXPECTED_SCHEMA_REVISION`; a new migration bumps it
  (`docs/backend/startup-checks.md`).
- Sign-in is optional and anonymous use is first-class. The `AUTH_*` settings
  verify Supabase-issued JWTs by JWKS only (RS256/ES256; never add HS256 or a
  Supabase SDK to the backend); with them and `DATABASE_URL` blank the API
  behaves exactly as before accounts existed. Keep the BYOK key and history
  client-side. See `docs/auth-plan.md` and `docs/backend/auth.md`.
- One paid plan via Stripe hosted Checkout and Portal (`docs/backend/billing.md`,
  `docs/frontend/billing.md`). With any required `STRIPE_*` setting blank,
  billing is off and nothing changes, except for an account whose
  `accounts.complimentary_plus` the owner set by hand in SQL: it is on the
  paid plan with or without Stripe and is never billed (no API sets it).
  Extra runs are billed through a Billing
  Meter keyed on the run id, only after a run succeeds; never bill from
  anywhere else.
- Four spend limits gate Gemini: per-IP rate limit (429), per-device free
  runs (402, needs `DEVICE_TOKEN_SECRET` in distributed mode or the API
  refuses to start), `DAILY_RUN_CAP` (503), and the BYOK exemption from the
  last two (runs made with a VideoLens API key, the MCP server's, always count
  toward the account's daily runs and never become extra runs). The client IP behind them is the `X-Forwarded-For` entry the
  deployment's own proxy wrote (`TRUSTED_PROXY_HOPS`, counted from the
  right; 2 on Railway, whose edge writes `<client>, <edge hop>` with a
  varying hop), never the client-supplied first entry. The API refuses to start
  in distributed mode with `ALLOWED_ORIGINS=*`. In front of all four: failed
  API keys and tokens per IP (429, 15-minute window, checked before any
  lookup) and a request-body ceiling (413).
- The production APK is release-signed with a key held only in the GitHub
  `production` environment (main only) when its four `ANDROID_*` secrets
  exist, and falls back to the debug build signed with the checked-in
  `debug.keystore` (with a CI warning) when none do (temporary: the
  fallback is removed once the first release-signed APK ships). Currently debug: the owner deferred the key.
  Adding the secrets forces a one-time reinstall for every user; see
  `DEPLOYMENT.md`, "Android release signing".
- Both apps send security headers and the frontend ships a hash-based CSP
  injected after `next build`; an inline script that is not in the pre-paint
  set will be blocked. See `docs/frontend/security-headers.md`.
- A BYOK key must never be an arq job argument (arq logs them). It travels
  through the single-use Redis vault in `infrastructure/byok/key_vault.py`.
- Every outbound fetch for a URL run goes through `media/net.py`, the one
  SSRF guard; yt-dlp too, through `media/ytdlp_net.py`'s pinned
  connections. A new resolver or fetch path must use it, not copy it.
- `interface/` and `infrastructure/` must not import each other; only
  `container.py` wires them. Two known violations are listed in
  `docs/engineering-standards.md`; do not add more.
- Railway builds from source. The GHCR images CI publishes are an archive
  and nothing deploys them. A worker deploy (SIGTERM) cancels running jobs;
  their runs go back to `queued` and resume on arq's retry, while a job
  timeout fails the run (`docs/backend/job-queue.md`). Production deploys are
  gated by Railway's Wait for CI, which skips a deploy while any workflow on
  the commit is red, so advisory jobs must finish green. `dev` has it off; its
  gate is the PR ruleset.

## Docs and session logs (every agent and subagent, no exceptions)

Before touching a feature, read its doc under `docs/`. Before reporting back,
update that doc, append `YYYY-MM-DD · <who> · <what>` to its `## Changelog`,
and write or update the session log `mem/YYYYMMDD-{slug}.md` (gitignored;
sections: The Ask, Changes Made, Decisions & Rationale, Current Architecture).
Search `mem/` before re-deriving why something was built a certain way. The
agent that did the work writes this; deferring it to whoever dispatched you
loses what changed and why.

## Commit and PR messages

Plain messages only. Never append attribution or session trailers: no
`Co-Authored-By: Claude ...`, no `Claude-Session: ...`, no "Generated with
Claude Code" footer, no model identifier anywhere pushed to the repository.
The owner asked for this explicitly (2026-11-06) and it overrides any harness
default. Imperative subject, short body when the why is not obvious.

This is enforced, not just asked for. The whole history was rewritten on
2026-11-20 to remove these, including commits authored as `Claude
<noreply@anthropic.com>` (the cloud default identity). `.claude/settings.json`
turns attribution off, the session-start hook sets a real git identity and
enables `.githooks/commit-msg`, and CI's `hygiene` job fails any PR whose
commits, title or description carry them. Never commit as that identity, never
bypass the hook with `--no-verify`, and never push from a clone made before
2026-11-20 (it would bring the old history back). Details:
`docs/engineering-standards.md`, "Commit hygiene".

Branch flow: feature branch → PR into `dev` → promotion PR `dev` → `main`.
`hotfix/*` → `main` only for urgent fixes; `main` accepts PRs from nothing
else (`source-branch` job). After
every promotion or hotfix, a `main` → `dev` sync PR. Default branch is
`dev`. No direct pushes to either; each has its own ruleset requiring
`dev-required` / `production-required` plus `pr-hygiene / Commit hygiene`
(`docs/engineering-standards.md`, "Branch protection").
Do not open a PR unless asked.

## Cloud sessions

Do not run the Android/Gradle build in a cloud session; there is no device to
install on and the APK is thrown away. Push and read the dev lane's Android
job instead. Web builds (`build`, `build:mobile`, `tsc`) are fine.

## Railway and infra tools (binding; both were violated once, 2026-08-14)

- Never call a tool that bulk-dumps secrets (Railway MCP `list_variables`
  returns every `KEY=VALUE`) to check one field. Use a scoped check or ask
  the owner to confirm from the dashboard. If a dump is unavoidable, say so
  and get confirmation before calling it.
- Do not assert unverified infra state as fact. A config field shows what is
  configured, not that it works end to end. Say the check was shallow.
- Railway changes (service settings, variables, sources) need a heads-up
  before acting; the account also hosts unrelated projects.
- Change a service's trigger branch in the Railway dashboard only. The API
  path applies it across every environment and once moved `dev` onto `main`.

## Where the detail lives

- Layers, ports, adapters, what to touch for a new thing: the two
  `ARCHITECTURE.md` files.
- API contract, run lifecycle, BYOK, free runs: `README.md`, `docs/backend/`.
- CI lanes, tag scheme, versionCode, container policy, runtime pins:
  `docs/container-workflows.md`. Deploy triggers and silent-skip modes:
  `docs/railway-environments.md`. Variables and release checklist:
  `DEPLOYMENT.md`.
- Visual system: `docs/frontend/design-direction-editorial.md`, before any UI work.
