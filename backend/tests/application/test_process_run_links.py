import unittest

from app.application.process_run import ProcessRunUseCase
from app.domain.entities import (
    AnalysisCompleteness,
    CaptionTrack,
    ReferencedResource,
    ResourceKind,
    RunStatus,
    VideoAnalysis,
)
from app.domain.errors import MediaValidationError

from .fakes import (
    FakeAnalysisEngine,
    FakeFreeRunAllowance,
    FakeMediaProcessor,
    FakeObjectStore,
    FakeResourceLinker,
    FakeRunRepository,
)

RESOURCE = ReferencedResource(kind=ResourceKind.YOUTUBE_VIDEO, title="How to Sell", creator="Tyler Bosmeny")
ANALYSIS = VideoAnalysis(
    title="T",
    summary="S",
    transcript="",
    screen_text="",
    markdown="- *How to Sell* [[link:1]]",
    resources=[RESOURCE],
)


class ProcessRunLinksTests(unittest.IsolatedAsyncioTestCase):
    async def _run(self, links, analysis=ANALYSIS, **execute):
        self.runs = FakeRunRepository()
        self.media = FakeMediaProcessor()
        self.analysis = FakeAnalysisEngine(result=analysis)
        use_case = ProcessRunUseCase(
            runs=self.runs,
            media=self.media,
            storage=FakeObjectStore(),
            analysis=self.analysis,
            free_runs=FakeFreeRunAllowance(),
            links=links,
        )
        await self.runs.create("run-1", "client:owner")
        await use_case.execute("run-1", **(execute or {"saved_path": "/tmp/run-1/u.mp4", "run_dir": "/tmp/run-1"}))
        return self.runs.runs["run-1"]

    async def test_links_are_written_into_the_saved_notes(self) -> None:
        linker = FakeResourceLinker()
        run = await self._run(linker)

        self.assertEqual(run.status, RunStatus.COMPLETE)
        self.assertEqual(run.result.markdown, "- *How to Sell* ([Open link](https://link.test/1))")
        self.assertEqual(linker.calls[0][0], [RESOURCE])
        self.assertIsNotNone(linker.calls[0][2])  # the run's context, for its token meter

    async def test_a_failing_linker_never_fails_the_run_and_markers_go(self) -> None:
        run = await self._run(FakeResourceLinker(error=RuntimeError("boom")))

        self.assertEqual(run.status, RunStatus.COMPLETE)
        self.assertEqual(run.result.markdown, "- *How to Sell*")

    async def test_without_a_linker_markers_are_still_removed(self) -> None:
        run = await self._run(None)
        self.assertEqual(run.result.markdown, "- *How to Sell*")

    async def test_no_resources_no_lookup(self) -> None:
        linker = FakeResourceLinker()
        plain = VideoAnalysis(title="T", summary="S", transcript="", screen_text="", markdown="# T")
        run = await self._run(linker, analysis=plain)
        self.assertEqual(run.result, plain)
        self.assertEqual(linker.calls, [])

    async def test_caption_runs_get_links_too(self) -> None:
        self.runs = FakeRunRepository()
        self.media = FakeMediaProcessor()
        self.media.download_error = MediaValidationError("This link couldn't be downloaded.")
        self.media.captions = CaptionTrack(text="hello", language="en", automatic=False)
        self.analysis = FakeAnalysisEngine()
        self.analysis.caption_result = ANALYSIS
        linker = FakeResourceLinker()
        use_case = ProcessRunUseCase(
            runs=self.runs,
            media=self.media,
            storage=FakeObjectStore(),
            analysis=self.analysis,
            free_runs=FakeFreeRunAllowance(),
            links=linker,
        )
        await self.runs.create("run-1", "client:owner")
        await use_case.execute("run-1", source_url="https://x.test/v")

        run = self.runs.runs["run-1"]
        self.assertEqual(run.completeness, AnalysisCompleteness.CAPTIONS_ONLY)
        self.assertIn("https://link.test/1", run.result.markdown)


if __name__ == "__main__":
    unittest.main()
