# Platform pages

Three public pages for people who search for a transcript of one kind of link:
`/tiktok-transcript`, `/instagram-reel-transcript`, `/youtube-shorts-transcript`.
Added 2026-12-27 from the comparison with seven competing tools, most of which
have a page per platform. Our difference, on every page, is that the text on
screen is read as well as the speech.

## Files

| File | Role |
|---|---|
| `frontend/app/{tiktok-transcript,instagram-reel-transcript,youtube-shorts-transcript}/page.tsx` | All the words of one page: metadata, example, its own sections, links, questions |
| `frontend/components/PlatformPage.tsx` | The frame they share: hero with paste box and example, link list, questions, "Also works with", closing band, "not affiliated" line. Also `Steps`, the green band |
| `frontend/components/ExampleResult.tsx` | Client: the example, in the real result's four tabs (TL;DR first). Same card and classes as the landing's `SampleResult`, with the content passed in |
| `frontend/components/LinkStart.tsx` | Client: the paste box |
| `frontend/app/platform.css` | `.pp-*` styles only. The pages load `landing.css` first for the frame, hero, example card, tint panel, questions, band and phone button |
| `frontend/public/og/*-transcript.png` | Link previews, from `scripts/render-og.mjs` |

Also in `app/sitemap.ts`, and in `EXPORTED_ROUTES` (`application/landingRedirect.ts`)
so the installed app's file server can open them.

## Rules

- **No near-copies.** Each page has its own subject, example, questions and
  middle sections. TikTok: text on the video, and copying the link from the app.
  Instagram: carousels slide by slide, and saved Reels. YouTube: what this adds
  to YouTube's own transcript, and code on screen. A new page needs its own too.
- **Examples are written for the page and say so.** They are not real videos.
- **No affiliation.** Platform names are plain text, no logos, and each page ends
  with a line saying we are independent.
- The free-run count and video length under the paste box come from the server
  (`LandingAllowance`). Plus is not named, as on the landing page.

## The paste box

`LinkStart` checks the text with `parseMediaLink`, then submits a plain GET form
to `/app?url=…`, the address the share target uses (`share-intake.md`). Analyze
opens with the field filled; nothing starts until the person accepts the terms
and presses Analyze link. The check comes first because the share reader drops
links without `https://`. Without JavaScript the form still works.

## Where the claims come from

| Claim | Source |
|---|---|
| 3 minutes; 10 minutes signed in with an own key | `MAX_DURATION_SECONDS`, `SIGNED_IN_BYOK_MAX_DURATION_SECONDS` (defaults 180 and 600; `backend/.env.example`). Written out in the questions: change them there if the settings change |
| Title, summary, notes in English; transcript and screen text in the original language | the prompt in `gemini_engine.py` |
| TikTok link shapes | yt-dlp's `TikTok` and `vm.tiktok` extractors (2026.10.26) |
| TikTok photo posts don't work | `docs/backend/media-validation.md`, "Not covered" |
| Instagram Reels, posts, carousels up to 20 slides, videos in a carousel added together | `docs/backend/media-validation.md`, "Multi-slide posts" |
| Slide pictures in the download | `domain/slides.ts` `slideExportImages` |
| Instagram sometimes refuses the server | `_BLOCKED_DOWNLOAD` in `ytdlp_downloader.py` |
| Gemini opens YouTube links itself, download then captions as fallback | `docs/backend/youtube-links.md` |
| Media deleted after the run | `/privacy` |

## Known issues

- **TikTok has no recorded live run.** The code supports it, but neither
  deployment's saved results held a TikTok on 2026-12-27, and the cloud session
  that wrote the page cannot reach TikTok. Run one real link on dev before this
  page goes to production.
- The YouTube answer about Gemini opening the link is true only where
  `YOUTUBE_LINKS` is `gemini` (the default).
- `--pp-band*` in `platform.css` repeats the landing page's green band. Use its
  tokens once that band is on this branch.

## Changelog

- 2026-12-27 · claude (project thread) · created: three pages, paste box, link previews, sitemap entries
- 2026-12-27 · claude (project thread) · owner: the example uses the real result's tabs instead of one list mixing speech and highlighted screen text
- 2026-12-27 · claude (project thread) · the first section takes its own height on desktop, not a full screen; shorter TikTok and Instagram link-preview titles so the labels keep the YouTube card's bottom margin
