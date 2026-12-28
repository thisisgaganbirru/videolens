import logging

from fastapi import Depends, Header
from starlette.requests import Request

from ...container import container
from ...domain.entities import AuthMethod, Principal
from ...domain.errors import AuthenticationError, ForbiddenError
from ...domain.policies import bearer_credential
from .rate_limiter import client_ip

logger = logging.getLogger(__name__)


async def get_principal(
    request: Request,
    authorization: str = Header(default=""),
    x_client_id: str = Header(default=""),
    x_api_key: str = Header(default=""),
) -> Principal:
    """Resolve who is calling (`IdentifyCallerUseCase`: API key, then bearer
    token, then X-Client-ID). Domain errors map to 400/401/503 in
    `error_handlers.py`.

    The resolved principal is left on `request.state` for the rate limiter:
    slowapi's route decorator checks the limit inside the endpoint call,
    after FastAPI has resolved this dependency, so `rate_limiter.quota_key`
    keys on exactly this principal rather than resolving it a second time.
    """
    principal = await container.identify_caller_use_case.resolve(
        authorization=authorization, api_key=x_api_key, client_id=x_client_id, client_ip=client_ip(request)
    )
    request.state.principal = principal
    return principal


async def get_run_creator(request: Request, principal: Principal = Depends(get_principal)) -> Principal:
    """`get_principal` for `POST /api/runs`, which also leaves on
    `request.state.paid_plan` whether the caller is on the paid plan, so the
    limiter can pick the hourly limit (`rate_limiter.on_paid_plan`). The
    lookup is async and slowapi's hooks are not, hence here. If it fails the
    caller gets the standard limit; admission reads the plan again and
    decides everything else."""
    paid = False
    if principal.authenticated and principal.account_id:
        try:
            paid = (await container.billing.standing(principal.account_id)).paid
        except Exception:  # noqa: BLE001 - never fail a request over which limit applies
            logger.warning("Could not read the plan for the hourly run limit", exc_info=True)
    request.state.paid_plan = paid
    return principal


async def get_optional_signed_in_principal(
    request: Request,
    authorization: str = Header(default=""),
    x_api_key: str = Header(default=""),
) -> Principal | None:
    """The signed-in caller when the request carries a credential (a bearer
    JWT or API key, or `X-Api-Key`), else None. For endpoints anonymous
    callers use too and that need no `X-Client-ID` (`GET /api/free-runs`).
    A credential that does not verify is a 401, exactly as on `/api/me`;
    it is never silently treated as anonymous."""
    if not bearer_credential(authorization) and not x_api_key.strip():
        return None
    principal = await container.identify_caller_use_case.resolve(
        authorization=authorization, api_key=x_api_key, client_ip=client_ip(request)
    )
    request.state.principal = principal
    return principal


async def get_signed_in_principal(principal: Principal = Depends(get_principal)) -> Principal:
    """Any authenticated caller: a signed-in person or an API key."""
    if not principal.authenticated:
        raise AuthenticationError("Sign in to use this.")
    return principal


async def require_person(principal: Principal = Depends(get_principal)) -> Principal:
    """A signed-in person, and only that: anonymous is 401, an API key 403.

    For key management (and, in phase 3, account deletion). An API key is
    authenticated, so `authenticated` alone would let a leaked agent key mint
    more keys; the credential has to be an identity-provider session."""
    if not principal.authenticated:
        raise AuthenticationError("Sign in to use this.")
    if principal.method is not AuthMethod.TOKEN:
        raise ForbiddenError("This needs a signed-in session, not an API key.")
    return principal


async def require_history_reader(principal: Principal = Depends(get_principal)) -> Principal:
    """Who may read saved history: the signed-in person, or an app they
    connected (the online MCP server, docs/mcp-online.md; owner decision
    2026-12-28). An API key is still 403, and deleting is `require_person`."""
    if principal.method is AuthMethod.MCP:
        return principal
    return await require_person(principal)


async def require_person_even_if_deleted(
    request: Request,
    authorization: str = Header(default=""),
    x_client_id: str = Header(default=""),
    x_api_key: str = Header(default=""),
) -> Principal:
    """`require_person`, but an account in the deletion hold gets through
    instead of the 410. For `POST /api/me/restore` only: every other route
    must refuse a held account (docs/backend/saved-history.md)."""
    principal = await container.identify_caller_use_case.resolve(
        authorization=authorization,
        api_key=x_api_key,
        client_id=x_client_id,
        allow_pending_deletion=True,
        client_ip=client_ip(request),
    )
    request.state.principal = principal
    if not principal.authenticated:
        raise AuthenticationError("Sign in to use this.")
    if principal.method is not AuthMethod.TOKEN:
        raise ForbiddenError("This needs a signed-in session, not an API key.")
    return principal
