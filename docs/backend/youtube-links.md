# YouTube links

A YouTube video is analyzed from its address: Gemini opens the public video
itself and our server downloads nothing. YouTube often answers a server's
download with "Sign in to confirm you're not a bot" (every try on dev on
2026-12-26 from 20:29 UTC), and it never sees this route.

Google documents it under "Pass YouTube URLs" in its
[video understanding guide](https://ai.google.dev/gemini-api/docs/video-understanding#youtube).
It is a preview: free for now, public videos only, 8 hours of video a day on
the Gemini free tier, and its price and limits may change.

## Flow

`ProcessRunUseCase._analyze_youtube`, for any address `youtube_video_id` reads
(watch, youtu.be, shorts, live, embed):

1. **Length.** `GeminiEngine.measure_link` makes two free `count_tokens` calls,
   one for the whole video and one cut at the run's limit. More tokens whole than
   cut means the video is longer than the limit, whatever the model's rate is, and
   the run is refused with the usual message before any spend (the free run and
   the daily cap unit go back). The length shown is an estimate in whole seconds, at 103 tokens a
   second (gemini-3.6-flash, measured 2026-12-27).
2. **Long-run slot** and the ended-elsewhere check, as for a download.
3. **Title, channel, poster** from YouTube's oEmbed and image host, through
   `media/net.py`. Without them the run goes on.
4. **Analysis.** `GeminiEngine.analyze_link`: the single-file request with the
   address in place of an upload and `end_offset` at the limit, so the spend is
   bounded even if step 1 was wrong. The result is `full`.

**Fallback.** When Gemini cannot measure or open the video (private, deleted,
restricted), the link is downloaded as before, then captions are tried, and the
download's own error is what the person reads. A busy Gemini or a refused own key
is reported at once: a download would not help.

Gemini answers 403 for a video it may not open, the status a refused key can also
get, so a 403 is never taken as the key here. A 401 always is, and a 400 with the
reason `API_KEY_INVALID`.

**Runs that asked for frames** (`include_media`, `run-media.md`) need the file, so
they download first and use this route only when that fails. They then have notes
and no frames.

## Configuration

| Variable | Default | Notes |
|---|---|---|
| `YOUTUBE_LINKS` | `gemini` | `download` turns this off: every YouTube link is downloaded, as before. Read by the worker. |

## Differences from a downloaded video

- No description, upload date or view and like counts: oEmbed has none, and the
  description is no longer context for the notes.
- No display size; the history card uses the poster's shape.
- `YTDLP_MAX_HEIGHT` does not apply; Gemini picks the quality.

## Changelog

- 2026-12-27 · claude (project thread) · created: YouTube videos analyzed from their address, length measured by token count, download as fallback, `YOUTUBE_LINKS`
- 2026-12-27 · claude (project thread) · a 401 counts as a refused own key whatever its reason: a key that stopped working was reported as YouTube blocking the download
- 2026-12-27 · claude (project thread) · the estimated length is recorded in whole seconds
