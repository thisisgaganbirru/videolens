"""A reel an account lookup listed is fetched from Meta's own video link,
with yt-dlp behind it (docs/backend/instagram-accounts.md)."""

import unittest
from datetime import datetime, timezone
from unittest.mock import AsyncMock

from app.domain.entities import InstagramReel, ListedInstagramReel, SavedUpload
from app.domain.errors import MediaValidationError
from app.domain.run_facts import link_platform
from app.infrastructure.config import Settings
from app.infrastructure.media.service import MediaService

REEL = "https://www.instagram.com/reel/A/"
VIDEO = "https://scontent.cdninstagram.com/v/a.mp4?sig=s3cret"
OFFICIAL = SavedUpload(path="/tmp/r/download.mp4", run_dir="/tmp/r", size_bytes=9)
SCRAPED = SavedUpload(path="/tmp/r/source.mp4", run_dir="/tmp/r")


class OfficialReelVideoTests(unittest.IsolatedAsyncioTestCase):
    def _service(self, *, listed: bool = True, video_url: str | None = VIDEO, fallback: bool = True) -> MediaService:
        reel = InstagramReel(
            url=REEL,
            video_url=video_url,
            caption="New drop",
            posted_at=datetime(2026, 12, 1, tzinfo=timezone.utc),
            view_count=900,
            like_count=30,
            comment_count=4,
        )
        reels = AsyncMock()
        reels.listed_reel.return_value = ListedInstagramReel(username="acme", reel=reel) if listed else None
        service = MediaService(Settings(_env_file=None, instagram_ytdlp_fallback=fallback), listed_reels=reels)
        service._direct.fetch = AsyncMock(return_value=OFFICIAL)
        service._resolvers.fetch = AsyncMock(return_value=SCRAPED)
        return service

    async def test_metas_link_is_used_and_ytdlp_is_not(self) -> None:
        service = self._service()
        saved = await service.download_url("run-1", REEL)
        self.assertEqual(service._direct.fetch.await_args.args[:2], ("run-1", VIDEO))
        service._resolvers.fetch.assert_not_awaited()
        self.assertEqual((saved.path, saved.size_bytes), (OFFICIAL.path, 9))

    async def test_the_run_keeps_the_posts_details_and_never_the_signed_link(self) -> None:
        metadata = (await self._service().download_url("run-1", REEL)).metadata
        self.assertEqual(link_platform(metadata.platform, metadata.source_url), "instagram")
        self.assertEqual((metadata.source_url, metadata.uploader), (REEL, "acme"))
        self.assertEqual((metadata.description, metadata.upload_date), ("New drop", "20261201"))
        self.assertEqual((metadata.view_count, metadata.like_count, metadata.comment_count), (900, 30, 4))
        self.assertNotIn("s3cret", metadata.model_dump_json())

    async def test_ytdlp_gets_the_reels_address_when_meta_gives_no_usable_link(self) -> None:
        for video_url in (None, "https://scontent.cdninstagram.com/v/a.webm"):
            service = self._service(video_url=video_url)
            self.assertIs(await service.download_url("run-1", REEL), SCRAPED)
            service._direct.fetch.assert_not_awaited()
            self.assertEqual(service._resolvers.fetch.await_args.args[:2], ("run-1", REEL))

    async def test_ytdlp_takes_over_when_metas_link_no_longer_works(self) -> None:
        service = self._service()
        service._direct.fetch.side_effect = MediaValidationError("refused")
        with self.assertLogs("videolens", "WARNING") as logs:
            self.assertIs(await service.download_url("run-1", REEL), SCRAPED)
        self.assertNotIn("s3cret", "".join(logs.output))

    async def test_with_the_fallback_off_the_run_fails_without_ytdlp(self) -> None:
        for video_url, error in ((None, None), (VIDEO, MediaValidationError("refused"))):
            service = self._service(video_url=video_url, fallback=False)
            service._direct.fetch.side_effect = error
            with self.assertRaisesRegex(MediaValidationError, "doesn't offer"):
                await service.download_url("run-1", REEL)
            service._resolvers.fetch.assert_not_awaited()

    async def test_a_link_nobody_looked_up_takes_the_usual_route(self) -> None:
        for fallback in (True, False):
            service = self._service(listed=False, fallback=fallback)
            self.assertIs(await service.download_url("run-1", REEL), SCRAPED)
            service._direct.fetch.assert_not_awaited()


if __name__ == "__main__":
    unittest.main()
