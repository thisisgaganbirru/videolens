import json
import unittest
from types import SimpleNamespace

from app.domain.entities import AnalysisContext, ReferencedResource, ResourceKind, TokenUsage, TokenUsageMeter
from app.infrastructure.ai.gemini_engine import GeminiEngine, _parse_link_answer
from app.infrastructure.ai.resource_linker import ResourceLinker
from app.infrastructure.config import Settings

MVP = ReferencedResource(kind=ResourceKind.YOUTUBE_VIDEO, title="How to Plan an MVP", creator="Michael Seibel")
SELL = ReferencedResource(kind=ResourceKind.YOUTUBE_VIDEO, title="How to Sell", creator="Tyler Bosmeny")
BOOK = ReferencedResource(kind=ResourceKind.BOOK, title="Zero to One", creator="Peter Thiel")


def _settings(**values) -> Settings:
    return Settings(_env_file=None, **{"gemini_api_key": "server-key", "gemini_model": "primary-model", **values})


class _FakeEngine:
    def __init__(self, urls=None, error=None) -> None:
        self.urls = urls or []
        self.error = error
        self.calls: list = []

    async def find_resource_urls(self, resources, api_key=None, context=None):
        self.calls.append((list(resources), api_key))
        if self.error:
            raise self.error
        return self.urls[: len(resources)] + [None] * (len(resources) - len(self.urls))


def _fetcher(pages: dict):
    seen: list[str] = []

    async def fetch(url):
        seen.append(url)
        page = pages.get(url)
        if page is None:
            return (404, url, "text/html", b"")
        if isinstance(page, Exception):
            raise page
        return page

    return fetch, seen


def _oembed(video_id: str) -> str:
    return (
        "https://www.youtube.com/oembed?format=json&url=https%3A%2F%2Fwww.youtube.com%2Fwatch%3Fv%3D" + video_id
    )


def _json(data) -> tuple:
    return (200, "", "application/json", json.dumps(data).encode())


class ResourceLinkerTests(unittest.IsolatedAsyncioTestCase):
    async def test_verified_youtube_link_when_oembed_title_matches(self) -> None:
        engine = _FakeEngine(["https://youtu.be/AAAAAAAAAAA?si=tracking"])
        fetch, seen = _fetcher(
            {_oembed("AAAAAAAAAAA"): _json({"title": "Michael Seibel - How to Plan an MVP", "author_name": "Y Combinator"})}
        )
        links = await ResourceLinker(_settings(), engine, fetch).links_for([MVP], api_key="byok")

        self.assertEqual(links[1].url, "https://www.youtube.com/watch?v=AAAAAAAAAAA")
        self.assertTrue(links[1].verified)
        self.assertEqual(engine.calls[0][1], "byok")
        self.assertEqual(seen, [_oembed("AAAAAAAAAAA")])

    async def test_wrong_video_falls_back_to_a_search_link(self) -> None:
        engine = _FakeEngine(["https://www.youtube.com/watch?v=BBBBBBBBBBB"])
        fetch, _ = _fetcher({_oembed("BBBBBBBBBBB"): _json({"title": "Never Gonna Give You Up", "author_name": "Rick"})})
        links = await ResourceLinker(_settings(), engine, fetch).links_for([MVP])

        self.assertFalse(links[1].verified)
        self.assertTrue(links[1].url.startswith("https://www.youtube.com/results?search_query="))

    async def test_missing_video_and_not_found_fall_back(self) -> None:
        engine = _FakeEngine(["https://www.youtube.com/watch?v=CCCCCCCCCCC", None])
        fetch, _ = _fetcher({})  # oEmbed 404: private, deleted or made up
        links = await ResourceLinker(_settings(), engine, fetch).links_for([MVP, SELL])

        self.assertFalse(links[1].verified)
        self.assertFalse(links[2].verified)

    async def test_lower_title_match_passes_only_when_the_channel_matches(self) -> None:
        talk = ReferencedResource(
            kind=ResourceKind.YOUTUBE_VIDEO, title="Designing the Ideal Bootstrapped Business", creator="Jason Cohen"
        )
        for author, expected in (("Jason Cohen", True), ("Someone Else", False)):
            engine = _FakeEngine(["https://www.youtube.com/watch?v=DDDDDDDDDDD"])
            fetch, _ = _fetcher(
                {_oembed("DDDDDDDDDDD"): _json({"title": "The ideal bootstrapped company", "author_name": author})}
            )
            links = await ResourceLinker(_settings(), engine, fetch).links_for([talk])
            self.assertEqual(links[1].verified, expected, author)

    async def test_youtube_video_answered_with_another_site_is_not_trusted(self) -> None:
        engine = _FakeEngine(["https://blog.test/how-to-plan-an-mvp"])
        fetch, seen = _fetcher({})
        links = await ResourceLinker(_settings(), engine, fetch).links_for([MVP])
        self.assertFalse(links[1].verified)
        self.assertEqual(seen, [])

    async def test_instagram_account_answered_with_youtube_is_not_trusted(self) -> None:
        account = ReferencedResource(kind=ResourceKind.CHANNEL, title="Jane Doe", platform="Instagram")
        page = (200, "https://www.youtube.com/@janedoe", "text/html", b"<title>Jane Doe - YouTube</title>")
        fetch, seen = _fetcher({"https://www.youtube.com/@janedoe": page})
        for url in ("https://www.youtube.com/@janedoe", "https://youtu.be/AAAAAAAAAAA"):
            links = await ResourceLinker(_settings(), _FakeEngine([url]), fetch).links_for([account])
            self.assertFalse(links[1].verified)
            self.assertEqual(links[1].label, "Find on Instagram")
        self.assertEqual(seen, [])

    async def test_instagram_profile_whose_title_matches_is_linked(self) -> None:
        account = ReferencedResource(kind=ResourceKind.CHANNEL, title="Jane Doe", platform="Instagram")
        url = "https://www.instagram.com/janedoe/"
        fetch, _ = _fetcher({url: (200, url, "text/html", b"<title>Jane Doe (@janedoe) - Instagram</title>")})
        links = await ResourceLinker(_settings(), _FakeEngine([url]), fetch).links_for([account])
        self.assertTrue(links[1].verified)
        self.assertEqual((links[1].url, links[1].label), (url, "Open on Instagram"))

    async def test_other_pages_are_checked_by_their_title(self) -> None:
        engine = _FakeEngine(["https://books.test/zero"])
        page = (200, "https://books.test/zero-to-one", "text/html; charset=utf-8",
                b"<html><head><title>Zero to One: Notes on Startups | Books</title></head></html>")
        fetch, _ = _fetcher({"https://books.test/zero": page})
        links = await ResourceLinker(_settings(), engine, fetch).links_for([BOOK])

        self.assertTrue(links[1].verified)
        self.assertEqual(links[1].url, "https://books.test/zero-to-one")
        self.assertEqual(links[1].label, "Open link")

    async def test_page_whose_title_does_not_match_or_fetch_fails_falls_back(self) -> None:
        engine = _FakeEngine(["https://a.test/x", "https://b.test/y"])
        fetch, _ = _fetcher({
            "https://a.test/x": (200, "https://a.test/x", "text/html", b"<title>Cheap watches</title>"),
            "https://b.test/y": OSError("refused"),
        })
        links = await ResourceLinker(_settings(), engine, fetch).links_for([BOOK, BOOK])
        self.assertFalse(links[1].verified)
        self.assertFalse(links[2].verified)

    async def test_engine_failure_gives_search_links(self) -> None:
        engine = _FakeEngine(error=RuntimeError("boom"))
        fetch, _ = _fetcher({})
        links = await ResourceLinker(_settings(), engine, fetch).links_for([MVP, BOOK])
        self.assertEqual(set(links), {1, 2})
        self.assertTrue(links[2].url.startswith("https://www.google.com/search?q="))

    async def test_only_the_first_n_are_looked_up(self) -> None:
        engine = _FakeEngine([])
        fetch, _ = _fetcher({})
        links = await ResourceLinker(_settings(resource_links_max=1), engine, fetch).links_for([MVP, SELL, BOOK])
        self.assertEqual(len(engine.calls[0][0]), 1)
        self.assertEqual(set(links), {1, 2, 3})

    async def test_search_mode_makes_no_call_and_off_gives_nothing(self) -> None:
        engine = _FakeEngine([])
        fetch, _ = _fetcher({})
        links = await ResourceLinker(_settings(resource_links="search"), engine, fetch).links_for([MVP])
        self.assertFalse(links[1].verified)
        self.assertEqual(engine.calls, [])
        self.assertEqual(await ResourceLinker(_settings(resource_links="off"), engine, fetch).links_for([MVP]), {})

    async def test_no_resources_no_call(self) -> None:
        engine = _FakeEngine([])
        fetch, _ = _fetcher({})
        self.assertEqual(await ResourceLinker(_settings(), engine, fetch).links_for([]), {})
        self.assertEqual(engine.calls, [])


class ParseLinkAnswerTests(unittest.TestCase):
    def test_reads_a_fenced_array_and_drops_bad_entries(self) -> None:
        text = '```json\n[{"index": 1, "url": "https://youtu.be/AAAAAAAAAAA"}, {"index": 2, "url": null},' \
               ' {"index": 3, "url": "javascript:alert(1)"}, {"index": 9, "url": "https://x.test"},' \
               ' {"index": true, "url": "https://y.test"}]\n```'
        self.assertEqual(_parse_link_answer(text, 3), ["https://youtu.be/AAAAAAAAAAA", None, None])

    def test_unreadable_answers_are_all_none(self) -> None:
        for text in (None, "", "no idea", "[not json]", '{"index": 1}'):
            self.assertEqual(_parse_link_answer(text, 2), [None, None])


class _Models:
    def __init__(self, outcome) -> None:
        self.outcome = outcome
        self.configs: list = []
        self.contents: list = []

    async def generate_content(self, model, contents, config):
        self.configs.append(config)
        self.contents.append(contents)
        if isinstance(self.outcome, Exception):
            raise self.outcome
        return self.outcome


class FindResourceUrlsTests(unittest.IsolatedAsyncioTestCase):
    def _engine(self, outcome) -> tuple[GeminiEngine, _Models]:
        models = _Models(outcome)
        engine = GeminiEngine(_settings())
        client = SimpleNamespace(aio=SimpleNamespace(models=models))
        engine._get_client = lambda api_key=None: client  # type: ignore[method-assign]
        return engine, models

    async def test_grounded_call_and_usage_counted(self) -> None:
        usage = SimpleNamespace(prompt_token_count=100, candidates_token_count=20, thoughts_token_count=5,
                                cached_content_token_count=None, total_token_count=125, prompt_tokens_details=None)
        response = SimpleNamespace(text='[{"index": 1, "url": "https://youtu.be/AAAAAAAAAAA"}]', usage_metadata=usage)
        engine, models = self._engine(response)
        meter = TokenUsageMeter()

        urls = await engine.find_resource_urls([MVP], context=AnalysisContext(run_id="r", usage=meter))

        self.assertEqual(urls, ["https://youtu.be/AAAAAAAAAAA"])
        self.assertIsNotNone(models.configs[0].tools[0].google_search)
        self.assertIsNone(models.configs[0].response_schema)
        self.assertIn("How to Plan an MVP", models.contents[0][0])
        self.assertEqual(meter.total, TokenUsage(input_tokens=100, output_tokens=25))

    async def test_failure_returns_none_for_each(self) -> None:
        engine, _ = self._engine(RuntimeError("503"))
        self.assertEqual(await engine.find_resource_urls([MVP, SELL]), [None, None])

    async def test_empty_list_makes_no_call(self) -> None:
        engine, models = self._engine(RuntimeError("unused"))
        self.assertEqual(await engine.find_resource_urls([]), [])
        self.assertEqual(models.configs, [])


if __name__ == "__main__":
    unittest.main()


class InstructionTests(unittest.TestCase):
    def test_every_instruction_asks_for_resources_and_markers_and_forbids_made_up_links(self) -> None:
        from app.infrastructure.ai import gemini_engine as g

        for instruction in (g.SYSTEM_INSTRUCTION, g.CAROUSEL_SYSTEM_INSTRUCTION, g.CAPTION_SYSTEM_INSTRUCTION):
            self.assertIn("[[link:N]]", instruction)
            self.assertIn("- resources:", instruction)
            self.assertIn("Never write a web address you did not read or hear in full", instruction)

    def test_every_instruction_wants_english_notes_and_an_original_transcript(self) -> None:
        from app.infrastructure.ai import gemini_engine as g

        for instruction in (g.SYSTEM_INSTRUCTION, g.CAROUSEL_SYSTEM_INSTRUCTION, g.CAPTION_SYSTEM_INSTRUCTION):
            words = " ".join(instruction.split())
            self.assertIn("always write title, summary and markdown in English", words.replace("Always", "always"))
            self.assertIn("never translated", words)

    def test_summary_leads_with_the_takeaway(self) -> None:
        from app.infrastructure.ai import gemini_engine as g

        self.assertIn("first sentence is the single most useful takeaway", g.SYSTEM_INSTRUCTION)
        self.assertIn('never\n  open with "This video"', g.SYSTEM_INSTRUCTION)
