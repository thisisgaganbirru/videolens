import asyncio
import hashlib
import json
import time

from redis.asyncio import Redis

from ...domain.entities import RunStart
from ..config import Settings

# How long an intake may hold a key before its run is queued. Only matters
# when the API process dies mid-intake: every other failure releases the key.
_PENDING_SECONDS = 300

# The value already there, or false when the key was free and is now ours.
_CLAIM = """
local held = redis.call('GET', KEYS[1])
if held then return held end
redis.call('SET', KEYS[1], ARGV[1], 'EX', ARGV[2])
return false
"""
# These act only on the exact value this start wrote, so an intake that
# outlived its hold cannot touch the start that replaced it.
_REPLACE = """
if redis.call('GET', KEYS[1]) ~= ARGV[1] then return 0 end
redis.call('SET', KEYS[1], ARGV[2], 'EX', ARGV[3])
return 1
"""
_RELEASE = """
if redis.call('GET', KEYS[1]) == ARGV[1] then return redis.call('DEL', KEYS[1]) end
return 0
"""


class RunStartStore:
    """RunStarts adapter: Redis-backed in distributed mode (shared across
    replicas), an in-process dict otherwise.

    A queued start is remembered for `RUN_TTL_SECONDS`, the least time its
    run is kept. Key names are hashed (the key is caller-supplied text), and
    the stored value is only a run id and a hash of the request."""

    def __init__(self, settings: Settings) -> None:
        self._settings = settings
        self._redis: Redis | None = None
        self._memory: dict[str, tuple[str, float]] = {}
        self._lock = asyncio.Lock()

    def _client(self) -> Redis:
        if self._redis is None:
            self._redis = Redis.from_url(self._settings.redis_url, decode_responses=True)
        return self._redis

    @staticmethod
    def _key(owner_id: str, key: str) -> str:
        digest = hashlib.sha256(json.dumps([owner_id, key]).encode()).hexdigest()
        return f"videolens:run-start:{digest}"

    @staticmethod
    def _value(start: RunStart) -> str:
        return json.dumps([start.run_id, start.fingerprint, start.queued])

    @staticmethod
    def _read(value: str) -> RunStart:
        run_id, fingerprint, queued = json.loads(value)
        return RunStart(run_id=run_id, fingerprint=fingerprint, queued=queued)

    def _prune_memory(self) -> None:
        now = time.monotonic()
        self._memory = {name: held for name, held in self._memory.items() if held[1] > now}

    async def claim(self, owner_id: str, key: str, start: RunStart) -> RunStart | None:
        name, value = self._key(owner_id, key), self._value(start)
        if self._settings.queue_enabled:
            held = await self._client().eval(_CLAIM, 1, name, value, _PENDING_SECONDS)
            return self._read(held) if held else None
        async with self._lock:
            self._prune_memory()
            held = self._memory.get(name)
            if held is not None:
                return self._read(held[0])
            self._memory[name] = (value, time.monotonic() + _PENDING_SECONDS)
            return None

    async def mark_queued(self, owner_id: str, key: str, start: RunStart) -> None:
        name, value = self._key(owner_id, key), self._value(start)
        queued = json.dumps([start.run_id, start.fingerprint, True])
        ttl = self._settings.run_ttl_seconds
        if self._settings.queue_enabled:
            await self._client().eval(_REPLACE, 1, name, value, queued, ttl)
            return
        async with self._lock:
            held = self._memory.get(name)
            if held is not None and held[0] == value:
                self._memory[name] = (queued, time.monotonic() + ttl)

    async def release(self, owner_id: str, key: str, start: RunStart) -> None:
        name, value = self._key(owner_id, key), self._value(start)
        if self._settings.queue_enabled:
            await self._client().eval(_RELEASE, 1, name, value)
            return
        async with self._lock:
            held = self._memory.get(name)
            if held is not None and held[0] == value:
                del self._memory[name]

    async def close(self) -> None:
        if self._redis is not None:
            await self._redis.aclose()
            self._redis = None
