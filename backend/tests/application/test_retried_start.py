"""A start sent again with the same idempotency key (docs/backend/run-intake.md,
"Retried starts"), over the real in-process RunStartStore."""

import asyncio
import unittest

from app.application.create_run import CreateRunUseCase
from app.domain.entities import Principal, RunStatus
from app.domain.errors import (
    FreeRunsExhaustedError,
    IdempotencyKeyReusedError,
    MediaValidationError,
    RunSchedulingError,
    RunStartInProgressError,
)
from app.infrastructure.config import Settings
from app.infrastructure.persistence.run_starts import RunStartStore

from .fakes import (
    FakeDeviceTokens,
    FakeFreeRunAllowance,
    FakeJobQueue,
    FakeMediaProcessor,
    FakeObjectStore,
    FakeRunRepository,
    FakeSpendCap,
    FakeUploadedFile,
)

ANA = Principal(subject="client:ana", authenticated=False)
BEN = Principal(subject="client:ben", authenticated=False)
URL = "https://x.test/v.mp4"


class RetriedStartTests(unittest.IsolatedAsyncioTestCase):
    def setUp(self) -> None:
        self.free_runs = FakeFreeRunAllowance(per_device=100)
        self.runs = FakeRunRepository()
        self.media = FakeMediaProcessor()
        self.queue = FakeJobQueue()
        self.spend_cap = FakeSpendCap()
        self.starts = RunStartStore(Settings(_env_file=None, redis_url=""))
        self.use_case = CreateRunUseCase(
            runs=self.runs,
            media=self.media,
            storage=FakeObjectStore(),
            queue=self.queue,
            spend_cap=self.spend_cap,
            free_runs=self.free_runs,
            device_tokens=FakeDeviceTokens(),
            distributed=False,
            starts=self.starts,
        )

    async def start(self, key: str | None = "k1", *, principal=ANA, url=URL, file=None, **options):
        return await self.use_case.execute(
            principal=principal,
            accept_terms=True,
            file=file,
            url=None if file else url,
            gemini_api_key=None,
            device_token=f"good:{principal.subject}",
            idempotency_key=key,
            **options,
        )

    def assertStarted(self, count: int) -> None:
        self.assertEqual(len(self.queue.enqueued), count)
        self.assertEqual(self.spend_cap.consume_calls, count)
        self.assertEqual(len(self.runs.created_ids), count)

    async def test_a_retry_returns_the_first_run_and_counts_once(self) -> None:
        first = await self.start()
        self.assertEqual((await self.start()).run_id, first.run_id)
        self.assertStarted(1)

    async def test_a_retry_reports_where_the_run_is_now(self) -> None:
        first = await self.start()
        self.runs.runs[first.run_id].status = RunStatus.COMPLETE
        self.assertEqual((await self.start()).status, RunStatus.COMPLETE)

    async def test_a_new_key_or_none_is_a_new_run_of_the_same_link(self) -> None:
        ids = {(await self.start(key)).run_id for key in ("k1", "k2", None, None, " ", " ")}
        self.assertEqual(len(ids), 6)
        self.assertStarted(6)

    async def test_a_retry_finds_its_run_even_with_no_runs_left(self) -> None:
        first = await self.start()

        async def none_left(*args, **kwargs):
            return None

        self.free_runs.try_consume = none_left
        self.assertEqual((await self.start()).run_id, first.run_id)
        with self.assertRaises(FreeRunsExhaustedError):
            await self.start("k2")

    async def test_the_same_key_from_someone_else_is_their_own_run(self) -> None:
        first = await self.start()
        self.assertNotEqual((await self.start(principal=BEN)).run_id, first.run_id)
        self.assertStarted(2)

    async def test_a_key_cannot_be_reused_for_something_else(self) -> None:
        await self.start()
        for change in ({"url": "https://x.test/other"}, {"include_media": True}, {"file": FakeUploadedFile()}):
            with self.assertRaises(IdempotencyKeyReusedError):
                await self.start(**change)
        self.assertStarted(1)

    async def test_an_upload_is_matched_by_name_and_size(self) -> None:
        first = await self.start(file=FakeUploadedFile("a.mp4"))
        again = FakeUploadedFile("a.mp4")
        self.assertEqual((await self.start(file=again)).run_id, first.run_id)
        self.assertTrue(again.closed)
        with self.assertRaises(IdempotencyKeyReusedError):
            await self.start(file=FakeUploadedFile("b.mp4"))
        self.assertStarted(1)

    async def test_a_refused_start_frees_its_key(self) -> None:
        self.media.enforce_duration_error = MediaValidationError("too long")
        with self.assertRaises(MediaValidationError):
            await self.start(file=FakeUploadedFile())
        self.media.enforce_duration_error = None
        await self.start(file=FakeUploadedFile())
        self.assertEqual(len(self.queue.enqueued), 1)

    async def test_a_start_that_could_not_be_queued_frees_its_key(self) -> None:
        self.queue.enqueue_error = ConnectionError("redis down")
        with self.assertRaises(RunSchedulingError):
            await self.start()
        self.queue.enqueue_error = None
        await self.start()
        self.assertEqual(len(self.queue.enqueued), 1)

    async def test_a_retry_while_the_first_is_still_being_accepted(self) -> None:
        entered, proceed = asyncio.Event(), asyncio.Event()
        enqueue = self.queue.enqueue

        async def slow(*args, **kwargs):
            entered.set()
            await proceed.wait()
            await enqueue(*args, **kwargs)

        self.queue.enqueue = slow
        first = asyncio.create_task(self.start())
        await entered.wait()
        with self.assertRaises(RunStartInProgressError):
            await self.start()
        proceed.set()
        started = await first
        self.assertEqual((await self.start()).run_id, started.run_id)
        self.assertStarted(1)

    async def test_a_cancelled_start_frees_its_key(self) -> None:
        entered = asyncio.Event()
        enqueue = self.queue.enqueue

        async def stuck(*args, **kwargs):
            entered.set()
            await asyncio.Event().wait()

        self.queue.enqueue = stuck
        first = asyncio.create_task(self.start())
        await entered.wait()
        first.cancel()
        with self.assertRaises(asyncio.CancelledError):
            await first
        self.queue.enqueue = enqueue
        await self.start()
        self.assertEqual(len(self.queue.enqueued), 1)

    async def test_a_forgotten_run_is_started_again(self) -> None:
        first = await self.start()
        del self.runs.runs[first.run_id]
        second = await self.start()
        self.assertNotEqual(second.run_id, first.run_id)
        self.assertEqual((await self.start()).run_id, second.run_id)

    async def test_failing_to_remember_the_start_does_not_fail_the_run(self) -> None:
        async def broken(*args):
            raise ConnectionError("redis down")

        self.starts.mark_queued = broken
        self.assertEqual((await self.start()).status, RunStatus.QUEUED)


if __name__ == "__main__":
    unittest.main()
