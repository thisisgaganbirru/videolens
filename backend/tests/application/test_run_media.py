"""A run's pictures (`GET /api/runs/{id}/media`): made only when asked for,
stored before the run completes, never the reason a run fails, and readable
only by whoever can read the run."""

import unittest

from app.application.get_run import GetRunUseCase
from app.application.get_run_media import GetRunMediaUseCase
from app.application.process_run import ProcessRunUseCase
from app.domain.entities import (
    MediaSlide,
    Principal,
    RunImage,
    RunMedia,
    RunMediaKind,
    RunStatus,
    SlideKind,
    VideoAnalysis,
)
from app.domain.errors import MediaValidationError, RunNotFoundError

from .fakes import FakeAnalysisEngine, FakeFreeRunAllowance, FakeMediaProcessor, FakeObjectStore, FakeRunRepository

URL = "https://www.instagram.com/reel/REEL/"
OWNER = Principal(subject="client:owner", authenticated=False)
MEDIA = RunMedia(
    kind=RunMediaKind.FRAMES,
    images=[RunImage(index=1, kind=SlideKind.VIDEO, at_seconds=2.0, image="data:image/jpeg;base64,AAAA")],
)


class RunMediaTests(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self) -> None:
        self.runs = FakeRunRepository()
        self.media = FakeMediaProcessor()
        self.media.captured_media = MEDIA
        self.analysis = FakeAnalysisEngine(
            result=VideoAnalysis(title="T", summary="S", transcript="", screen_text="", markdown="")
        )
        self.process = ProcessRunUseCase(
            runs=self.runs,
            media=self.media,
            storage=FakeObjectStore(),
            analysis=self.analysis,
            free_runs=FakeFreeRunAllowance(),
        )
        self.read = GetRunMediaUseCase(get_run=GetRunUseCase(runs=self.runs, stale_after_seconds=720), runs=self.runs)

    async def test_pictures_are_stored_before_the_run_completes(self) -> None:
        await self.runs.create("run-1", OWNER.subject, include_media=True)
        await self.process.execute("run-1", source_url=URL)

        run, media = await self.read.execute("run-1", OWNER)
        self.assertEqual(run.status, RunStatus.COMPLETE)
        self.assertEqual(media, MEDIA)
        self.assertEqual(self.runs.media_written_while, [RunStatus.PROCESSING])
        (call,) = self.media.media_calls
        self.assertEqual(call, {"media_path": "/tmp/run-1/download.mp4", "duration_seconds": 42.5, "slides": ()})

    async def test_nothing_is_made_unless_asked_for(self) -> None:
        await self.runs.create("run-1", OWNER.subject)
        await self.process.execute("run-1", source_url=URL)

        self.assertEqual(self.media.media_calls, [])
        run, media = await self.read.execute("run-1", OWNER)
        self.assertEqual(run.status, RunStatus.COMPLETE)
        self.assertIsNone(media)

    async def test_a_carousel_hands_over_its_slides(self) -> None:
        self.media.download_slides = (MediaSlide(path="/tmp/run-1/s1.jpg", kind=SlideKind.IMAGE),)
        await self.runs.create("run-1", OWNER.subject, include_media=True)
        await self.process.execute("run-1", source_url=URL)

        self.assertEqual(self.media.media_calls[0]["slides"], self.media.download_slides)

    async def test_failing_to_make_or_store_them_never_fails_the_run(self) -> None:
        for where in ("media", "runs"):
            with self.subTest(where=where):
                self.media.media_error = RuntimeError("ffmpeg") if where == "media" else None
                self.runs.set_media_error = RuntimeError("redis") if where == "runs" else None
                await self.runs.create(where, OWNER.subject, include_media=True)
                with self.assertLogs("videolens", "ERROR"):
                    await self.process.execute(where, source_url=URL)
                self.assertEqual(self.runs.runs[where].status, RunStatus.COMPLETE)

    async def test_a_failed_analysis_stops_the_capture_before_cleanup(self) -> None:
        self.media.media_hangs = True

        async def fail(*args, **kwargs):
            # Let the capture start before the analysis fails.
            import asyncio

            await asyncio.sleep(0)
            raise MediaValidationError("no")

        self.analysis.analyze_with_retry = fail  # type: ignore[method-assign]
        await self.runs.create("run-1", OWNER.subject, include_media=True)
        await self.process.execute("run-1", source_url=URL)

        self.assertEqual(self.runs.runs["run-1"].status, RunStatus.FAILED)
        self.assertTrue(self.media.media_stopped_before_cleanup)
        self.assertEqual(self.runs.media, {})

    async def test_an_unfinished_run_has_none_yet(self) -> None:
        await self.runs.create("run-1", OWNER.subject, include_media=True)
        self.runs.media["run-1"] = MEDIA
        run, media = await self.read.execute("run-1", OWNER)
        self.assertEqual(run.status, RunStatus.QUEUED)
        self.assertIsNone(media)

    async def test_someone_elses_run_is_not_found(self) -> None:
        await self.runs.create("run-1", OWNER.subject, include_media=True)
        await self.process.execute("run-1", source_url=URL)
        with self.assertRaises(RunNotFoundError):
            await self.read.execute("run-1", Principal(subject="client:other", authenticated=False))


if __name__ == "__main__":
    unittest.main()
