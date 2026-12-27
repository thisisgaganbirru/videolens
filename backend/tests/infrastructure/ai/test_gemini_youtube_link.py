import unittest
from types import SimpleNamespace
from unittest.mock import patch

from google.genai import errors as genai_errors

from app.domain.entities import AnalysisContext, SourceMetadata
from app.domain.errors import AnalysisUnavailableError, InvalidGeminiKeyError
from app.infrastructure.ai.gemini_engine import LINK_TOKENS_PER_SECOND

from .test_gemini_engine import _RESULT, _busy, _engine, _FakeClient

URL = "https://www.youtube.com/watch?v=Q3ATtqVgZ9Y"


def _error(code: int, reason: str = "") -> Exception:
    return genai_errors.ClientError(code, {"error": {"code": code, "message": "no", "details": [{"reason": reason}]}})


class _Client(_FakeClient):
    """`count_tokens` for a video of `seconds`, honouring end_offset."""

    def __init__(self, outcomes=(), seconds: float = 59.0, count_error: Exception | None = None) -> None:
        super().__init__(list(outcomes))
        self.counted: list = []

        async def count_tokens(model, contents):
            metadata = contents[0].parts[0].video_metadata
            end = metadata.end_offset if metadata else None
            self.counted.append(end)
            if count_error:
                raise count_error
            length = min(seconds, float(end[:-1])) if end else seconds
            return SimpleNamespace(total_tokens=round(length * LINK_TOKENS_PER_SECOND))

        self.models.count_tokens = count_tokens


class MeasureLinkTests(unittest.IsolatedAsyncioTestCase):
    async def test_a_video_inside_the_limit_reports_its_length(self) -> None:
        client = _Client(seconds=59)
        engine, _ = _engine(client)
        self.assertAlmostEqual(await engine.measure_link(URL, 180), 59, delta=1)
        self.assertEqual(set(client.counted), {None, "180s"})
        self.assertEqual(client.models.models_called, [])

    async def test_a_longer_video_is_always_above_the_limit(self) -> None:
        engine, _ = _engine(_Client(seconds=1120))
        self.assertAlmostEqual(await engine.measure_link(URL, 180), 1120, delta=2)
        engine, _ = _engine(_Client(seconds=183))
        self.assertGreater(await engine.measure_link(URL, 180), 180)
        engine, _ = _engine(_Client(seconds=180))
        self.assertLessEqual(await engine.measure_link(URL, 180), 180)

    async def test_an_unreadable_link_is_none(self) -> None:
        for error in (_error(400), _error(403), _busy(), RuntimeError("x")):
            engine, _ = _engine(_Client(count_error=error))
            self.assertIsNone(await engine.measure_link(URL, 180))

    async def test_a_wrong_own_key_says_so(self) -> None:
        # The second was seen from a key that had stopped working.
        for error in (_error(400, "API_KEY_INVALID"), _error(401, "ACCESS_TOKEN_TYPE_UNSUPPORTED")):
            client = _Client([error], count_error=error)
            engine, _ = _engine(client)
            with patch("app.infrastructure.ai.gemini_engine.genai.Client", return_value=client):
                with self.assertRaises(InvalidGeminiKeyError):
                    await engine.measure_link(URL, 180, api_key="bad")
                self.assertEqual(client.closed, ["async", "sync"])
                with self.assertRaises(InvalidGeminiKeyError):
                    await engine.analyze_link(URL, 180, api_key="bad")


class AnalyzeLinkTests(unittest.IsolatedAsyncioTestCase):
    async def test_the_address_is_sent_and_cut_at_the_limit(self) -> None:
        client = _Client([_RESULT])
        engine, _ = _engine(client)
        result = await engine.analyze_link(
            URL,
            180,
            metadata=SourceMetadata(platform="Youtube", source_url=URL, title="Pakodi"),
            context=AnalysisContext(duration_seconds=59),
        )
        self.assertEqual(result, _RESULT)
        part, intro, source = client.models.contents_seen[0]
        self.assertEqual(part.file_data.file_uri, URL)
        self.assertEqual(part.video_metadata.end_offset, "180s")
        self.assertIsNone(part.video_metadata.fps)
        self.assertIn("Pakodi", source)
        self.assertEqual((client.files.upload_calls, client.files.deleted), (0, []))

    async def test_notes_escaped_twice_get_their_line_breaks_back(self) -> None:
        escaped = _RESULT.model_copy(update={"markdown": r"# Zoo\n\n- Trunks"})
        about_code = _RESULT.model_copy(update={"markdown": "# Code\nUse `\\n` for a new line"})
        engine, _ = _engine(_Client([escaped, about_code]))
        self.assertEqual((await engine.analyze_link(URL, 180)).markdown, "# Zoo\n\n- Trunks")
        self.assertEqual((await engine.analyze_link(URL, 180)).markdown, about_code.markdown)

    async def test_a_refused_link_is_none_even_on_an_own_key(self) -> None:
        for code in (400, 403, 404):
            client = _Client([_error(code)])
            engine, _ = _engine(client)
            with patch("app.infrastructure.ai.gemini_engine.genai.Client", return_value=client):
                self.assertIsNone(await engine.analyze_link(URL, 180, api_key="good"))

    async def test_a_busy_gemini_is_unavailable(self) -> None:
        for error in (_busy(), _error(429)):
            engine, _ = _engine(_Client([error] * 6))
            with self.assertRaises(AnalysisUnavailableError):
                await engine.analyze_link(URL, 180)


if __name__ == "__main__":
    unittest.main()
