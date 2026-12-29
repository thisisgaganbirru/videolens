# Run storage & history

Persists `Run` records and each owner's run-id history. One class, two backends selected by a single flag — no separate adapters.

**Files**
- `backend/app/infrastructure/persistence/run_repository.py` — `RunStore`, implements the `RunRepository` port.
- `backend/app/domain/entities.py` — the `Run` entity itself.
- `backend/app/domain/run_facts.py` — read-time derivations for the history grid (see below).

**Dual mode**, keyed off `settings.queue_enabled` (i.e. is `REDIS_URL` set):
- **Distributed**: Redis. Run JSON stored at `videolens:run:{run_id}` with TTL `RUN_TTL_SECONDS` (default **3600 = 1 hour** since Phase 5a; was 7 days). Every write re-arms it (`SET ... EX`), so the hour counts from the run's last write, i.e. from complete/failed: a run that finishes late still gets a full hour. `set_result` and `set_error` also re-`EXPIRE` the owner index so the finished run stays listable for that hour. Each owner's run-id history is a Redis sorted set (`videolens:owner:{owner_id}:runs`, score = creation timestamp), capped at 50 entries (`_HISTORY_INDEX_CAP`) regardless of `RUN_TTL_SECONDS`, refreshed with the same TTL on every write.
- **Local**: an in-process `dict[str, Run]` behind an `asyncio.Lock`. No cap; the same `RUN_TTL_SECONDS` window is applied by pruning runs whose `updated_at` is older than it on every write (`_prune_memory`). Otherwise lives only as long as the process does. `list_for_owner` sorts by `created_at` descending, with insertion order as the tiebreak for same-timestamp runs (dict preserves insertion order in Python).

**API surface**: `create(run_id, owner_id, *, source_kind=None, platform=None, duration_seconds=None)`, `get`, `list_for_owner(limit=20)`, `set_status`/`set_stage`/`set_result` (with an optional `usage: TokenUsage`, stored as `Run.usage` for the record's TTL)/`set_source_metadata`/`set_duration`/`set_visuals`/`set_error` (all go through one private `_update`, which now returns the updated run or `None`), `ping`, `close`.

**Media facts on `Run`** (added 2026-11-01 for the Phase 3 history poster grid). Three optional fields, all defaulting to `None` so a run JSON written by an older release (no such keys) still deserializes and lists with `None`s — no migration:
- `source_kind` — `"link"` / `"file"`, set by `CreateRunUseCase` at create time.
- `platform` — stored **only for file runs**: `"audio_file"` for `.mp3`, else `"video_file"`, from the extension of the saved path (`upload<ext>`). The submitted filename is never stored (it can carry personal info). Link runs store nothing here; their platform is derived at read time from `source_metadata`.
- `duration_seconds` — ffprobe's length from `enforce_duration_cap` (uploads at create time; URL/S3 sources via `set_duration` in `ProcessRunUseCase`), or yt-dlp's `duration` on the caption-fallback path. Stays `None` if never probed (e.g. download failed with no captions).

**History hand-off fields on `Run`** (Phase 5a, 2026-11-01). The browser now files each delivered run into its own History, so `GET /api/runs/{id}` carries everything a history item needs. Three more optional fields, `None` by default (legacy runs deserialize unchanged), written by `set_visuals(run_id, MediaVisuals)` before the run is marked complete:
- `thumbnail` — `data:image/jpeg;base64,...`, JPEG, longest side ≤320 px, ≤20 KB (hard ceiling). See `docs/backend/media-validation.md` for how it is made.
- `width` / `height` — *display* size of the video stream (rotation applied, so a phone portrait clip reports portrait). `None` for audio.
- `slides` (2026-11-27) — a multi-slide post's per-slide pictures, a list of `{slide, kind, thumbnail}` (`SlideVisual`), each `thumbnail` a ≤480 px JPEG data URL or `None`; set with `slide_count`, `None` otherwise. Capped at 1.2 MB of data URLs per run (`thumbnails.SLIDE_THUMBNAILS_BUDGET_BYTES`); a typical 8-slide post is ~150-350 KB. Redis has no value cap that matters here (512 MB), but the record is read and re-written whole: `_update`'s Lua script `cjson.decode`s it and `list_for_owner` `get`s each listed run in full (up to 20 per `GET /api/runs`, though `RunSummary` drops `slides` and `thumbnail`). It is written once, just before `complete`, so polls while processing stay small.
`set_visuals` only overwrites fields that are not `None`. ~27 KB of base64 per run in Redis for at most an hour, plus `slides` for a carousel.

**Retention is 1 hour (Phase 5a).** History lives in the browser (IndexedDB) now; the server keeps a run only long enough to deliver it. `GET /api/runs` therefore lists only runs written in the last `RUN_TTL_SECONDS` (default 3600). That includes the MCP server's `list_recent_runs` tool, which calls `GET /api/runs`: **it now only sees runs from the last hour.** No MCP code changed for this.

Nothing about the user is stored — only facts about the media.

**Read-time derivation** (`domain/run_facts.py:describe_run`, used by both `GET /api/runs` and `GET /api/runs/{id}`):
- `source_kind`: stored value; for a legacy run, `"link"` if `source_metadata` exists, else `None`.
- `platform`: one of `youtube | instagram | tiktok | audio_file | video_file | other`. Links: yt-dlp `extractor_key` by prefix (`Youtube`, `YoutubeTab` → youtube; `Instagram*`; `TikTok*`), then `source_url` host, else `other`. A link run with no `source_metadata` → `None` (the URL itself isn't stored).
- `orientation` (list and, since Phase 5a, status): measured `width`/`height` win when known (`landscape` iff width > height; square is portrait). Otherwise the URL hint: `landscape` for YouTube URLs not under `/shorts/`; `portrait` for Shorts and every other known platform (incl. file runs); `None` when platform unknown.
- `width`/`height`: passed through on both responses. `thumbnail` and `slides` are on `GET /api/runs/{id}` **only** — never on the list (20 inline JPEGs would be ~0.5 MB per poll).
- `summary_snippet` (list only, never stored): `result.summary` whitespace-collapsed, cut at a word boundary to ≤160 chars including a trailing `…`.

**Known behavior worth knowing**: `_update` silently no-ops if the run doesn't exist rather than raising — a status/stage/result update for an expired or already-cleaned-up run just does nothing, no error surfaces anywhere.

**An ended run is final (2026-11-13)**: `_update` also skips every write to a run that is already `complete` or `failed`. Whichever of the worker's result and the stale-run check's failure lands first is the outcome every later read sees. In Redis the check and the write are one Lua script (`_WRITE_UNLESS_SETTLED`: GET, `cjson.decode`, refuse on `complete`/`failed`, else `SET ... EX`), so a write that read the run as live cannot overwrite an ending that landed in between; in memory the whole read-modify-write runs under the lock. `set_result` and `set_error` return True when they wrote and False when the run was gone or had already ended (`RunRepository` port); `GetRunUseCase` and `ProcessRunUseCase` use that to report the outcome that stands. `create` still writes with a plain `SET`.

**Tests**: `backend/tests/domain/test_run_facts.py` (derivations), `backend/tests/interface/api/test_run_routes.py` (list/status response shape incl. a legacy run), `backend/tests/infrastructure/persistence/test_run_repository.py` (mostly local-mode; `RetentionTests` swaps in an `AsyncMock` Redis client to assert the `ex=3600` re-arm and the owner-index `EXPIRE` on complete/failed, plus the in-memory prune; `VisualsTests` covers `set_visuals` and a legacy payload).

**Local dev tradeoff**: bare `uvicorn app.main:app --reload` (no `REDIS_URL` in `backend/.env`) uses the in-memory path — run history is wiped on every restart. This is deliberate for fast local iteration, not a bug. For history that survives restarts during local development, run the full stack via `docker compose up -d redis minio minio-init backend worker` instead — `docker-compose.yml`'s `REDIS_URL=redis://redis:6379/0` flips `queue_enabled` on, which switches **both** run storage to Redis **and** job execution to the arq queue **and** file uploads to S3/MinIO (all three are gated by the same flag — see `create_run.py`'s `distributed` param). Don't set `REDIS_URL` for a bare `uvicorn` process without also running an arq worker and MinIO, or runs will get stuck in `"queued"` forever (nothing consumes the queue) and file uploads will fail outright (`"Object storage is not configured"`).

## Changelog
- 2026-11-01 · backend agent (Phase 3) · added `source_kind`/`platform`/`duration_seconds` to `Run`, `set_duration` on the repository, and `domain/run_facts.py` read-time derivations for the history poster grid (`RunSummary` gains `source_kind`, `platform`, `duration_seconds`, `summary_snippet`, `orientation`)
- 2026-11-01 · backend agent (Phase 5a) · `RUN_TTL_SECONDS` default 7 days → 1 hour (browser keeps History); TTL + owner index re-armed on complete/failed; in-memory prune; `Run.thumbnail`/`width`/`height` + `set_visuals`; orientation prefers measured dims; noted that MCP `list_recent_runs` now only sees the last hour
- 2026-11-13 · backend agent · writes to a `complete`/`failed` run are skipped (atomic Lua check in Redis, lock in memory); `set_result`/`set_error` return whether they wrote
- 2026-11-27 · Claude (backend agent) · `Run.slides` (per-slide pictures of a carousel, via `set_visuals`/`MediaVisuals.slides`), on `GET /api/runs/{id}` only; size budget and the whole-record read cost noted
- 2026-11-27 · backend agent · `set_result(..., usage=)` stores the run's Gemini token counts as `Run.usage` (optional, legacy records read null); on `GET /api/runs/{id}` only
- 2026-12-26 · Claude (run media) · `set_media`/`get_media`: a run's pictures in `videolens:run:{id}:media`, same TTL, deleted with the owner's runs (`run-media.md`)
