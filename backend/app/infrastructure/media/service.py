import asyncio
import dataclasses
import logging
from typing import Protocol

from ...domain.entities import (
    CaptionTrack,
    ListedInstagramReel,
    MediaSlide,
    MediaVisuals,
    RunMedia,
    SavedUpload,
    SourceMetadata,
)
from ...domain.entitlements import MediaLimits
from ...domain.errors import MediaValidationError
from ...domain.ports import UploadedFile
from ..config import Settings
from . import captions, ffmpeg, stills, thumbnails, uploads
from .deadline import start_run_budget
from .resolvers import DirectHttpResolver, ResolverChain, YtDlpResolver

logger = logging.getLogger("videolens")

# Upper bound on the whole poster step, on top of each fetch/ffmpeg call's own
# timeout: it runs alongside the analysis and must never be what a run waits on.
VISUALS_TIMEOUT_SECONDS = 45
# A multi-slide post's per-slide pictures, after the poster and separately
# bounded: build_slide_thumbnails stops itself at its own deadline; this is
# the backstop over that.
SLIDES_TIMEOUT_SECONDS = thumbnails.SLIDE_THUMBNAILS_DEADLINE_SECONDS + 5


_NO_OFFICIAL_VIDEO = "Instagram doesn't offer this reel's video to other apps."


class ListedReels(Protocol):
    """Reels an account lookup listed lately (instagram/lookup_cache.py)."""

    async def listed_reel(self, url: str) -> ListedInstagramReel | None: ...


def _reel_metadata(listed: ListedInstagramReel) -> SourceMetadata:
    """What yt-dlp would have reported for the post, from Meta's own answer."""
    reel = listed.reel
    return SourceMetadata(
        platform="Instagram",
        source_url=reel.url,
        title=f"Video by {listed.username}",
        uploader=listed.username,
        uploader_url=f"https://www.instagram.com/{listed.username}/",
        description=reel.caption,
        upload_date=reel.posted_at.strftime("%Y%m%d") if reel.posted_at else None,
        like_count=reel.like_count,
        view_count=reel.view_count,
        comment_count=reel.comment_count,
    )


class MediaService:
    """MediaProcessor adapter: delegates to the FFmpeg, URL-resolver, and
    upload-handling pieces, each of which owns one part of the media
    lifecycle (validate tools, save/download source, normalize)."""

    def __init__(self, settings: Settings, listed_reels: ListedReels | None = None) -> None:
        self._settings = settings
        # None (tests) = no reel is known, so every link takes the chain.
        self._listed_reels = listed_reels
        self._direct = DirectHttpResolver(settings)
        # Order is the contract. yt-dlp stays first so nothing that works
        # today changes behaviour; direct HTTP only ever runs after it has
        # already failed on a link that names a media file outright.
        self._resolvers = ResolverChain(
            [YtDlpResolver(settings), self._direct]
        )

    def validate_tools(self) -> None:
        ffmpeg.validate_media_tools(self._settings)

    def validate_temp_dir(self) -> None:
        uploads.validate_temp_dir(self._settings)

    def create_run_dir(self, run_id: str) -> str:
        return uploads.create_run_dir(self._settings, run_id)

    def cleanup_run_dir(self, run_id: str) -> None:
        uploads.cleanup_run_dir(self._settings, run_id)

    async def save_upload(
        self, run_id: str, upload: UploadedFile, limits: MediaLimits | None = None
    ) -> SavedUpload:
        return await uploads.save_upload(self._settings, run_id, upload, limits)

    async def enforce_duration_cap(self, run_id: str, path: str, limits: MediaLimits | None = None) -> float:
        return await ffmpeg.enforce_duration_cap(self._settings, run_id, path, limits)

    async def download_url(self, run_id: str, url: str, limits: MediaLimits | None = None) -> SavedUpload:
        # One DOWNLOAD_DEADLINE_SECONDS for the whole run: every route the
        # chain tries, and the caption fallback after them, share it
        # (deadline.py), so together they stay inside the job timeout.
        start_run_budget(self._settings.download_deadline_seconds)
        listed = await self._listed_reels.listed_reel(url) if self._listed_reels is not None else None
        if listed is not None:
            saved = await self._fetch_official(run_id, listed, limits)
            if saved is not None:
                return saved
            if not self._settings.instagram_ytdlp_fallback:
                raise MediaValidationError(_NO_OFFICIAL_VIDEO)
        return await self._resolvers.fetch(run_id, url, limits)

    async def _fetch_official(
        self, run_id: str, listed: ListedInstagramReel, limits: MediaLimits | None
    ) -> SavedUpload | None:
        """The reel's file from Meta's own link, without yt-dlp. None when
        Meta gave no link or it no longer works (it is temporary)."""
        video_url = listed.reel.video_url
        if video_url is None or not self._direct.can_handle(video_url):
            logger.info("Run %s: no usable video link from Meta for this reel", run_id)
            return None
        try:
            saved = await self._direct.fetch(run_id, video_url, limits)
        except MediaValidationError as exc:
            logger.warning("Run %s: Meta's video link failed: %s | %s", run_id, exc, exc.log_detail)
            return None
        logger.info("Run %s: video fetched from Meta's own link", run_id)
        return dataclasses.replace(saved, metadata=_reel_metadata(listed))

    async def fetch_captions(self, url: str, limits: MediaLimits | None = None) -> CaptionTrack | None:
        return await captions.fetch_captions(self._settings, url, limits)

    async def normalize_media(self, src_path: str, run_dir: str) -> str:
        return await ffmpeg.normalize_media(self._settings, src_path, run_dir)

    async def enforce_slides_cap(
        self, run_id: str, slides: tuple[MediaSlide, ...], limits: MediaLimits | None = None
    ) -> float:
        return await ffmpeg.enforce_slides_cap(self._settings, run_id, slides, limits)

    async def normalize_slides(self, slides: tuple[MediaSlide, ...], run_dir: str) -> tuple[MediaSlide, ...]:
        return await ffmpeg.normalize_slides(self._settings, slides, run_dir)

    async def describe_visuals(
        self,
        *,
        media_path: str | None = None,
        thumbnail_urls: tuple[str, ...] = (),
        width: int | None = None,
        height: int | None = None,
        duration_seconds: float | None = None,
        slides: tuple[MediaSlide, ...] = (),
    ) -> MediaVisuals:
        try:
            visuals = await asyncio.wait_for(
                self._describe_visuals(
                    media_path=media_path,
                    thumbnail_urls=thumbnail_urls,
                    width=width,
                    height=height,
                    duration_seconds=duration_seconds,
                ),
                VISUALS_TIMEOUT_SECONDS,
            )
        except asyncio.CancelledError:
            raise
        except Exception:  # noqa: BLE001 - cosmetic; never fail a run over it
            logger.warning("Could not describe media visuals", exc_info=True)
            visuals = MediaVisuals()
        if not slides:
            return visuals
        # After the poster and under their own timeout, so slow slides can
        # only ever cost the slides, never the poster and size.
        try:
            slide_visuals = await asyncio.wait_for(
                thumbnails.build_slide_thumbnails(self._settings, slides),
                SLIDES_TIMEOUT_SECONDS,
            )
        except asyncio.CancelledError:
            raise
        except Exception:  # noqa: BLE001 - cosmetic; never fail a run over it
            logger.warning("Could not make slide thumbnails", exc_info=True)
            return visuals
        return dataclasses.replace(visuals, slides=slide_visuals)

    async def capture_media(
        self,
        *,
        media_path: str,
        duration_seconds: float | None = None,
        slides: tuple[MediaSlide, ...] = (),
    ) -> RunMedia | None:
        return await stills.capture(
            self._settings, media_path=media_path, duration_seconds=duration_seconds, slides=slides
        )

    async def _describe_visuals(
        self,
        *,
        media_path: str | None,
        thumbnail_urls: tuple[str, ...],
        width: int | None,
        height: int | None,
        duration_seconds: float | None,
    ) -> MediaVisuals:
        # The file is the measurement and wins; yt-dlp's reported size is the
        # fallback (and the only source on the captions path, where nothing
        # was downloaded). No video stream and no hint means audio: None.
        probed = await thumbnails.probe_dimensions(self._settings, media_path) if media_path else None
        if probed is not None:
            width, height = probed
        elif width is None or height is None:
            width = height = None
        thumbnail = await thumbnails.build_thumbnail(
            self._settings,
            thumbnail_urls=thumbnail_urls,
            media_path=media_path,
            has_video=probed is not None,
            duration_seconds=duration_seconds,
        )
        return MediaVisuals(thumbnail=thumbnail, width=width, height=height)
