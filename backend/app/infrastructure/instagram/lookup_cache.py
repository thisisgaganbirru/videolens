"""Shares one Meta lookup between everyone who asks about the same account.

Business Discovery is limited per app, not per caller (Meta: 200 calls an
hour times the app's own daily users, which for our single server-side token
is about 200). Without this, that quota would run out by number of users;
with it, by number of different accounts looked up in an hour.

It also remembers each listed reel for a day, so that a run of that reel's
link can use Meta's own video link (media/service.py) wherever it runs: the
worker reads it from Redis and needs no Meta settings.
"""

import logging
import re
import time
from urllib.parse import urlsplit

from redis.asyncio import Redis
from redis.exceptions import RedisError

from ...domain.entities import InstagramReelPage, ListedInstagramReel
from ...domain.ports import InstagramAccounts
from ..config import Settings

logger = logging.getLogger("videolens")

TTL_SECONDS = 3600
# Under the 32 to 36 hours Meta's video links were seen to last (2026-12-26).
REEL_TTL_SECONDS = 24 * 3600
_MAX_LOCAL_ENTRIES = 256
_MAX_LOCAL_REELS = 1024

_HOSTS = frozenset({"instagram.com", "www.instagram.com", "m.instagram.com"})
# /reel/<code>/, /reels/<code>/, /p/<code>/, each also under /<username>/.
_REEL_PATH = re.compile(r"/(?:[A-Za-z0-9._]+/)?(?:reels?|p)/([A-Za-z0-9_-]{1,64})/?", re.ASCII)


def _reel_code(url: str) -> str | None:
    """The reel's own id, the same in every form its link takes."""
    try:
        parts = urlsplit(url)
        host = parts.hostname
    except ValueError:
        return None
    match = _REEL_PATH.fullmatch(parts.path) if host in _HOSTS else None
    return match.group(1) if match else None


class CachedInstagramAccounts:
    """InstagramAccounts adapter in front of another one. Public post data
    only, for an hour: Redis in distributed mode, an in-process dict
    otherwise. Failures are not cached. A Redis fault is a cache miss."""

    def __init__(self, settings: Settings, source: InstagramAccounts) -> None:
        self._settings = settings
        self._source = source
        self._redis: Redis | None = None
        self._memory: dict[str, tuple[float, str]] = {}
        self._reel_memory: dict[str, tuple[float, str]] = {}

    @property
    def enabled(self) -> bool:
        return self._source.enabled

    async def recent_reels(self, username: str, *, posts: int, cursor: str | None) -> InstagramReelPage:
        # v3: a page cached before reels were remembered would list reels
        # that a run could not find.
        key = f"videolens:igreels:v3:{username}:{posts}:{cursor or ''}"
        cached = await self._read(key, self._memory)
        if cached is not None:
            return InstagramReelPage.model_validate_json(cached)
        page = await self._source.recent_reels(username, posts=posts, cursor=cursor)
        reels = {
            f"videolens:igreel:{code}": ListedInstagramReel(username=page.username, reel=reel).model_dump_json()
            for reel in page.items
            if (code := _reel_code(reel.url))
        }
        # Reels first: a page is never cached without them.
        if await self._write(reels, REEL_TTL_SECONDS, self._reel_memory, _MAX_LOCAL_REELS):
            await self._write({key: page.model_dump_json()}, TTL_SECONDS, self._memory, _MAX_LOCAL_ENTRIES)
        return page

    async def listed_reel(self, url: str) -> ListedInstagramReel | None:
        """The reel behind this link, if a lookup listed it in the last day."""
        code = _reel_code(url)
        cached = await self._read(f"videolens:igreel:{code}", self._reel_memory) if code else None
        return ListedInstagramReel.model_validate_json(cached) if cached is not None else None

    def _client(self) -> Redis:
        if self._redis is None:
            self._redis = Redis.from_url(self._settings.redis_url, decode_responses=True)
        return self._redis

    async def _read(self, key: str, memory: dict[str, tuple[float, str]]) -> str | None:
        if self._settings.queue_enabled:
            try:
                return await self._client().get(key)
            except RedisError as exc:
                logger.warning("Instagram lookup cache unreadable (%s)", type(exc).__name__)
                return None
        expires_at, value = memory.get(key, (0.0, ""))
        return value if expires_at > time.monotonic() else None

    async def _write(
        self, entries: dict[str, str], ttl: int, memory: dict[str, tuple[float, str]], limit: int
    ) -> bool:
        if self._settings.queue_enabled:
            try:
                async with self._client().pipeline(transaction=False) as pipe:
                    for key, value in entries.items():
                        pipe.set(key, value, ex=ttl)
                    await pipe.execute()
            except RedisError as exc:
                logger.warning("Instagram lookup cache unwritable (%s)", type(exc).__name__)
                return False
            return True
        for key, value in entries.items():
            memory.pop(key, None)
            if len(memory) >= limit:
                memory.pop(next(iter(memory)))  # the oldest
            memory[key] = (time.monotonic() + ttl, value)
        return True

    async def close(self) -> None:
        if self._redis is not None:
            await self._redis.aclose()
            self._redis = None
