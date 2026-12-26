"""A run's pictures (stills.capture): frame times, budget, deadline, and the
real sizes against FFmpeg."""

import asyncio
import base64
import os
import shutil
import subprocess
import tempfile
import unittest
from unittest.mock import AsyncMock, patch

from app.domain.entities import MediaSlide, RunMediaKind, SlideKind
from app.infrastructure.config import Settings
from app.infrastructure.media import stills

SETTINGS = Settings(_env_file=None)
HAS_FFMPEG = bool(shutil.which("ffmpeg") and shutil.which("ffprobe"))
SLIDES = tuple(MediaSlide(path=f"/run/{i}.jpg", kind=SlideKind.IMAGE) for i in range(3))


class FrameTimesTests(unittest.TestCase):
    def test_six_frames_at_the_middle_of_equal_parts(self) -> None:
        self.assertEqual(stills.frame_times(60), (5, 15, 25, 35, 45, 55))

    def test_a_short_clip_gets_at_most_one_a_second(self) -> None:
        self.assertEqual(stills.frame_times(2.0), (0.5, 1.5))
        self.assertEqual(stills.frame_times(0.4), (0.2,))
        self.assertEqual(stills.frame_times(0), (0.0,))


class CaptureSlidesTests(unittest.IsolatedAsyncioTestCase):
    async def _capture(self, **patches):
        with patch.multiple(stills, **patches):
            return await stills.capture(SETTINGS, media_path="/run/0.jpg", duration_seconds=None, slides=SLIDES)

    async def test_a_failed_slide_keeps_its_number(self) -> None:
        media = await self._capture(slide_thumbnail=AsyncMock(side_effect=[b"a", None, b"c"]))
        self.assertEqual(media.kind, RunMediaKind.SLIDES)
        self.assertEqual([(i.index, i.image is not None) for i in media.images], [(1, True), (2, False), (3, True)])

    async def test_the_budget_leaves_later_slides_empty(self) -> None:
        media = await self._capture(slide_thumbnail=AsyncMock(return_value=b"x" * 300), BUDGET_BYTES=500)
        self.assertEqual([i.image is not None for i in media.images], [True, False, False])

    async def test_the_deadline_keeps_what_was_made(self) -> None:
        async def slow(settings, slide, **kwargs):
            if slide.path != "/run/0.jpg":
                await asyncio.sleep(5)
            return b"a"

        with self.assertLogs("videolens", "WARNING"):
            media = await self._capture(slide_thumbnail=slow, DEADLINE_SECONDS=0.05)
        self.assertEqual([i.image is not None for i in media.images], [True, False, False])


@unittest.skipUnless(HAS_FFMPEG, "ffmpeg is not installed")
class RealFfmpegTests(unittest.IsolatedAsyncioTestCase):
    def setUp(self) -> None:
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.dir = directory.name

    def _make(self, name: str, *args: str) -> str:
        path = os.path.join(self.dir, name)
        subprocess.run(["ffmpeg", "-loglevel", "error", "-y", *args, path], check=True)
        return path

    def _size(self, data_url: str) -> tuple[str, int]:
        jpeg = base64.b64decode(data_url.removeprefix("data:image/jpeg;base64,"))
        out = subprocess.run(
            ["ffprobe", "-v", "error", "-show_entries", "stream=width,height", "-of", "csv=p=0:s=x", "-"],
            input=jpeg, check=True, capture_output=True,
        )
        return out.stdout.decode().strip(), len(jpeg)

    async def test_a_portrait_video_gives_different_frames_in_time_order(self) -> None:
        video = self._make("v.mp4", "-f", "lavfi", "-i", "testsrc2=d=12:s=1080x1920:r=10", "-pix_fmt", "yuv420p")
        media = await stills.capture(SETTINGS, media_path=video, duration_seconds=None, slides=())

        self.assertEqual(media.kind, RunMediaKind.FRAMES)
        self.assertEqual([i.at_seconds for i in media.images], [1, 3, 5, 7, 9, 11])
        self.assertEqual([i.index for i in media.images], [1, 2, 3, 4, 5, 6])
        self.assertEqual(len({i.image for i in media.images}), 6)
        for image in media.images:
            dimensions, size = self._size(image.image)
            self.assertIn(dimensions, ("562x1000", "563x1000"))
            self.assertLessEqual(size, stills.MAX_IMAGE_BYTES)

    async def test_a_slide_is_at_most_1000_px_and_never_enlarged(self) -> None:
        big = self._make("big.png", "-f", "lavfi", "-i", "testsrc2=s=1080x1350", "-frames:v", "1")
        small = self._make("small.png", "-f", "lavfi", "-i", "testsrc2=s=300x200", "-frames:v", "1")
        slides = tuple(MediaSlide(path=p, kind=SlideKind.IMAGE) for p in (big, small))
        media = await stills.capture(SETTINGS, media_path=big, duration_seconds=None, slides=slides)
        self.assertEqual([self._size(i.image)[0] for i in media.images], ["800x1000", "300x200"])

    async def test_audio_has_no_pictures(self) -> None:
        audio = self._make("a.mp3", "-f", "lavfi", "-i", "sine=d=2")
        self.assertIsNone(await stills.capture(SETTINGS, media_path=audio, duration_seconds=2.0, slides=()))


if __name__ == "__main__":
    unittest.main()
