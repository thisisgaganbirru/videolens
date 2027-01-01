"""Saved history (docs/backend/saved-history.md): a paid account's results
saved once on success, a free account's newest few (`FreeLimitTests`; every
other test runs with the limit at 0, free saving off), never an anonymous
caller's; the API side
scoped to the caller's own account; the post-cancel window, its expiry and
a resubscribe; the deletion hold, restore and the cleanup job.

Billing is the real `BillingPlans` over the in-memory stores and the fake
Stripe gateway (as in test_billing); saved runs are the in-memory adapter,
which shares its behaviour suite with the SQL one."""

import json
import unittest
from datetime import datetime, timedelta, timezone

from app.application.cleanup import AccountCleanupUseCase
from app.application.handle_billing_webhook import HandleBillingWebhookUseCase
from app.application.process_run import ProcessRunUseCase
from app.application.restore_account import RestoreAccountUseCase
from app.application.saved_history import MAX_SEARCH_TERMS, SavedHistory, SavedHistoryQueries, encode_cursor, search_terms
from app.domain.entities import (
    ScreenTextSegment,
    AnalysisCompleteness,
    AuthMethod,
    BillingWebhookEvent,
    MediaVisuals,
    Principal,
    RunStatus,
    SavedRun,
    SavedRunCursor,
    SlideKind,
    SlideVisual,
    TokenUsage,
    VideoAnalysis,
)
from app.infrastructure.persistence.schema import saved_runs
from app.domain.errors import InvalidCursorError, SavedRunNotFoundError
from app.infrastructure.persistence.account_deleter import InMemoryAccountDeleter
from app.infrastructure.persistence.account_directory import InMemoryAccountDirectory
from app.infrastructure.persistence.api_key_repository import InMemoryApiKeyRepository
from app.infrastructure.persistence.saved_run_repository import InMemorySavedRuns

from .fakes import FakeRunRepository
from .test_billing import ACCOUNT, ANALYSIS, CUSTOMER, SETTINGS, URL, _Billing, _Pipeline, _snapshot

OTHER = "acct-2"
POSTER = "data:image/jpeg;base64," + "A" * 4000


class _Clock:
    def __init__(self) -> None:
        self.now = datetime.now(timezone.utc)

    def __call__(self) -> datetime:
        return self.now


def _person(account_id: str | None = ACCOUNT) -> Principal:
    return Principal(subject="user:sub-1", authenticated=True, method=AuthMethod.TOKEN, account_id=account_id)


class _History:
    """Billing, a run store and saved history over one clock."""

    def __init__(self, *, enabled: bool = True, max_bytes: int = 2 * 1024 * 1024, free_limit: int = 0) -> None:
        self.clock = _Clock()
        self.billing = _Billing(enabled=enabled, clock=self.clock)
        self.runs = FakeRunRepository()
        self.saved = InMemorySavedRuns(SETTINGS)
        self.history = SavedHistory(
            runs=self.runs,
            saved_runs=self.saved,
            plans=self.billing.plans,
            grace_days=30,
            free_limit=free_limit,
            max_bytes=max_bytes,
            clock=self.clock,
        )
        self.queries = SavedHistoryQueries(history=self.history)

    async def subscribe(self, status: str = "active", account_id: str = ACCOUNT, **kwargs) -> None:
        await self.billing.accounts.link_customer(account_id, f"cus_{account_id}")
        snapshot = _snapshot(status, customer=f"cus_{account_id}", **kwargs)
        await self.billing.accounts.apply_subscription(account_id, snapshot)

    async def finished_run(
        self,
        run_id: str,
        account_id: str | None = ACCOUNT,
        result: VideoAnalysis = ANALYSIS,
        thumbnail: str | None = None,
    ) -> str:
        await self.runs.create(run_id, "user:sub-1", source_kind="link", platform="direct", account_id=account_id)
        if thumbnail is not None:
            await self.runs.set_visuals(run_id, MediaVisuals(thumbnail=thumbnail, width=1280, height=720))
        await self.runs.set_result(run_id, result, AnalysisCompleteness.FULL)
        return run_id


class SavingTests(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self) -> None:
        self.h = _History()

    async def test_a_paid_success_is_saved_once(self) -> None:
        await self.h.subscribe()
        run_id = await self.h.finished_run("run-1")

        self.assertTrue(await self.h.history.save_completed(run_id, source_url=URL))
        self.assertFalse(await self.h.history.save_completed(run_id, source_url=URL))  # idempotent

        self.assertEqual(await self.h.saved.count(ACCOUNT), 1)
        saved = await self.h.queries.get(_person(), run_id)
        self.assertEqual((saved.title, saved.completeness), ("T", "full"))
        self.assertEqual(saved.result["transcript"], "Tx")
        self.assertEqual(saved.result["markdown"], "# T")
        self.assertEqual(saved.source.source_kind, "link")
        self.assertEqual(saved.source.source_url, URL)

    async def test_a_carousel_keeps_its_slide_count_and_slide_labels(self) -> None:
        await self.h.subscribe()
        result = ANALYSIS.model_copy(
            update={"screen_text_segments": [ScreenTextSegment(start_seconds=0, end_seconds=0, text="x", slide=2)]}
        )
        # Recorded while the run is live, as the pipeline does; a finished run
        # takes no more writes.
        run_id = "run-c"
        await self.h.runs.create(run_id, "user:sub-1", source_kind="link", platform="instagram", account_id=ACCOUNT)
        await self.h.runs.set_slide_count(run_id, 4)
        await self.h.runs.set_result(run_id, result, AnalysisCompleteness.FULL)

        self.assertTrue(await self.h.history.save_completed(run_id, source_url=URL))

        saved = await self.h.queries.get(_person(), run_id)
        self.assertEqual(saved.source.slide_count, 4)
        self.assertEqual(saved.result["screen_text_segments"][0]["slide"], 2)

    async def test_a_carousel_saves_its_poster_but_never_its_slide_pictures(self) -> None:
        # Owner decision 2026-11-27: slide pictures stay in the live run and
        # the browser's History; saved_runs keeps the small poster only.
        await self.h.subscribe()
        run_id = "run-pics"
        slide_picture = "data:image/jpeg;base64," + "S" * 3000
        await self.h.runs.create(run_id, "user:sub-1", source_kind="link", platform="instagram", account_id=ACCOUNT)
        await self.h.runs.set_slide_count(run_id, 2)
        await self.h.runs.set_visuals(
            run_id,
            MediaVisuals(
                thumbnail=POSTER,
                width=1080,
                height=1350,
                slides=(
                    SlideVisual(slide=1, kind=SlideKind.IMAGE, thumbnail=slide_picture),
                    SlideVisual(slide=2, kind=SlideKind.VIDEO, thumbnail=slide_picture),
                ),
            ),
        )
        await self.h.runs.set_result(run_id, ANALYSIS, AnalysisCompleteness.FULL)
        self.assertIsNotNone(self.h.runs.runs[run_id].slides)  # the live run has them

        self.assertTrue(await self.h.history.save_completed(run_id, source_url=URL))

        saved = await self.h.saved.get(ACCOUNT, run_id)
        self.assertEqual(saved.thumbnail, POSTER)
        self.assertEqual(saved.source.slide_count, 2)
        self.assertNotIn("slides", saved.result)
        self.assertNotIn("slides", saved.source.to_dict())
        self.assertNotIn("slides", SavedRun.__dataclass_fields__)
        self.assertNotIn("slides", saved_runs.c)
        # Not a single byte of any slide picture, anywhere in what was saved.
        stored = json.dumps(
            {"result": saved.result, "source": saved.source.to_dict(), "thumbnail": saved.thumbnail}
        )
        self.assertNotIn("S" * 100, stored)

    async def test_free_anonymous_and_billing_off_are_never_saved(self) -> None:
        free = await self.h.finished_run("free-run")
        anonymous = await self.h.finished_run("anon-run", account_id=None)
        self.assertFalse(await self.h.history.save_completed(free))
        self.assertFalse(await self.h.history.save_completed(anonymous))
        for status in ("canceled", "past_due", "unpaid", "incomplete"):
            with self.subTest(status=status):
                h = _History()
                await h.subscribe(status)
                self.assertFalse(await h.history.save_completed(await h.finished_run("r")))
        off = _History(enabled=False)
        await off.subscribe()
        self.assertFalse(await off.history.save_completed(await off.finished_run("r")))
        self.assertEqual(await self.h.saved.count(ACCOUNT), 0)

    async def test_only_a_complete_run_is_saved(self) -> None:
        await self.h.subscribe()
        await self.h.runs.create("queued", "user:sub-1", account_id=ACCOUNT)
        self.assertFalse(await self.h.history.save_completed("queued"))
        self.assertFalse(await self.h.history.save_completed("missing"))

    async def test_a_file_run_keeps_no_link(self) -> None:
        await self.h.subscribe()
        await self.h.runs.create("file-run", "user:sub-1", source_kind="file", account_id=ACCOUNT)
        await self.h.runs.set_result("file-run", ANALYSIS)
        await self.h.history.save_completed("file-run", source_url=URL)
        saved = await self.h.queries.get(_person(), "file-run")
        self.assertIsNone(saved.source.source_url)

    async def test_a_save_failure_is_logged_and_swallowed(self) -> None:
        await self.h.subscribe()

        async def broken(run) -> bool:
            raise RuntimeError("db down")

        self.h.saved.save = broken  # type: ignore[method-assign]
        with self.assertLogs("videolens", "ERROR"):
            self.assertFalse(await self.h.history.save_completed(await self.h.finished_run("run-1")))

    async def test_an_oversized_result_drops_its_segments_then_is_skipped(self) -> None:
        big = VideoAnalysis.model_validate(
            {
                **ANALYSIS.model_dump(),
                "transcript_segments": [
                    {"start_seconds": i, "end_seconds": i + 1, "text": "x" * 200} for i in range(50)
                ],
            }
        )
        with_segments = len(big.model_dump_json())
        trimmed = _History(max_bytes=with_segments - 100)
        await trimmed.subscribe()
        with self.assertLogs("videolens", "WARNING"):
            self.assertTrue(await trimmed.history.save_completed(await trimmed.finished_run("r", result=big)))
        self.assertNotIn("transcript_segments", (await trimmed.queries.get(_person(), "r")).result)

        tiny = _History(max_bytes=10)
        await tiny.subscribe()
        with self.assertLogs("videolens", "ERROR"):
            self.assertFalse(await tiny.history.save_completed(await tiny.finished_run("r", result=big)))
        self.assertEqual(await tiny.saved.count(ACCOUNT), 0)


    async def test_the_poster_is_saved_as_the_live_run_exposes_it(self) -> None:
        await self.h.subscribe()
        await self.h.history.save_completed(await self.h.finished_run("with", thumbnail=POSTER))
        await self.h.history.save_completed(await self.h.finished_run("without"))

        self.assertEqual((await self.h.queries.get(_person(), "with")).thumbnail, POSTER)
        self.assertIsNone((await self.h.queries.get(_person(), "without")).thumbnail)
        listed = {item.run_id: item.thumbnail for item in (await self.h.queries.list(_person())).items}
        self.assertEqual(listed, {"with": POSTER, "without": None})

    async def test_the_size_guard_drops_segments_before_the_poster(self) -> None:
        big = VideoAnalysis.model_validate(
            {
                **ANALYSIS.model_dump(),
                "transcript_segments": [
                    {"start_seconds": i, "end_seconds": i + 1, "text": "x" * 200} for i in range(50)
                ],
            }
        )
        full = len(big.model_dump_json()) + len(POSTER)
        no_segments = len(ANALYSIS.model_dump_json()) + len(POSTER)

        # Room for the poster once the segments are gone: poster kept.
        keeps = _History(max_bytes=no_segments + 50)
        self.assertLess(keeps.history.max_bytes, full)
        await keeps.subscribe()
        with self.assertLogs("videolens", "WARNING") as logs:
            self.assertTrue(await keeps.history.save_completed(await keeps.finished_run("r", result=big, thumbnail=POSTER)))
        saved = await keeps.queries.get(_person(), "r")
        self.assertNotIn("transcript_segments", saved.result)
        self.assertEqual(saved.thumbnail, POSTER)
        self.assertIn("segment lists", logs.output[0])
        self.assertNotIn("poster", logs.output[0])

        # Still over without segments: the poster goes next, the text stays.
        drops = _History(max_bytes=no_segments - 100)
        await drops.subscribe()
        with self.assertLogs("videolens", "WARNING") as logs:
            self.assertTrue(await drops.history.save_completed(await drops.finished_run("r", result=big, thumbnail=POSTER)))
        saved = await drops.queries.get(_person(), "r")
        self.assertNotIn("transcript_segments", saved.result)
        self.assertIsNone(saved.thumbnail)
        self.assertEqual(saved.result["transcript"], "Tx")
        self.assertIn("segment lists and poster", logs.output[0])

        # Still over without both: not saved.
        tiny = _History(max_bytes=10)
        await tiny.subscribe()
        with self.assertLogs("videolens", "ERROR"):
            self.assertFalse(await tiny.history.save_completed(await tiny.finished_run("r", result=big, thumbnail=POSTER)))
        self.assertEqual(await tiny.saved.count(ACCOUNT), 0)


class PipelineSavingTests(unittest.IsolatedAsyncioTestCase):
    """The seam: the worker saves right after the result is stored and the
    extra run billed; a save failure never fails or un-bills the run."""

    async def asyncSetUp(self) -> None:
        self.billing = _Billing()
        await self.billing.subscribe()
        self.pipeline = _Pipeline(self.billing)
        self.saved = InMemorySavedRuns(SETTINGS)
        history = SavedHistory(runs=self.pipeline.runs, saved_runs=self.saved, plans=self.billing.plans)
        p = self.pipeline
        p.process = ProcessRunUseCase(
            runs=p.runs,
            media=p.media,
            storage=p.process._storage,
            analysis=p.analysis,
            free_runs=p.free_runs,
            account_free_runs=p.account_runs,
            entitlements=p.entitlements,
            extra_runs=self.billing.extra_runs,
            history=history,
        )

    async def test_a_paid_run_is_saved_by_the_worker(self) -> None:
        run_id = await self.pipeline.run()
        self.assertEqual((await self.pipeline.runs.get(run_id)).status, RunStatus.COMPLETE)
        page = await self.saved.list_page(ACCOUNT, limit=10)
        self.assertEqual([item.run_id for item in page.items], [run_id])

    async def test_a_save_failure_leaves_the_run_complete(self) -> None:
        async def broken(run) -> bool:
            raise RuntimeError("db down")

        self.saved.save = broken  # type: ignore[method-assign]
        with self.assertLogs("videolens", "ERROR"):
            run_id = await self.pipeline.run()
        self.assertEqual((await self.pipeline.runs.get(run_id)).status, RunStatus.COMPLETE)


class QueryTests(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self) -> None:
        self.h = _History()
        await self.h.subscribe()
        await self.h.subscribe(account_id=OTHER)
        for index in range(5):
            run_id = await self.h.finished_run(f"mine-{index}")
            self.h.runs.runs[run_id].created_at = self.h.clock.now - timedelta(minutes=index)
            await self.h.history.save_completed(run_id)
        await self.h.history.save_completed(await self.h.finished_run("theirs", account_id=OTHER))

    async def test_pages_are_newest_first_and_walk_with_the_cursor(self) -> None:
        seen: list[str] = []
        cursor = None
        while True:
            page = await self.h.queries.list(_person(), limit=2, cursor=cursor)
            seen.extend(item.run_id for item in page.items)
            cursor = encode_cursor(page.next_cursor)
            if cursor is None:
                break
        self.assertEqual(seen, [f"mine-{i}" for i in range(5)])

    async def test_a_bad_cursor_is_an_error(self) -> None:
        with self.assertRaises(InvalidCursorError):
            await self.h.queries.list(_person(), cursor="!!not-a-cursor!!")

    async def test_accounts_never_see_or_delete_each_other(self) -> None:
        theirs = _person(OTHER)
        self.assertEqual([i.run_id for i in (await self.h.queries.list(theirs)).items], ["theirs"])
        with self.assertRaises(SavedRunNotFoundError):
            await self.h.queries.get(theirs, "mine-0")
        with self.assertRaises(SavedRunNotFoundError):
            await self.h.queries.delete(theirs, "mine-0")
        self.assertEqual(await self.h.queries.delete_all(theirs), 1)
        self.assertEqual(await self.h.saved.count(ACCOUNT), 5)

    async def test_delete_one_then_all(self) -> None:
        await self.h.queries.delete(_person(), "mine-0")
        with self.assertRaises(SavedRunNotFoundError):
            await self.h.queries.get(_person(), "mine-0")
        with self.assertRaises(SavedRunNotFoundError):
            await self.h.queries.delete(_person(), "mine-0")
        self.assertEqual(await self.h.queries.delete_all(_person()), 4)
        self.assertEqual((await self.h.queries.list(_person())).items, [])

    async def test_a_free_account_gets_an_empty_list_and_saving_false(self) -> None:
        stranger = _person("acct-free")
        self.assertEqual((await self.h.queries.list(stranger)).items, [])
        status = await self.h.queries.status(stranger)
        self.assertEqual((status.saving, status.expires_at), (False, None))
        self.assertTrue((await self.h.queries.status(_person())).saving)

    async def test_no_account_reads_nothing(self) -> None:
        anonymous = _person(None)
        self.assertEqual((await self.h.queries.list(anonymous)).items, [])
        self.assertEqual(await self.h.queries.delete_all(anonymous), 0)


class WindowTests(unittest.IsolatedAsyncioTestCase):
    """The post-cancel window: armed when the plan ends, cleared by a
    resubscribe, purged once it passes."""

    async def asyncSetUp(self) -> None:
        self.h = _History()
        await self.h.subscribe()
        await self.h.history.save_completed(await self.h.finished_run("run-1"))
        self.webhook = HandleBillingWebhookUseCase(plans=self.h.billing.plans, history=self.h.history)

    async def _stripe_says(self, event_id: str, status: str) -> None:
        self.h.billing.gateway.subscriptions["sub_1"] = _snapshot(status)
        self.h.billing.gateway.events[event_id] = BillingWebhookEvent(
            event_id=event_id,
            type="customer.subscription.updated",
            customer_id=CUSTOMER,
            subscription_id="sub_1",
            account_id=ACCOUNT,
        )
        await self.webhook.execute(b"{}", event_id)

    async def test_cancel_starts_the_window_and_it_expires(self) -> None:
        await self._stripe_says("evt_1", "canceled")
        status = await self.h.history.status(ACCOUNT)
        self.assertFalse(status.saving)
        self.assertEqual(status.expires_at, self.h.clock.now + timedelta(days=30))
        # Still readable, and nothing new is saved.
        self.assertEqual(len((await self.h.queries.list(_person())).items), 1)
        self.assertFalse(await self.h.history.save_completed(await self.h.finished_run("run-2")))

        self.h.clock.now += timedelta(days=29)
        self.assertEqual(await self.h.history.purge_expired(), 0)
        self.h.clock.now += timedelta(days=2)
        self.assertEqual(await self.h.history.purge_expired(), 1)
        self.assertEqual(await self.h.saved.count(ACCOUNT), 0)
        self.assertIsNone((await self.h.history.status(ACCOUNT)).expires_at)
        self.assertEqual(await self.h.history.purge_expired(), 0)  # idempotent

    async def test_a_repeat_webhook_keeps_the_first_expiry(self) -> None:
        await self._stripe_says("evt_1", "canceled")
        first = (await self.h.history.status(ACCOUNT)).expires_at
        self.h.clock.now += timedelta(days=3)
        await self._stripe_says("evt_2", "canceled")
        self.assertEqual((await self.h.history.status(ACCOUNT)).expires_at, first)

    async def test_resubscribing_restores_everything(self) -> None:
        await self._stripe_says("evt_1", "canceled")
        self.h.clock.now += timedelta(days=10)
        await self._stripe_says("evt_2", "active")
        status = await self.h.history.status(ACCOUNT)
        self.assertEqual((status.saving, status.expires_at), (True, None))
        self.h.clock.now += timedelta(days=60)
        self.h.billing.gateway.subscriptions["sub_1"] = _snapshot(end=self.h.clock.now + timedelta(days=20))
        await self.h.billing.subscribe()
        self.assertEqual(await self.h.history.purge_expired(), 0)
        self.assertEqual(await self.h.saved.count(ACCOUNT), 1)

    async def test_purge_rechecks_the_plan(self) -> None:
        # The resubscribe's webhook has not been applied yet but the row is
        # paid again: the expiry is cleared, nothing removed.
        await self.h.saved.arm_expiry(ACCOUNT, self.h.clock.now - timedelta(seconds=1))
        self.assertEqual(await self.h.history.purge_expired(), 0)
        self.assertEqual(await self.h.saved.count(ACCOUNT), 1)
        self.assertIsNone(await self.h.saved.expiry(ACCOUNT))

    async def test_past_due_does_not_start_the_window(self) -> None:
        await self._stripe_says("evt_1", "past_due")
        self.assertIsNone((await self.h.history.status(ACCOUNT)).expires_at)
        self.assertEqual(await self.h.history.arm_lapsed(), 0)

    async def test_the_cleanup_backstop_arms_a_missed_webhook(self) -> None:
        await self.h.subscribe("canceled")  # no webhook told the history
        self.assertIsNone((await self.h.history.status(ACCOUNT)).expires_at)
        self.assertEqual(await self.h.history.arm_lapsed(), 1)
        self.assertEqual(
            (await self.h.history.status(ACCOUNT)).expires_at, self.h.clock.now + timedelta(days=30)
        )
        self.assertEqual(await self.h.history.arm_lapsed(), 0)


class HoldAndCleanupTests(unittest.IsolatedAsyncioTestCase):
    """The deletion hold over the in-memory adapters: saved runs survive it,
    restore re-arms a fresh window, the cleanup removes it all after."""

    async def asyncSetUp(self) -> None:
        self.h = _History()
        self.directory = InMemoryAccountDirectory()
        self.keys = InMemoryApiKeyRepository()
        account = await self.directory.resolve_account("sub-1")
        self.account_id = account.account_id
        self.h.saved = InMemorySavedRuns(SETTINGS, accounts=self.directory)
        self.h.history.saved_runs = self.h.saved
        self.deleter = InMemoryAccountDeleter(
            SETTINGS,
            accounts=self.directory,
            api_keys=self.keys,
            billing_accounts=self.h.billing.accounts,
            saved_runs=self.h.saved,
        )
        await self.h.subscribe(account_id=self.account_id)
        await self.h.history.save_completed(await self.h.finished_run("run-1", account_id=self.account_id))
        self.person = Principal(
            subject="user:sub-1", authenticated=True, method=AuthMethod.TOKEN, account_id=self.account_id
        )
        self.cleanup = AccountCleanupUseCase(
            deleter=self.deleter, history=self.h.history, billing=self.h.billing.plans, clock=self.h.clock
        )

    async def _hold(self) -> None:
        # What DeleteAccountUseCase leaves: the subscription cancelled, the hold set.
        await self.h.subscribe("canceled", account_id=self.account_id)
        await self.deleter.schedule_deletion(
            "sub-1", now=self.h.clock.now, purge_at=self.h.clock.now + timedelta(days=30)
        )

    async def test_restore_keeps_the_saved_runs_with_a_fresh_window(self) -> None:
        await self._hold()
        self.h.clock.now += timedelta(days=20)
        # The hold protects them from the window scans.
        self.assertEqual(await self.h.history.arm_lapsed(), 0)

        restored = RestoreAccountUseCase(deleter=self.deleter, history=self.h.history, clock=self.h.clock)
        self.assertTrue(await restored.execute(self.person))

        self.assertEqual(await self.h.saved.count(self.account_id), 1)
        status = await self.h.history.status(self.account_id)
        self.assertEqual((status.saving, status.expires_at), (False, self.h.clock.now + timedelta(days=30)))

    async def test_the_cleanup_removes_the_account_and_its_saved_runs_after_the_hold(self) -> None:
        await self._hold()
        self.h.clock.now += timedelta(days=29)
        self.assertEqual((await self.cleanup.run()).accounts_removed, 0)
        self.assertEqual(await self.h.saved.count(self.account_id), 1)

        self.h.clock.now += timedelta(days=2)
        report = await self.cleanup.run()
        self.assertEqual(report.accounts_removed, 1)
        self.assertEqual(await self.h.saved.count(self.account_id), 0)
        self.assertIsNone(await self.h.billing.accounts.get(self.account_id))
        self.assertNotEqual((await self.directory.resolve_account("sub-1")).account_id, self.account_id)
        self.assertEqual((await self.cleanup.run()).accounts_removed, 0)

    async def test_a_live_subscription_is_cancelled_before_removal_or_the_account_is_skipped(self) -> None:
        await self.deleter.schedule_deletion(
            "sub-1", now=self.h.clock.now, purge_at=self.h.clock.now + timedelta(days=30)
        )
        self.h.clock.now += timedelta(days=31)
        self.h.billing.gateway.cancel_error = RuntimeError("stripe down")
        with self.assertLogs("videolens", "ERROR"):
            report = await self.cleanup.run()
        self.assertEqual((report.accounts_removed, report.accounts_skipped), (0, 1))
        self.assertEqual(await self.h.saved.count(self.account_id), 1)

        self.h.billing.gateway.cancel_error = None
        self.assertEqual((await self.cleanup.run()).accounts_removed, 1)
        self.assertEqual(self.h.billing.gateway.cancelled, ["sub_1"])

    async def test_the_purge_cancels_every_live_subscription_of_the_customer(self) -> None:
        await self.deleter.schedule_deletion(
            "sub-1", now=self.h.clock.now, purge_at=self.h.clock.now + timedelta(days=30)
        )
        self.h.clock.now += timedelta(days=31)
        customer = f"cus_{self.account_id}"
        self.h.billing.gateway.subscriptions["sub_dup"] = _snapshot(sub="sub_dup", customer=customer)
        self.assertEqual((await self.cleanup.run()).accounts_removed, 1)
        self.assertEqual(sorted(self.h.billing.gateway.cancelled), ["sub_1", "sub_dup"])

    async def test_with_billing_off_a_live_subscription_holds_the_purge_back(self) -> None:
        # The worker's STRIPE_* drifted blank while the database still says
        # the account pays: removing it would leave Stripe charging a
        # customer nobody can find (2026-11-20 re-review). Skipped with a
        # warning, again every tick, until billing is back.
        await self.deleter.schedule_deletion(
            "sub-1", now=self.h.clock.now, purge_at=self.h.clock.now + timedelta(days=30)
        )
        self.h.clock.now += timedelta(days=31)
        self.h.billing.gateway._enabled = False
        for _tick in range(2):
            with self.assertLogs("videolens", "WARNING") as logs:
                report = await self.cleanup.run()
            self.assertEqual((report.accounts_removed, report.accounts_skipped), (0, 1))
            self.assertTrue(any("billing is not configured" in line for line in logs.output))
            self.assertTrue(any("retried every hour" in line for line in logs.output))
        self.assertEqual(await self.h.saved.count(self.account_id), 1)
        self.assertEqual(self.h.billing.gateway.cancelled, [])

        # Billing configured again: cancelled, then removed.
        self.h.billing.gateway._enabled = True
        self.assertEqual((await self.cleanup.run()).accounts_removed, 1)
        self.assertEqual(self.h.billing.gateway.cancelled, ["sub_1"])

    async def test_with_billing_off_an_ended_subscription_does_not_hold_the_purge(self) -> None:
        await self._hold()  # the subscription on file is canceled
        self.h.clock.now += timedelta(days=31)
        self.h.billing.gateway._enabled = False
        self.assertEqual((await self.cleanup.run()).accounts_removed, 1)

    async def test_deletion_with_billing_off_then_the_purge_end_to_end(self) -> None:
        # The person's own DELETE /api/me still starts the hold with billing
        # off (they must always be able to leave); the purge after it waits
        # for billing rather than strand a paying customer.
        from app.application.delete_account import DeleteAccountUseCase

        self.h.billing.gateway._enabled = False
        delete = DeleteAccountUseCase(
            accounts=self.directory,
            deleter=self.deleter,
            api_keys=self.keys,
            runs=FakeRunRepository(),
            billing=self.h.billing.plans,
            clock=self.h.clock,
        )
        with self.assertLogs("videolens", "WARNING"):
            await delete.execute(self.person)
        self.h.clock.now += timedelta(days=31)
        with self.assertLogs("videolens", "WARNING"):
            self.assertEqual((await self.cleanup.run()).accounts_skipped, 1)
        self.h.billing.gateway._enabled = True
        self.assertEqual((await self.cleanup.run()).accounts_removed, 1)
        self.assertEqual(self.h.billing.gateway.cancelled, ["sub_1"])

    async def test_the_cleanup_also_purges_expired_windows(self) -> None:
        await self.h.subscribe("canceled", account_id=self.account_id)
        self.assertEqual((await self.cleanup.run()).windows_started, 1)
        self.h.clock.now += timedelta(days=31)
        self.assertEqual((await self.cleanup.run()).saved_runs_removed, 1)


class FreeLimitTests(unittest.IsolatedAsyncioTestCase):
    """A free account keeps its newest runs (owner decision 2026-12-27), and
    never loses what Plus saved faster than before."""

    LIMIT = 3

    async def asyncSetUp(self) -> None:
        self.h = _History(free_limit=self.LIMIT)
        self.finished = 0

    async def _finish(self, count: int = 1, account_id: str | None = ACCOUNT) -> None:
        """`count` runs finish, a minute apart: r1 is the oldest."""
        for _ in range(count):
            self.finished += 1
            run_id = await self.h.finished_run(f"r{self.finished}", account_id=account_id)
            self.h.runs.runs[run_id].created_at = self.h.clock.now + timedelta(minutes=self.finished)
            await self.h.history.save_completed(run_id, source_url=URL)

    async def _listed(self, account_id: str = ACCOUNT) -> list[str]:
        return [item.run_id for item in (await self.h.queries.list(_person(account_id), limit=100)).items]

    async def test_a_free_account_keeps_its_newest_runs(self) -> None:
        await self._finish(2)
        status = await self.h.history.status(ACCOUNT)
        self.assertEqual((status.saving, status.limit, status.used, status.expires_at), (True, 3, 2, None))
        await self._finish(3)
        self.assertEqual(await self._listed(), ["r5", "r4", "r3"])
        self.assertEqual((await self.h.history.status(ACCOUNT)).used, 3)
        self.assertIsNone(await self.h.saved.expiry(ACCOUNT))

    async def test_a_retried_run_removes_nothing(self) -> None:
        await self._finish(3)
        self.assertFalse(await self.h.history.save_completed("r3", source_url=URL))
        self.assertEqual(await self._listed(), ["r3", "r2", "r1"])

    async def test_one_account_never_displaces_another(self) -> None:
        await self._finish(3)
        await self._finish(4, account_id=OTHER)
        self.assertEqual(await self._listed(), ["r3", "r2", "r1"])
        self.assertEqual(await self._listed(OTHER), ["r7", "r6", "r5"])

    async def test_an_anonymous_run_is_not_saved(self) -> None:
        run_id = await self.h.finished_run("anon", account_id=None)
        self.assertFalse(await self.h.history.save_completed(run_id))

    async def test_plus_has_no_limit(self) -> None:
        await self.h.subscribe()
        await self._finish(6)
        status = await self.h.history.status(ACCOUNT)
        self.assertEqual((status.saving, status.limit, status.used), (True, None, None))
        self.assertEqual(len(await self._listed()), 6)

    async def test_after_plus_everything_stays_for_the_window_then_the_newest(self) -> None:
        await self.h.subscribe()
        await self._finish(6)
        await self.h.subscribe("canceled")
        await self.h.history.sync_expiry(ACCOUNT)
        await self._finish(2)  # still saved, and nothing makes way for them
        status = await self.h.history.status(ACCOUNT)
        self.assertEqual((status.saving, status.limit, status.used), (True, 3, 8))
        self.assertEqual(status.expires_at, self.h.clock.now + timedelta(days=30))

        self.h.clock.now += timedelta(days=29)
        self.assertEqual(await self.h.history.purge_expired(), 0)
        self.h.clock.now += timedelta(days=2)
        self.assertEqual(await self.h.history.purge_expired(), 5)
        self.assertEqual(await self._listed(), ["r8", "r7", "r6"])
        # An ordinary free account from here: no second window.
        self.assertEqual(await self.h.history.arm_lapsed(), 0)
        self.assertIsNone((await self.h.history.status(ACCOUNT)).expires_at)

    async def test_a_run_finishing_before_the_end_of_plus_is_known_removes_nothing(self) -> None:
        # No webhook and no cleanup tick yet: the first free run must not
        # trim what Plus saved. It starts the window instead.
        await self.h.subscribe()
        await self._finish(6)
        await self.h.subscribe("canceled")
        await self._finish()
        self.assertEqual(len(await self._listed()), 7)
        self.assertEqual(
            (await self.h.history.status(ACCOUNT)).expires_at, self.h.clock.now + timedelta(days=30)
        )

    async def test_a_payment_that_may_still_settle_removes_nothing(self) -> None:
        await self.h.subscribe()
        await self._finish(3)
        for status in ("past_due", "incomplete"):
            with self.subTest(status=status):
                await self.h.subscribe(status)
                await self._finish()
        self.assertEqual(len(await self._listed()), 5)
        self.assertIsNone(await self.h.saved.expiry(ACCOUNT))

    async def test_with_stripe_off_a_stored_live_subscription_removes_nothing(self) -> None:
        await self.h.subscribe()
        await self._finish(6)
        self.h.billing.gateway._enabled = False
        self.h.billing.plans._directory = InMemoryAccountDirectory()  # as deployed: saving stays on
        await self._finish()
        self.assertEqual(len(await self._listed()), 7)
        self.assertIsNone(await self.h.saved.expiry(ACCOUNT))

    async def test_the_cleanup_leaves_ordinary_free_accounts_alone(self) -> None:
        await self._finish(3)
        self.assertEqual(await self.h.history.arm_lapsed(), 0)
        self.h.clock.now += timedelta(days=400)
        self.assertEqual(await self.h.history.purge_expired(), 0)
        self.assertEqual(len(await self._listed()), 3)

    async def test_a_restored_free_account_gets_no_window(self) -> None:
        await self._finish(3)
        await self.h.history.rearm_after_restore(ACCOUNT)
        self.assertIsNone(await self.h.saved.expiry(ACCOUNT))

    async def test_a_restored_lapsed_account_gets_a_fresh_window(self) -> None:
        await self.h.subscribe()
        await self._finish(2)
        await self.h.subscribe("canceled")
        await self.h.history.sync_expiry(ACCOUNT)
        self.h.clock.now += timedelta(days=20)
        await self.h.history.rearm_after_restore(ACCOUNT)
        self.assertEqual(await self.h.saved.expiry(ACCOUNT), self.h.clock.now + timedelta(days=30))


class SearchTermsTests(unittest.TestCase):
    def test_distinct_lower_case_words_up_to_the_limit(self) -> None:
        self.assertEqual(search_terms(None), ())
        self.assertEqual(search_terms(" Pasta\x00RICE pasta "), ("pasta", "rice"))
        words = [f"w{i}" for i in range(MAX_SEARCH_TERMS + 5)]
        self.assertEqual(search_terms("w0 w0 " + " ".join(words)), tuple(words[:MAX_SEARCH_TERMS]))


class CursorTests(unittest.TestCase):
    def test_round_trip(self) -> None:
        from app.application.saved_history import decode_cursor

        cursor = SavedRunCursor(created_at=datetime(2026, 11, 14, 1, 2, 3, tzinfo=timezone.utc), saved_id="abc")
        self.assertEqual(decode_cursor(encode_cursor(cursor)), cursor)
        self.assertIsNone(decode_cursor(None))
        self.assertIsNone(encode_cursor(None))


class UsageNotSavedTests(unittest.IsolatedAsyncioTestCase):
    async def test_a_paid_runs_token_counts_never_reach_saved_runs(self) -> None:
        # CLAUDE.md: saved_runs keeps the result text, a source descriptor
        # and the poster only. The live run has its usage; the saved row not.
        h = _History()
        await h.subscribe()
        run_id = "run-u"
        await h.runs.create(run_id, "user:sub-1", source_kind="link", platform="direct", account_id=ACCOUNT)
        await h.runs.set_result(
            run_id, ANALYSIS, AnalysisCompleteness.FULL, usage=TokenUsage(input_tokens=987654, output_tokens=123)
        )
        self.assertIsNotNone(h.runs.runs[run_id].usage)

        self.assertTrue(await h.history.save_completed(run_id, source_url=URL))

        saved = await h.saved.get(ACCOUNT, run_id)
        self.assertNotIn("usage", SavedRun.__dataclass_fields__)
        self.assertNotIn("usage", saved_runs.c)
        self.assertNotIn("usage", saved.result)
        self.assertNotIn("usage", saved.source.to_dict())
        stored = json.dumps(
            {"result": saved.result, "source": saved.source.to_dict(), "thumbnail": saved.thumbnail}
        )
        self.assertNotIn("987654", stored)


if __name__ == "__main__":
    unittest.main()
