"""The hourly limit on `POST /api/runs` follows the plan: a paid account gets
PAID_RATE_LIMIT_PER_HOUR, everyone else RATE_LIMIT_PER_HOUR."""

import unittest
from types import SimpleNamespace
from unittest.mock import AsyncMock, patch

from starlette.testclient import TestClient

from app.application.create_api_key import CreateApiKeyUseCase
from app.application.identify_caller import IdentifyCallerUseCase
from app.container import container
from app.domain.entities import PlanStanding
from app.infrastructure.persistence.account_directory import InMemoryAccountDirectory
from app.infrastructure.persistence.api_key_repository import InMemoryApiKeyRepository
from app.interface.api.app import app
from app.interface.api.rate_limiter import limiter

TOKEN = {"Authorization": "Bearer eyJhbGciOi.payload.signature"}
ANON = {"X-Client-ID": "test-client-0123456789"}
STANDARD = container.settings.rate_limit_per_hour
PAID = container.settings.paid_rate_limit_per_hour


class _Verifier:
    def decode(self, token: str) -> dict:
        return {"sub": "user-123", "email": "a@b.test", "role": "authenticated"}


class RunRateLimitTests(unittest.TestCase):
    def setUp(self) -> None:
        directory, keys = InMemoryAccountDirectory(), InMemoryApiKeyRepository()
        self.standing = AsyncMock(return_value=PlanStanding())
        create_run = SimpleNamespace(
            execute=AsyncMock(return_value=SimpleNamespace(run_id="run-1", status="queued"))
        )
        patcher = patch.multiple(
            container,
            identify_caller_use_case=IdentifyCallerUseCase(
                accounts=directory, api_keys=keys, verifier=_Verifier(), allow_anonymous=True
            ),
            create_api_key_use_case=CreateApiKeyUseCase(api_keys=keys, accounts=directory, max_active=2),
            create_run_use_case=create_run,
            billing=SimpleNamespace(standing=self.standing),
        )
        patcher.start()
        self.addCleanup(patcher.stop)
        limiter.reset()
        self.addCleanup(limiter.reset)
        self.client = TestClient(app)

    def _run(self, headers: dict = TOKEN):
        return self.client.post(
            "/api/runs", headers=headers, data={"accept_terms": "true", "url": "https://example.com/v"}
        )

    def _accepted(self, headers: dict = TOKEN) -> int:
        """Runs accepted before the first 429."""
        for count in range(PAID + 1):
            response = self._run(headers)
            if response.status_code == 429:
                self.assertGreater(int(response.headers["Retry-After"]), 0)
                return count
            self.assertEqual(response.status_code, 202, response.text)
        self.fail("never limited")

    def test_the_paid_limit_is_the_higher_one(self) -> None:
        self.assertGreater(PAID, STANDARD)
        self.assertGreaterEqual(PAID, container.settings.paid_runs_per_day)

    def test_a_paid_account_gets_the_paid_limit(self) -> None:
        self.standing.return_value = PlanStanding(complimentary=True)
        self.assertEqual(self._accepted(), PAID)

    def test_a_paid_accounts_api_key_shares_that_limit(self) -> None:
        self.standing.return_value = PlanStanding(complimentary=True)
        secret = self.client.post("/api/keys", headers=TOKEN, json={"name": "mcp"}).json()["secret"]
        self.assertEqual(self._accepted({"X-Api-Key": secret}), PAID)
        self.assertEqual(self._run().status_code, 429)

    def test_a_free_account_keeps_the_standard_limit(self) -> None:
        self.assertEqual(self._accepted(), STANDARD)

    def test_an_anonymous_caller_keeps_the_standard_limit_with_no_plan_lookup(self) -> None:
        self.assertEqual(self._accepted(ANON), STANDARD)
        self.standing.assert_not_awaited()

    def test_a_failed_plan_lookup_means_the_standard_limit(self) -> None:
        self.standing.side_effect = RuntimeError("database down")
        with self.assertLogs("app.interface.api.dependencies", "WARNING"):
            self.assertEqual(self._accepted(), STANDARD)


if __name__ == "__main__":
    unittest.main()
