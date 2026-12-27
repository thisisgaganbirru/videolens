"""One small public page, read through `net.py`'s guard: a link check or a
site's own description of a post. Never media."""

import asyncio
import urllib.request

from .deadline import DownloadDeadline, run_download
from .net import build_public_opener, validate_public_url

_USER_AGENT = "VideoLens/1.0 (+https://github.com/thisisgaganbirru/videolens)"
_FETCH_SECONDS = 8.0
_MAX_PAGE_BYTES = 512 * 1024
_READ_CHUNK_BYTES = 64 * 1024


def _fetch_sync(deadline: DownloadDeadline, url: str) -> tuple[int, str, str, bytes]:
    validate_public_url(url)
    request = urllib.request.Request(
        url, headers={"User-Agent": _USER_AGENT, "Accept": "text/html,application/json;q=0.9,*/*;q=0.5"}
    )
    with build_public_opener().open(request, timeout=min(_FETCH_SECONDS, max(1.0, deadline.remaining))) as response:
        chunks: list[bytes] = []
        total = 0
        read = getattr(response, "read1", None) or response.read
        while total < _MAX_PAGE_BYTES:
            deadline.check()
            chunk = read(_READ_CHUNK_BYTES)
            if not chunk:
                break
            chunks.append(chunk)
            total += len(chunk)
        deadline.check()
        return (
            response.status,
            response.geturl(),
            response.headers.get("Content-Type", ""),
            b"".join(chunks)[:_MAX_PAGE_BYTES],
        )


async def fetch_page(url: str) -> tuple[int, str, str, bytes]:
    """`url` as (status, final address, content type, first 512 KB). Raises
    on an HTTP error status, a private address or a timeout."""
    return await asyncio.wait_for(run_download(_FETCH_SECONDS, _fetch_sync, url), _FETCH_SECONDS + 2)
