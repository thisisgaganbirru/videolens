import base64
import hashlib
import hmac
import json
import time
import unittest

from app.infrastructure.auth.mcp_assertions import HmacMcpAssertions
from app.infrastructure.config import Settings

SECRET = "s" * 40


def sign(claims, secret: str = SECRET) -> str:
    """What mcp/src/online/assertion.ts writes."""
    raw = claims if isinstance(claims, bytes) else json.dumps(claims).encode()
    signed = "vl_mcp_" + base64.urlsafe_b64encode(raw).rstrip(b"=").decode()
    digest = hmac.new(secret.encode(), signed.encode(), hashlib.sha256).digest()
    return f"{signed}.{base64.urlsafe_b64encode(digest).rstrip(b'=').decode()}"


def claims(**changes) -> dict:
    return {"sub": "user-123", "email": "a@b.test", "exp": int(time.time()) + 60, **changes}


class McpAssertionTests(unittest.TestCase):
    def _verify(self, assertion: str, secret: str = SECRET):
        return HmacMcpAssertions(Settings(_env_file=None, mcp_service_secret=secret)).verify(assertion)

    def test_a_genuine_assertion_names_the_person(self) -> None:
        caller = self._verify(sign(claims()))
        self.assertEqual((caller.subject, caller.email), ("user-123", "a@b.test"))
        self.assertIsNone(self._verify(sign(claims(email=None))).email)

    def test_the_format_matches_the_mcp_servers(self) -> None:
        # The same vector is in mcp/test/online.test.mjs.
        self.assertEqual(
            sign(b'{"sub":"user-123","email":"a@b.test","exp":1800000000}'),
            "vl_mcp_eyJzdWIiOiJ1c2VyLTEyMyIsImVtYWlsIjoiYUBiLnRlc3QiLCJleHAiOjE4MDAwMDAwMDB9"
            ".6wwvK8b0UwEXMlZaB89pSoPEXWjg7mVN6Aq4PkvqQt4",
        )

    def test_everything_else_is_refused(self) -> None:
        good = sign(claims())
        body, _, signature = good.partition(".")
        other = sign(claims(sub="someone-else")).partition(".")[0]
        for name, assertion in {
            "another secret": sign(claims(), "x" * 40),
            "someone else's body": f"{other}.{signature}",
            "no signature": body,
            "empty signature": f"{body}.",
            "expired": sign(claims(exp=int(time.time()) - 60)),
            "far too long lived": sign(claims(exp=int(time.time()) + 3600)),
            "no expiry": sign({"sub": "user-123"}),
            "no subject": sign(claims(sub=" ")),
            "subject not text": sign(claims(sub=7)),
            "not an object": sign([1]),
            "not json": sign(b"\xff\xfe"),
            "not ascii": "vl_mcp_é.é",
            "huge": "vl_mcp_" + "a" * 5000,
        }.items():
            with self.subTest(name):
                self.assertIsNone(self._verify(assertion))

    def test_off_while_the_secret_is_blank(self) -> None:
        self.assertIsNone(self._verify(sign(claims(), ""), ""))
        self.assertIsNone(self._verify(sign(claims()), "  "))

    def test_a_guessable_secret_stops_the_start(self) -> None:
        for secret in ("", SECRET):
            HmacMcpAssertions(Settings(_env_file=None, mcp_service_secret=secret)).validate_configuration()
        with self.assertRaises(RuntimeError) as caught:
            HmacMcpAssertions(Settings(_env_file=None, mcp_service_secret="short")).validate_configuration()
        self.assertNotIn("short", str(caught.exception))
