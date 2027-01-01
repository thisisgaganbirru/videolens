import logging
from contextlib import asynccontextmanager
from typing import AsyncIterator

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from slowapi.errors import RateLimitExceeded
from slowapi.middleware import SlowAPIMiddleware
from starlette.requests import Request

from ...container import container
from ...domain.errors import RateLimitedError
from ...infrastructure.logging_config import configure_logging
from .body_limit import BodySizeLimitMiddleware
from .error_handlers import register_error_handlers, retry_after_headers
from .rate_limiter import limiter, retry_after_seconds
from .routes import router
from .security_headers import SecurityHeadersMiddleware
from ..startup import API, validate_startup

configure_logging()
logger = logging.getLogger(__name__)


@asynccontextmanager
async def lifespan(app: FastAPI) -> AsyncIterator[None]:
    await validate_startup(container, API)
    try:
        yield
    finally:
        await container.close()


async def _rate_limited(request: Request, exc: Exception) -> JSONResponse:
    """slowapi's stock handler answers `{"error": ...}`, but every other error
    in this API answers `{"detail": ...}` and that is the key the frontend
    reads - so a rate-limited caller used to be shown the bare fallback
    "Could not create run (429)" instead of anything about rate limiting.

    Translated into the domain's RateLimitedError so the 429 is built the same
    way as every other error, `Retry-After` included (seconds until the
    limiter's window frees; the frontend words the wait from it)."""
    error = RateLimitedError(
        "You're going a bit fast. Wait a minute and try again.",
        retry_after_seconds=retry_after_seconds(request),
    )
    return JSONResponse(status_code=429, content={"detail": str(error)}, headers=retry_after_headers(error))


# The generated API description and its pages are for local work only: a
# deployment (REDIS_URL set) serves none of them (the pages load from it).
app = FastAPI(
    title="VideoLens AI",
    lifespan=lifespan,
    openapi_url=None if container.settings.queue_enabled else "/openapi.json",
)
app.state.limiter = limiter
app.add_exception_handler(RateLimitExceeded, _rate_limited)
app.add_middleware(SlowAPIMiddleware)
# Inside CORS (added before it), so a 413 carries the CORS headers the
# frontend needs to read it; outside everything that reads the body.
app.add_middleware(BodySizeLimitMiddleware, upload_max_bytes=container.entitlements.largest_file_size_bytes)
app.add_middleware(
    CORSMiddleware,
    allow_origins=container.settings.allowed_origin_list,
    # DELETE for `DELETE /api/keys/{id}` and `DELETE /api/me`.
    allow_methods=["GET", "POST", "DELETE", "OPTIONS"],
    # Listed explicitly, never "*": `Authorization` (a Supabase session token
    # or a `vl_live_` key) and `X-Api-Key` are credentials, and a wildcard
    # would not cover `Authorization` under the CORS spec anyway.
    allow_headers=[
        "Authorization",
        "Content-Type",
        "X-Api-Key",
        "X-Client-ID",
        "X-Gemini-Api-Key",
        "X-Device-Token",
    ],
    # Not a CORS-safelisted response header: without this a cross-origin
    # fetch (the web app and the Android WebView both are) reads it as null.
    expose_headers=["Retry-After"],
)
# Outermost (added last), so preflights, rate-limit refusals and error
# responses carry the headers too.
app.add_middleware(SecurityHeadersMiddleware)
register_error_handlers(app)
app.include_router(router)
