# Instagram account lookup

Give it an Instagram account name, get back links to that account's recent
reels. Each link then goes to `POST /api/runs` like any other, so analysing a
whole account is one lookup plus one run per reel. Built for API clients now
and for the MCP server later (parked on `feature/mcp-server`).

**Files**
- `backend/app/application/list_account_reels.py`: validation of the name and cursor.
- `backend/app/infrastructure/instagram/graph_accounts.py`: the Meta Graph API adapter.
- `backend/app/infrastructure/instagram/lookup_cache.py`: the shared one-hour cache in front of it, and the day-long record of listed reels.
- `backend/app/infrastructure/media/service.py`: downloads a listed reel from Meta's link first.
- `backend/app/interface/api/routes.py`: the route. `error_handlers.py`: statuses and codes.
- `backend/app/domain/errors.py`: `InstagramAccountsError` and its subclasses.

## The endpoint

`GET /api/instagram/accounts/{username}/reels?posts=25&cursor=`

Needs a signed-in session or a VideoLens API key. `posts` (1 to 50) is how many
of the account's latest posts to look through, not how many reels come back:
photos and carousels are dropped, so a page can hold fewer reels, or none, and
still have a `next_cursor`. A leading `@` in the name is accepted.

```json
{
  "username": "acme",
  "items": [
    {
      "url": "https://www.instagram.com/reel/ABC/",
      "video_url": "https://....cdninstagram.com/...",
      "caption": "...",
      "posted_at": "2026-12-01T10:00:00Z",
      "view_count": 900,
      "like_count": 30,
      "comment_count": 4
    }
  ],
  "next_cursor": "..."
}
```

Any number can be null: Meta omits what the owner hides. `caption` is written
by a stranger, so a client that hands it to a model must treat it as data.

| Status | `code` | When |
|---|---|---|
| 400 | `invalid_instagram_lookup` | The name or cursor cannot be a real one |
| 401 | | Anonymous, or a bad credential |
| 404 | `instagram_account_not_found` | No such account, or a personal one |
| 422 | | `posts` or `cursor` out of range |
| 429 | | Over `INSTAGRAM_LOOKUPS_PER_HOUR` (30) for this account |
| 503 | `instagram_disabled` | The Meta settings are blank |
| 503 | `instagram_busy` | Meta's shared quota is used up; carries `Retry-After` |
| 503 | `instagram_unavailable` | Anything else on Meta's side, an expired token included (see the log) |

`video_url` is Meta's own link to the video file (`media_url`). It is null
when Meta leaves it out: Meta's
[media reference](https://developers.facebook.com/documentation/instagram-platform/reference/instagram-media)
names videos with copyrighted or licensed audio, and reels whose owner turned
downloads off. The link is signed and temporary (32 to 36 hours when measured
on 2026-12-26). In that day's test 49 of 85 reels had one, and it varied by
account: all or most for some, none for others.

## Analysing a listed reel

Send the reel's `url` to `POST /api/runs`, not its `video_url`. The lookup
leaves each reel it lists in the cache for a day, and
`MediaService.download_url` checks there first:

1. Meta gave a video link: the file comes from it through
   `DirectHttpResolver`. yt-dlp and instagram.com are not involved. The run is
   labelled Instagram and keeps the account name, caption, date and counts
   from Meta's answer.
2. Meta gave none, or it no longer works: yt-dlp gets the reel's address, as
   it does for any link.

`INSTAGRAM_YTDLP_FALLBACK=false` on the worker turns step 2 off for listed
reels, and such a run fails saying Instagram doesn't offer the video. Uploading
the file still works. Links that nobody looked up, or were looked up over a day
ago, always take the usual yt-dlp route, whatever the setting: a link alone
does not say which account to ask Meta about.

The worker reads the reel from Redis, so it still needs no Meta settings.

## Turning it on and off

Off by default, with no separate flag. It is on when `INSTAGRAM_GRAPH_TOKEN`
and `INSTAGRAM_BUSINESS_USER_ID` are both set on the API service and the id is
all digits; blank either one to turn it off. The settings are read at startup,
so the API has to restart to notice a change. While it is off every signed-in
lookup answers 503 `instagram_disabled`, nothing is sent to Meta, and the rest
of the app is unaffected. `GET /api/capabilities` shows which state it is in
(`instagram_accounts`).

## Why the official API

yt-dlp's profile extractor (`instagram:user`) is marked not working upstream,
and Instagram throttles logged-out page reads from datacenter addresses. Login
cookies are ruled out for this product. Meta's
[Business Discovery](https://developers.facebook.com/documentation/instagram-platform/instagram-api-with-facebook-login/business-discovery)
is the supported way to read another account's posts. Its limit: it returns
business and creator accounts only, never personal or age-gated ones.

## Setup (owner)

Checked against Meta's docs on 2026-12-26; its dashboard labels move often.

1. Switch one Instagram account we own to a business account and connect it to
   a Facebook Page you manage.
2. At developers.facebook.com: Create App, use case "Other", type "Business".
   Add the Instagram product and choose "API setup with Facebook login".
3. In the Graph API Explorer pick that app and grant `instagram_basic`,
   `instagram_manage_insights`, `pages_read_engagement` and `pages_show_list`
   (plus `ads_management` or `ads_read` if the Page role came through Business
   Manager). Call `/me/accounts` for the Page id, then
   `/{page-id}?fields=instagram_business_account`: the id inside is
   `INSTAGRAM_BUSINESS_USER_ID`.
4. The Explorer's own token is short-lived. For the server, create a system
   user token in Business settings. Meta recommends the 60-day kind, which has
   to be renewed before it lapses; a non-expiring one is riskier if it leaks.
5. Put `INSTAGRAM_GRAPH_TOKEN`, `INSTAGRAM_BUSINESS_USER_ID` and
   `META_APP_SECRET` (App settings, Basic) in the API service's variables,
   nowhere else. Then turn on "Require app secret" in the Meta app. The worker
   does not need them.

## Scale

- **Quota.** Business Discovery falls under Meta's
  [platform rate limits](https://developers.facebook.com/docs/graph-api/overview/rate-limiting/):
  200 calls an hour times the app's own users. Our users never log in to the
  Meta app, so expect about 200 an hour (4,800 a day) for the whole product.
  Meta does not publish the per-token number.
- **What softens it.** `lookup_cache.py` keeps each answer for an hour and
  shares it with every caller, so the quota is spent per different account
  looked up, not per user. Failures are not cached.
- **What it does not solve.** Millions of users each asking about a different
  account will not fit. The ways up are more Meta quota (users connecting
  their own business account, each adding to it) or a paid data provider as a
  second `InstagramAccounts` adapter. Neither is built or decided.
- **App Review.** Standard Access covers an app used only by people with a
  role on it. Meta requires
  [Advanced Access](https://developers.facebook.com/documentation/instagram-platform/app-review)
  (App Review plus Business Verification) for an app that serves businesses we
  don't own, so plan on it before a public launch.

## Security

- The token goes in the `Authorization` header, never in a URL. With
  `META_APP_SECRET` set each call also carries `appsecret_proof`.
- Redirects are refused, since urllib would resend that header to the target.
- The name and cursor are placed inside a Graph field expression, so both are
  matched in full against a strict ASCII allowlist first.
- Logs and responses carry Meta's numeric codes only, never its message, the
  URL or the token. The settings are `SecretStr`, so printing them shows stars.
- The host is fixed, reached through `media/net.py`'s pinned connections, with
  a timeout and a size cap. Links that are not on instagram.com are dropped.
- Public post data is cached (Redis, or process memory locally): a page for an
  hour, each reel for a day, with nothing about who asked.
- A run takes Meta's link only from that cache, never from the caller, and the
  signed part of it stays out of the logs and the run's record. Nothing goes in the database.

## Known gaps

- Tried against Meta by hand only (2026-12-26, dev), including analysing
  listed reels, one with Meta's video link and one without.
  The tests use fake replies shaped after Meta's documentation.
- Analysing many reels at once is bounded by the run limits
  (`RATE_LIMIT_PER_HOUR`, 20 by default, or `PAID_RATE_LIMIT_PER_HOUR`, 60,
  on the paid plan; the plan's daily runs, and
  `WORKER_MAX_JOBS`), not by this endpoint.
- The Graph API version is pinned in the adapter (`v26.0`). Meta retires
  versions after roughly two years.

**Tests**: `backend/tests/infrastructure/instagram/test_graph_accounts.py`,
`test_lookup_cache.py` beside it,
`backend/tests/infrastructure/media/test_official_reel_video.py`,
`backend/tests/interface/api/test_instagram_routes.py`.

## Changelog
- 2026-12-26 · claude (project thread) · added the endpoint, the Meta adapter and the capability row
- 2026-12-26 · claude (project thread) · explained the on/off switch here and in the code
- 2026-12-26 · claude (project thread) · added `video_url`, Meta's optional link to the file; first live lookups on dev
- 2026-12-26 · claude (project thread) · listed reels download from Meta's own link first, yt-dlp second; `INSTAGRAM_YTDLP_FALLBACK`
<<<<<<< HEAD
- 2026-12-26 · Claude (run media) · corrected Known gaps: listed reels have been analysed live on dev
=======
- 2026-12-26 · claude (project thread) · the paid plan has its own hourly run limit, `PAID_RATE_LIMIT_PER_HOUR` (60), instead of `RATE_LIMIT_PER_HOUR`
>>>>>>> origin/dev
