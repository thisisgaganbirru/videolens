"""`YoutubeLinks` adapter: what a run needs to know about a YouTube video that
Gemini reads from its address, with nothing downloaded
(`docs/backend/youtube-links.md`). Title, channel and poster come from
YouTube's public oEmbed endpoint, which needs no key.
"""

import json
import logging
from typing import Awaitable, Callable, Optional
from urllib.parse import quote

from ...domain.entities import LinkDetails, SourceMetadata
from ...domain.entitlements import MediaLimits
from ...domain.resource_links import youtube_watch_url
from ..config import Settings
from .limits import effective_limits
from .page_fetch import fetch_page

logger = logging.getLogger("videolens")

Fetch = Callable[[str], Awaitable[tuple[int, str, str, bytes]]]


class YoutubeLinks:
    def __init__(self, settings: Settings, fetch: Optional[Fetch] = None) -> None:
        self._settings = settings
        self._fetch = fetch or fetch_page

    def limits(self, limits: MediaLimits | None) -> MediaLimits:
        return effective_limits(self._settings, limits)

    async def details(self, video_id: str, source_url: str) -> LinkDetails:
        poster = (f"https://i.ytimg.com/vi/{video_id}/hqdefault.jpg",)
        title = uploader = uploader_url = None
        try:
            _, _, _, body = await self._fetch(
                "https://www.youtube.com/oembed?format=json&url=" + quote(youtube_watch_url(video_id), safe="")
            )
            data = json.loads(body.decode("utf-8", errors="ignore"))
            title = _text(data.get("title"))
            uploader = _text(data.get("author_name"))
            uploader_url = _text(data.get("author_url"))
        except Exception as exc:  # noqa: BLE001 - context only; the analysis runs without it
            logger.info("YouTube gave no details for a video: %s", type(exc).__name__)
        return LinkDetails(
            # The platform name yt-dlp reports, which the clients already know.
            metadata=SourceMetadata(
                platform="Youtube",
                source_url=source_url,
                title=title,
                uploader=uploader,
                uploader_url=uploader_url,
            ),
            thumbnail_urls=poster,
        )


def _text(value: object) -> Optional[str]:
    return (value.strip() or None) if isinstance(value, str) else None
