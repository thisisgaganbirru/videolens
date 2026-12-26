import unittest
from unittest.mock import AsyncMock, patch

from redis.exceptions import ConnectionError as RedisConnectionError

from app.domain.entities import InstagramReel, InstagramReelPage
from app.domain.errors import InstagramBusyError
from app.infrastructure.config import Settings
from app.infrastructure.instagram import lookup_cache
from app.infrastructure.instagram.lookup_cache import TTL_SECONDS, CachedInstagramAccounts

PAGE = InstagramReelPage(
    username="acme", items=[InstagramReel(url="https://www.instagram.com/reel/A/", view_count=5)], next_cursor="N"
)


class CachedInstagramAccountsTests(unittest.IsolatedAsyncioTestCase):
    def _cache(self, redis_url: str = "") -> CachedInstagramAccounts:
        self.source = AsyncMock(enabled=True)
        self.source.recent_reels.return_value = PAGE
        return CachedInstagramAccounts(Settings(_env_file=None, redis_url=redis_url), self.source)

    async def test_the_same_lookup_reaches_meta_once_an_hour(self) -> None:
        cache, clock = self._cache(), [1000.0]
        with patch.object(lookup_cache.time, "monotonic", lambda: clock[0]):
            for _ in range(3):
                self.assertEqual(await cache.recent_reels("acme", posts=25, cursor=None), PAGE)
            self.assertEqual(self.source.recent_reels.await_count, 1)
            clock[0] += TTL_SECONDS + 1
            await cache.recent_reels("acme", posts=25, cursor=None)
        self.assertEqual(self.source.recent_reels.await_count, 2)

    async def test_other_accounts_and_pages_are_separate(self) -> None:
        cache = self._cache()
        for name, posts, cursor in (("acme", 25, None), ("other", 25, None), ("acme", 25, "N"), ("acme", 50, None)):
            await cache.recent_reels(name, posts=posts, cursor=cursor)
        self.assertEqual(self.source.recent_reels.await_count, 4)

    async def test_failures_are_not_cached(self) -> None:
        cache = self._cache()
        self.source.recent_reels.side_effect = [InstagramBusyError(), PAGE]
        with self.assertRaises(InstagramBusyError):
            await cache.recent_reels("acme", posts=25, cursor=None)
        self.assertEqual(await cache.recent_reels("acme", posts=25, cursor=None), PAGE)

    async def test_the_local_cache_is_bounded(self) -> None:
        cache = self._cache()
        for index in range(lookup_cache._MAX_LOCAL_ENTRIES + 5):
            await cache.recent_reels(f"a{index}", posts=25, cursor=None)
        self.assertEqual(len(cache._memory), lookup_cache._MAX_LOCAL_ENTRIES)

    async def test_redis_holds_it_with_an_expiry_and_a_fault_is_a_miss(self) -> None:
        cache = self._cache("redis://unused")
        client = AsyncMock()
        client.get.side_effect = [None, PAGE.model_dump_json(), RedisConnectionError()]
        with patch.object(cache, "_client", return_value=client):
            for _ in range(2):
                self.assertEqual(await cache.recent_reels("acme", posts=25, cursor=None), PAGE)
            self.assertEqual(self.source.recent_reels.await_count, 1)
            self.assertEqual(client.set.await_args.kwargs, {"ex": TTL_SECONDS})
            client.set.side_effect = RedisConnectionError()
            self.assertEqual(await cache.recent_reels("acme", posts=25, cursor=None), PAGE)


if __name__ == "__main__":
    unittest.main()
