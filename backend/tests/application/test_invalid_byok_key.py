"""What a person sees when the Gemini key they brought is wrong.

Gemini refuses an invalid key with a 400 (`API_KEY_INVALID`). The engine
maps it to `InvalidGeminiKeyError`, so the run says the key is the problem.
The key never appears in the stored message or the log, and nothing falls
back to the shared key (docs/backend/byok.md)."""

import unittest
from types import SimpleNamespace
from unittest.mock import patch

from google.genai import errors as genai_errors

from app.application.process_run import ProcessRunUseCase
from app.domain.entities import RunStatus
from app.domain.errors import INVALID_GEMINI_KEY_MESSAGE
from app.infrastructure.ai.gemini_engine import GeminiEngine
from app.infrastructure.config import Settings

from .fakes import FakeFreeRunAllowance, FakeMediaProcessor, FakeObjectStore, FakeRunRepository, FakeSpendCap

BAD_KEY = "AIzaSy-not-a-real-key-0123456789"
GENERIC_FAILURE = "The analysis didn't finish. Please try again."


class _RefusingClient:
    """A genai client whose every call is refused as Gemini refuses a bad key."""

    def __init__(self, code: int = 400, reason: str = "API_KEY_INVALID") -> None:
        self.uploads = 0

        async def upload(file):
            self.uploads += 1
            raise genai_errors.ClientError(
                code,
                {
                    "error": {
                        "code": code,
                        "message": "API key not valid. Please pass a valid API key.",
                        "status": "INVALID_ARGUMENT",
                        "details": [{"reason": reason}],
                    }
                },
            )

        async def aclose() -> None:
            pass

        self.aio = SimpleNamespace(files=SimpleNamespace(upload=upload), aclose=aclose)

    def close(self) -> None:
        pass


class InvalidOwnKeyTests(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self) -> None:
        self.runs = FakeRunRepository()
        self.spend_cap = FakeSpendCap()
        self.engine = GeminiEngine(
            Settings(_env_file=None, gemini_api_key="server-key", gemini_retry_attempts=3),
            sleep=self._no_sleep,
        )
        self.use_case = ProcessRunUseCase(
            runs=self.runs,
            media=FakeMediaProcessor(),
            storage=FakeObjectStore(),
            analysis=self.engine,
            free_runs=FakeFreeRunAllowance(),
            spend_cap=self.spend_cap,
        )
        await self.runs.create("run-1", "client:owner", admitted_byok=True)

    @staticmethod
    async def _no_sleep(seconds: float) -> None:
        pass

    async def test_an_invalid_own_key_fails_the_run_naming_the_key(self) -> None:
        own = _RefusingClient()
        with patch("app.infrastructure.ai.gemini_engine.genai.Client", return_value=own) as build, self.assertLogs(
            "videolens", level="ERROR"
        ) as logs:
            await self.use_case.execute("run-1", source_url="https://x.test/v.mp4", gemini_api_key=BAD_KEY)

        run = self.runs.runs["run-1"]
        self.assertEqual(run.status, RunStatus.FAILED)
        self.assertEqual(run.error, INVALID_GEMINI_KEY_MESSAGE)
        self.assertNotIn(BAD_KEY, run.error)
        self.assertNotIn(BAD_KEY, "\n".join(logs.output))
        # A 400 is not retried, and only the caller's key was ever used.
        self.assertEqual(own.uploads, 1)
        self.assertEqual([call.kwargs["api_key"] for call in build.call_args_list], [BAD_KEY])
        self.assertIsNone(self.engine._client)
        # An own-key run never touched the shared cap.
        self.assertEqual(self.spend_cap.consume_calls, 0)

    async def _error_for(self, client, key) -> str:
        with patch("app.infrastructure.ai.gemini_engine.genai.Client", return_value=client), self.assertLogs(
            "videolens", level="ERROR"
        ):
            await self.use_case.execute("run-1", source_url="https://x.test/v.mp4", gemini_api_key=key)
        return self.runs.runs["run-1"].error

    async def test_a_revoked_key_is_named_too(self) -> None:
        self.assertEqual(await self._error_for(_RefusingClient(403, "x"), BAD_KEY), INVALID_GEMINI_KEY_MESSAGE)

    async def test_another_bad_request_is_not_blamed_on_the_key(self) -> None:
        self.assertEqual(await self._error_for(_RefusingClient(400, "OTHER"), BAD_KEY), GENERIC_FAILURE)

    async def test_the_shared_key_being_refused_is_not_the_callers_problem(self) -> None:
        await self.runs.create("run-1", "client:owner")
        self.assertEqual(await self._error_for(_RefusingClient(), None), GENERIC_FAILURE)


if __name__ == "__main__":
    unittest.main()
