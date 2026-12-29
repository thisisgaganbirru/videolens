# Error messaging

How a failure becomes a sentence on someone's screen, and where the rest of it
goes. Spans both sides: the backend decides *what happened*, the frontend
decides *what to try next*.

**Files**
- `backend/app/domain/errors.py` — `UserFacingError` and its subclasses.
- `backend/app/application/process_run.py` — logs `log_detail`, stores only the message.
- `backend/app/infrastructure/media/ytdlp_downloader.py` — `_download_failure`.
- `backend/app/infrastructure/media/ffmpeg.py` — `_clock`, plus tool-failure detail.
- `backend/app/infrastructure/ai/gemini_engine.py` — `_as_domain_error`.
- `backend/app/interface/api/app.py` — `_rate_limited`.
- `frontend/components/RunStatusView.tsx` — `recoveryAdvice`.

## The two-audience split

`UserFacingError(message, log_detail=...)` is the whole mechanism. `str(exc)` is
shown verbatim on screen; `log_detail` is written to the log by
`ProcessRunUseCase._log_failure` and **never** stored on the run — storing it
would put it straight back on the phone.

This exists because the two audiences used to share one string. The messages
were written when the backend ran on the author's laptop, where the reader *was*
the operator. Deploying to Railway made them wrong without changing a line:
"Configure YTDLP_COOKIES_FILE on the server" started reaching people holding a
phone, and yt-dlp's and FFmpeg's raw stderr went with it — unbounded, unreviewed
text including file paths and "Confirm you are on the latest version using
yt-dlp -U". Same class of bug as the `TEMP_DIR` and cache-mount incidents: a
local-dev assumption surviving into a deployment.

Three rules for anything added here:

1. **Name the cause in the user's terms**, and only as far as it is known.
   "Instagram didn't show us this post. It may be private or deleted, or the link
   may be wrong", not "Instagram sent an empty media response".
2. **Never print an env var, a CLI flag, a library name, or raw stderr.** Those
   are `log_detail`, always.
3. **One action, and only when it can help.** See `recoveryAdvice` below.

## Cause vs. action

`RunStatusView` renders two paragraphs, and they have different jobs: the
backend's message says *why*, and `recoveryAdvice` says *what next*. Before
2026-08-21 both tried to do both, and both were keyed on the wrong thing.

`recoveryAdvice` chooses on **the stage the run died at**, not on `sourceKind`.
The case that forced this: a run downloaded, normalized and uploaded
successfully, then Gemini answered 503 — and the screen said "Try a different
URL, or upload the file directly instead." A different URL would have failed in
exactly the same place. Anything at or after `uploading_to_gemini` is ours, and
saying so beats sending someone off to re-do work that was already good.

The stage survives the failure because `set_error` writes only `status` and
`error`; the last stage polled stays on the record and in client state. That is
also why the pipeline still shows its ticks on a failed run.

## Transient upstream failures

`GeminiEngine._as_domain_error` maps 429/500/502/503/504 to
`AnalysisUnavailableError` — a distinct type precisely so a busy model does not
arrive as the generic `except Exception` catch-all. A refusal of the caller's own
Gemini key (400 with reason `API_KEY_INVALID`, 401, 403) becomes `InvalidGeminiKeyError`, which says so:
only they can fix it. Any other 4xx except 429, and a refusal of the shared key, is
left alone: it will not succeed on a retry and is not the caller's doing, so it
stays masked with a traceback in the log.

`.code` on `google.genai.errors.APIError` is the status int (verified against
the library, not assumed).

## Rate limiting

slowapi's stock handler answers `{"error": ...}`, but every other error in this
API answers `{"detail": ...}` and that is the key `runsGateway` reads. A
rate-limited caller therefore used to see the bare fallback "Could not create
run (429)". `_rate_limited` replaces it.

Since refinement 7 the 429 also carries `Retry-After` (seconds until the
limiter's window frees, exposed via CORS), and `runsGateway` turns it into
"You're going a bit fast. Try again in about N minutes." The daily-cap 503
carries one too (seconds to UTC midnight). See
`backend/cost-abuse-protection.md`.

## Known issues

- **Copy lives in the backend.** A reason code on the run schema with a
  frontend copy table would be the more correct split, and would let the UI do
  things prose cannot — offer an actual upload control for the login-gated case
  rather than describing one. Deliberately deferred: it needs a schema field, a
  mapping table, and changes at every raise site, and the two-field version
  captures most of the value.
- **Retry policy (resolved 2026-10-02).** Previously 2 whole-run attempts with
  a flat 2s sleep, retrying every exception alike and re-uploading each time.
  Now only 429/5xx are retried, around the single call that failed, with
  full-jitter exponential backoff (6 attempts, 2s base, 20s per-retry cap) and
  an optional `GEMINI_FALLBACK_MODEL` that reuses the uploaded file; 4xx and
  other errors are not retried. The user-facing copy is unchanged — "Gemini is
  busy…" / "Too many requests…" now only appears after that budget is spent.
  Details in `backend/gemini-analysis.md`.
- **`_clock` has no hours component**, so a 90-minute input would read "90:00".
  Unreachable while `MAX_DURATION_SECONDS` is 180.
- **Not visually verified.** Typechecked and built clean; no screenshot.

**Tests**: `backend/tests/infrastructure/media/test_ytdlp_downloader.py`
(message/detail split per failure kind),
`backend/tests/infrastructure/ai/test_gemini_engine.py` (status
classification, retry/backoff/fallback), `backend/tests/application/test_process_run.py` (`log_detail`
never reaches the run). No frontend test runner exists — see
`frontend/run-analysis-hook.md`.

## Review fixes (2026-11-20)

- 429 on run creation: a detail that is not the rate limit's "You're going a
  bit fast." sentence (the failed-credential limiter's "Too many sign-in
  attempts that didn't work from this network. Wait a few minutes and try
  again.") is shown as sent instead of being replaced by the rate-limit
  wording.
- 413 shows "That upload is too large."; a file upload with no response at
  all says it was cut off and that the size limit is the likely cause.
- 503 with `Retry-After` on `/api/me` (sign-in keys unavailable): a calm,
  temporary "can't confirm your sign-in right now" with Try again, never a
  sign-out prompt.
- A poll refused with 401/403/410 stops and says why (sign-in no longer
  accepted / account scheduled for deletion) instead of reconnecting.
- Run failures "This link took too long to download…" and "Analysis was
  interrupted before it finished…" get advice to try the same source again
  (or upload the file, for the slow link), not "try a different link".

### Re-review additions (2026-11-20)

- Run creation while the server's sign-in status is unknown (or, since
  2026-11-21, `degraded`) after up to 8 s, or the token cannot be read: "Your sign-in could not be confirmed just now,
  so the run was not sent. Check your connection and try again." The run is
  never sent anonymously instead. A poll in the same state gets the
  general sign-in-unconfirmed message and reconnects on its own.
- "Remove this browser's copies" partial failure: "Some copies could not be
  removed from this browser. The ones still here are unchanged; try again."
- A failed "Remove from this device" is now reported (the dialog's error)
  rather than appearing to succeed.

## Changelog

- 2026-08-21 · main session · introduced UserFacingError's message/log_detail split, rewrote every leaking message, added AnalysisUnavailableError for Gemini 429/5xx, gave rate limiting a `detail`-shaped response, keyed recovery advice on the failed stage, and removed the dead `data-error-kind` attribute
- 2026-10-02 · gemini-retry agent · resolved the "retry policy is still weak" known issue: transient-only full-jitter backoff around the failing call, optional `GEMINI_FALLBACK_MODEL`; copy unchanged
- 2026-10-02 · gemini-retry agent · default retry attempts raised 5 → 6 (owner-approved)
- 2026-11-02 · frontend agent (refinement 7) · 429 sends and exposes Retry-After, so the client's "Try again in about N minutes" wording is live; daily-cap 503 carries one too
- 2026-11-02 · backend agent (720p download cap) · `_download_failure`: 403/429 blocks get their own cause-only sentence (no upload advice, `recoveryAdvice` supplies it); see `backend/media-validation.md`
- 2026-11-02 · backend agent (geo-block message) · `_download_failure`: real geo-blocks (yt-dlp wording or `GeoRestrictedError`) get the region sentence, even alongside a 403; see `backend/media-validation.md`
- 2026-11-02 · frontend agent (refinement 9) · `recoveryAdvice` now takes the run's error: a link run whose message contains "site blocked this download" (backend `_BLOCKED_DOWNLOAD`, 796d71e) is told to try the same link later or upload the file, not to try a different link. Text match only, because no reason code reaches the client. See the Known issues entry on reason codes, which would retire it
- 2026-11-20 · Claude (frontend agent) · credential 429 detail, 413 and upload cut-off, keys-unavailable 503, poll 401/403/410, slow-download and interrupted advice
- 2026-11-20 · Claude (frontend agent) · create with unconfirmed sign-in gets its own message (never sent anonymous); copies-removal and remove-from-device failures surfaced
- 2026-11-21 · Claude (frontend agent) · the sign-in-unconfirmed message now also covers a `degraded` auth capability; wording unchanged
- 2026-12-26 · claude (project thread) · a refused own Gemini key is named, with its own advice line; Instagram's empty answer no longer claims the post is private when it may not exist; a page with no video says so (all three found in a live MCP test)
