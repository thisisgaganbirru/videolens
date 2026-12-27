import json
import unittest

from app.infrastructure.config import Settings
from app.infrastructure.media.youtube import YoutubeLinks

SOURCE = "https://youtu.be/Q3ATtqVgZ9Y"


class YoutubeDetailsTests(unittest.IsolatedAsyncioTestCase):
    async def _details(self, fetch):
        return await YoutubeLinks(Settings(_env_file=None), fetch).details("Q3ATtqVgZ9Y", SOURCE)

    async def test_reads_title_and_channel(self) -> None:
        seen = []

        async def fetch(url):
            seen.append(url)
            body = {"title": "Pakodi", "author_name": "reddiefoodie", "author_url": "https://www.youtube.com/@reddiefoodie"}
            return 200, url, "application/json", json.dumps(body).encode()

        details = await self._details(fetch)
        self.assertTrue(seen[0].startswith("https://www.youtube.com/oembed?"))
        self.assertEqual((details.metadata.title, details.metadata.uploader), ("Pakodi", "reddiefoodie"))
        self.assertEqual((details.metadata.platform, details.metadata.source_url), ("Youtube", SOURCE))
        self.assertEqual(details.thumbnail_urls, ("https://i.ytimg.com/vi/Q3ATtqVgZ9Y/hqdefault.jpg",))

    async def test_a_failed_lookup_still_gives_the_poster(self) -> None:
        async def refused(url):
            raise OSError("404")

        async def not_an_object(url):
            return 200, url, "application/json", b"[]"

        for fetch in (refused, not_an_object):
            details = await self._details(fetch)
            self.assertIsNone(details.metadata.title)
            self.assertEqual(len(details.thumbnail_urls), 1)


if __name__ == "__main__":
    unittest.main()
