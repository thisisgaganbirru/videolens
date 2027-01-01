# VideoLens AI Deployment

Last updated: November 7, 2026

Since the previous version of this plan (August 15, 2026) the following have
shipped and are reflected below: per-device **free runs** with signed device
tokens (and the `DEVICE_TOKEN_SECRET` they require), the **capabilities**
endpoint, the **release index** endpoint (which retired the bot commit that
used to write `version.json` into the repo), the **caption-only fallback** for
links whose video cannot be fetched, the server-side **history thumbnail**,
the CI redesign into three lanes (2026-10-29), the first promotion through the
production lane (2026-11-06, version 2.2.0), the landing page at `/` with the
tool at `/app`, and the Editorial redesign with its installed-app shell. The
project's name ("VideoLens AI") is under active review and may change before
public release — package ID, domains, and Play Store listing all depend on
that decision landing first; nothing below assumes a specific outcome.

## Decision

Release VideoLens AI in two stages:

1. Deploy and validate the production web application.
2. Package the proven web frontend as an Android application with Capacitor.

The Android application will remain a client of the hosted backend. Media
downloads, FFmpeg processing, Gemini requests, API keys, quotas, and
temporary files must not be moved into the mobile application.

## Target Architecture

```text
Web browser / installed PWA / Android app
           |
           | HTTPS
           v
Next.js frontend (static shell; History lives in the browser's IndexedDB)
           |
           | GET  /api/free-runs        (device token + today's allowance)
           | POST /api/runs
           | GET  /api/runs/{run_id}
           | GET  /api/runs             (one-time import only)
           | GET  /api/capabilities     (what works, before uploading)
           | GET  /api/releases         (Releases tab, Android update check)
           v
FastAPI backend (interface/api)
           |
           v
application/ use cases  ->  domain/ (rules, entities, ports)
           |
           v
infrastructure/ adapters
  |-- resolver chain: yt-dlp, then direct HTTP (all through one SSRF guard)
  |-- caption fallback when the media itself cannot be fetched
  |-- validation and FFmpeg normalization; server-side thumbnail
  |-- Gemini upload and analysis (retries, optional fallback model)
  |-- free-run allowance + HMAC device tokens (Redis)
  |-- BYOK key vault (single-use, never logged)
  |-- GitHub Releases (server-side token)
  `-- temporary-file cleanup
```

Production separates API handling from background processing, and the arq
worker is its own deployable service, not a thread inside the API:

```text
FastAPI API -> Redis queue -> arq worker -> Redis run state (RUN_TTL_SECONDS)
                                  |
                                  v
                          BYOK key vault (Redis, single-use, 15 min TTL)
```

See `backend/ARCHITECTURE.md` for the full layer breakdown and
`docs/backend/` for per-feature reference docs (auth, BYOK, free runs,
cost/abuse protection, run storage, job queue, capabilities, releases, etc.)
— this plan stays focused on what's required to *release*, not how each piece
works internally.

## Phase 1: Production Readiness

Complete these items before making the application publicly available.

### Required

- [x] Store production run state in Redis instead of process memory.
- [x] Execute downloads and analysis through a background worker queue (arq,
      deployed as its own Railway service — see `railway.worker.json`).
- [x] OIDC bearer-token verification is implemented (`JwtVerifier`,
      `AUTH_JWKS_URL`/`AUTH_ISSUER`/`AUTH_AUDIENCE`) but disabled by default
      (`ALLOW_ANONYMOUS=true`).
- [ ] Choose an OIDC provider, configure the three `AUTH_*` variables in
      production, and decide whether anonymous access stays enabled
      alongside it or gets turned off.
- [x] Bind anonymous quotas to a stable client ID and authenticated quotas to
      tokens.
- [x] Limit concurrent FFmpeg and Gemini operations in the worker
      (`WORKER_MAX_JOBS`, `WORKER_JOB_TIMEOUT_SECONDS`).
- [x] Make CORS origins explicit and configurable for production.
- [x] Add structured JSON logging; connect an external error monitor during
      deployment.
- [x] Remove temporary local and object-storage media after success or
      failure.
- [x] Add privacy, terms and contact pages.
- [ ] Before release, set the real contact address (`CONTACT_EMAIL` in
      `frontend/components/contactAddress.ts`).
- [x] Require a media permission and copyright acknowledgement before
      submission.
- [x] BYOK: caller-supplied Gemini keys never reach `RunRepository` or logs,
      and are single-use via a dedicated Redis entry with a 15-minute
      safety-net TTL (see `docs/backend/byok.md`).
- [x] Daily global spend backstop (`DAILY_RUN_CAP`) independent of per-caller
      rate limiting; BYOK runs are exempt from this cap since they don't
      spend the shared key, but remain subject to the normal rate limit.
- [x] Per-device free runs (`FREE_RUNS_PER_DEVICE`, `FREE_RUNS_PER_IP`)
      shipped 2026-11-01 (`docs/backend/free-runs.md`). The API refuses to
      start in distributed mode without `DEVICE_TOKEN_SECRET` on both the
      backend and worker services, so the healthy 2026-11-06 production
      deploy implies it is set; confirm from the Railway dashboard rather
      than from this checkbox.
- [ ] At release, set the Terms effective date
      (`frontend/app/terms/page.tsx`, now "November 14, 2026") to the day it
      goes live (owner, 2026-12-27): the MCP account rule was added after it.
- [ ] Signed-in free runs (`FREE_RUNS_PER_ACCOUNT_DAILY`, default 10 per
      UTC day per account; added 2026-11-13 as 10 per month, daily since
      2026-11-14). Apply Alembic `0003_account_free_runs` and
      `0005_account_daily_free_runs` (which needs `0004_billing` before it)
      to the environment's database **before** deploying the code: without
      the tables, or with `period` still varchar(7), every signed-in run
      without a key fails at admission. Remove any
      `FREE_RUNS_PER_ACCOUNT_MONTHLY` variable (no longer read); if it was
      set to 0 to turn the allowance off, set `FREE_RUNS_PER_ACCOUNT_DAILY=0`.
- [ ] Paid plan (Stripe, added 2026-11-13, `docs/backend/billing.md`). Off
      until the `STRIPE_*` variables are set. Order: apply Alembic
      `0004_billing`, deploy the code with `STRIPE_*` blank, create the
      Stripe test-mode Product, Prices and Meter, set the variables on the
      backend **and** worker, add the webhook endpoint
      `https://<api>/api/billing/webhook`, then check `billing: ok` in
      `GET /api/capabilities` and run one test checkout. Not yet applied
      or configured in any environment. Since 2026-11-14 the paid plan's
      included runs are `PAID_RUNS_PER_DAY` (default 60 per UTC day);
      `PAID_RUNS_PER_MONTH` is no longer read. If an environment has
      `PAID_RUNS_PER_MONTH` set, delete it and set `PAID_RUNS_PER_DAY`
      instead (or leave it unset for 30), on the backend **and** worker.
      No migration: 0005 already widened `period`.
- [ ] Free accounts save their newest 50 runs (2026-12-27,
      `docs/backend/saved-history.md`). No migration and no new variable to
      set (`FREE_SAVED_RUNS` defaults to 50). Deploy backend, worker and
      frontend together, so the Privacy page matches what is saved.
- [ ] Paid saved history and the 30-day deletion hold (added 2026-11-14,
      `docs/backend/saved-history.md`). Apply Alembic `0006_saved_history`
      to the environment's database **before** deploying the code: the
      code reads the new `accounts` columns on every signed-in request.
      Deploy backend and worker together (the worker saves results and
      runs the hourly `account_cleanup` cron). Optional variables:
      `PAID_SAVED_RUNS_GRACE_DAYS`, `PAID_SAVED_RUN_MAX_BYTES`,
      `ACCOUNT_DELETION_HOLD_DAYS` (defaults 30 / 2097152 / 30). Not yet
      applied or deployed in any environment.
- [x] Abandoned runs are reported as failed instead of polling forever
      (`GetRunUseCase` staleness backstop, arq cancellation handling).
- [x] `GET /api/capabilities` reports which dependencies work, and the app
      shows it before anyone uploads; `GET /api/readiness` for the
      platform health check.
- [x] `GET /api/releases` serves the release index server-side
      (`GITHUB_TOKEN`), so no workflow commits to the repository.
- [x] Security headers on every API response and a hash-based CSP on the
      web and Android builds; WebView storage excluded from Android backups;
      client IP taken only from the proxy-written `X-Forwarded-For` entry;
      read endpoints rate-limited (2026-11-07 security pass, tracked in
      `VideoLens-Security-Assessment-2026-11-07.xlsx`).
- [ ] Set the four `ANDROID_*` release-signing secrets (deferred until the
      project has its own accounts). Until then the production lane ships a
      debug-signed APK with a warning; setting all four switches the next
      `main` release to release signing, which forces a one-time reinstall
      (see "Android release signing" below).
- [ ] After the first release-signed APK ships, remove the debug fallback
      from `reusable-android-checks.yml` so production is release-signed
      only and fails without the secrets.

### Operational Constraints

- Do not advertise support for every social-media URL. Platform
  authentication and downloader behavior change frequently; yt-dlp is
  pinned by hash and bumped weekly by Dependabot, and the `url_download`
  capability probe flags a copy older than 120 days.
- Never commit Gemini credentials, browser cookies, a `cookies.txt` file, or
  a user's BYOK key.
- Production cookies, if legally and operationally required, must be mounted
  as a secret and periodically rotated.
- Local mode uses in-memory runs and an in-process BYOK dict. Production must
  configure Redis, object storage, and the worker before scaling to multiple
  backend replicas — the BYOK key vault and the free-run counters
  specifically depend on Redis to cross the API/worker process boundary
  safely, and every replica must share `DEVICE_TOKEN_SECRET` or they reject
  each other's device tokens.
- `ALLOWED_ORIGINS` must never be `*` in a distributed (`REDIS_URL` set)
  deployment; since 2026-11-07 the backend refuses to start if it is. The
  Capacitor WebView's `https://localhost` origin is allowed in code and does
  not belong in this variable.
- Free runs are easy to bypass by design (clearing storage mints a new
  device; the per-IP backstop is the only thing behind that). They limit
  casual spend, not a determined abuser; `DAILY_RUN_CAP` and the key's own
  quota alert are what actually bound the bill.

## Phase 2: Deploy the Web Application

### Recommended Hosting

Use one Railway project with three isolated services from this repository —
the API and the worker are separate deployments sharing the same image and
environment variables, not one process:

| Service | Root directory | Config | Purpose |
| --- | --- | --- | --- |
| `videolens-backend` | `/backend` | `railway.json` | FastAPI: `interface/api`, routes, CORS, rate limiting |
| `videolens-worker` | `/backend` | `railway.worker.json` | arq worker: `python -m arq app.worker.WorkerSettings` — runs `ProcessRunUseCase` |
| `videolens-frontend` | `/frontend` | `railway.json` | Next.js user interface |

The worker service must set the *same* `GEMINI_API_KEY`, `REDIS_URL`,
`S3_*`, `DEVICE_TOKEN_SECRET`, and media-processing variables as the backend
service — it's the process that actually downloads, normalizes, and analyzes
the video. It must also share **`DATABASE_URL`** and every **`STRIPE_*`**
variable with the API whenever the API has them. A worker without them still
starts and processes runs, but silently: extra runs are never billed (their
held ledger rows are voided after two days), paid results are never saved to
history, signed-in free-run holds are never settled, and the hourly purge
removes nobody, which breaks the 30-day deletion promise. Since 2026-11-20 the
worker refuses the same misconfigurations as the API (billing without a
database, SQLite when distributed, a schema older than the code), and both
services log one `Startup mode {...}` line (role, mode, database dialect,
schema state, billing, auth, object storage; switches only, no values):
compare the two lines after any variable change
(`docs/backend/startup-checks.md`). A worker with `DATABASE_URL` blank while
the API has it is not refused (nothing in the worker can see the API's
variables); the two lines are how to spot it.

Railway supports separate root directories for isolated monorepo services and
uses a service Dockerfile when present:

- [Railway monorepo deployment](https://docs.railway.com/deployments/monorepo)
- [Railway Dockerfiles](https://docs.railway.com/builds/dockerfiles)

### Current Railway state

This exists already (created 2026-08-13) — don't recreate it, extend it.
None of the below is secret (IDs and URLs only; actual credentials live only
in Railway's variable store, never here). `docs/railway-environments.md` is
the living reference for this section; it holds the deploy-trigger semantics
and is updated whenever they are re-verified.

- **Account/workspace**: `gaganbirru's Projects`
  (`cae11393-e3fe-4c9c-a69b-3ae93206cab1`) — same account as the unrelated
  personal `relay-resume` project, kept isolated as a separate Railway
  project. Workspace-level spend limit: soft $15 / hard $25.
- **Project**: `videolens` (`7ad439b2-a26e-4e54-9233-f2c54afdece5`),
  `isPublic: false`, `prDeploys: false`.
- **Environments**: `dev` (`35fc5dbc-478a-4ebc-9ca8-ea5a75a9b267`) tracks
  branch `dev`; `production` (`e30dcf31-667e-43e1-b8c2-94882b8a9716`,
  created 2026-08-29 by forking `dev`) tracks `main`. Both autodeploy.
  **Wait for CI** is on for `production` (verified 2026-10-29; held the
  2026-11-06 promotion deploy until the production lane went green) and off
  for `dev`, where it is a no-op anyway because a push to `dev` runs no
  workflow; branch protection on the PR is the `dev` gate.
- **`dev` services**, each source-wired to `thisisgaganbirru/videolens`
  branch `dev`, `deploy.sleepApplication: true` (scale to zero when idle):
  - `videolens-backend` — `/backend` — `https://videolens-backend-dev.up.railway.app`
  - `videolens-worker` — `/backend`, `deploy.startCommand` overridden to
    `python -m arq app.worker.WorkerSettings` (no domain, not HTTP-facing)
  - `videolens-frontend` — `/frontend` — `https://videolens-frontend-dev.up.railway.app`
  - `Redis` — managed, wired via `${{Redis.REDIS_URL}}`, private network only
  - `videolens-dev-media` — S3-compatible bucket, region `iad`
- **`production` services**: the same, forked from `dev` with variables
  carried over, then corrected where they named the environment —
  `NEXT_PUBLIC_API_BASE_URL` (frontend) and `ALLOWED_ORIGINS` (backend) both
  point at the production URLs:
  - `videolens-backend` — `https://videolens-backend-production.up.railway.app`
  - `videolens-frontend` — `https://videolens-frontend-production.up.railway.app`
  - `videolens-worker`, `Redis`, bucket — as in `dev`
- **Status**: the 2026-11-06 promotion (version 2.2.0, release
  `v2.2.0-build350`) deployed to `production` once its lane went green
  (`docs/railway-environments.md`). The last recorded hands-on check was
  2026-08-29: `/api/health` 200, `mode: distributed`, every capability
  `ok`. Re-check `/api/readiness` and `/api/capabilities` before a release;
  this document is not a live status page.
- **Railway builds from source.** The GHCR images CI publishes are a
  scanned archive, not what deploys. Change a service's trigger branch in
  the dashboard only; the API path applies it across every environment.

### Environment-specific automation

Local workspace, dev, and production automation are intentionally separate.
`docker-compose.yml` is local-only. Pull requests into `dev` run only the
checks a change touches, with an advisory security scan and, when
`frontend/` changed, a dev-flavoured APK kept 14 days as a workflow artifact;
a merge into `dev` runs nothing and Railway deploys it. The promotion PR into
`main` runs the full checks with the security scan enforced, and the merge
builds each production image once, scans it, publishes it behind the
protected GitHub `production` environment (whose `PRODUCTION_API_BASE_URL`
variable is baked into the frontend image), builds the APK against the
production backend, and publishes the GitHub Release. `dev` publishes no
images.

No GitHub workflow deploys Railway at all, in either environment, and that is
by design: Railway builds from the repository itself and the published images
are an archive. `Wait for CI` is what ties them together — Railway holds a
push-triggered deploy until every workflow on that commit succeeds, so a
commit failing the container scan never reaches a running service. See
`docs/railway-environments.md` for the topology and `docs/container-workflows.md`
for the source files, tags, gates, and operator setup.

### Backend & Worker Variables

Configure these as Railway service variables on **both** the backend and
worker services (unless noted otherwise). Defaults are in
`backend/.env.example`.

```env
GEMINI_API_KEY=<secret>
GEMINI_MODEL=gemini-3.6-flash
# Optional second model tried once GEMINI_MODEL has exhausted its 429/5xx
# retries (GEMINI_RETRY_ATTEMPTS=6, GEMINI_RETRY_MAX_DELAY_SECONDS=20).
GEMINI_FALLBACK_MODEL=
# Optional (worker): per-part media resolution for a multi-slide post's image
# slides; default high, blank = the model's default.
GEMINI_SLIDE_IMAGE_RESOLUTION=high
# Video sampling (docs/backend/gemini-analysis.md). Both off = Gemini's own
# defaults (1 fps, 70 tokens a frame). "high" is 280 a frame, for on-screen
# text ("medium" is the same 70 as "low" on Gemini 3); GEMINI_VIDEO_FPS is 0
# or 0.5-2, and 2 doubles frame tokens. Both also reach a carousel's video
# slides (per part); its image slides keep the setting above. A run whose
# estimated video tokens exceed GEMINI_VIDEO_TOKEN_BUDGET (<= 0 = off) goes
# back to the defaults. Set them on the worker.
GEMINI_VIDEO_FPS=0
GEMINI_MEDIA_RESOLUTION=
GEMINI_VIDEO_TOKEN_BUDGET=400000
# Optional (worker): output cap and Gemini 3 thinking level (minimal, low,
# medium, high, xhigh). 0 / blank = not sent. Neither has been tried live.
GEMINI_MAX_OUTPUT_TOKENS=0
GEMINI_THINKING_LEVEL=
# Optional (worker): links for the resources a result names
# (docs/backend/resource-links.md). verified (default) costs one grounded
# Gemini call per run that lists any (Google Search grounding is billed per
# query past a monthly free allowance); search = search links only; off = none.
RESOURCE_LINKS=verified
RESOURCE_LINKS_MAX=10
# Optional (worker): gemini (default) lets Gemini open YouTube videos itself, with
# the download as fallback; download always downloads (docs/backend/youtube-links.md).
YOUTUBE_LINKS=gemini
RATE_LIMIT_PER_HOUR=20
# Looser per-IP limit on the read endpoints (polling, run list, free-runs).
READ_RATE_LIMIT_PER_MINUTE=120
# Trailing X-Forwarded-For entries written by the platform's own proxy; the
# client IP is that many from the end. 2 on Railway (default): its edge writes
# "<client>, <edge hop>" and the edge hop varies per request, so 1 keys every
# request differently and no per-IP limit trips. 0 = use the socket peer.
TRUSTED_PROXY_HOPS=2
# Failed credentials per client IP per 15 minutes before 429 (<= 0 = off).
AUTH_FAILURE_LIMIT_PER_IP=30
MAX_FILE_SIZE_MB=200
MAX_DURATION_SECONDS=180
# Signed in (JWT or account API key) AND own Gemini key on the run: the bigger
# set. Same values on backend and worker. At or below the standard value =
# the standard value. The client reads both sets from GET /api/limits.
SIGNED_IN_BYOK_MAX_DURATION_SECONDS=600
SIGNED_IN_BYOK_MAX_FILE_SIZE_MB=500
# Tallest video yt-dlp fetches for a URL run; FFmpeg re-encodes anyway.
YTDLP_MAX_HEIGHT=720
# Global daily backstop across ALL callers, UTC day. 0 disables it.
DAILY_RUN_CAP=200
# Anonymous free runs per device / per IP, per UTC day (BYOK runs exempt).
FREE_RUNS_PER_DEVICE=3
FREE_RUNS_PER_IP=10
# Signed-in accounts (no own key): free runs per UTC day, counted per
# account instead of per device. Needs migrations 0003 and 0005 applied first
# wherever DATABASE_URL is set. <= 0 = off (signed-in callers fall back to the
# device rule). Replaces FREE_RUNS_PER_ACCOUNT_MONTHLY (no longer read).
FREE_RUNS_PER_ACCOUNT_DAILY=10
# REQUIRED while REDIS_URL is set and FREE_RUNS_PER_DEVICE > 0 (the API
# refuses to start without it). Same value on backend and worker. Generate
# with: python -c "import secrets; print(secrets.token_urlsafe(32))"
# Rotating it re-issues every device a token and resets today's counts.
DEVICE_TOKEN_SECRET=<secret>
# How long a run (and its entry in a caller's history list) stays in Redis
# after its last write. 1 hour: the browser keeps History (IndexedDB), so
# the server only holds a run until it is delivered.
RUN_TTL_SECONDS=3600
# Worker-only in effect, but harmless to set on both:
WORKER_MAX_JOBS=2
WORKER_JOB_TIMEOUT_SECONDS=600
# Timeout of the process_long_run job (signed-in + BYOK runs, up to 10 min
# of media). Set on BOTH services: the API uses it for the stale-run check
# (+120 s) and the long-run slot expiry, the worker for the arq timeout.
WORKER_LONG_JOB_TIMEOUT_SECONDS=1800
# Wall-clock limit on a run's link downloading, in the worker: yt-dlp, the
# plain-file fallback and the caption fallback share it. Under the job timeout.
DOWNLOAD_DEADLINE_SECONDS=300
# Worker: on SIGTERM (a deploy) keep running in-flight jobs this long before
# cancelling them; a cancelled job is re-queued and resumes on the next
# worker. 0 (default) = cancel at once. Keep it several seconds UNDER the
# worker service's stop grace period on Railway (its draining time; check the
# service settings, not assumed here). A worker killed mid-wait leaves its
# jobs locked for the job timeout and the stale-run check fails them first.
WORKER_JOB_COMPLETION_WAIT_SECONDS=0
# Postgres pool per process (see "Database connections" below). Same on both.
DATABASE_POOL_SIZE=5
DATABASE_MAX_OVERFLOW=10
TEMP_DIR=/tmp/videolens
ALLOWED_ORIGINS=https://app.example.com
REDIS_URL=<Railway Redis URL>
# On Railway, reference the environment's bucket service instead of pasting
# values, so a rotated key or the hashed bucket name can never go stale
# (the dev bucket is videolens-dev-media):
S3_ENDPOINT_URL=${{videolens-dev-media.ENDPOINT}}
S3_REGION=${{videolens-dev-media.REGION}}
S3_BUCKET=${{videolens-dev-media.BUCKET}}
S3_ACCESS_KEY_ID=${{videolens-dev-media.ACCESS_KEY_ID}}
S3_SECRET_ACCESS_KEY=${{videolens-dev-media.SECRET_ACCESS_KEY}}
# Use the URL style the bucket's Credentials tab names. Buckets created before
# Railway moved to virtual-hosted URLs (videolens-dev-media, 2026-08-13) need
# `path`; newer ones take `virtual`. The wrong one is a bare 403 on HeadBucket.
S3_ADDRESSING_STYLE=path
# Backend only: read access to this repository's releases for
# GET /api/releases (the Releases tab and the Android update check). A
# fine-grained token with read-only Contents access. Blank = the endpoint
# returns an empty index and update checks no-op.
GITHUB_TOKEN=<secret>
GITHUB_REPO=thisisgaganbirru/videolens
# Instagram account lookup (docs/backend/instagram-accounts.md), API service
# only. Blank token or user id = off.
INSTAGRAM_GRAPH_TOKEN=<secret or blank>
INSTAGRAM_BUSINESS_USER_ID=<numeric id or blank>
META_APP_SECRET=<secret or blank>
# Worker: false stops yt-dlp for looked-up reels Meta gives no video for.
INSTAGRAM_YTDLP_FALLBACK=true
AUTH_JWKS_URL=<OIDC JWKS URL>
AUTH_ISSUER=<OIDC issuer>
AUTH_AUDIENCE=<OIDC audience>
ALLOW_ANONYMOUS=true
# Paid plan (docs/backend/billing.md). Leave STRIPE_SECRET_KEY blank and
# billing is off (the free rules, exactly as before). Set on BOTH services:
# the worker reports extra runs to Stripe. Needs DATABASE_URL in
# distributed mode (the API refuses to start otherwise) and migration
# 0004_billing applied first. Test-mode keys until the owner switches.
STRIPE_SECRET_KEY=<secret, sk_test_...>
STRIPE_WEBHOOK_SECRET=<secret, whsec_...>
STRIPE_PRICE_MONTHLY=<price_...>
STRIPE_PRICE_YEARLY=<price_... or blank>
STRIPE_PRICE_EXTRA_RUN=<price_... (metered, monthly)>
STRIPE_PRICE_EXTRA_RUN_YEARLY=
STRIPE_METER_EVENT_NAME=videolens_extra_run
BILLING_RETURN_ORIGIN=https://app.example.com
# Included runs per UTC day (replaces PAID_RUNS_PER_MONTH, no longer read).
PAID_RUNS_PER_DAY=60
# Runs a paid account may start per hour, instead of RATE_LIMIT_PER_HOUR.
PAID_RATE_LIMIT_PER_HOUR=60
# Extra runs per account per UTC month; stays monthly.
PAID_EXTRA_RUNS_MONTHLY_CAP=200
PAID_MAX_DURATION_SECONDS=0
PAID_MAX_FILE_SIZE_MB=0
# Saved history and the deletion hold, docs/backend/saved-history.md.
# Needs migration 0006_saved_history applied first. Same values on both.
# Runs a free account keeps, newest first; 0 = free runs are not saved.
FREE_SAVED_RUNS=50
# Days everything stays after a paid plan ends, before only those are kept.
PAID_SAVED_RUNS_GRACE_DAYS=30
# Largest result saved (JSON bytes); segments are dropped first, then skipped.
PAID_SAVED_RUN_MAX_BYTES=2097152
# Days a deleted account can be restored before the worker removes it.
ACCOUNT_DELETION_HOLD_DAYS=30

# Backend only: shared with the online MCP service (docs/mcp-online.md, which
# also lists that service's own variables). Blank = the online MCP is off.
MCP_SERVICE_SECRET=
```

Do not set the local Windows `FFMPEG_LOCATION` value in production. The
backend Dockerfile installs FFmpeg into the container's executable path.

A variable change triggers a Railway redeploy that `Wait for CI` evaluates
against the currently deployed commit; if that commit has a failed workflow
the change silently never takes effect (`docs/railway-environments.md`).

If login-gated media is intentionally supported, configure only one cookie
method:

```env
YTDLP_COOKIES_FILE=/run/secrets/cookies.txt
```

Do not configure `YTDLP_COOKIES_FROM_BROWSER` on a hosted server.

### Frontend Variables

```env
NEXT_PUBLIC_API_BASE_URL=https://api.example.com
# Optional. The site's own public origin, for canonical links, sitemap.xml,
# robots.txt and the social preview image. Defaults to the production
# Railway domain; set it when a custom domain lands.
NEXT_PUBLIC_SITE_URL=https://app.example.com
# Optional. Set to 1 on the dev frontend service only: robots.txt becomes
# Disallow: /, every page gets a noindex meta and an X-Robots-Tag header.
NEXT_PUBLIC_NOINDEX=1
# Optional sign-in (auth phase 2). Blank either one to disable sign-in.
NEXT_PUBLIC_SUPABASE_URL=https://<project-ref>.supabase.co
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=sb_publishable_...
# optional; only where the online MCP server runs (docs/mcp-online.md)
NEXT_PUBLIC_MCP_URL=https://<mcp-domain>/mcp
```

The two Supabase values are public (the publishable key is meant for the
browser) and are also inlined at build time; the URL's origin is added to the
CSP `connect-src`. The Account tab appears only when both are set *and* the
backend reports the `auth` capability as `ok`. See
`docs/frontend/auth-sign-in.md`.

The web image gets them as Railway service variables (Dockerfile `ARG`s).
The APK does not read Railway at all: CI compiles in literal per-lane values
from `production-environment.yml` and `development-environment.yml`
(`api_base_url`, `supabase_url`, `supabase_publishable_key`). Moving either
environment to another Supabase project or backend means changing those
workflow lines as well as the Railway variables
(`docs/container-workflows.md`, "The APK's build-time configuration").

Because these values are inlined into the browser bundle at build time,
configure them before building the frontend image. A frontend image or APK is
therefore bound to one backend and cannot be promoted between environments.
See `docs/frontend/seo-and-discovery.md`.

### Domains

Recommended production domains:

```text
app.example.com -> frontend service
api.example.com -> backend service
```

Both must use HTTPS. Set `ALLOWED_ORIGINS` to the exact frontend origin.
(These placeholder domains stand in until the project-name decision is
final — see the note at the top of this document. Today both environments
run on their `*.up.railway.app` domains.)

### Capacity

FFmpeg may temporarily hold an original download, separate video and audio
streams, a merged file, and a normalized file. A 200 MB input can therefore
require much more than 200 MB of temporary storage. `YTDLP_MAX_HEIGHT=720`
keeps URL downloads smaller than they would otherwise be. Railway's Free plan
currently provides 0.5 GB RAM and 1 GB ephemeral storage per service, so
production testing may require a paid plan or lower file limits — and now
that the worker is its own service, this budget applies separately to the
worker, not shared with the API service.

**Signed-in + BYOK runs (up to 500 MB / 10 min)** need more of that budget.
An upload is held twice on the API service while it is handled (Starlette's
spooled temp file, then the saved copy), so one 500 MB upload needs about
1 GB of temporary disk on the API and, on the worker, the source plus the
normalized re-encode. At most one such run is in flight per account
(`code: long_run_in_progress`), but different accounts can overlap, up to
`WORKER_MAX_JOBS` on a worker. Check the plan's ephemeral storage before
relying on the 500 MB value; lower `SIGNED_IN_BYOK_MAX_FILE_SIZE_MB` if it
does not fit. Nothing in the app caps the request body below this today:
the size check runs while the saved copy is written, after the body has been
received (same as the 200 MB check always did).

- [Railway pricing and resource limits](https://docs.railway.com/pricing/plans)
- [Railway ephemeral storage](https://docs.railway.com/services#ephemeral-storage)

### Web Release Verification

- [ ] `GET /api/health` returns `{"status":"ok"}`; `GET /api/readiness`
      reports `mode: distributed`; `GET /api/capabilities` reports every
      row `ok` (or `disabled` only where intended).
- [ ] File upload works from the production frontend.
- [ ] At least one public URL completes successfully, with a thumbnail and
      source metadata on the result.
- [ ] Private/login-only URLs return a concise, safe error; a URL whose
      video is blocked but whose captions are available completes as
      `captions_only` and the result says so.
- [ ] Transcript and on-screen text show timestamped timelines.
- [ ] Markdown rendering, copying, downloading and sharing work on mobile and
      desktop.
- [ ] A 21st run from the same quota identity receives HTTP 429 with
      `Retry-After`.
- [ ] A fresh device gets 3 free runs; the 4th receives HTTP 402; a forged
      `X-Device-Token` receives 401 and the app recovers by fetching a new
      one; a failed link download refunds the run.
- [ ] Runs survive API and worker restarts once Redis and the worker are
      enabled; a run whose worker died is reported `failed`, not
      `processing` forever.
- [ ] `GET /api/runs` returns the caller's own runs, newest first, capped
      at 20, and does not leak another caller's runs.
- [ ] Pasting a BYOK Gemini key via the API key tab produces a run that is
      exempt from `DAILY_RUN_CAP` and the free-run allowance but still
      subject to `RATE_LIMIT_PER_HOUR` (`PAID_RATE_LIMIT_PER_HOUR` on Plus).
- [ ] A BYOK key never appears in run records, logs, or the `GET
      /api/runs/{run_id}` response.
- [ ] `GET /api/limits` returns both limit sets; signed in with a BYOK key,
      a 4-9 minute video completes; signed out or without a key, it is
      refused with the 3:00 message and the hint. A second long run on the
      same account while one is processing gets 429
      `code: long_run_in_progress`; a short run alongside is accepted.
- [ ] `GET /api/releases` returns the release index (not empty), and the
      Releases tab lists it.
- [ ] No API keys, cookies, local paths, or terminal color codes appear in
      responses.

### Account database migrations (release step)

Only for an environment with `DATABASE_URL` set (accounts on). Alembic is
not run at startup and the Dockerfile does not copy `migrations/`, so run it
from a checkout, **as `postgres`** (the project owner). Full detail, including
the offline `--sql` path through the SQL editor or connector:
`docs/backend/auth.md`, "Migrations".

**Order: migrations first, then the code.** Apply every pending revision to
the target database *before* the promotion merge deploys the new code. The
code reads the newest schema from its first request: `0010_complimentary_plus`
adds `accounts.complimentary_plus`, and every `select(accounts)` names it, so
code at 0010 against a database at 0009 or older fails every signed-in
request ("column does not exist") while anonymous use and `/api/health` look
fine. The revisions are additive, so applying them early under the old code
is safe. Since 2026-11-20 the API and the worker check this themselves: on
Postgres each refuses to start when `alembic_version` is older than the code's
expected revision (`EXPECTED_SCHEMA_REVISION` in
`backend/app/domain/schema_revision.py`, today `0010_complimentary_plus`) or
missing, naming both revisions; a revision the code does not know (a rollback
to older code) is logged and allowed. See `docs/backend/startup-checks.md`.

**Before the first deploy with that check**, let the backend role read the
version table, or the check can only log an ERROR ("cannot protect this
deployment") and let the process start. Until the grant is applied the check
protects nothing: a schema that *is* behind is reported `unreadable`, not
refused, and the code starts against it exactly as before the check existed. `docs/backend/auth.md` records that
on `videolens-dev` the role was refused `alembic_version` and that Supabase
turned RLS on for it, so a policy is needed besides the grant. As `postgres`,
with the real role name if `DATABASE_APP_ROLE` is not the default:

```sql
GRANT SELECT ON public.alembic_version TO videolens_api;
CREATE POLICY videolens_api_read_version ON public.alembic_version
  FOR SELECT TO videolens_api USING (true);
```

(Skip the policy if `SELECT relrowsecurity FROM pg_class WHERE oid =
'public.alembic_version'::regclass` returns false.) After deploying,
`GET /api/readiness` reports `"schema": "ok"`; `unreadable` means the grant or
policy is missing. That value is the result of the check the process ran at
startup, not a live reading: it does not change until the process restarts
(`docs/backend/startup-checks.md`).

**The worker has no health check** (`railway.worker.json` sets none; the API's
is `/api/health`). A worker whose schema check refuses (behind or missing)
logs the refusal and exits during arq startup, before it takes a job; Railway
restarts it up to 3 times (`ON_FAILURE`) and then leaves it crashed. Nothing
gates that deploy, so as far as Railway's documented behaviour goes the new
worker deployment replaces the old one even though it never runs (not checked
here). Runs submitted meanwhile wait `queued` in Redis and expire with the run
TTL if nobody fixes it. After a worker deploy, read its `Startup mode` line
(or its crash log) rather than trusting the deploy's green status.

Production state is not recorded here: read `SELECT version_num FROM
alembic_version` on the production project before promoting, and apply from
that revision to head.

- [ ] `0001_identity`: the `videolens_api` role exists first; then the four
      identity tables, RLS, policies and grants.
- [ ] `0002_auth_user_deleter` (account deletion, `DELETE /api/me`): applied
      as `postgres`, because the two `SECURITY DEFINER` functions it creates
      (`videolens_private.delete_auth_user(uuid)` and
      `videolens_private.auth_user_exists(uuid)`) must be owned by a role that
      can read and delete `auth.users`. Afterwards `has_function_privilege`
      for `videolens_api` and `EXECUTE` is true for both, and `videolens_private` is **not** in the project's exposed
      schemas (Supabase dashboard, API settings). Without it, deletion
      removes the rows and then returns 500 on the Supabase user step, and
      every first sign-in fails (the existence check cannot run).
- [ ] `0003_account_free_runs` (signed-in free runs) before the code that
      uses it.
- [ ] `0004_billing` (paid plan: `billing_accounts`, `billing_events`,
      `billing_extra_runs`, with RLS, the `videolens_api` policy and grants;
      fails if `DATABASE_APP_ROLE` is missing) before any `STRIPE_*`
      variable is set. Harmless to apply early. Offline SQL:
      `alembic upgrade 0003_account_free_runs:0004_billing --sql`.
- [ ] `0005_account_daily_free_runs` (signed-in free runs per UTC day:
      widens `period` to varchar(10) on `account_free_runs` and
      `account_free_run_holds`; catalog-only on Postgres, RLS, policies and
      grants untouched) **before** the code that writes daily keys, or every
      signed-in free run fails at admission. Needs `0004_billing` first.
      Offline SQL: `alembic upgrade 0004_billing:0005_account_daily_free_runs --sql`
      (or `0003_account_free_runs:0005_account_daily_free_runs` from 0003).
- [ ] `0006_saved_history` (paid saved history and the deletion hold:
      `saved_runs` with RLS, the `videolens_api` policy and grants, plus
      `accounts.deleted_at`, `purge_at`, `saved_runs_expire_at`, nullable,
      catalog-only on Postgres; fails if `DATABASE_APP_ROLE` is missing)
      **before** the code, or every signed-in request fails (column does
      not exist). Offline SQL:
      `alembic upgrade 0005_account_daily_free_runs:0006_saved_history --sql`.
- [ ] `0007_identity_cascades` (Postgres only: the four identity foreign keys
      re-added `ON DELETE CASCADE` under their existing names). Check the
      constraint names first with the query in the migration's docstring.
      Offline SQL: `alembic upgrade 0006_saved_history:0007_identity_cascades --sql`.
- [ ] `0008_value_checks` (named check constraints on the fixed-value text
      columns; fails if an existing row breaks one, so check the rows against
      the lists in the migration's docstring first). Offline SQL:
      `alembic upgrade 0007_identity_cascades:0008_value_checks --sql`.
- [ ] `0009_default_workspace_fk` (Postgres only: `accounts.default_workspace_id`
      references `workspaces(id)` `ON DELETE SET NULL`). The pre-check query
      in `docs/backend/auth.md` must return 0 first. Offline SQL:
      `alembic upgrade 0008_value_checks:0009_default_workspace_fk --sql`.
- [ ] `0010_complimentary_plus` (`accounts.complimentary_plus BOOLEAN NOT NULL
      DEFAULT false`, catalog-only on Postgres 11+) **before** the code, or
      every signed-in request fails. This is the head the code expects.
      Offline SQL: `alembic upgrade 0009_default_workspace_fk:0010_complimentary_plus --sql`.
- [ ] `alembic_version` readable by the backend role (SQL above).
- [ ] `GET /api/capabilities` shows `database: ok` (and `auth: ok`), and
      `GET /api/readiness` shows `"schema": "ok"` on the API. The worker's
      `Startup mode` log line shows `"schema": "ok"` too.

### Database connections

- **Pooler.** On Supabase use the Supavisor **session** pooler (port 5432),
  not the transaction pooler (6543): asyncpg's prepared statements do not
  survive transaction pooling, and every signed-in route failed on dev with
  "prepared statement ... does not exist" (`docs/backend/auth.md`, "Pooler").
- **TLS.** The production `DATABASE_URL` must end in `?sslmode=require` (or
  `ssl=require`). Without it asyncpg's default `prefer` applies: a silent
  plaintext fallback. `require` encrypts but does **not** verify the server's
  certificate, so it stops passive eavesdropping and not an active
  man-in-the-middle. To verify, download the project's CA certificate
  (Supabase: Database settings, SSL), ship it with the service and use
  `?sslmode=verify-full&sslrootcert=/path/to/ca.crt` (`verify-ca` checks the
  chain but not the host name); the app turns `sslrootcert` into an SSL
  context trusting only that CA. Not set up on any environment today. The app
  renames `sslmode=` to asyncpg's `ssl=` and keeps the value. Any other
  parameter asyncpg cannot take (`options`, `application_name`,
  `connect_timeout`, `sslcert`/`sslkey`, ...) makes the API and the worker
  refuse to start, naming it (the name only, never a value or any other part
  of the URL); before 2026-11-20 it failed every query instead. A password
  may hold `?`, `&`, `=` or `#` as written; percent-encode an `@` as `%40`.
  Local Postgres without TLS needs nothing.
- **Pool size.** On the session pooler every open pooled connection is a real
  server connection. Each process opens up to `DATABASE_POOL_SIZE` +
  `DATABASE_MAX_OVERFLOW` (5 + 10 by default), so API + worker can hold about
  30, plus one while Alembic runs and anything else using the project. During
  a deploy the old and new deployment of a service run side by side until the
  old one stops, so the figure briefly doubles (about 60 when both services
  deploy together). Read the pooler's session limit for the project's plan on
  the Supabase dashboard (not recorded here, not checked) and, if that peak
  does not fit with room to spare, lower the two settings on both services. Too small a pool makes
  signed-in requests wait for a connection; too large hits "max clients"
  errors under load.

## Phase 3: Installable PWA

Add Progressive Web App support before producing the Android package:

- [x] Add a web app manifest with name, short name, colors, and standalone
      display (`id: "/"`, `start_url: "/app"`).
- [x] Add 192x192 and 512x512 application icons.
- [x] Add an application icon suitable for a maskable launcher shape.
- [x] Cache only the application shell and static assets (the service worker
      is generated per build so its precache list carries the real hashed
      chunk names).
- [x] Do not cache API run responses or uploaded media.
- [x] Provide a useful offline state (`/offline`; History works offline).
- [x] An installed-app shell (bottom tab bar, More sheet) distinct from the
      browser-tab chrome, chosen before first paint.
- [ ] Test installation on Android Chrome and desktop Chrome/Edge.

An installable PWA appears in launchers and can run in its own application
window without requiring a Play Store package:

- [PWA installation guidance](https://web.dev/learn/pwa/installation)
- [PWA installability criteria](https://web.dev/articles/install-criteria)

## Phase 4: Android Application

Use Capacitor to package the existing frontend. Capacitor is designed to add
a native Android container and native APIs to an existing web application:

- [Capacitor documentation](https://capacitorjs.com/docs)

### Android Scope

- [x] Add Capacitor and create the Android project.
- [x] Use the stable package ID `ai.videolens.app` (revisit if/when the
      project rename lands — package ID changes are effectively a new app
      listing on Play, not a rename, so this should be locked before any
      production Play Store submission). Dev-lane APKs use
      `ai.videolens.app.dev` so they install beside the production app.
- [x] Configure the production API URL: `production-environment.yml` bakes
      `https://videolens-backend-production.up.railway.app` into the release
      APK. Revisit when a custom domain lands.
- [x] Use Android's native media picker for MP3, MP4, and MOV files.
- [x] Accept URLs shared from browsers and social applications.
- [x] Add native sharing for Markdown notes and result text; Save writes a
      real `.md` and opens the share sheet with the file.
- [x] Handle network loss and resumed run polling.
- [x] Add launcher icons, application name, and theme colors; follow the
      system theme and font scale natively; keep the status and gesture
      bars legible in both themes.
- [x] Installed-app shell: bottom tab bar (Analyze, History, More) and the
      More sheet (API key, Releases, Privacy, Terms, theme); hardware back
      walks the tabs and dialogs.
- [x] In-app update check against `GET /api/releases`, with a dismissable
      prompt linking to the release.
- [x] Release APKs published from `main` with a strictly increasing
      `versionCode` (commit count). Release-signed with the CI-held key once
      its secrets exist; debug-signed with the checked-in keystore until then
      (currently debug: the key is deferred).
- [ ] Build and sign an Android App Bundle (`.aab`).
- [ ] Test on physical phones, tablets, small screens, and recent Android
      versions (manual suites: `docs/qa/android-app-test-cases.md`,
      `docs/qa/web-app-test-cases.md`).

The app should bundle its frontend assets and call the hosted API. Gemini
credentials, cookies, FFmpeg, and yt-dlp must never be included in the
Android package. BYOK keys entered on-device are sent only as a request
header to the hosted API, same as on web — never bundled or stored
server-side outside the single-use vault described in Phase 1.

### Android release signing

The production APK (every push to `main`, `production-environment.yml` →
`reusable-android-checks.yml` with `upload_apk: true`) is meant to be a
**release** build signed with a key that exists only in GitHub Actions
secrets. The debug build signed with the checked-in
`frontend/android/debug.keystore` (password `android`) lets anyone with the
repository build an APK that installs as an update over the real one, and it
ships debuggable. The debug keystore is still used, on purpose, for local
builds and the dev lane's `.dev` testing APK.

Creating the release key is deferred until the project has its own accounts
(domain, email, password manager). Until then the production lane picks the
signing from which of the four secrets below exist:

| Secrets set | Production APK |
|---|---|
| all four | `assembleRelease`, signed with the release key |
| none (today) | `assembleDebug` signed with the checked-in debug keystore, no `.dev` suffix: the same build production shipped up to v2.2.0-build350. The run stays green but logs `::warning::Production APK is debug-signed: release keystore not configured` and adds the same line to the run summary |
| some, not all | the Android job fails: a misconfiguration |

**Temporary.** The debug fallback exists only until the release key does.
After the first release-signed APK ships, remove it from
`reusable-android-checks.yml` so production has one signing path:
release-signed only, failing when the secrets are missing (the 2026-11-07
#110 behaviour).

Either way the artifact and release asset names
(`videolens-ai-v<version>-code<code>-<sha>-<debug|release>`), `version.json`,
the `versionCode` (commit count) and the `v<version>-build<code>` tag have
the same shape, so the in-app update check keeps finding new releases; it
matches on the tag only. While the fallback is active, debug-signed installs
take each new release as a normal update.

**Adding all four secrets switches the next `main` release to release
signing.** That release cannot install over a debug-signed one (see the
migration note at the end of this section), so set them deliberately, right
before a release whose notes carry the reinstall warning.

The four secrets, created in the GitHub **`production` environment**
(Settings → Environments → production → Environment secrets), **not** as
repository secrets. The environment admits `main` only, and the two jobs that
read them (`signing` and `sign` in `reusable-android-checks.yml`) run in it,
so no other branch's workflow can read the key; a repository secret would
reach any same-repository branch. `production-environment.yml` passes no
`secrets:` (since 2026-11-26). If a repository secret of the same name
exists, delete it: the environment's value wins inside those jobs, but the
repository copy is still readable everywhere else.

| Secret | Value |
|---|---|
| `ANDROID_KEYSTORE_BASE64` | the release keystore file, base64-encoded (one line) |
| `ANDROID_KEYSTORE_PASSWORD` | the keystore password |
| `ANDROID_KEY_ALIAS` | the key alias inside it |
| `ANDROID_KEY_PASSWORD` | that key's password |

Create the keystore once, off the repository, and keep a backup somewhere
safe: losing it means every installed app has to be uninstalled and
reinstalled, since Android refuses an update signed with a different key.

```bash
keytool -genkeypair -v -keystore videolens-release.jks -alias videolens \
  -keyalg RSA -keysize 4096 -validity 10000
```

```bash
base64 -w0 videolens-release.jks | gh secret set ANDROID_KEYSTORE_BASE64 --env production
```

```bash
gh secret set ANDROID_KEYSTORE_PASSWORD --env production
```

```bash
gh secret set ANDROID_KEY_ALIAS --env production --body videolens
```

```bash
gh secret set ANDROID_KEY_PASSWORD --env production
```

Check with `gh secret list --env production` (names only; it never prints
values) and `gh secret list`, which must not list any `ANDROID_*`.

`frontend/android/app/build.gradle` reads `ANDROID_KEYSTORE_PATH`,
`ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS` and `ANDROID_KEY_PASSWORD`
from the environment and configures release signing only when all four are
present. **CI never sets them for Gradle** (since 2026-11-20): the Gradle
build runs `npm ci` and builds Capacitor from `node_modules`, so the key is
kept off that runner. `reusable-android-checks.yml` instead runs three jobs:

1. `signing` (no checkout, in the `production` environment, skipped on the
   dev lane) checks the four secrets for emptiness and that the keystore
   decodes, and picks `release`.
2. `android` builds `assembleRelease` with no signing variables, i.e. an
   **unsigned** release APK, and uploads it with `version.json` as the
   artifact `videolens-ai-v<version>-code<code>-<sha>-release-unsigned`
   (kept one day).
3. `sign` (no checkout, no npm, no Gradle) installs build-tools 36.0.0,
   decodes the keystore to `$RUNNER_TEMP`, runs `zipalign -P 16 -f 4`, then
   `apksigner sign` (passwords via `env:`), `apksigner verify
   --print-certs`, fails if the certificate is `CN=Android Debug`, and
   uploads `videolens-ai-v<version>-code<code>-<sha>-release` (the name the
   `release` job downloads) with the APK renamed to that name plus `.apk`.

This path has never run; it cannot until the secrets exist. **On the first
`main` push with all four secrets set**, check the run before announcing the
release:

- The `android / Android signing mode` job logs no debug-signing warning.
- `android / Android release signing` is green, and its step summary shows
  `Signer #1 certificate DN` and `SHA-256 digest`. Compare the digest with
  the key you created:
  `keytool -list -v -keystore videolens-release.jks -alias videolens`
  (the `SHA256:` line, same value without colons).
- The release has one `...-release.apk` and `version.json`. Locally,
  `apksigner verify --print-certs <apk>` on the downloaded asset prints the
  same digest.
- If `sign` fails (for example a wrong alias or password), the `release`
  job does not run and no release is published; the commit's workflow is
  red, so Railway's Wait for CI skips that production deploy too (a new
  commit is needed, see `docs/railway-environments.md`). Fix the secret and
  push again.

Locally, export the same four variables and run:

```powershell
cd frontend
npm run android:sync
cd android
.\gradlew.bat assembleRelease
```

**One-time migration for existing installs.** The first release-signed build
(the first `main` push after all four secrets exist) has a different signing
identity from every APK published before it, so Android will refuse to
install it over an existing debug-signed install, and the in-app update
prompt will lead to an install error. Users have to uninstall the old app
once (History lives on the device and is lost; the saved BYOK key too) and
install the new one. That release's notes must say so; `generate_release_notes`
will not, so edit the release body by hand.

### Android Target

Target Android 16, API level 36. Google states that beginning August 31,
2026, new applications and updates submitted to Google Play must target API
36 or higher:

- [Google Play target API requirements](https://developer.android.com/google/play/requirements/target-sdk)

### Play Console Requirements

- [ ] Create and verify a Personal or Organization Play Console account.
- [ ] Verify access to a physical Android device if Google requests it.
- [ ] Create the store listing, privacy policy URL, screenshots, and feature
      graphic.
- [ ] Complete the Data safety form accurately — note the BYOK key panel
      (user-supplied, stored only in browser/app `localStorage`, sent as a
      request header, never persisted server-side), the anonymous device
      token (a random id, not tied to the device's identifiers), and the
      client id, when describing what data the app collects/transmits.
- [ ] Complete the content rating and app-access declarations.
- [ ] Upload the signed `.aab` to internal testing first.
- [ ] Complete required closed testing before requesting production access.

For new Personal accounts created after November 13, 2023, Google currently
requires at least 12 testers to remain opted into a closed test continuously
for 14 days before the developer can apply for production access:

- [Google Play testing requirements](https://support.google.com/googleplay/android-developer/answer/14151465)
- [Google Play developer verification](https://support.google.com/googleplay/android-developer/answer/10841920)

## Release Order

1. Add Redis-backed run state and a background worker. *(done)*
2. Add authentication, per-user quotas, and production security controls.
   *(OIDC verification, quotas and free runs done; provider selection/config
   outstanding)*
3. Deploy backend, worker, and frontend as three Railway services. *(done,
   both environments, on Railway domains)*
4. Test real production uploads and supported public URLs, including BYOK,
   free-run and caption-fallback flows. *(ongoing; the verification list
   above is the record)*
5. Add the PWA manifest, icons, and offline states. *(done)*
6. Add Capacitor and Android-native file/share integrations. *(done; debug
   APKs ship from `main` as GitHub Releases)*
7. Custom domains and the project-name decision.
8. Create a signed Android App Bundle.
9. Complete internal and closed Play Store testing.
10. Submit the Android application for production review.

## Definition of Done

The release is complete when:

- The public web application is available over HTTPS on a custom domain.
- Active runs are durable across API and worker restarts and deployments,
  and a run whose worker died is reported as failed.
- Backend concurrency and per-user quotas protect costs and capacity,
  including the free-run allowance and the `DAILY_RUN_CAP` global backstop.
- Uploaded and downloaded media is deleted according to the published
  policy; BYOK keys are never persisted beyond their single use.
- Run history is scoped correctly per caller, expires per
  `RUN_TTL_SECONDS` on the server, and persists in the browser; a
  signed-in account's results are also saved on the server (the newest 50 on
  the free plan, all on Plus and for 30 days after it ends).
- The PWA is installable and usable across supported mobile and desktop
  browsers.
- The Android application passes physical-device testing and Play
  pre-launch reports.
- The Play Store production release is approved and points to the same
  stable backend.

## Changelog

- 2026-11-09 · backend subagent (auth phase 3) · added the account database migrations release step (apply `0002_auth_user_deleter` as `postgres`, verify `has_function_privilege`, keep `videolens_private` unexposed, check `database: ok`)
- 2026-11-09 · backend subagent (auth phase 3, review fix) · 0002 now also creates `auth_user_exists`; the verify step checks both functions
- 2026-11-13 · backend agent · `SIGNED_IN_BYOK_MAX_DURATION_SECONDS` / `SIGNED_IN_BYOK_MAX_FILE_SIZE_MB` and `WORKER_LONG_JOB_TIMEOUT_SECONDS` variables; capacity note for 500 MB uploads; release check for `GET /api/limits` and the long-run guard. Deploy the worker before (or with) the API: an old worker does not know `process_long_run` or the `limits` job argument
- 2026-11-13 · backend agent · paid plan: `STRIPE_*`, `BILLING_RETURN_ORIGIN` and `PAID_*` variables (both services); release checklist item and migration step for `0004_billing`; deploy order (migration, code with billing off, Stripe objects, variables, webhook)
- 2026-11-14 · backend agent · `FREE_RUNS_PER_ACCOUNT_DAILY` replaces `FREE_RUNS_PER_ACCOUNT_MONTHLY` (remove the old variable); migration step for `0005_account_daily_free_runs` before the daily code
- 2026-11-14 · backend agent · `PAID_RUNS_PER_DAY` (30/UTC day) replaces `PAID_RUNS_PER_MONTH` (100/month, no longer read): rename the variable on both services if set; no migration
- 2026-11-14 · backend agent · paid saved history and the 30-day deletion hold: migration `0006_saved_history` (release checklist and migration step, before the code), `PAID_SAVED_RUNS_GRACE_DAYS`, `PAID_SAVED_RUN_MAX_BYTES`, `ACCOUNT_DELETION_HOLD_DAYS` (both services), backend and worker deployed together
- 2026-11-20 · Claude (backend agent) · `AUTH_FAILURE_LIMIT_PER_IP` (failed credentials per IP, 429) and `DOWNLOAD_DEADLINE_SECONDS` (wall-clock link download limit) variables; requests over the body ceiling now get 413 before they are read
- 2026-11-20 · Claude (backend agent) · release checklist through 0010 with "migrations before code" and the `alembic_version` grant for the new startup schema check; worker must share `DATABASE_URL` and `STRIPE_*` (what breaks otherwise); "Database connections" (session pooler 5432, `sslmode=require`, pool sizing); `WORKER_JOB_COMPLETION_WAIT_SECONDS`, `DATABASE_POOL_SIZE`, `DATABASE_MAX_OVERFLOW`
- 2026-11-20 · Claude (backend agent) · re-review: one download budget per run (`DOWNLOAD_DEADLINE_SECONDS`); connection figure doubles during deploy overlap; the schema check protects nothing until the `alembic_version` grant; worker has no health check and what a schema-behind worker does; readiness `schema` is a startup snapshot; `sslmode=require` does not verify the certificate, `sslrootcert` with `verify-full` does; unsupported URL parameters refuse startup
- 2026-11-20 · Claude (CI agent) · Android release signing: CI signs in a separate `sign` job with apksigner on an unsigned Gradle build, never passing the key to Gradle; documented what the first run with secrets does and how to verify it
- 2026-11-21 · Claude (backend agent) · Database connections: a password with `?`, `&`, `=` or `#` works as written again; a refused parameter is named without its value or any other part of the URL
- 2026-11-26 · ci-separation agent · Android release signing: the four `ANDROID_*` secrets go in the `production` GitHub environment (`gh secret set --env production`), not the repository; no `secrets:` passthrough; the signing jobs run in that environment and are skipped on the dev lane
- 2026-11-26 · Claude (apk-supabase-config agent) · Frontend variables: the APK takes its backend and Supabase values from literal workflow inputs per lane, not Railway; changing an environment's Supabase project means updating both
- 2026-12-26 · claude (project thread) · the paid plan has its own hourly run limit, `PAID_RATE_LIMIT_PER_HOUR` (60), instead of `RATE_LIMIT_PER_HOUR`
- 2026-12-26 · claude (project thread) · the paid plan includes 60 runs a day (`PAID_RUNS_PER_DAY`, was 30)
- 2026-12-27 · claude (project thread) · release checklist: set the Terms effective date to the go-live day
- 2026-12-27 · Claude (MCP online thread) · `MCP_SERVICE_SECRET` for the online MCP service
