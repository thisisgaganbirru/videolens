import os
import tempfile
import unittest
from datetime import date
from unittest.mock import patch

from app.domain.entities import CapabilityState
from app.infrastructure.config import Settings
from app.infrastructure.health.probes import (
    AnalysisEngineProbe,
    AuthProbe,
    DailyBudgetProbe,
    DatabaseProbe,
    ObjectStoreProbe,
    RunStoreProbe,
    UrlDownloadProbe,
)


class FakeRunRepository:
    def __init__(self, reachable: bool = True) -> None:
        self.reachable = reachable
        self.pings = 0

    async def ping(self) -> bool:
        self.pings += 1
        return self.reachable


class FakeObjectStore:
    def __init__(self, *, enabled: bool, error: Exception | None = None) -> None:
        self.enabled = enabled
        self.error = error
        self.checks = 0

    async def check_bucket(self) -> None:
        self.checks += 1
        if self.error:
            raise self.error


class FakeSpendCap:
    def __init__(self, remaining_runs: int | None) -> None:
        self._remaining = remaining_runs

    async def remaining(self) -> int | None:
        return self._remaining


class RunStoreProbeTests(unittest.IsolatedAsyncioTestCase):
    async def test_local_mode_is_ok_but_explicitly_not_probed(self) -> None:
        runs = FakeRunRepository()
        capability = await RunStoreProbe(runs, distributed=False).check()

        self.assertEqual(capability.state, CapabilityState.OK)
        self.assertFalse(capability.probed)
        self.assertIn("lost if the server restarts", capability.detail)
        # ping() returns True unconditionally in local mode, so calling it
        # would have produced a green light that proves nothing.
        self.assertEqual(runs.pings, 0)

    async def test_distributed_mode_actually_pings(self) -> None:
        runs = FakeRunRepository()
        capability = await RunStoreProbe(runs, distributed=True).check()

        self.assertEqual(capability.state, CapabilityState.OK)
        self.assertTrue(capability.probed)
        self.assertEqual(runs.pings, 1)

    async def test_unreachable_redis_is_unavailable(self) -> None:
        capability = await RunStoreProbe(FakeRunRepository(reachable=False), distributed=True).check()

        self.assertEqual(capability.state, CapabilityState.UNAVAILABLE)


class ObjectStoreProbeTests(unittest.IsolatedAsyncioTestCase):
    async def test_unconfigured_storage_is_disabled_not_broken(self) -> None:
        storage = FakeObjectStore(enabled=False)
        capability = await ObjectStoreProbe(storage).check()

        self.assertEqual(capability.state, CapabilityState.DISABLED)
        self.assertFalse(capability.probed)
        self.assertEqual(storage.checks, 0)

    async def test_configured_storage_is_contacted(self) -> None:
        storage = FakeObjectStore(enabled=True)
        capability = await ObjectStoreProbe(storage).check()

        self.assertEqual(capability.state, CapabilityState.OK)
        self.assertTrue(capability.probed)
        self.assertEqual(storage.checks, 1)

    async def test_unreachable_bucket_is_unavailable_without_leaking_the_error(self) -> None:
        storage = FakeObjectStore(
            enabled=True, error=RuntimeError("InvalidAccessKeyId AKIAsecret endpoint=internal")
        )
        capability = await ObjectStoreProbe(storage).check()

        self.assertEqual(capability.state, CapabilityState.UNAVAILABLE)
        self.assertNotIn("AKIAsecret", capability.detail)
        # The operator half names the failure by class only, since the
        # message of a non-S3 error can carry the endpoint.
        self.assertEqual(capability.log_detail, "head_bucket failed: RuntimeError")

    async def test_an_s3_error_reports_its_code_and_status_to_the_operator(self) -> None:
        error = Exception("An error occurred (403) when calling the HeadBucket operation")
        error.response = {
            "Error": {"Code": "403", "Message": "Forbidden"},
            "ResponseMetadata": {"HTTPStatusCode": 403},
        }
        storage = FakeObjectStore(enabled=True, error=error)

        with self.assertLogs("videolens", level="WARNING") as logs:
            capability = await ObjectStoreProbe(storage).check()

        self.assertEqual(capability.state, CapabilityState.UNAVAILABLE)
        self.assertEqual(capability.detail, "Upload storage is unreachable.")
        self.assertEqual(capability.log_detail, "head_bucket failed: 403 (HTTP 403)")
        self.assertIn("Object storage probe failed", logs.output[0])


class UrlDownloadProbeTests(unittest.IsolatedAsyncioTestCase):
    def _settings(self, **overrides) -> Settings:
        return Settings(gemini_api_key="k", **overrides)

    async def test_reports_the_ytdlp_version(self) -> None:
        capability = await UrlDownloadProbe(self._settings()).check()

        # The build string is operator detail and must not be in the response.
        self.assertNotIn("yt-dlp", capability.detail)
        self.assertIn("yt-dlp", capability.log_detail)
        self.assertTrue(capability.probed)

    async def test_no_cookies_configured_is_still_ok_but_says_so(self) -> None:
        capability = await UrlDownloadProbe(self._settings(), today=date(2000, 1, 1)).check()

        self.assertEqual(capability.state, CapabilityState.OK)
        self.assertIn("behind a login will fail", capability.detail)
        self.assertIn("no cookies configured", capability.log_detail)

    async def test_reports_instagram_impersonation(self) -> None:
        capability = await UrlDownloadProbe(self._settings(), today=date(2000, 1, 1)).check()

        self.assertIn("Instagram impersonation available", capability.log_detail)

    async def test_missing_impersonation_degrades_the_capability(self) -> None:
        with patch("app.infrastructure.health.probes._instagram_impersonation_available", return_value=False):
            capability = await UrlDownloadProbe(self._settings(), today=date(2000, 1, 1)).check()

        self.assertEqual(capability.state, CapabilityState.DEGRADED)
        self.assertIn("Instagram links may be blocked", capability.detail)
        self.assertIn("curl_cffi", capability.log_detail)

    async def test_a_missing_cookie_file_degrades_the_capability(self) -> None:
        settings = self._settings(ytdlp_cookies_file="/nope/cookies.txt")
        capability = await UrlDownloadProbe(settings, today=date(2000, 1, 1)).check()

        self.assertEqual(capability.state, CapabilityState.DEGRADED)
        self.assertIn("behind a login will fail", capability.detail)
        self.assertIn("missing", capability.log_detail)

    async def test_a_present_cookie_file_is_ok(self) -> None:
        with tempfile.NamedTemporaryFile(suffix=".txt", delete=False) as handle:
            handle.write(b"# Netscape HTTP Cookie File\n")
            path = handle.name
        try:
            settings = self._settings(ytdlp_cookies_file=path)
            capability = await UrlDownloadProbe(settings, today=date(2000, 1, 1)).check()

            self.assertEqual(capability.state, CapabilityState.OK)
            self.assertIn("cookie file present", capability.log_detail)
        finally:
            os.unlink(path)

    async def test_configuring_both_cookie_sources_degrades_the_capability(self) -> None:
        settings = self._settings(
            ytdlp_cookies_file="/nope/cookies.txt", ytdlp_cookies_from_browser="chrome"
        )
        capability = await UrlDownloadProbe(settings, today=date(2000, 1, 1)).check()

        self.assertEqual(capability.state, CapabilityState.DEGRADED)
        self.assertIn("conflicting cookie sources", capability.log_detail)
        # Operator config must never reach a screen.
        self.assertNotIn("YTDLP", capability.detail)
        self.assertNotIn("cookie", capability.detail.lower())

    async def test_a_stale_ytdlp_build_degrades_the_capability(self) -> None:
        # Far-future "today" makes whatever version is installed look ancient.
        capability = await UrlDownloadProbe(self._settings(), today=date(2099, 1, 1)).check()

        self.assertEqual(capability.state, CapabilityState.DEGRADED)
        self.assertIn("stale", capability.log_detail)


class AnalysisEngineProbeTests(unittest.IsolatedAsyncioTestCase):
    async def test_a_configured_key_is_ok_but_marked_unprobed(self) -> None:
        capability = await AnalysisEngineProbe(Settings(gemini_api_key="k")).check()

        self.assertEqual(capability.state, CapabilityState.OK)
        # Verifying the key means spending a request, so this must never
        # claim to have checked it.
        self.assertFalse(capability.probed)
        self.assertIn("Not verified", capability.detail)
        self.assertNotIn("gemini", capability.detail.lower())

    async def test_a_missing_key_is_degraded_because_byok_still_works(self) -> None:
        capability = await AnalysisEngineProbe(Settings(gemini_api_key="")).check()

        self.assertEqual(capability.state, CapabilityState.DEGRADED)
        self.assertIn("bring their own key", capability.detail)
        self.assertNotIn("X-Gemini-Api-Key", capability.detail)

    async def test_never_includes_the_key_itself(self) -> None:
        capability = await AnalysisEngineProbe(Settings(gemini_api_key="AIzaSecretValue")).check()

        self.assertNotIn("AIzaSecretValue", capability.detail)


class DailyBudgetProbeTests(unittest.IsolatedAsyncioTestCase):
    async def test_reports_remaining_runs(self) -> None:
        capability = await DailyBudgetProbe(FakeSpendCap(17)).check()

        self.assertEqual(capability.state, CapabilityState.OK)
        # The live count is a cost-exhaustion oracle - it tells an attacker
        # exactly how much budget is left to burn. Log only.
        self.assertNotIn("17", capability.detail)
        self.assertIn("17", capability.log_detail)

    async def test_an_exhausted_budget_is_unavailable(self) -> None:
        capability = await DailyBudgetProbe(FakeSpendCap(0)).check()

        self.assertEqual(capability.state, CapabilityState.UNAVAILABLE)
        self.assertIn("Bring-your-own-key", capability.detail)

    async def test_no_cap_configured_is_disabled(self) -> None:
        capability = await DailyBudgetProbe(FakeSpendCap(None)).check()

        self.assertEqual(capability.state, CapabilityState.DISABLED)



class FakeVerifier:
    def __init__(self, *, configured: bool, keys: int = 1, error: Exception | None = None) -> None:
        self.configured = configured
        self.keys = keys
        self.error = error
        self.fetches = 0

    def fetch_key_count(self) -> int:
        self.fetches += 1
        if self.error:
            raise self.error
        return self.keys


class AuthProbeTests(unittest.IsolatedAsyncioTestCase):
    async def test_unconfigured_is_disabled_without_a_fetch(self) -> None:
        verifier = FakeVerifier(configured=False)
        capability = await AuthProbe(verifier).check()
        self.assertEqual(capability.name, "auth")
        self.assertEqual(capability.state, CapabilityState.DISABLED)
        self.assertFalse(capability.probed)
        self.assertEqual(verifier.fetches, 0)

    async def test_reachable_key_set_is_ok(self) -> None:
        capability = await AuthProbe(FakeVerifier(configured=True, keys=2)).check()
        self.assertEqual(capability.state, CapabilityState.OK)
        self.assertTrue(capability.probed)

    async def test_unreachable_or_empty_key_set_is_degraded(self) -> None:
        for verifier in (FakeVerifier(configured=True, error=OSError("boom")), FakeVerifier(configured=True, keys=0)):
            with self.subTest(keys=verifier.keys, error=verifier.error):
                capability = await AuthProbe(verifier).check()
                self.assertEqual(capability.state, CapabilityState.DEGRADED)
                self.assertTrue(capability.probed)
                self.assertNotIn("boom", capability.detail)


class FakeDatabase:
    def __init__(self, *, enabled: bool, error: Exception | None = None) -> None:
        self.enabled = enabled
        self.error = error
        self.pings = 0

    async def ping(self) -> bool:
        self.pings += 1
        if self.error:
            raise self.error
        return True


class DatabaseProbeTests(unittest.IsolatedAsyncioTestCase):
    async def test_no_database_url_is_disabled_without_a_query(self) -> None:
        for distributed in (True, False):
            with self.subTest(distributed=distributed):
                database = FakeDatabase(enabled=False)
                capability = await DatabaseProbe(database, distributed=distributed).check()
                self.assertEqual(capability.name, "database")
                self.assertEqual(capability.state, CapabilityState.DISABLED)
                self.assertFalse(capability.probed)
                self.assertEqual(database.pings, 0)

    async def test_select_one_answering_is_ok(self) -> None:
        database = FakeDatabase(enabled=True)
        capability = await DatabaseProbe(database, distributed=True).check()
        self.assertEqual(capability.state, CapabilityState.OK)
        self.assertTrue(capability.probed)
        self.assertEqual(database.pings, 1)

    async def test_a_failed_query_is_degraded_and_leaks_nothing(self) -> None:
        database = FakeDatabase(enabled=True, error=OSError("db.abc.supabase.co refused"))
        with self.assertLogs("videolens", level="WARNING"):
            capability = await DatabaseProbe(database, distributed=True).check()
        # Degraded, like auth: anonymous use still works.
        self.assertEqual(capability.state, CapabilityState.DEGRADED)
        self.assertTrue(capability.probed)
        self.assertNotIn("supabase.co", capability.detail)
        self.assertEqual(capability.log_detail, "SELECT 1 failed: OSError")


if __name__ == "__main__":
    unittest.main()
