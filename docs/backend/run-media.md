# Run media (frames and slides)

A second call beside the analysis, so an AI client can see the design or
screen a result talks about. `GET /api/runs/{id}` stays the text; the pictures
are only sent when asked for. Decided by the owner on 2026-12-26: for API and
MCP clients only. The app does not show frames, and there is no video download.

**Use**
1. `POST /api/runs` with `include_media=true` (default false).
2. Poll `GET /api/runs/{run_id}` until `complete`, as usual.
3. `GET /api/runs/{run_id}/media`:

```json
{ "run_id": "...", "status": "complete", "kind": "frames",
  "images": [{ "index": 1, "kind": "video", "at_seconds": 4.8,
               "image": "data:image/jpeg;base64,..." }] }
```

- `kind` is `frames` for a video: up to six, at the middle of six equal parts
  of its length, at most one per second for a clip under six seconds.
- `kind` is `slides` for a carousel or photo post: every slide, `index` being
  the number `screen_text_segments[].slide` uses. `at_seconds` is null, and
  `image` is null for a slide whose picture could not be made.
- `kind` null and no images: the run is not complete, did not ask, or has no
  picture (audio, or a result made from captions only).
- Same access as the run (404 for anyone else's or an expired one), the read
  rate limit, and no effect on free, daily or paid runs.

It has to be asked for up front because the media is deleted when the run
ends. Making pictures for every run would hold about half a megabyte each for
an hour that nobody reads.

**Files**
- `backend/app/infrastructure/media/stills.py`: makes them. JPEG, longest side
  at most 1000 px, never enlarged, at most 200 KB each and 3 MB a set; stops
  after 40 s and keeps what it has.
- `backend/app/application/process_run.py`: `_start_media` / `_record_media`.
  Runs beside normalize and Gemini, stored just before `complete`. A failure
  is logged and never fails the run. The pictures are never sent to Gemini.
- `backend/app/application/get_run_media.py`: the read, through `GetRunUseCase`.
- `RunStore.set_media` / `get_media`: `videolens:run:{id}:media` in Redis (a
  dict locally), kept `RUN_TTL_SECONDS` like the run and removed with it on
  account deletion. A key of its own, so polling never reads it. Never in a
  paid account's saved history.

**Limits worth knowing**
- Frames are evenly spaced, not picked by content, so a screen shown for a
  moment can be missed.
- Redis holds the pictures. Heavy use of `include_media` is what would make
  moving them to the bucket worth it.

**Tests**: `tests/application/test_run_media.py`,
`tests/infrastructure/media/test_stills.py`, and the media cases in
`test_run_routes.py` and `test_run_repository.py`.

## Changelog
- 2026-12-26 · Claude (run media) · added the endpoint, `include_media` and the frame capture
