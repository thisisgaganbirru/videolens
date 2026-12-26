"""Lists an Instagram account's reels through Meta's official Graph API
(Business Discovery): no scraping, no login session, no cookies.

The access token travels in the `Authorization` header, never in the URL, and
redirects are refused, because urllib would repeat that header to wherever the
redirect points. Errors carry Meta's numeric codes only: no URL, no body.
"""

import asyncio
import hashlib
import hmac
import json
import logging
import urllib.error
import urllib.request
from datetime import datetime
from http.client import HTTPException
from urllib.parse import urlencode, urlsplit

from ...domain.entities import InstagramReel, InstagramReelPage
from ...domain.errors import (
    InstagramAccountNotFoundError,
    InstagramAccountsDisabledError,
    InstagramAccountsError,
    InstagramBusyError,
    MediaValidationError,
)
from ..config import Settings
from ..media.net import PublicHTTPHandler, PublicHTTPSHandler

logger = logging.getLogger("videolens")

_BASE_URL = "https://graph.facebook.com/v26.0"
_TIMEOUT_SECONDS = 15
_MAX_RESPONSE_BYTES = 2 * 1024 * 1024
_MEDIA_FIELDS = (
    "permalink,media_url,caption,timestamp,media_product_type,view_count,like_count,comments_count"
)

_USER_NOT_FOUND_SUBCODE = 2207013
# App, user, page and Instagram-account level throttling.
_RATE_LIMIT_CODES = frozenset({4, 17, 32, 613, 80002})


class _RefuseRedirects(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None  # urllib then raises the 3xx as an HTTPError


class GraphInstagramAccounts:
    """InstagramAccounts adapter backed by Meta's Business Discovery."""

    def __init__(self, settings: Settings) -> None:
        self._token = settings.instagram_graph_token.get_secret_value().strip()
        self._app_secret = settings.meta_app_secret.get_secret_value().strip()
        self._user_id = settings.instagram_business_user_id.strip()
        # `net.py`'s pinned connections, like every other outbound fetch.
        self._opener = urllib.request.build_opener(PublicHTTPHandler, PublicHTTPSHandler, _RefuseRedirects)

    @property
    def enabled(self) -> bool:
        """The on/off switch. There is no separate flag: both settings are
        blank by default, which is off, and filling both in is on. An id that
        is not all digits also counts as off, since it goes into the URL path.
        Read at startup, so a change needs a restart."""
        return bool(self._token) and self._user_id.isascii() and self._user_id.isdigit()

    async def recent_reels(self, username: str, *, posts: int, cursor: str | None) -> InstagramReelPage:
        if not self.enabled:
            raise InstagramAccountsDisabledError()
        payload = await asyncio.to_thread(self._get, self._request(username, posts, cursor))
        return _to_page(username, payload)

    def _request(self, username: str, posts: int, cursor: str | None) -> urllib.request.Request:
        after = f".after({cursor})" if cursor else ""
        query = {
            "fields": f"business_discovery.username({username}){{media.limit({posts}){after}{{{_MEDIA_FIELDS}}}}}"
        }
        if self._app_secret:
            query["appsecret_proof"] = hmac.new(
                self._app_secret.encode(), self._token.encode(), hashlib.sha256
            ).hexdigest()
        return urllib.request.Request(
            f"{_BASE_URL}/{self._user_id}?{urlencode(query)}",
            headers={"Authorization": f"Bearer {self._token}", "Accept": "application/json"},
        )

    def _get(self, request: urllib.request.Request) -> dict:
        try:
            with self._opener.open(request, timeout=_TIMEOUT_SECONDS) as response:
                return _parse(response.read(_MAX_RESPONSE_BYTES + 1))
        except urllib.error.HTTPError as exc:
            with exc:
                raise _failure(exc) from None
        except (OSError, HTTPException, MediaValidationError) as exc:
            raise InstagramAccountsError(log_detail=f"Graph API unreachable ({type(exc).__name__})") from None


def _parse(body: bytes) -> dict:
    if len(body) > _MAX_RESPONSE_BYTES:
        raise InstagramAccountsError(log_detail="Graph API response over the size limit")
    try:
        payload = json.loads(body)
    except ValueError:
        payload = None
    if not isinstance(payload, dict):
        raise InstagramAccountsError(log_detail="Graph API response was not a JSON object")
    return payload


def _failure(exc: urllib.error.HTTPError) -> InstagramAccountsError:
    try:
        error = json.loads(exc.read(_MAX_RESPONSE_BYTES)).get("error")
    except (OSError, HTTPException, ValueError, AttributeError):
        error = None
    error = error if isinstance(error, dict) else {}
    code, subcode = _count(error.get("code")), _count(error.get("error_subcode"))
    # Numbers only: Meta's message can quote the request back.
    detail = f"Graph API HTTP {exc.code}, code {code}, subcode {subcode}"
    if subcode == _USER_NOT_FOUND_SUBCODE:
        return InstagramAccountNotFoundError()
    if exc.code == 429 or code in _RATE_LIMIT_CODES:
        return InstagramBusyError(log_detail=detail)
    return InstagramAccountsError(log_detail=detail)


def _to_page(username: str, payload: dict) -> InstagramReelPage:
    media = _dict(_dict(payload.get("business_discovery")).get("media"))
    posts = media.get("data")
    items = [reel for post in (posts if isinstance(posts, list) else []) if (reel := _reel(_dict(post)))]
    cursor = _dict(_dict(media.get("paging")).get("cursors")).get("after")
    return InstagramReelPage(
        username=username, items=items, next_cursor=cursor if isinstance(cursor, str) and cursor else None
    )


def _reel(post: dict) -> InstagramReel | None:
    url = post.get("permalink")
    if post.get("media_product_type") != "REELS" or not isinstance(url, str) or not _is_instagram(url):
        return None
    caption = post.get("caption")
    return InstagramReel(
        url=url,
        video_url=_video_url(post.get("media_url")),
        caption=caption if isinstance(caption, str) else None,
        posted_at=_timestamp(post.get("timestamp")),
        view_count=_count(post.get("view_count")),
        like_count=_count(post.get("like_count")),
        comment_count=_count(post.get("comments_count")),
    )


def _is_instagram(url: str) -> bool:
    try:
        parts = urlsplit(url)
    except ValueError:
        return False
    return parts.scheme == "https" and parts.netloc in ("www.instagram.com", "instagram.com")


def _video_url(value: object) -> str | None:
    """Meta serves the files from its own CDN; any other host is dropped."""
    if not isinstance(value, str):
        return None
    try:
        parts = urlsplit(value)
        host = parts.hostname or ""
    except ValueError:
        return None
    if parts.scheme == "https" and host.endswith((".cdninstagram.com", ".fbcdn.net")):
        return value
    # The host alone: the link itself is signed.
    logger.warning("Instagram video link dropped: unexpected host %r", host[:100])
    return None


def _dict(value: object) -> dict:
    return value if isinstance(value, dict) else {}


def _count(value: object) -> int | None:
    return value if isinstance(value, int) and not isinstance(value, bool) else None


def _timestamp(value: object) -> datetime | None:
    try:
        return datetime.strptime(value, "%Y-%m-%dT%H:%M:%S%z") if isinstance(value, str) else None
    except ValueError:
        return None
