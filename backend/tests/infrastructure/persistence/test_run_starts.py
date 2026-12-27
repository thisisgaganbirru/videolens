import unittest
from unittest.mock import patch

from app.domain.entities import RunStart
from app.infrastructure.config import Settings
from app.infrastructure.persistence import run_starts
from app.infrastructure.persistence.run_starts import RunStartStore

FIRST = RunStart(run_id="r1", fingerprint="f")
SECOND = RunStart(run_id="r2", fingerprint="f")
QUEUED = RunStart(run_id="r1", fingerprint="f", queued=True)


class _FakeRedis:
    """Runs what the three scripts do, and records the expiries they set."""

    def __init__(self) -> None:
        self.data: dict[str, str] = {}
        self.expiries: list[int] = []

    async def eval(self, script: str, _keys: int, name: str, value: str, *args):
        held = self.data.get(name)
        if script == run_starts._CLAIM:
            if held is None:
                self.data[name] = value
                self.expiries.append(args[0])
            return held
        if held != value:
            return 0
        if script == run_starts._REPLACE:
            self.data[name] = args[0]
            self.expiries.append(args[1])
        else:
            del self.data[name]
        return 1


class RunStartStoreTests(unittest.IsolatedAsyncioTestCase):
    def stores(self):
        yield RunStartStore(Settings(_env_file=None, redis_url="")), None
        shared = RunStartStore(
            Settings(
                _env_file=None,
                redis_url="redis://unused",
                s3_bucket="b",
                s3_access_key_id="a",
                s3_secret_access_key="s",
            )
        )
        shared._redis = _FakeRedis()
        yield shared, shared._redis

    async def test_only_the_first_claim_gets_the_key(self) -> None:
        for store, _ in self.stores():
            self.assertIsNone(await store.claim("ana", "k", FIRST))
            self.assertEqual(await store.claim("ana", "k", SECOND), FIRST)
            await store.mark_queued("ana", "k", FIRST)
            self.assertEqual(await store.claim("ana", "k", SECOND), QUEUED)

    async def test_owner_and_key_are_both_part_of_the_name(self) -> None:
        for store, redis in self.stores():
            for owner, key in (("ana", "k"), ("ben", "k"), ("ana", "k2"), ("an", "ak")):
                self.assertIsNone(await store.claim(owner, key, FIRST))
            if redis is not None:
                self.assertFalse(any("ana" in name for name in redis.data))

    async def test_only_the_holder_can_release_or_queue(self) -> None:
        for store, _ in self.stores():
            await store.claim("ana", "k", FIRST)
            await store.release("ana", "k", SECOND)
            await store.mark_queued("ana", "k", SECOND)
            self.assertEqual(await store.claim("ana", "k", SECOND), FIRST)
            await store.release("ana", "k", FIRST)
            self.assertIsNone(await store.claim("ana", "k", SECOND))

    async def test_expiry_in_memory(self) -> None:
        store = RunStartStore(Settings(_env_file=None, redis_url="", run_ttl_seconds=3600))
        clock = [1000.0]
        with patch.object(run_starts.time, "monotonic", lambda: clock[0]):
            await store.claim("ana", "k", FIRST)
            clock[0] += 301
            # The process that held it died before queueing anything.
            self.assertIsNone(await store.claim("ana", "k", FIRST))
            await store.mark_queued("ana", "k", FIRST)
            clock[0] += 3599
            self.assertEqual(await store.claim("ana", "k", SECOND), QUEUED)
            clock[0] += 2
            self.assertIsNone(await store.claim("ana", "k", SECOND))

    async def test_expiry_in_redis(self) -> None:
        store, redis = list(self.stores())[1]
        await store.claim("ana", "k", FIRST)
        await store.mark_queued("ana", "k", FIRST)
        self.assertEqual(redis.expiries, [300, 3600])


if __name__ == "__main__":
    unittest.main()
