# Run intake (create a run)

Accepts a media source (file or URL) from `POST /api/runs`, applies the intake business rules, and schedules the run for background analysis. Returns immediately with `{run_id, status: "queued"}`.

**Files**
- `backend/app/application/create_run.py` — `CreateRunUseCase`, the whole flow.
- `backend/app/interface/api/routes.py` — the `create_run` route; thin, just extracts the `X-Gemini-Api-Key` header and calls the use case.
- `backend/app/interface/api/error_handlers.py` — maps the domain errors below to HTTP status codes.
- `backend/app/domain/errors.py` — `TermsNotAcceptedError` (400), `InvalidSourceError` (400), `DeviceTokenInvalidError` (401, `code: device_token_invalid`), `FreeRunsExhaustedError` (402, `code: free_runs_used`), `QuotaExceededError` (503), `RunSchedulingError` (503), `MediaValidationError` (400), `LongRunInProgressError` (429, `code: long_run_in_progress`).

**Rules enforced, in order**
1. `accept_terms` must be true, or `TermsNotAcceptedError`.
2. Exactly one of `file`/`url` must be given, or `InvalidSourceError` (and the uploaded file, if any, is explicitly closed before raising).
3. `_admit`: if no BYOK key was supplied and free runs are enabled, a valid `X-Device-Token` is required (`DeviceTokenInvalidError`) and one free run is taken from the device and IP counters (`FreeRunsExhaustedError` when either is spent). See `free-runs.md`. Then, still only without a BYOK key, the daily spend cap (`SpendCap.try_consume()`) must allow it, or `QuotaExceededError`. Any failure from here on refunds the free run. Before `_accept`, the free run is held against the `run_id` (`FreeRunAllowance.hold`) so `ProcessRunUseCase` can hand it back if the link later fails to download or its downloaded file fails the duration cap; a failed intake drops that hold before refunding.
4. The media limits are chosen for the caller: `EntitlementResolver.media_limits(principal, byok=bool(key))`. Signed in plus BYOK gets the bigger set, everyone else the standard one (`media-validation.md`, "Limits per caller").
   If a file was given: saved to disk under those limits, duration-capped via `MediaProcessor.enforce_duration_cap` with the same limits. If the file is above the standard duration or size, the account's one long-run slot is claimed (`LongRunGuard.try_acquire`, `infrastructure/quota/long_run_guard.py`); a slot already held by another run is `LongRunInProgressError` (429, "You already have a long video processing. Wait for it to finish."). Standard-size runs never touch the slot. A link's length is unknown here, so its slot is claimed in the worker after the download (`run-processing.md`). In distributed mode (`distributed=True`, i.e. `queue_enabled`), the file is immediately uploaded to S3 and the local copy deleted — a different process (the worker) will handle it.
5. The run record is created (`RunRepository.create`) with `media_tier` (`standard`/`signed_in_byok`, server-side only, used for the stale threshold), `source_kind` (`"file"`/`"link"`) and, for uploads, the extension-derived `platform` (`audio_file`/`video_file`) and the probed `duration_seconds` returned by `enforce_duration_cap` — never the original filename. Then handed to `JobQueue.enqueue` with the limits.

**Cleanup on failure**: `MediaValidationError` and `LongRunInProgressError` trigger `cleanup_run_dir` and re-raise as-is. Any failure after the slot was claimed releases it. Any other exception also cleans up, deletes the uploaded S3 object if one was created, and re-raises as `RunSchedulingError` (masks the real cause from the caller).

## Retried starts (`idempotency_key`)

If the connection drops after the API accepted a start, the caller never learns the run id. Sending the same start again used to make a second run and take a second one from the daily limit. `POST /api/runs` now takes an optional form field `idempotency_key` (up to 200 characters, a fresh random value per analysis):

| Same caller, same key | Answer |
|---|---|
| the first start was accepted | `202` with the first run's id and its current status (it may already be `complete` or `failed`); nothing counted, billed or queued |
| the first start is still being accepted | `409`, `code: run_start_in_progress`, `Retry-After: 2` |
| the first start was refused or failed at intake | the key was freed, so this is a normal start |
| a different link, file (name and size) or `include_media` | `422`, `code: idempotency_key_reused` |

- **A deliberate second analysis of the same video** sends a new key (or none) and is a new run. The server never compares links to guess.
- **Checked before every counter** (`CreateRunUseCase.execute`, after the source check, before `_admit`), so a retry finds its run even when that run was the last one of the day. The hourly rate limit is the exception: it counts requests, retries included.
- **Per caller**: the key is scoped to `principal.subject`, the same owner check as `GET /api/runs/{id}`, so a key never reaches someone else's run.
- **Storage**: `infrastructure/persistence/run_starts.py` (`RunStartStore`, port `RunStarts`), Redis `videolens:run-start:{sha256(owner, key)}` or an in-process dict. The value is the run id, a hash of the request and whether the run was queued. Kept `RUN_TTL_SECONDS` once queued; 300 seconds before that, which only matters if the process dies mid-intake.
- **A form field, not an `Idempotency-Key` header**: a new header needs the CORS allowlist, so a web app deployed before the API would have every start blocked by the browser. An older API ignores an unknown form field.
- **Who sends it**: the website (`frontend/run-analysis-hook.md`, "Retried starts") and the MCP server (`mcp.md`). Without a key, starts behave as before.

Tests: `tests/application/test_retried_start.py`, `tests/infrastructure/persistence/test_run_starts.py`, and the route in `tests/interface/api/test_run_intake_cap.py`.

**Known issue**: if `queue.enqueue()` throws (e.g. Redis unreachable) *after* `RunRepository.create()` already succeeded, the run record is never rolled back — it's left permanently in `QUEUED` status with nothing ever going to process it. Not currently handled; would need either a compensating delete or a TTL-based sweep.

**Tests**: `backend/tests/application/test_create_run.py`, using in-memory fakes from `backend/tests/application/fakes.py` (covers all 5 rules above plus local vs. distributed file handling).

## Changelog
- 2026-11-01 · backend agent (Phase 3) · intake records `source_kind`, file `platform` and probed duration on the run
- 2026-11-01 · backend agent (Phase 5b) · source check now precedes the spend cap; added the free-run admission step and its refund-on-failure
- 2026-11-02 · backend agent (free-run download refund) · intake now holds the free run per `run_id` for the download-failure refund
- 2026-11-02 · backend agent (duration-cap refund) · the held free run is now also refunded when a downloaded link fails the duration cap
- 2026-11-13 · backend agent · limits chosen per caller and passed to save/probe/queue; one long run per account claimed at intake for uploads (429 `long_run_in_progress`); `media_tier` stored on the run
- 2026-12-26 · Claude (run media) · `include_media` form field, recorded on the run (`run-media.md`)
- 2026-12-27 · claude (project thread) · `idempotency_key`: a retried start returns the first run and counts once
