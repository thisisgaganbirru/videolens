"""`ResourceLinker` adapter: finds and checks a link for each resource a
result lists (`docs/backend/resource-links.md`).

1. Candidates: one Google-Search-grounded Gemini call for the whole list
   (`GeminiEngine.find_resource_urls`), on the run's own key.
2. Checks, through `media/net.py` like every other outbound fetch:
   - a YouTube video address is canonicalised to its watch URL and checked
     with YouTube's oEmbed endpoint (no key), whose title and channel must
     match the resource;
   - any other address is fetched and its page title (or, for a non-HTML
     file, its address) must match the resource's title.
3. Whatever fails a check, or was never found, gets a search link built
   from the resource's own title and creator.

Never raises: links are a bonus on a run that already has its result.
"""

import asyncio
import html
import json
import logging
import re
import urllib.request
from typing import Awaitable, Callable, Optional
from urllib.parse import quote, urlsplit

from ...domain.entities import AnalysisContext, ReferencedResource, ResourceKind, ResourceLink
from ...domain.resource_links import (
    is_instagram_resource,
    search_link,
    title_match,
    youtube_video_id,
    youtube_watch_url,
)
from ..config import Settings
from ..media.deadline import DownloadDeadline, run_download
from ..media.net import build_public_opener, validate_public_url
from .gemini_engine import GeminiEngine

logger = logging.getLogger(__name__)

_USER_AGENT = "VideoLens/1.0 (+https://github.com/thisisgaganbirru/videolens)"
_FETCH_SECONDS = 8.0
_MAX_PAGE_BYTES = 512 * 1024
_READ_CHUNK_BYTES = 64 * 1024
_CHECK_CONCURRENCY = 4
# A page whose title holds this share of the resource title's words is the
# resource. A YouTube video may pass lower when its channel matches too.
_TITLE_THRESHOLD = 0.6
_TITLE_WITH_CREATOR_THRESHOLD = 0.4
_CREATOR_THRESHOLD = 0.5

_TITLE_TAG = re.compile(r"<title[^>]*>(.*?)</title>", re.IGNORECASE | re.DOTALL)
_OG_TITLE = re.compile(
    r"<meta[^>]+property=[\"']og:title[\"'][^>]+content=[\"']([^\"']*)[\"']", re.IGNORECASE
)

# (url) -> (status, final url, content type, body bytes). Injected in tests.
Fetch = Callable[[str], Awaitable[tuple[int, str, str, bytes]]]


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


async def _fetch(url: str) -> tuple[int, str, str, bytes]:
    return await asyncio.wait_for(run_download(_FETCH_SECONDS, _fetch_sync, url), _FETCH_SECONDS + 2)


def _page_title(body: bytes) -> str:
    text = body.decode("utf-8", errors="ignore")
    titles = [m.group(1) for m in (_OG_TITLE.search(text), _TITLE_TAG.search(text)) if m]
    return html.unescape(" ".join(titles)).strip()


def _on_host(url: str, domain: str) -> bool:
    host = (urlsplit(url).hostname or "").lower()
    return host == domain or host.endswith("." + domain)


class ResourceLinker:
    def __init__(self, settings: Settings, engine: GeminiEngine, fetch: Optional[Fetch] = None) -> None:
        self._settings = settings
        self._engine = engine
        self._fetch = fetch or _fetch

    async def links_for(
        self,
        resources: list[ReferencedResource],
        api_key: str | None = None,
        context: Optional[AnalysisContext] = None,
    ) -> dict[int, ResourceLink]:
        links = {index: search_link(r) for index, r in enumerate(resources, start=1)}
        mode = self._settings.resource_links
        if mode == "off":
            return {}
        if mode == "search" or not resources:
            return links
        try:
            looked_up = resources[: self._settings.resource_links_max]
            if not looked_up:
                return links
            candidates = await self._engine.find_resource_urls(looked_up, api_key=api_key, context=context)
            semaphore = asyncio.Semaphore(_CHECK_CONCURRENCY)

            async def check(index: int, resource: ReferencedResource, url: Optional[str]) -> None:
                if not url:
                    return
                async with semaphore:
                    verified = await self._verify(resource, url)
                if verified is not None:
                    links[index] = verified

            await asyncio.gather(
                *(
                    check(index, resource, url)
                    for index, (resource, url) in enumerate(zip(looked_up, candidates), start=1)
                )
            )
        except Exception:  # noqa: BLE001 - links never fail a run
            logger.warning("Resource linking failed; using search links", exc_info=True)
        found = sum(1 for link in links.values() if link.verified)
        logger.info(
            "Resource links run=%s resources=%d verified=%d",
            context.run_id if context is not None else None,
            len(resources),
            found,
        )
        return links

    async def _verify(self, resource: ReferencedResource, url: str) -> Optional[ResourceLink]:
        try:
            if is_instagram_resource(resource) and not _on_host(url, "instagram.com"):
                # Something on Instagram answered with some other site: not it.
                return None
            video_id = youtube_video_id(url)
            if video_id is not None:
                return await self._verify_youtube(resource, video_id)
            if resource.kind is ResourceKind.YOUTUBE_VIDEO:
                # A YouTube video answered with some other page: not it.
                return None
            return await self._verify_page(resource, url)
        except Exception as exc:  # noqa: BLE001 - a failed check is a search link
            logger.info("Resource link check failed: %s", type(exc).__name__)
            return None

    async def _verify_youtube(self, resource: ReferencedResource, video_id: str) -> Optional[ResourceLink]:
        watch = youtube_watch_url(video_id)
        status, _, _, body = await self._fetch(
            "https://www.youtube.com/oembed?format=json&url=" + quote(watch, safe="")
        )
        if status != 200:
            return None
        data = json.loads(body.decode("utf-8", errors="ignore"))
        title = str(data.get("title") or "")
        author = str(data.get("author_name") or "")
        title_score = title_match(resource.title, title)
        creator_score = title_match(resource.creator or "", author, title) if resource.creator else 0.0
        if title_score >= _TITLE_THRESHOLD or (
            title_score >= _TITLE_WITH_CREATOR_THRESHOLD and creator_score >= _CREATOR_THRESHOLD
        ):
            return ResourceLink(url=watch, label="Watch on YouTube", verified=True)
        return None

    async def _verify_page(self, resource: ReferencedResource, url: str) -> Optional[ResourceLink]:
        status, final_url, content_type, body = await self._fetch(url)
        if status != 200:
            return None
        if is_instagram_resource(resource) and not _on_host(final_url, "instagram.com"):
            return None
        if "html" in content_type.lower():
            evidence = _page_title(body)
        else:
            evidence = ""
        parts = urlsplit(final_url)
        address_words = f"{parts.hostname or ''} {parts.path}".replace("-", " ").replace("_", " ").replace("/", " ")
        if title_match(resource.title, evidence, address_words) < _TITLE_THRESHOLD:
            return None
        if youtube_video_id(final_url) or _on_host(final_url, "youtube.com"):
            label = "Open on YouTube"
        elif _on_host(final_url, "instagram.com"):
            label = "Open on Instagram"
        else:
            label = "Open link"
        return ResourceLink(url=final_url, label=label, verified=True)
