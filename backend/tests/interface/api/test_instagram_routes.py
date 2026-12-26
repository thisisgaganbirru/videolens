"""`GET /api/instagram/accounts/{username}/reels` through FastAPI, with a
fake Instagram source and in-memory identity."""

import unittest
from unittest.mock import patch

from starlette.testclient import TestClient

from app.application.create_api_key import CreateApiKeyUseCase
from app.application.identify_caller import IdentifyCallerUseCase
from app.application.list_account_reels import ListAccountReelsUseCase
from app.container import container
from app.domain.entities import InstagramReel, InstagramReelPage
from app.domain.errors import InstagramAccountNotFoundError, InstagramAccountsError, InstagramBusyError
from app.infrastructure.persistence.account_directory import InMemoryAccountDirectory
from app.infrastructure.persistence.api_key_repository import InMemoryApiKeyRepository
from app.interface.api.app import app
from app.interface.api.rate_limiter import limiter

TOKEN = {"Authorization": "Bearer eyJhbGciOi.payload.signature"}
ANON = {"X-Client-ID": "test-client-0123456789"}
PATH = "/api/instagram/accounts/{}/reels"


class FakeTokenVerifier:
    def decode(self, token: str) -> dict:
        return {"sub": "user-123", "email": "a@b.test", "role": "authenticated"}


class FakeAccounts:
    def __init__(self) -> None:
        self.enabled = True
        self.error: Exception | None = None
        self.calls: list[tuple] = []

    async def recent_reels(self, username: str, *, posts: int, cursor: str | None) -> InstagramReelPage:
        self.calls.append((username, posts, cursor))
        if self.error:
            raise self.error
        return InstagramReelPage(
            username=username, items=[InstagramReel(url="https://www.instagram.com/reel/A/")], next_cursor="N"
        )


class InstagramRoutesTests(unittest.TestCase):
    def setUp(self) -> None:
        directory, keys = InMemoryAccountDirectory(), InMemoryApiKeyRepository()
        self.accounts = FakeAccounts()
        patcher = patch.multiple(
            container,
            identify_caller_use_case=IdentifyCallerUseCase(
                accounts=directory, api_keys=keys, verifier=FakeTokenVerifier(), allow_anonymous=True
            ),
            create_api_key_use_case=CreateApiKeyUseCase(api_keys=keys, accounts=directory, max_active=2),
            list_account_reels_use_case=ListAccountReelsUseCase(accounts=self.accounts),
        )
        patcher.start()
        self.addCleanup(patcher.stop)
        limiter.reset()
        self.addCleanup(limiter.reset)
        self.client = TestClient(app)

    def _get(self, username: str = "acme", query: str = "", headers: dict = TOKEN):
        return self.client.get(PATH.format(username) + query, headers=headers)

    def test_anonymous_is_refused_before_any_lookup(self) -> None:
        self.assertEqual(self._get(headers=ANON).status_code, 401)
        self.assertEqual(self.accounts.calls, [])

    def test_a_person_and_an_api_key_can_list(self) -> None:
        response = self._get("@Acme.Co", "?posts=10&cursor=QWJj")
        self.assertEqual(response.status_code, 200, response.text)
        self.assertEqual(response.json()["items"][0]["url"], "https://www.instagram.com/reel/A/")
        self.assertEqual(self.accounts.calls, [("acme.co", 10, "QWJj")])
        secret = self.client.post("/api/keys", headers=TOKEN, json={"name": "mcp"}).json()["secret"]
        self.assertEqual(self._get(headers={"X-Api-Key": secret}).status_code, 200)

    def test_graph_syntax_in_the_name_or_cursor_is_a_400(self) -> None:
        for name, query in (
            ("a)%7Bid%7D", ""),
            ("acme", "?cursor=a%0A"),
            ("a" * 31, ""),
            ("%D0%B0cme", ""),
            ("acme", "?cursor=x)%7Bid%7D"),
        ):
            with self.subTest(name=name, query=query):
                response = self._get(name, query)
                self.assertEqual(response.status_code, 400, response.text)
                self.assertEqual(response.json()["code"], "invalid_instagram_lookup")
        self.assertEqual(self._get(query="?posts=51").status_code, 422)
        self.assertEqual(self.accounts.calls, [])

    def test_errors_map_to_status_and_code(self) -> None:
        for error, status, code in (
            (InstagramAccountNotFoundError(), 404, "instagram_account_not_found"),
            (InstagramBusyError(), 503, "instagram_busy"),
            (InstagramAccountsError(log_detail="internal words"), 503, "instagram_unavailable"),
        ):
            with self.subTest(code=code):
                self.accounts.error = error
                response = self._get()
                self.assertEqual((response.status_code, response.json()["code"]), (status, code))
                self.assertNotIn("internal words", response.text)
        self.accounts.error = InstagramBusyError()
        self.assertEqual(self._get().headers["Retry-After"], "3600")

    def test_off_is_a_503(self) -> None:
        self.accounts.enabled = False
        response = self._get()
        self.assertEqual((response.status_code, response.json()["code"]), (503, "instagram_disabled"))

    def test_lookups_are_limited_per_account(self) -> None:
        limit = container.settings.instagram_lookups_per_hour
        statuses = [self._get().status_code for _ in range(limit + 1)]
        self.assertEqual(statuses, [200] * limit + [429])


if __name__ == "__main__":
    unittest.main()
