"""The pictures `GET /api/runs/{id}/media` returns: key frames of a video, or
every slide of a multi-slide post.

Big enough to read a design or a screen from (longest side `MAX_SIDE`), small
enough to hold in the run store for an hour: each JPEG is at most
`MAX_IMAGE_BYTES`, the set at most `BUDGET_BYTES`, and the work stops at
`DEADLINE_SECONDS`. Like the poster, a picture that cannot be made never fails
a run (docs/backend/run-media.md)."""

import asyncio
import logging
from typing import Awaitable, Callable, Optional

from ...domain.entities import MediaSlide, RunImage, RunMedia, RunMediaKind, SlideKind
from ..config import Settings
from .ffmpeg import probe_duration_seconds
from .thumbnails import (
    SLIDE_QUALITY_STEPS,
    encode_thumbnail,
    extract_frame_at,
    probe_dimensions,
    slide_thumbnail,
    to_data_url,
)

logger = logging.getLogger("videolens")

FRAME_COUNT = 6
MAX_SIDE = 1000
SIDE_STEPS = (MAX_SIDE, 720, 480)
MAX_IMAGE_BYTES = 200 * 1024
# The set as data URLs: 20 slides (the downloader's MAX_SLIDES) at a typical
# 110 KB fit. Past it, later pictures are left out.
BUDGET_BYTES = 3_000_000
# Runs alongside FFmpeg normalization and Gemini, which take longer.
DEADLINE_SECONDS = 40


def frame_times(duration_seconds: float) -> tuple[float, ...]:
    """The middle of each of `FRAME_COUNT` equal parts, so the first is past
    a fade-in and the last before an end card's fade-out. Fewer for a clip
    under `FRAME_COUNT` seconds: at most one per second."""
    if duration_seconds <= 0:
        return (0.0,)
    count = max(1, min(FRAME_COUNT, int(duration_seconds)))
    return tuple(round(duration_seconds * (i + 0.5) / count, 2) for i in range(count))


async def capture(
    settings: Settings,
    *,
    media_path: str,
    duration_seconds: Optional[float],
    slides: tuple[MediaSlide, ...],
) -> Optional[RunMedia]:
    """See `MediaProcessor.capture_media`. Never raises, apart from
    cancellation."""
    images: list[RunImage] = []
    kind = RunMediaKind.SLIDES if slides else RunMediaKind.FRAMES
    if slides:
        # Every slide is listed even when its picture is missing, so the
        # numbering always matches the analysis.
        images = [RunImage(index=i, kind=slide.kind) for i, slide in enumerate(slides, start=1)]
    try:
        async with asyncio.timeout(DEADLINE_SECONDS):
            if slides:
                await _fill(images, lambda image: _slide(settings, slides[image.index - 1]))
            elif await probe_dimensions(settings, media_path) is not None:
                if duration_seconds is None:
                    duration_seconds = await probe_duration_seconds(settings, media_path)
                images = [
                    RunImage(index=i, kind=SlideKind.VIDEO, at_seconds=at)
                    for i, at in enumerate(frame_times(duration_seconds), start=1)
                ]
                await _fill(images, lambda image: _frame(settings, media_path, image.at_seconds or 0.0))
    except TimeoutError:
        logger.warning("Run pictures stopped at the %ss deadline", DEADLINE_SECONDS)
    except Exception:  # noqa: BLE001 - never fail a run over its pictures
        logger.warning("Could not make a run's pictures", exc_info=True)
    if not slides:
        images = [image for image in images if image.image is not None]
        for number, image in enumerate(images, start=1):
            image.index = number
    return RunMedia(kind=kind, images=images) if images else None


async def _fill(images: list[RunImage], make: Callable[[RunImage], Awaitable[Optional[bytes]]]) -> None:
    total = 0
    for image in images:
        jpeg = await make(image)
        if jpeg is None:
            continue
        data_url = to_data_url(jpeg)
        if total + len(data_url) > BUDGET_BYTES:
            logger.info("Run pictures stopped at the byte budget (%d of %d)", image.index - 1, len(images))
            return
        total += len(data_url)
        image.image = data_url


async def _slide(settings: Settings, slide: MediaSlide) -> Optional[bytes]:
    return await slide_thumbnail(settings, slide, side_steps=SIDE_STEPS, max_bytes=MAX_IMAGE_BYTES)


async def _frame(settings: Settings, media_path: str, at_seconds: float) -> Optional[bytes]:
    frame = await extract_frame_at(settings, media_path, at_seconds, max_side=MAX_SIDE)
    if frame is None:
        return None
    return await encode_thumbnail(
        settings, frame, side_steps=SIDE_STEPS, quality_steps=SLIDE_QUALITY_STEPS, max_bytes=MAX_IMAGE_BYTES
    )
