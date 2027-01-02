# Backend architecture

Clean architecture, dependencies pointing inward. Nothing in `domain/` or
`application/` imports FastAPI, Redis, boto3, or any other driver. The one
library `domain/` uses is pydantic, in `entities.py`, on purpose:
`VideoAnalysis` is Gemini's response schema.

```
domain  <-  application  <-  infrastructure
                         <-  interface (api, worker)
```

`interface/` and `infrastructure/` never import each other; `container.py`
wires them. (Two known violations remain, recorded in
`docs/engineering-standards.md`.) Every adapter takes `Settings` in its
constructor, which is what makes it testable with an explicit `Settings(...)`.

## Codemap (`backend/app/`)

**`domain/`** — pure types and rules, no I/O.
`entities.py` (`Run`, `VideoAnalysis`, `SourceMetadata`, `CaptionTrack`,
`MediaVisuals`, capability and release models, free-run models, `Principal` and `AuthMethod`, `Account`, `Workspace`,
`ApiKey`, the billing records), `entitlements.py` (`Plan.FREE` / `Plan.PAID`, `Entitlement`, `MediaTier`),
`errors.py` (every exception a use case may raise; `UserFacingError` carries a
user message plus operator-only `log_detail`), `policies.py` (quota key per principal, `can_access_run`, `looks_like_api_key`,
client IP from the proxy-written `X-Forwarded-For` entry, client-id
validity, run staleness), `run_facts.py` (the media facts a history
card shows, derived from a stored run), `schema_revision.py` (the Alembic chain the code knows,
`EXPECTED_SCHEMA_REVISION`, and `compare_schema`), `ports.py` (the `Protocol`s below).

**`application/`** — one use case per operation, orchestrating ports.
`create_run` (validate, admit via BYOK, an account free run (signed in) or a device free run, spend the daily budget,
save, enqueue, clean up and refund on partial failure), `process_run` (the
pipeline: fetch → normalize → analyze → persist, with the caption-only fallback
and the concurrent poster capture; identical under the local runner and the
arq worker), `get_run` (ownership plus the abandoned-run backstop), `get_run_media`
(a run's frames or slides),
`list_runs`, `list_account_reels`, `get_free_runs`, `get_capabilities`, `get_releases`,
`identify_caller` (API key, then bearer token, then client id → `Principal`),
`get_account` + `entitlements`, and the API-key use cases (`create_api_key`,
`list_api_keys`, `revoke_api_key`, gated by `api_key_access`). The paid plan:
`billing` (`BillingPlans`: is this account paid now; `ExtraRunBilling`:
held -> due -> reported, billed once on success), `get_billing`,
`start_checkout`, `open_billing_portal`, `handle_billing_webhook`
(`docs/backend/billing.md`). Saved history (`docs/backend/saved-history.md`):
`saved_history` (`SavedHistory`: save a signed-in result once on success, the
post-cancel window; `SavedHistoryQueries`: the `/api/history*` reads),
`delete_account` (the 30-day hold), `restore_account`, `cleanup` (the
worker's hourly removal of held accounts and expired saved runs),
`free_run_holds` (`settle_free_run_holds`, `settle_spend_hold`: the one place
a run's free-run and daily-cap holds are released or refunded, shared by
intake and the pipeline). `check_schema`
(`CheckSchemaUseCase`: the database's `alembic_version` against
`EXPECTED_SCHEMA_REVISION` at startup; refuses behind or missing on Postgres,
`docs/backend/startup-checks.md`).

**`infrastructure/`** — one adapter per port.

| Port | Adapter | Notes |
|---|---|---|
| `RunRepository` | `persistence/run_repository.py` | Redis or in-process dict; entries expire `RUN_TTL_SECONDS` after the last write |
| `MediaProcessor` | `media/service.py` | Composes `ffmpeg.py`, `uploads.py`, the resolver chain, `captions.py`, `thumbnails.py`; `enforce_slides_cap`/`normalize_slides` for a multi-slide post |
| `SourceResolver` | `media/resolvers/` | Ordered chain, set in `MediaService`: `YtDlpResolver` (primary, wraps `ytdlp_downloader.py`) then `DirectHttpResolver` |
| — | `media/net.py` | `validate_public_url` and the shared fetch rules: the single SSRF guard every outbound request uses |
| — | `media/ytdlp_net.py` | `GuardedYoutubeDL`: yt-dlp's requests on `net.py`'s pinned connections, native downloaders only |
| — | `media/deadline.py` | `run_download`: every link download on the bounded `DOWNLOAD_EXECUTOR` under a wall-clock `DownloadDeadline` |
| — | `media/process.py` | `run_process`: ffmpeg/ffprobe with a timeout, killed on timeout and cancellation |
| `AnalysisEngine` | `ai/gemini_engine.py` | Upload, structured output, jittered retries, optional fallback model, caption-only analysis, a multi-slide post (carousel) in one request; `ai/source_context.py` fences publisher metadata as untrusted text; `ai/token_estimate.py` is the pre-flight video token budget; one "Gemini usage" log line per call |
| `ResourceLinker` | `ai/resource_linker.py` | A checked link (or a search link) for each resource a result lists: one Google-Search-grounded Gemini call (`GeminiEngine.find_resource_urls`), YouTube oEmbed and page-title checks through `media/net.py`; never raises. `docs/backend/resource-links.md` |
| `ObjectStore` | `storage/s3_object_store.py` | |
| `JobQueue` | `queue/job_queue.py` | arq/Redis, or an in-process task it keeps a reference to |
| `SpendCap` | `quota/daily_budget.py` | Atomic take-if-under-cap (Lua), hold/release per run and refund onto the claim's own UTC day, never below zero |
| `LongRunGuard` | `quota/long_run_guard.py` | One in-flight run above the standard media limits per account; slot held by run id, expires after `WORKER_LONG_JOB_TIMEOUT_SECONDS + 120`; Redis or in-process |
| `CredentialFailureGuard` | `quota/credential_failures.py` | Failed API keys/tokens per client IP, fixed 15-minute window; Redis or in-memory; consulted before any lookup |
| `DeviceTokenSigner` | `quota/device_tokens.py` | Stateless HMAC tokens; refuses to start distributed without a secret |
| `FreeRunAllowance` | `quota/free_run_allowance.py` | Per-device and per-IP counters, hold/release for refunds |
| `AccountFreeRunAllowance` | `persistence/account_free_runs.py` | Signed-in free runs per account per UTC day, and the paid plan's included runs per UTC day on the same row with the paid limit (SQL upsert-if-below-limit, or in-memory), hold/release like the device one |
| `KeyVault` | `byok/key_vault.py` | Single-use, deleted on read, 15-minute TTL |
| `TokenVerifier` | `auth/jwt_verifier.py` | RS256/ES256, required `exp`/`iat`/`sub`, 30 s leeway, audience when set; one caching JWKS client |
| `AccountDirectory` | `persistence/account_directory.py` | SQL (Postgres via asyncpg, SQLite in tests) or in-memory; disabled in distributed mode without `DATABASE_URL` |
| `ApiKeyRepository` | `persistence/api_key_repository.py` | SHA-256 only, cap enforced in the insert transaction, `last_used_at` at most once a minute |
| `IdentityProviderUsers` | `persistence/identity_users.py` | Whether Supabase still has a user (`auth_user_exists`); asked on first sight of a subject and before key issue, so a token that outlived its deleted user cannot re-create rows. SQLite and in-memory: always yes |
| `AccountDeleter` | `persistence/account_deleter.py` | The deletion hold (`schedule_deletion`, `restore`, `due_for_purge`) and the final removal: the Supabase user via the `SECURITY DEFINER` function from `0002_auth_user_deleter` (skipped on SQLite and in memory), then the rows in one transaction, re-checked against `purge_at` |
| `SavedRunRepository` | `persistence/saved_run_repository.py` | An account's saved results (migration `0006_saved_history`): insert-once on `(account_id, run_id)`, keyset pages, the post-cancel expiry on `accounts`; SQL or in-memory |
| — | `persistence/database.py`, `schema.py` | One async engine (pool `DATABASE_POOL_SIZE` + `DATABASE_MAX_OVERFLOW`; `sslmode=` passed to asyncpg as `ssl=`); schema owned by Alembic (`backend/migrations/`, a release step) |
| `SchemaRevisionReader` | `persistence/schema_revision.py` | Reads `alembic_version` (catalog first: table present, SELECT privilege); never raises |
| `InstagramAccounts` | `instagram/graph_accounts.py`, behind `instagram/lookup_cache.py` (one hour, shared by every caller; each listed reel for a day, read by `MediaService`) | An Instagram business or creator account's reels through Meta's official Graph API; token in a header, redirects refused, `net.py`'s pinned connections; off unless `INSTAGRAM_*` is set. `docs/backend/instagram-accounts.md` |
| `BillingGateway` | `billing/stripe_gateway.py` | Stripe-hosted Checkout and Portal, Price reads (cached), webhook signature check, subscription re-fetch, cancel, meter events (identifier = run id); stripe-python `StripeClient` in a thread; off unless `STRIPE_*` is set |
| `BillingAccounts`, `ExtraRunLedger` | `persistence/billing_store.py` | SQL (migration `0004_billing`) or in-memory (local only); conditional `held -> due` / `held -> void` writes make billing exactly-once |
| `CapabilityProbe` | `health/probes.py` | One per dependency (`auth` the seventh, `database` the eighth, `billing` the ninth, `instagram_accounts` the tenth); `probed=False` where a check would cost money |
| `ReleaseCatalog` | `releases/github_releases.py` | Server-side GitHub read; parses `v<version>-build<code>` tags |

Plus `config.py` (`Settings`; `NATIVE_APP_ORIGINS` is the Capacitor WebView
origin allowed in code) and `logging_config.py`.

**`interface/`** — the only layer that knows FastAPI and arq.
`startup.py` (`validate_startup(container, role)`: the one startup validation
the API lifespan and the worker's `on_startup` both run, plus the `Startup mode`
log line; `docs/backend/startup-checks.md`), `api/app.py` (factory, lifespan, CORS, rate-limit middleware),
`api/routes.py` (thin handlers: health, readiness, capabilities, releases,
free-runs, runs, `/api/instagram/accounts/{username}/reels`, `/api/me`, `/api/keys`, `/api/billing*`), `api/schemas.py` (response DTOs; kept separate from
`domain.entities.Run` so `owner_id` never leaks), `api/dependencies.py`
(`get_principal`, `get_signed_in_principal`, `require_person`), `api/error_handlers.py` (exception → status, `Retry-After`),
`api/rate_limiter.py` (slowapi; not behind a port, and built at import from
the module-level `settings`, the one adapter that is; the client IP comes from `policies.client_ip_from_forwarded` with
`TRUSTED_PROXY_HOPS`), `api/security_headers.py` (pure-ASGI middleware,
added last so every response, preflights and refusals included, carries the
hardening headers), `api/body_limit.py` (pure-ASGI request body ceiling,
413; inside CORS so the refusal carries CORS headers, outside slowapi; order
from outside in: security headers, CORS, body limit, slowapi), `worker/settings.py` (arq `WorkerSettings`; JSON logging and `validate_startup` on startup,
`container.close()` on shutdown, `job_completion_wait`; takes the BYOK key out of
the vault before calling the use case and passes the job's timeout `deadline`; cron `flush_extra_runs` every 10 minutes (reconcile held rows, void due rows past 34 days, then report),
`account_cleanup` hourly at minute 25). `routes.py` also serves `/api/history*`
and `POST /api/me/restore`; `dependencies.py` has `require_person_even_if_deleted`,
used by the restore only.

**`container.py`** — composition root. Builds every adapter once, wires the
use cases, fixes the probe order. The `container` itself is a module-level
global built at import (`Container(settings)`), which is why tests patch
attributes on it rather than build their own. `app/main.py` and `app/worker.py` are
one-line shims so the Dockerfile, compose file and Railway configs reference
`app.main:app` / `app.worker.WorkerSettings`.

## Invariants

- A BYOK key never becomes an arq job argument, a stored field, or a log line.
- Every outbound fetch for a URL run goes through `media/net.py`, which
  resolves the host once and connects to the checked address (no DNS
  rebinding between check and fetch).
- The client IP is never the first `X-Forwarded-For` entry; a distributed
  deployment refuses to start with `ALLOWED_ORIGINS=*`.
- `VideoAnalysis` is Gemini's response schema; server-known facts
  (`AnalysisCompleteness`) live beside it on the run, not inside it.
- A thumbnail, duration, metadata or refund failure never fails a healthy run.
- Unexpected pipeline exceptions are stored as one fixed message; the real
  cause goes to the worker log only.
- The run store is a delivery buffer, not a system of record; history is the
  browser's. The one system of record for results is `saved_runs`, for
  signed-in accounts only (all on Plus, the newest 50 on free), written once after a run succeeds and is billed; a save
  failure never fails the run.
- A held account (deleted, inside its hold) is refused by `identify_caller`
  everywhere except the restore route; nothing is removed for good outside
  the worker's cleanup.
- `ListRunsUseCase` never writes; the staleness check lives in `get_run` only.
- A worker shutdown leaves a run `queued` for arq's retry with its holds and
  source intact; a job timeout, or any own-key run, fails it. An own-key run
  never falls back to the shared key.
- On Postgres neither process starts against a schema older than
  `EXPECTED_SCHEMA_REVISION`; a new migration bumps it (a test enforces it).
- An extra run is billed only after its result is stored, at most once; a
  billing failure never fails a run, and a Stripe type never leaves
  `infrastructure/billing/`.

## Cross-cutting

- **Errors**: domain exceptions map to HTTP in `error_handlers.py` (400
  validation, 401 device token / authentication, 402 free runs, 403 forbidden,
  404, 409 API-key cap, 429 rate limit, 503 quota/scheduling/analysis/auth
  not configured). `docs/error-messaging.md` covers wording.
- **Spend limits**: rate limit, free runs, daily cap, BYOK exemption, plus
  a looser per-IP limit on the read endpoints;
  `docs/backend/cost-abuse-protection.md` and `free-runs.md`.
- **Response headers**: `docs/backend/security-headers.md`.
- **Config**: `Settings` from the environment, defaults documented in
  `.env.example`. The cross-field rules live in `Settings.startup_error(role)`,
  checked by both processes. Distributed mode is `REDIS_URL` set, which also requires
  object storage and `DEVICE_TOKEN_SECRET`.
- **Tests**: `tests/` mirrors `app/`; use-case tests use the fakes in
  `tests/application/fakes.py`. All unit tests; no end-to-end run test yet. `tests/infrastructure/persistence/test_schema_migration_drift.py`
  compares `schema.py` with the migrated chain (SQLite) and fails on any
  difference not on its named list.

## Adding something new

- Business rule → the `application/` use case; it only sees ports.
- Storage backend or model swap → a new adapter satisfying the port, pointed
  at from `container.py`.
- URL source → a `SourceResolver` in `media/resolvers/`, added to the chain.
- Dependency worth reporting → a `CapabilityProbe`, appended in `container.py`.
- Endpoint → a route in `routes.py` calling a use case, returning a schema.

## Changelog

- 2026-11-07 · main session · rewritten as a codemap; merged the security pass (`security_headers.py`, trusted-proxy client IP, read-endpoint limit, startup refusal on a CORS wildcard): port/adapter table, invariants, cross-cutting; covers the resolver chain, captions, probes, releases, free runs and device tokens
- 2026-11-08 · backend subagent (auth phase 1) · added the identity slice: `identify_caller` and the account/API-key use cases, `AccountDirectory` and `ApiKeyRepository` ports with SQL and in-memory adapters, `database.py`/`schema.py` and Alembic, the `auth` probe, the new routes and dependencies; layering violations down to two
- 2026-11-09 · backend subagent (auth phase 3) · added the `AccountDeleter` port and adapters, `RunRepository.delete_for_owner`, `DeleteAccountUseCase` (`DELETE /api/me`) and the `database` probe
- 2026-11-09 · backend subagent (auth phase 3, review fix) · added the `IdentityProviderUsers` port and adapters
- 2026-11-13 · backend agent · `AccountFreeRunAllowance` port and adapters; `create_run` admits signed-in accounts against their monthly allowance
- 2026-11-13 · backend agent · paid plan: `BillingGateway` (Stripe) and `BillingAccounts`/`ExtraRunLedger` ports and adapters, the billing use cases, paid admission in `create_run`, billing on completion in `process_run`, the `billing` probe, `flush_extra_runs` cron
- 2026-11-14 · backend agent · `AccountFreeRunAllowance` takes `period` (`FreeRunPeriod` day/month); free accounts count per UTC day, the paid plan per month
- 2026-11-14 · backend agent · the paid plan's included runs count per UTC day (`BillingPlans.PAID_RUNS_PERIOD = DAY`, `PAID_RUNS_PER_DAY`); the extra-run ledger stays monthly
- 2026-11-14 · backend agent · saved history and the deletion hold: `SavedRunRepository` port and adapters, `saved_history`/`restore_account`/`cleanup` use cases, the hold on `AccountDeleter`, `/api/history*` and `POST /api/me/restore`, the `account_cleanup` cron; two invariants
- 2026-11-20 · Claude (backend agent) · `media/ytdlp_net.py` (`GuardedYoutubeDL`): yt-dlp requests ride `net.py`'s pinned connections, native downloaders only, so the "every outbound fetch goes through net.py" invariant now holds for yt-dlp too
- 2026-11-20 · Claude (backend agent) · `SpendCap` gains hold/release/refund (`SpendClaim`); `CredentialFailureGuard` port and adapter, wired into `IdentifyCallerUseCase`; `api/body_limit.py` middleware; `media/deadline.py` (download deadline, dedicated pool) and `media/process.py` (shared ffmpeg runner)
- 2026-11-20 · Claude (backend agent) · `SchemaRevisionReader` port and adapter, `CheckSchemaUseCase`, `domain/schema_revision.py`; shared `interface/startup.py` for both entry points; worker logging, shutdown and shutdown-retry invariants
- 2026-11-20 · Claude (backend agent) · `BillingGateway` gains `expire_open_checkout_sessions`, `live_subscription_ids`, `cancel_duplicate_subscription`; `ExtraRunLedger.hold(cap=)` is the atomic cap check, plus `held`, `expire_due`, `due(account_id=)`; `HeldExtraRun` entity; `ExtraRunBilling` takes the `RunRepository` for `reconcile`; `AuthUnavailableError` (503) for a JWKS outage; `GetRunUseCase` takes the `SpendCap`
- 2026-11-20 · Claude (backend agent) · `LongRunGuard` row in the port table; `free_run_holds` in the application codemap; the import-time globals stated correctly (the `container` is built at import, the rate limiter is the one adapter reading the module-level `settings`); pydantic in `domain/entities.py` named as deliberate; the schema drift test under Tests
- 2026-11-26 · Claude (session ccr-3d42b168) · multi-slide posts (Instagram carousels): `MediaSlide`/`SlideKind` and `SavedUpload.slides`, `MediaProcessor.enforce_slides_cap`/`normalize_slides`, `AnalysisEngine.analyze_slides_with_retry`, `RunRepository.set_slide_count`; `process_run` branches on slides at the cap, normalize and analyze steps
- 2026-12-08 · claude (project thread) · `ResourceLinker` port and adapter; `ProcessRunUseCase` takes `links` and writes them into the notes (`domain/resource_links.py`) before `set_result`
- 2026-12-26 · claude (project thread) · `InstagramAccounts` port and adapter, `ListAccountReelsUseCase`, the `instagram_accounts` probe
- 2026-12-26 · claude (project thread) · `MediaService` takes the lookup cache and downloads listed reels from Meta's own link first
