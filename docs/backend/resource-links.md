# Resource links

When a video points the viewer somewhere (screenshots of YouTube videos, a book,
a tool, a site), the notes link to it. Asked for by the owner on 2026-12-08 after
a reel of six YouTube lecture screenshots came back with every title and creator
right and no way to open any of them.

The rule the whole design follows: **the model never supplies a link the user
sees without a check**. Gemini is good at reading a title off a thumbnail and bad
at remembering a URL, so it reads, the server looks up, and a lookup is only
shown when a fetch confirms it.

**Files**
- `backend/app/domain/entities.py`: `ResourceKind`, `ReferencedResource` (model
  output, on `VideoAnalysis.resources`) and `ResourceLink` (server-known, never on
  `VideoAnalysis`).
- `backend/app/domain/resource_links.py`: pure functions. `search_link`,
  `youtube_video_id`, `title_match`, `apply_resource_links`.
- `backend/app/domain/ports.py`: the `ResourceLinker` port.
- `backend/app/infrastructure/ai/resource_linker.py`: the adapter (lookup + checks).
- `backend/app/infrastructure/ai/gemini_engine.py`: `_RESOURCE_RULES` (in every
  instruction), `LINK_SEARCH_INSTRUCTION`, `find_resource_urls`,
  `_parse_link_answer`.
- `backend/app/application/process_run.py`: `_with_links`, called on the media,
  carousel and caption paths before `set_result`.

## Flow

1. **The analysis lists resources.** `_RESOURCE_RULES` asks for one entry per
   distinct thing the media points to, in order of first appearance: `kind`,
   `title` exactly as shown or said, `creator`, `platform`, `url_on_screen` (only
   an address legibly shown or said in full) and `start_seconds`. In `markdown`
   the model writes `[[link:N]]` right after each resource's name (N = 1-based
   position in `resources`) and is told never to write an address it did not
   read or hear.
2. **One grounded lookup.** `GeminiEngine.find_resource_urls` sends the list (as
   JSON data, with the titles labelled as data) to `GEMINI_MODEL` with the Google
   Search tool and asks for a JSON array of `{index, url}`, null when unsure. Plain
   text out, parsed leniently (`_parse_link_answer`), because a response schema
   together with a tool is not guaranteed on every model. One attempt, 40 s, no
   backoff and no fallback model; any failure gives no candidates. The grounding
   chunks' URIs are not used (on the Gemini API they are redirect links). It runs
   on the run's own key, so a BYOK run's lookup is on the user's bill, and its
   tokens are added to the run's `usage` and logged as a `Gemini usage` line with
   `op=links`. Only the first `RESOURCE_LINKS_MAX` resources are looked up.
3. **Every candidate is checked**, four at a time, each fetch on the download pool
   through `media/net.py` (the SSRF guard) with an 8 s deadline and a 512 KB cap:
   - A YouTube video address (watch, youtu.be, shorts, live, embed) becomes its
     canonical `https://www.youtube.com/watch?v=<id>` (tracking parameters gone)
     and is checked with YouTube's oEmbed endpoint (no key). It passes when the
     oEmbed title holds at least 60% of the resource title's meaningful words, or
     40% when the channel also matches the creator. A deleted or private video
     (oEmbed 401/404) fails.
   - A resource of kind `youtube_video` answered with any other site fails.
   - A resource on Instagram answered with any other site fails.
   - Any other address is fetched; it passes on a 200 whose page title (`og:title`
     and `<title>`) or final address holds 60% of the title's words. The final
     address (after redirects) is the one shown.
4. **Fallback.** Everything not verified gets a search link from its own title and
   creator, for the platform it lives on: a YouTube search for YouTube videos (kind)
   and anything whose platform contains "youtube"; for Instagram, the profile when
   the account's handle was read (`@jane`, `jane_doe`,
   `jane (Jane Doe)`), otherwise a Google search of instagram.com; a Google search
   for the rest, with the platform's name added for an account. An account with no
   known platform is never assumed to be on YouTube. Labels: "Watch
   on YouTube" / "Open on YouTube" / "Open on Instagram" / "Open link" for checked
   links, "Find on YouTube" / "Find on Instagram" / "Search for it" for the rest,
   so the notes never present a search as the thing itself.
5. **Into the notes.** `apply_resource_links` replaces the first marker of each
   resource with ` ([label](url))`, removes repeats and markers with no link or an
   unknown index, and appends a `## Links` section for any linked resource the
   model forgot to mark. Markers are removed on every path, including when linking
   is off, the linker raised, or no linker is wired, so a raw `[[link:N]]` never
   reaches a user. The title and summary are plain text, so a marker the model put
   there by mistake is only removed. The frontend renders markdown links already
   (`ResultsView.tsx`, `target="_blank"`), so only its `VideoAnalysis` type changed (optional
   `resources`, `frontend/domain/entities.ts`).

Linking never fails a run: the linker swallows its own errors and returns search
links, and `_with_links` catches anything else and keeps the result without links.

## Settings

| Variable | Default | Effect |
| --- | --- | --- |
| `RESOURCE_LINKS` | `verified` | `verified`: steps 2-5. `search`: search links only, no extra Gemini call and no fetches. `off`: no links (markers still removed). |
| `RESOURCE_LINKS_MAX` | `10` | 0-25. Resources looked up per run; the rest get search links. |

## Cost and limits

- One extra `generate_content` call per run that lists at least one resource, plus
  Google Search grounding, which on Gemini 3+ is billed per search query the model
  runs: $14 per 1,000 after 5,000 free a month shared across Gemini 3 models, as
  Google's grounding page read on 2026-12-08. One call can run several queries.
- Google's terms for grounded results include showing its search suggestions. This
  feature shows only links we checked ourselves, never the grounded text or the
  suggestions; whether that use needs the suggestions shown has not been
  confirmed. Owner to check before relying on it at scale; `RESOURCE_LINKS=search`
  avoids grounding entirely.
- The YouTube Data API was considered and not used: its `search.list` is now held
  to 100 calls a day, too few once runs pass a few dozen a day.

## Known gaps

- Not exercised against live Gemini or live YouTube when written (the cloud
  session that built it could reach neither). The first real run with a resource
  is the check: look for `Resource links run=... verified=N` and the `op=links`
  usage line in the worker logs.
- A page check is a title match, so a page that copies a resource's title could
  pass. The same is true of an address shown on screen, which the user could type
  anyway.
- An Instagram profile link built from a handle is not fetched, so a handle
  misread off the screen gives a wrong or missing profile. Its label is "Find on
  Instagram", never "Open".
- Model-written raw URLs elsewhere in the notes are not removed; the instruction
  forbids them but nothing enforces it.

## Changelog

- 2026-12-08 · claude (project thread) · created: `resources` on `VideoAnalysis`, `[[link:N]]` markers, grounded lookup, oEmbed/page checks through `net.py`, search-link fallback, `RESOURCE_LINKS` / `RESOURCE_LINKS_MAX`
- 2026-12-26 · claude (project thread) · an account is linked on its own platform: Instagram accounts no longer get a YouTube search; markers are also removed from the title and summary (both seen on a live dev run)
- 2026-12-26 · claude (project thread) · an Instagram account the model files under `other` links to its profile when its title is only the handle or ends in it (seen on a live dev run); the prompt names `channel` as the kind for accounts
