import asyncio
import hashlib
import hmac
import io
import json
import unittest
import urllib.error
from unittest.mock import patch
from urllib.parse import parse_qs, urlsplit

from app.domain.errors import InstagramAccountNotFoundError, InstagramAccountsError, InstagramBusyError
from app.infrastructure.config import Settings
from app.infrastructure.instagram.graph_accounts import GraphInstagramAccounts, _RefuseRedirects

TOKEN = "fake-token-for-tests"
APP_SECRET = "fake-app-secret-for-tests"


def _post(code: str, kind: str = "REELS", **extra) -> dict:
    return {"permalink": f"https://www.instagram.com/reel/{code}/", "media_product_type": kind, **extra}


def _payload(posts: list, after: str | None = None) -> dict:
    media: dict = {"data": posts}
    if after:
        media["paging"] = {"cursors": {"after": after}}
    return {"business_discovery": {"media": media, "id": "1"}, "id": "2"}


def _http_error(status: int, error: object) -> urllib.error.HTTPError:
    body = json.dumps({"error": error}).encode()
    return urllib.error.HTTPError("https://graph.facebook.com/x", status, "Bad", {}, io.BytesIO(body))


class GraphInstagramAccountsTests(unittest.TestCase):
    def _adapter(self, **overrides) -> GraphInstagramAccounts:
        values = {"instagram_graph_token": TOKEN, "instagram_business_user_id": "178400", **overrides}
        return GraphInstagramAccounts(Settings(_env_file=None, **values))

    def _fetch(self, adapter, *, body: object = None, raises: Exception | None = None, cursor=None):
        """(page, the request sent)"""
        reply = {"side_effect": raises} if raises else {"return_value": io.BytesIO(json.dumps(body).encode())}
        with patch.object(adapter._opener, "open", **reply) as opened:
            page = asyncio.run(adapter.recent_reels("acme", posts=25, cursor=cursor))
        return page, opened.call_args.args[0]

    def test_is_off_until_token_and_numeric_user_id_are_set(self) -> None:
        self.assertTrue(self._adapter().enabled)
        self.assertFalse(self._adapter(instagram_graph_token="").enabled)
        self.assertFalse(self._adapter(instagram_business_user_id="").enabled)
        self.assertFalse(self._adapter(instagram_business_user_id="me/../x").enabled)

    def test_keeps_reels_only_and_maps_their_numbers(self) -> None:
        reel = _post(
            "A", caption="Hi", timestamp="2026-12-01T10:00:00+0000", view_count=9, like_count=3, comments_count=1
        )
        page, _ = self._fetch(self._adapter(), body=_payload([reel, _post("B", kind="FEED"), _post("C")], "NEXT"))
        self.assertEqual([item.url[-2:] for item in page.items], ["A/", "C/"])
        first = page.items[0]
        self.assertEqual((first.caption, first.view_count, first.like_count, first.comment_count), ("Hi", 9, 3, 1))
        self.assertEqual(first.posted_at.isoformat(), "2026-12-01T10:00:00+00:00")
        self.assertIsNone(page.items[1].like_count)
        self.assertEqual(page.next_cursor, "NEXT")

    def test_drops_links_off_instagram_and_survives_odd_shapes(self) -> None:
        bad = {"permalink": "https://www.instagram.com.evil.test/reel/A/", "media_product_type": "REELS"}
        page, _ = self._fetch(self._adapter(), body=_payload([bad, None, {"media_product_type": "REELS"}]))
        self.assertEqual((page.items, page.next_cursor), ([], None))
        self.assertEqual(self._fetch(self._adapter(), body={"id": "2"})[0].items, [])

    def test_video_link_is_optional_and_only_from_metas_cdn(self) -> None:
        good = "https://scontent-a.cdninstagram.com/o1/v/x.mp4?oe=1"
        bad = ["http://scontent-a.cdninstagram.com/x.mp4", "https://cdninstagram.com.evil.test/x.mp4", "https://[", 7]
        posts = [_post("A", media_url=good), _post("B"), *(_post("C", media_url=url) for url in bad)]
        page, request = self._fetch(self._adapter(), body=_payload(posts))
        self.assertEqual([item.video_url for item in page.items], [good, None, None, None, None, None])
        self.assertIn("media_url", request.full_url)

    def test_the_token_is_in_the_header_and_never_in_the_url(self) -> None:
        _, request = self._fetch(self._adapter(meta_app_secret=APP_SECRET), body=_payload([]), cursor="ABC")
        self.assertEqual(request.get_header("Authorization"), f"Bearer {TOKEN}")
        self.assertNotIn(TOKEN, request.full_url)
        self.assertNotIn(APP_SECRET, request.full_url)
        query = parse_qs(urlsplit(request.full_url).query)
        self.assertIn("business_discovery.username(acme){media.limit(25).after(ABC){permalink,", query["fields"][0])
        proof = hmac.new(APP_SECRET.encode(), TOKEN.encode(), hashlib.sha256).hexdigest()
        self.assertEqual(query["appsecret_proof"], [proof])

    def test_redirects_are_refused(self) -> None:
        self.assertIsNone(_RefuseRedirects().redirect_request(None, None, 302, "", {}, "https://evil.test/"))
        adapter = self._adapter()
        redirects = [h for h in adapter._opener.handlers if hasattr(h, "redirect_request")]
        self.assertEqual([type(h) for h in redirects], [_RefuseRedirects])

    def test_maps_metas_errors(self) -> None:
        cases = [
            (400, {"code": 110, "error_subcode": 2207013}, InstagramAccountNotFoundError),
            (400, {"code": 4}, InstagramBusyError),
            (429, None, InstagramBusyError),
            (401, {"code": 190, "message": f"bad {TOKEN}"}, InstagramAccountsError),
        ]
        for status, error, expected in cases:
            with self.subTest(status=status, error=error), self.assertRaises(InstagramAccountsError) as caught:
                self._fetch(self._adapter(), raises=_http_error(status, error))
            self.assertIs(type(caught.exception), expected)
            self.assertNotIn(TOKEN, f"{caught.exception} {caught.exception.log_detail}")

    def test_network_failure_and_non_json_are_unavailable(self) -> None:
        with self.assertRaises(InstagramAccountsError):
            self._fetch(self._adapter(), raises=urllib.error.URLError("down"))
        with self.assertRaises(InstagramAccountsError):
            self._fetch(self._adapter(), body=["not an object"])

    def test_printing_the_settings_hides_the_secrets(self) -> None:
        settings = Settings(_env_file=None, instagram_graph_token=TOKEN, meta_app_secret=APP_SECRET)
        self.assertNotIn(TOKEN, repr(settings))
        self.assertNotIn(APP_SECRET, repr(settings))


if __name__ == "__main__":
    unittest.main()
