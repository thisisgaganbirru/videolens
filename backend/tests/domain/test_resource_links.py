import unittest

from app.domain.entities import ReferencedResource, ResourceKind, ResourceLink, VideoAnalysis
from app.domain.resource_links import (
    apply_resource_links,
    search_link,
    title_match,
    youtube_video_id,
)


def _resource(title="How to Plan an MVP", creator="Michael Seibel", kind=ResourceKind.YOUTUBE_VIDEO, platform=None):
    return ReferencedResource(kind=kind, title=title, creator=creator, platform=platform)


def _analysis(markdown, resources):
    return VideoAnalysis(
        title="t", summary="s", transcript="", screen_text="", markdown=markdown, resources=resources
    )


WATCH = ResourceLink(url="https://www.youtube.com/watch?v=abcdefghijk", label="Watch on YouTube", verified=True)


class SearchLinkTests(unittest.TestCase):
    def test_youtube_resource_searches_youtube_with_title_and_creator(self) -> None:
        link = search_link(_resource())
        self.assertEqual(
            link.url, "https://www.youtube.com/results?search_query=How+to+Plan+an+MVP+Michael+Seibel"
        )
        self.assertFalse(link.verified)
        self.assertEqual(link.label, "Find on YouTube")

    def test_platform_youtube_counts_as_youtube(self) -> None:
        link = search_link(_resource(kind=ResourceKind.VIDEO, platform="YouTube"))
        self.assertTrue(link.url.startswith("https://www.youtube.com/results"))

    def test_other_resources_search_google_and_skip_a_creator_already_in_the_title(self) -> None:
        link = search_link(_resource(title="Zero to One by Peter Thiel", creator="Peter Thiel", kind=ResourceKind.BOOK))
        self.assertEqual(link.url, "https://www.google.com/search?q=Zero+to+One+by+Peter+Thiel")

    def test_a_youtube_channel_searches_youtube(self) -> None:
        link = search_link(_resource(title="Y Combinator", creator=None, kind=ResourceKind.CHANNEL, platform="YouTube"))
        self.assertEqual(link.url, "https://www.youtube.com/results?search_query=Y+Combinator")

    def test_an_instagram_account_never_searches_youtube(self) -> None:
        link = search_link(
            _resource(title="Jane Doe", creator=None, kind=ResourceKind.CHANNEL, platform="Instagram")
        )
        self.assertEqual(link.url, "https://www.google.com/search?q=site%3Ainstagram.com+Jane+Doe")
        self.assertEqual(link.label, "Find on Instagram")
        self.assertFalse(link.verified)

    def test_an_instagram_account_with_a_handle_links_to_its_profile(self) -> None:
        for title, creator in (
            ("@jane.doe_1", None),
            ("Jane Doe", "@jane.doe_1"),
            ("Jane Doe (@jane.doe_1)", None),
            ("jane.doe_1 (Jane Doe)", None),
            ("jane.doe_1", "Jane Doe"),
        ):
            link = search_link(_resource(title=title, creator=creator, kind=ResourceKind.CHANNEL, platform="Instagram"))
            self.assertEqual(link.url, "https://www.instagram.com/jane.doe_1/")

    def test_a_lower_case_name_before_the_persons_name_is_a_handle(self) -> None:
        link = search_link(
            _resource(title="janedoe (Jane Doe)", creator=None, kind=ResourceKind.CHANNEL, platform="Instagram")
        )
        self.assertEqual(link.url, "https://www.instagram.com/janedoe/")

    def test_a_plain_name_or_an_email_is_not_a_handle(self) -> None:
        for title in ("Jane Doe", "Nike", "jane doe", "me@example.com", "Nike (Official)"):
            link = search_link(
                _resource(title=title, creator=None, kind=ResourceKind.CHANNEL, platform="Instagram")
            )
            self.assertTrue(link.url.startswith("https://www.google.com/search?q=site%3Ainstagram.com"), title)

    def test_an_instagram_post_does_not_link_to_its_creators_profile(self) -> None:
        link = search_link(
            _resource(title="My reel", creator="@jane", kind=ResourceKind.VIDEO, platform="Instagram")
        )
        self.assertTrue(link.url.startswith("https://www.google.com/search?q=site%3Ainstagram.com"))

    def test_an_account_filed_as_other_still_links_to_its_profile(self) -> None:
        for title in ("Jane Doe (@jane.doe_1)", "@jane.doe_1"):
            link = search_link(
                _resource(title=title, creator="Jane Doe", kind=ResourceKind.OTHER, platform="Instagram")
            )
            self.assertEqual(link.url, "https://www.instagram.com/jane.doe_1/")

    def test_something_else_that_names_an_account_does_not_link_to_the_profile(self) -> None:
        for title, creator in (("Giveaway with @jane", None), ("Summer giveaway", "@jane"), ("Jane Doe", None)):
            link = search_link(
                _resource(title=title, creator=creator, kind=ResourceKind.OTHER, platform="Instagram")
            )
            self.assertTrue(link.url.startswith("https://www.google.com/search?q=site%3Ainstagram.com"), title)

    def test_other_and_unknown_accounts_search_google(self) -> None:
        tiktok = search_link(_resource(title="Jane Doe", creator=None, kind=ResourceKind.CHANNEL, platform="TikTok"))
        self.assertEqual(tiktok.url, "https://www.google.com/search?q=Jane+Doe+TikTok")
        unknown = search_link(_resource(title="Jane Doe", creator=None, kind=ResourceKind.CHANNEL))
        self.assertEqual(unknown.url, "https://www.google.com/search?q=Jane+Doe")
        self.assertEqual(unknown.label, "Search for it")


class YoutubeIdTests(unittest.TestCase):
    def test_reads_every_video_url_shape(self) -> None:
        for url in (
            "https://www.youtube.com/watch?v=abcdefghijk&t=10",
            "https://youtube.com/watch?v=abcdefghijk",
            "https://m.youtube.com/watch?v=abcdefghijk",
            "https://youtu.be/abcdefghijk?si=x",
            "https://www.youtube.com/shorts/abcdefghijk",
            "https://www.youtube.com/live/abcdefghijk",
            "https://www.youtube.com/embed/abcdefghijk",
        ):
            self.assertEqual(youtube_video_id(url), "abcdefghijk", url)

    def test_refuses_channels_other_hosts_bad_ids_and_schemes(self) -> None:
        for url in (
            "https://www.youtube.com/@ycombinator",
            "https://evil.test/watch?v=abcdefghijk",
            "https://www.youtube.com/watch?v=short",
            "javascript:alert(1)",
            "https://youtube.com.evil.test/watch?v=abcdefghijk",
        ):
            self.assertIsNone(youtube_video_id(url), url)


class TitleMatchTests(unittest.TestCase):
    def test_one_sided_share_of_meaningful_words(self) -> None:
        self.assertEqual(title_match("How to Plan an MVP", "Michael Seibel - How to Plan an MVP"), 1.0)
        self.assertEqual(title_match("How to Plan an MVP", "Cooking pasta"), 0.0)
        self.assertEqual(title_match("", "anything"), 0.0)

    def test_folds_case_and_accents(self) -> None:
        self.assertEqual(title_match("Café Growth", "CAFE growth lecture"), 1.0)


class ApplyResourceLinksTests(unittest.TestCase):
    def test_replaces_the_marker_with_the_link(self) -> None:
        result = apply_resource_links(
            _analysis("- *How to Plan an MVP* by Michael Seibel [[link:1]]\n", [_resource()]), {1: WATCH}
        )
        self.assertEqual(
            result.markdown,
            "- *How to Plan an MVP* by Michael Seibel ([Watch on YouTube](https://www.youtube.com/watch?v=abcdefghijk))\n",
        )

    def test_tolerates_spacing_and_backticks_and_links_only_the_first_mention(self) -> None:
        result = apply_resource_links(
            _analysis("A `[[ link : 1 ]]` and again [[link:1]].", [_resource()]), {1: WATCH}
        )
        self.assertEqual(result.markdown.count("watch?v="), 1)
        self.assertNotIn("[[", result.markdown)

    def test_strips_markers_without_a_link_or_out_of_range(self) -> None:
        analysis = _analysis("One [[link:1]] two [[link:7]]\n", [_resource()])
        result = apply_resource_links(analysis, {})
        self.assertEqual(result.markdown, "One two\n")

    def test_strips_markers_from_the_title_and_summary(self) -> None:
        analysis = _analysis("Notes [[link:1]]", [_resource()]).model_copy(
            update={"title": "MVP [[link:1]]", "summary": "Taylor [[link:1]] wins."}
        )
        result = apply_resource_links(analysis, {1: WATCH})
        self.assertEqual(result.title, "MVP")
        self.assertEqual(result.summary, "Taylor wins.")
        self.assertIn("watch?v=", result.markdown)

    def test_appends_links_the_model_forgot_to_mark(self) -> None:
        resources = [_resource(), _resource(title="How to Sell", creator="Tyler Bosmeny")]
        search = search_link(resources[1])
        result = apply_resource_links(_analysis("# Notes [[link:1]]", resources), {1: WATCH, 2: search})
        self.assertTrue(result.markdown.endswith(
            "## Links\n\n- *How to Sell* by Tyler Bosmeny: [Find on YouTube]("
            "https://www.youtube.com/results?search_query=How+to+Sell+Tyler+Bosmeny)\n"
        ))

    def test_escapes_characters_that_would_break_a_link(self) -> None:
        link = ResourceLink(url="https://x.test/a (b)", label="Open link", verified=True)
        result = apply_resource_links(_analysis("x [[link:1]]", [_resource()]), {1: link})
        self.assertIn("(https://x.test/a%20%28b%29)", result.markdown)

    def test_unchanged_analysis_is_returned_as_is(self) -> None:
        analysis = _analysis("# Plain notes", [])
        self.assertIs(apply_resource_links(analysis, {}), analysis)

    def test_old_results_without_resources_still_load(self) -> None:
        old = VideoAnalysis.model_validate(
            {"title": "t", "summary": "s", "transcript": "", "screen_text": "", "markdown": "m"}
        )
        self.assertEqual(old.resources, [])


if __name__ == "__main__":
    unittest.main()
