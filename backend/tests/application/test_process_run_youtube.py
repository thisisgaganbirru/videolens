import unittest

from app.application.process_run import ProcessRunUseCase
from app.domain.entities import (
    AnalysisCompleteness,
    CaptionTrack,
    LinkDetails,
    RunStatus,
    SourceMetadata,
    TokenUsage,
    VideoAnalysis,
)
from app.domain.entitlements import MediaLimits, MediaTier
from app.domain.errors import AnalysisUnavailableError, InvalidGeminiKeyError, MediaValidationError

from .fakes import (
    FakeAnalysisEngine,
    FakeFreeRunAllowance,
    FakeMediaProcessor,
    FakeObjectStore,
    FakeRunRepository,
)

DOWNLOADED = VideoAnalysis(title="File", summary="S", transcript="Tx", screen_text="", markdown="# T")
READ = VideoAnalysis(title="Link", summary="S", transcript="Tx", screen_text="", markdown="# T")
SHORT = "https://youtube.com/shorts/Q3ATtqVgZ9Y?is=abc"
WATCH = "https://www.youtube.com/watch?v=Q3ATtqVgZ9Y"
LIMITS = MediaLimits(tier=MediaTier.STANDARD, max_duration_seconds=180, max_file_size_mb=200)


class _Engine(FakeAnalysisEngine):
    def __init__(self) -> None:
        super().__init__(result=DOWNLOADED)
        self.length: float | None = 58.6
        self.measure_error: Exception | None = None
        self.link_result: VideoAnalysis | None = READ
        self.link_error: Exception | None = None
        self.measured: list[tuple] = []
        self.link_calls: list[tuple] = []

    async def measure_link(self, url, max_seconds, api_key=None):
        self.measured.append((url, max_seconds, api_key))
        if self.measure_error:
            raise self.measure_error
        return self.length

    async def analyze_link(self, url, max_seconds, on_stage=None, api_key=None, metadata=None, context=None):
        self.link_calls.append((url, max_seconds, api_key))
        self.metadata_seen.append(metadata)
        self.contexts_seen.append(context)
        if on_stage:
            await on_stage("analyzing")
        if self.link_error:
            raise self.link_error
        if self.link_result is not None:
            self._meter(context, self.usage)
        return self.link_result


class _Youtube:
    def limits(self, limits):
        return limits or LIMITS

    async def details(self, video_id, source_url):
        return LinkDetails(
            metadata=SourceMetadata(platform="Youtube", source_url=source_url, title="Pakodi"),
            thumbnail_urls=(f"https://i.ytimg.com/vi/{video_id}/hqdefault.jpg",),
        )


class YoutubeLinkRunTests(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self) -> None:
        self.runs = FakeRunRepository()
        self.media = FakeMediaProcessor()
        self.engine = _Engine()
        self.free_runs = FakeFreeRunAllowance()
        self.use_case = self._use_case(_Youtube())
        await self.runs.create("run-1", "client:owner")

    def _use_case(self, youtube) -> ProcessRunUseCase:
        return ProcessRunUseCase(
            runs=self.runs,
            media=self.media,
            storage=FakeObjectStore(),
            analysis=self.engine,
            free_runs=self.free_runs,
            youtube=youtube,
        )

    @property
    def run_record(self):
        return self.runs.runs["run-1"]

    async def test_a_youtube_video_is_analyzed_without_a_download(self) -> None:
        self.engine.usage = TokenUsage(input_tokens=10, output_tokens=2)
        await self.use_case.execute("run-1", source_url=SHORT, gemini_api_key="k", limits=LIMITS)

        self.assertEqual(self.media.download_calls, [])
        self.assertEqual(self.engine.link_calls, [(WATCH, 180, "k")])
        run = self.run_record
        self.assertEqual((run.status, run.result, run.completeness), (RunStatus.COMPLETE, READ, AnalysisCompleteness.FULL))
        self.assertEqual(run.duration_seconds, 59.0)  # an estimate, in whole seconds
        self.assertEqual(run.source_metadata.title, "Pakodi")
        self.assertEqual(run.source_metadata.source_url, SHORT)
        self.assertEqual(run.usage, self.engine.usage)
        self.assertEqual(self.engine.contexts_seen[0].duration_seconds, 58.6)
        self.assertEqual(
            self.media.visuals_calls[0]["thumbnail_urls"], ("https://i.ytimg.com/vi/Q3ATtqVgZ9Y/hqdefault.jpg",)
        )
        self.assertEqual(self.media.cleaned_up, ["run-1"])

    async def test_other_links_and_the_switched_off_setting_download(self) -> None:
        await self.use_case.execute("run-1", source_url="https://www.instagram.com/reel/abc/")
        await self.runs.create("run-2", "client:owner")
        await self._use_case(None).execute("run-2", source_url=SHORT)

        self.assertEqual(len(self.media.download_calls), 2)
        self.assertEqual((self.engine.measured, self.engine.link_calls), ([], []))

    async def test_a_video_over_the_limit_is_refused_before_any_analysis(self) -> None:
        self.engine.length = 1120.0
        await self.use_case.execute("run-1", source_url=SHORT, limits=LIMITS)

        self.assertEqual(self.run_record.error, "This video is 18:40 long. The limit is 3:00.")
        self.assertEqual((self.engine.link_calls, self.media.download_calls), ([], []))
        self.assertEqual(self.free_runs.release_calls, [("run-1", True)])

    async def test_an_unmeasured_or_refused_link_is_downloaded(self) -> None:
        self.engine.length = None
        await self.use_case.execute("run-1", source_url=SHORT)
        self.assertEqual(self.engine.link_calls, [])
        self.assertEqual(self.run_record.result, DOWNLOADED)

        self.engine.length, self.engine.link_result = 59.0, None
        await self.runs.create("run-2", "client:owner")
        await self.use_case.execute("run-2", source_url=SHORT)
        self.assertEqual(len(self.engine.link_calls), 1)
        self.assertEqual(self.runs.runs["run-2"].result, DOWNLOADED)

    async def test_a_refused_link_that_cannot_be_downloaded_reports_the_download(self) -> None:
        self.engine.link_result = None
        self.media.download_error = MediaValidationError("This video is private.")
        await self.use_case.execute("run-1", source_url=SHORT)
        self.assertEqual(self.run_record.error, "This video is private.")

    async def test_a_wrong_key_or_a_busy_gemini_is_reported_without_a_download(self) -> None:
        self.engine.measure_error = InvalidGeminiKeyError()
        await self.use_case.execute("run-1", source_url=SHORT, gemini_api_key="bad")
        self.assertIn("didn't accept your API key", self.run_record.error)

        self.engine.measure_error, self.engine.link_error = None, AnalysisUnavailableError("Gemini is busy right now.")
        await self.runs.create("run-2", "client:owner")
        await self.use_case.execute("run-2", source_url=SHORT)
        self.assertEqual(self.runs.runs["run-2"].error, "Gemini is busy right now.")
        self.assertEqual(self.media.download_calls, [])

    async def test_a_run_that_wants_frames_downloads_first(self) -> None:
        await self.runs.create("run-2", "client:owner", include_media=True)
        await self.use_case.execute("run-2", source_url=SHORT)
        self.assertEqual(self.runs.runs["run-2"].result, DOWNLOADED)
        self.assertEqual(self.engine.link_calls, [])

    async def test_a_run_that_wants_frames_still_gets_notes_when_youtube_blocks_us(self) -> None:
        self.media.download_error = MediaValidationError("YouTube is blocking automated downloads from this server.")
        self.media.captions = CaptionTrack(text="hi", language="en", automatic=True)
        await self.runs.create("run-2", "client:owner", include_media=True)
        await self.use_case.execute("run-2", source_url=SHORT)
        self.assertEqual(self.runs.runs["run-2"].result, READ)
        self.assertEqual(self.engine.caption_calls, [])


if __name__ == "__main__":
    unittest.main()
