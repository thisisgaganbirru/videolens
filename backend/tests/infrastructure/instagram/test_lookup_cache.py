import unittest
from unittest.mock import AsyncMock, MagicMock, patch

from redis.exceptions import ConnectionError as RedisConnectionError

from app.domain.entities import InstagramReel, InstagramReelPage
from app.domain.errors import InstagramBusyError
from app.infrastructure.config import Settings
from app.infrastructure.instagram import lookup_cache
from app.infrastructure.instagram.lookup_cache import REEL_TTL_SECONDS, TTL_SECONDS, CachedInstagramAccounts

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
        client, pipe = AsyncMock(), MagicMock(execute=AsyncMock())
        client.pipeline = MagicMock()
        client.pipeline.return_value.__aenter__ = AsyncMock(return_value=pipe)
        client.pipeline.return_value.__aexit__ = AsyncMock(return_value=False)
        client.get.side_effect = [None, PAGE.model_dump_json(), RedisConnectionError()]
        with patch.object(cache, "_client", return_value=client):
            for _ in range(2):
                self.assertEqual(await cache.recent_reels("acme", posts=25, cursor=None), PAGE)
            self.assertEqual(self.source.recent_reels.await_count, 1)
            # The reels first, for a day; then the page, for an hour.
            self.assertEqual([call.kwargs["ex"] for call in pipe.set.call_args_list], [REEL_TTL_SECONDS, TTL_SECONDS])
            pipe.set.reset_mock()
            pipe.execute.side_effect = RedisConnectionError()
            self.assertEqual(await cache.recent_reels("acme", posts=25, cursor=None), PAGE)
            # Its reels could not be kept, so the page is not kept either.
            self.assertEqual(pipe.set.call_count, 1)

    async def test_a_listed_reel_is_found_by_any_form_of_its_link(self) -> None:
        cache = self._cache()
        await cache.recent_reels("acme", posts=25, cursor=None)
        for url in (
            "https://www.instagram.com/reel/A/",
            "https://instagram.com/reels/A?igsh=x",
            "https://www.instagram.com/p/A/",
            "https://www.instagram.com/acme/reel/A/",
        ):
            listed = await cache.listed_reel(url)
            self.assertEqual((listed.username, listed.reel), ("acme", PAGE.items[0]), url)

    async def test_other_links_are_not_a_listed_reel(self) -> None:
        cache = self._cache()
        await cache.recent_reels("acme", posts=25, cursor=None)
        for url in (
            "https://www.instagram.com/reel/B/",
            "https://www.instagram.com/reel/a/",
            "https://www.instagram.com/acme/",
            "https://instagram.com.evil.test/reel/A/",
            "https://www.instagram.com/reel/A/extra",
            "https://youtube.com/watch?v=A",
            "https://[bad/reel/A/",
        ):
            self.assertIsNone(await cache.listed_reel(url), url)

    async def test_a_listed_reel_outlives_the_page_but_not_metas_link(self) -> None:
        cache, clock = self._cache(), [1000.0]
        with patch.object(lookup_cache.time, "monotonic", lambda: clock[0]):
            await cache.recent_reels("acme", posts=25, cursor=None)
            clock[0] += TTL_SECONDS + 1
            self.assertIsNotNone(await cache.listed_reel(PAGE.items[0].url))
            clock[0] += REEL_TTL_SECONDS
            self.assertIsNone(await cache.listed_reel(PAGE.items[0].url))


if __name__ == "__main__":
    unittest.main()
