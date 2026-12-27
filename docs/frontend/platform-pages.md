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
| `frontend/components/PlatformPage.tsx` | The frame they share: hero with paste box and example, link list, questions, "Also works with", "not affiliated" line, closing block (`ClosingBlock`). Also `Steps`, the green band |
| `frontend/components/ExampleResult.tsx` | Client: the example, in the real result's four tabs (TL;DR first). Same card and classes as the landing's `SampleResult`, with the content passed in |
| `frontend/components/LinkStart.tsx` | Client: the paste box, at the top and in the closing block (its styles, `.link-start*`, live in `landing.css`; the home page had it for one round on 2026-12-27 and has two buttons now) |
| `frontend/components/PlatformLinks.tsx` | `PLATFORM_PAGES` and the `MoreLink` card, shared with the home page's "Works with" (cards: `.landing-links` / `.landing-link` in `landing.css`, were `.pp-more`) |
| `frontend/app/platform.css` | `.pp-*` styles only. The pages load `landing.css` first for the frame, hero, paste box, example card, tint panel, link cards, full-width band, questions and closing block (`.landing-close`) |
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

## Green steps band (2026-12-27)

TikTok's `Steps` band uses the home page's tokens (`--color-band-green`,
`-raised`, `-ink`, `-ink-2`, `-accent`) and its full width (`.landing-bleed`
in `landing.css`): edge to edge of the scrolling band, square ends, no
sideways scroll. The `--pp-band*` copies are deleted (dark mode now uses the
home page's dark greens, already AA in `design-direction-editorial.md`).
Text, tiles and three columns are unchanged; the heading and tiles moved
from 160 to 1280 at 1440 (inset in the old rounded panel) to 128 to 1312,
the page's edges.

## Flags stay whole in the example (2026-12-27)

On a phone the YouTube example's Notes tab broke "git log --oneline" after
the dashes. `ExampleResult` now puts every word containing `--` in a
`.pp-nobreak` (nowrap) span, in the takeaway, summary, notes and both line
lists. No CSS property can turn off the break after a hyphen for one word.
The words are short ("--oneline", "--soft"), so nothing scrolls sideways at
320. Measured with the Notes tab open: each flag is one line box at 1440,
1024, 390 and 320 ("--oneline" ends at 148 of a card ending at 304 at 320),
and the panel, the scroller and the document have no sideways overflow. The
TikTok steps band measured too: `rgb(15, 61, 34)` (light) from x = 0 to the
last column at 1440 and 390, tiles on 128 to 1312 at 1440, same as the home
page's How it works.

## Known issues

- **TikTok has no recorded live run.** The code supports it, but neither
  deployment's saved results held a TikTok on 2026-12-27, and the cloud session
  that wrote the page cannot reach TikTok. Run one real link on dev before this
  page goes to production.
- The YouTube answer about Gemini opening the link is true only where
  `YOUTUBE_LINKS` is `gemini` (the default).

## Changelog

- 2026-12-27 · claude (project thread) · created: three pages, paste box, link previews, sitemap entries
- 2026-12-27 · claude (project thread) · owner: the example uses the real result's tabs instead of one list mixing speech and highlighted screen text
- 2026-12-27 · claude (project thread) · the first section takes its own height on desktop, not a full screen; shorter TikTok and Instagram link-preview titles so the labels keep the YouTube card's bottom margin
- 2026-12-27 · frontend agent · TikTok green band on the home page's tokens and full width (`.landing-bleed`), `--pp-band*` deleted; flags with `--` never break in the example (`.pp-nobreak`); paste box and link-card styles moved to `landing.css` (`.link-start*`, `.landing-links`), `PLATFORM_PAGES` / `MoreLink` to `PlatformLinks.tsx`; `LinkStart` ids from `useId`
- 2026-12-27 · frontend agent · measured: "--oneline" one line box at 320, no sideways overflow on any platform page or `/mcp` at 1440/1024/390/320, TikTok band edge to edge
- 2026-12-27 · frontend agent · example card tabs spread across the card (`.sample-tabs`, landing.css); paste box fully round; the phone sticky "Start analyzing" removed from all three pages; title size unchanged (56px at 1529x726, 2 lines)
- 2026-12-27 · frontend agent · `MoreLink`'s sentence is optional (the home page's short cards); "Also works with" on these pages unchanged, sentences included
- 2026-12-27 · frontend agent · TikTok steps band picks up the lifted dark green tokens (`#1A3D27` / `#224931`); nothing else here changed. The home page now ends with a tint closing block with a paste box; these pages keep the near-black `.landing-band` with one button
- 2026-12-27 · frontend agent · the near-black closing band replaced by the home page's closing block (`ClosingBlock`: tint, centred question, paste box with this page's placeholder and "Get transcript", screen-reader label `field.closingLabel`); the independence line moved above it; steps band takes the button-green band (owner's choice, #1A7F37, tiles #125A27)
- 2026-12-27 · frontend agent · `ClosingBlock` now takes `field={{ label, placeholder }}` (the home page passes `start` for its one button); LinkStart lost the home-only `buttonLabel`, `emptyHint` and `after` props and its hint state. Nothing visible changes here: both boxes measured and pixel-compared before and after at 1440 and 390, light and dark
