import base64
import binascii
import hashlib
import hmac
import json
import time

from ...domain.entities import McpCaller
from ...domain.policies import MCP_ASSERTION_PREFIX
from ..config import Settings

MIN_SECRET_LENGTH = 32
_MAX_LENGTH = 2048
# The MCP server signs a fresh one for every request it makes.
_MAX_LIFETIME_SECONDS = 120
_LEEWAY_SECONDS = 30


class HmacMcpAssertions:
    """McpAssertionVerifier adapter: `vl_mcp_<payload>.<HMAC-SHA256(secret,
    prefix + payload)>`, both halves base64url without padding, written by
    `mcp/src/online/assertion.ts`.

    The online MCP server has already verified the person's own access token,
    which is meant for it and never forwarded (the MCP authorization spec
    forbids that), so it vouches for them here with a secret only it and this
    API hold. Off, and every assertion refused, while the secret is blank.
    """

    def __init__(self, settings: Settings) -> None:
        self._secret = settings.mcp_service_secret.strip().encode()

    def validate_configuration(self) -> None:
        if self._secret and len(self._secret) < MIN_SECRET_LENGTH:
            raise RuntimeError(
                f"MCP_SERVICE_SECRET must be at least {MIN_SECRET_LENGTH} characters: whoever guesses it can act "
                "for any account. Leave it blank to turn the online MCP server off."
            )

    def verify(self, assertion: str) -> McpCaller | None:
        if not self._secret or len(assertion) > _MAX_LENGTH or not assertion.startswith(MCP_ASSERTION_PREFIX):
            return None
        signed, dot, signature = assertion.partition(".")
        expected = base64.urlsafe_b64encode(hmac.new(self._secret, signed.encode(), hashlib.sha256).digest())
        if not dot or not hmac.compare_digest(signature.encode(), expected.rstrip(b"=")):
            return None
        try:
            payload = signed.removeprefix(MCP_ASSERTION_PREFIX)
            claims = json.loads(base64.urlsafe_b64decode(payload + "=" * (-len(payload) % 4)))
            subject, email, expires_at = claims["sub"], claims.get("email"), int(claims["exp"])
        except (binascii.Error, ValueError, KeyError, TypeError, AttributeError):
            return None
        now = time.time()
        if not now - _LEEWAY_SECONDS <= expires_at <= now + _MAX_LIFETIME_SECONDS + _LEEWAY_SECONDS:
            return None
        if not isinstance(subject, str) or not subject.strip():
            return None
        return McpCaller(subject=subject.strip(), email=email if isinstance(email, str) and email.strip() else None)
