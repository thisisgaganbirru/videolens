"""Shares one Meta lookup between everyone who asks about the same account.

Business Discovery is limited per app, not per caller (Meta: 200 calls an
hour times the app's own daily users, which for our single server-side token
is about 200). Without this, that quota would run out by number of users;
with it, by number of different accounts looked up in an hour.
"""

import logging
import time

from redis.asyncio import Redis
from redis.exceptions import RedisError

from ...domain.entities import InstagramReelPage
from ...domain.ports import InstagramAccounts
from ..config import Settings

logger = logging.getLogger("videolens")

TTL_SECONDS = 3600
_MAX_LOCAL_ENTRIES = 256


class CachedInstagramAccounts:
    """InstagramAccounts adapter in front of another one. Public post data
    only, for an hour: Redis in distributed mode, an in-process dict
    otherwise. Failures are not cached. A Redis fault is a cache miss."""

    def __init__(self, settings: Settings, source: InstagramAccounts) -> None:
        self._settings = settings
        self._source = source
        self._redis: Redis | None = None
        self._memory: dict[str, tuple[float, str]] = {}

    @property
    def enabled(self) -> bool:
        return self._source.enabled

    async def recent_reels(self, username: str, *, posts: int, cursor: str | None) -> InstagramReelPage:
        # v2: entries written before `video_url` existed would read as "no link".
        key = f"videolens:igreels:v2:{username}:{posts}:{cursor or ''}"
        cached = await self._read(key)
        if cached is not None:
            return InstagramReelPage.model_validate_json(cached)
        page = await self._source.recent_reels(username, posts=posts, cursor=cursor)
        await self._write(key, page.model_dump_json())
        return page

    def _client(self) -> Redis:
        if self._redis is None:
            self._redis = Redis.from_url(self._settings.redis_url, decode_responses=True)
        return self._redis

    async def _read(self, key: str) -> str | None:
        if self._settings.queue_enabled:
            try:
                return await self._client().get(key)
            except RedisError as exc:
                logger.warning("Instagram lookup cache unreadable (%s)", type(exc).__name__)
                return None
        expires_at, value = self._memory.get(key, (0.0, ""))
        return value if expires_at > time.monotonic() else None

    async def _write(self, key: str, value: str) -> None:
        if self._settings.queue_enabled:
            try:
                await self._client().set(key, value, ex=TTL_SECONDS)
            except RedisError as exc:
                logger.warning("Instagram lookup cache unwritable (%s)", type(exc).__name__)
            return
        self._memory.pop(key, None)
        if len(self._memory) >= _MAX_LOCAL_ENTRIES:
            self._memory.pop(next(iter(self._memory)))  # the oldest
        self._memory[key] = (time.monotonic() + TTL_SECONDS, value)

    async def close(self) -> None:
        if self._redis is not None:
            await self._redis.aclose()
            self._redis = None
