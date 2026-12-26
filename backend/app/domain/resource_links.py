"""Links for the resources a video points to, as pure functions.

Gemini lists what the media refers to (`VideoAnalysis.resources`) and marks
each one in the notes with `[[link:N]]`. It is never trusted to write a URL:
the links are found and checked afterwards by a `ResourceLinker`, and this
module is the part that needs no network:

- `search_link`: the fallback, a search for the resource's own title and
  creator on the platform it lives on (YouTube, Instagram), or on Google
  when that is something else or not known. An Instagram account whose
  handle was read links to its profile.
- `title_match` and `youtube_video_id`: what a linker uses to decide whether
  a page it fetched is really the resource.
- `apply_resource_links`: writes the links into the markdown in place of
  the markers, appends any the model forgot to mark, and strips every marker
  from the notes, title and summary whatever happens, so a run whose
  linking failed or was switched off never shows a raw `[[link:N]]`.
"""

import re
import unicodedata
from typing import Mapping, Optional
from urllib.parse import parse_qs, quote, quote_plus, urlsplit

from .entities import ReferencedResource, ResourceKind, ResourceLink, VideoAnalysis

# Tolerates the spacing and backticks a model sometimes adds around it.
# Leading spaces go with it, so a removed marker leaves no double space.
MARKER = re.compile(r"[ \t]*`?\[\[\s*link\s*:\s*(\d+)\s*\]\]`?", re.IGNORECASE)

_YOUTUBE_HOSTS = frozenset(
    {"youtube.com", "www.youtube.com", "m.youtube.com", "music.youtube.com", "youtu.be"}
)
_VIDEO_ID = re.compile(r"^[A-Za-z0-9_-]{11}$")
# What reads as an Instagram handle in an account's name: "@jane" anywhere (but
# not an email), a leading name with an underscore, or a lower-case name
# followed by the person's name, "jane (Jane Doe)".
_INSTAGRAM_HANDLES = (
    re.compile(r"(?<![\w.@])@([A-Za-z0-9._]{0,29}[A-Za-z0-9_])(?![\w@])"),
    re.compile(r"^(?=[a-z0-9.]*_)([a-z0-9._]{0,29}[a-z0-9_])(?=\s|$)"),
    re.compile(r"^([a-z0-9._]{0,29}[a-z0-9_])(?=\s*\()"),
)
# A title that is nothing but an account: "@jane" or "Jane Doe (@jane)".
_ACCOUNT_TITLE = re.compile(r"^(?:[^@]*\(\s*)?@([A-Za-z0-9._]{0,29}[A-Za-z0-9_])\s*\)?$")

_STOPWORDS = frozenset(
    "a an and the of to in on for with by at from is are be how what why your you my i "
    "it its this that or vs via feat ft official video full".split()
)


def is_youtube_resource(resource: ReferencedResource) -> bool:
    if resource.kind is ResourceKind.YOUTUBE_VIDEO:
        return True
    return "youtube" in (resource.platform or "").lower()


def is_instagram_resource(resource: ReferencedResource) -> bool:
    return not is_youtube_resource(resource) and "instagram" in (resource.platform or "").lower()


def _instagram_handle(resource: ReferencedResource) -> Optional[str]:
    """The account's handle, when its title or creator clearly holds one: a
    bare name is not proof of a handle. Accounts only, since a post's
    creator is not the post. The model sometimes files an account under
    `other`; its title then has to be the account and nothing else."""
    if resource.kind is ResourceKind.OTHER:
        match = _ACCOUNT_TITLE.match(resource.title.strip())
        return match.group(1) if match else None
    if resource.kind is not ResourceKind.CHANNEL:
        return None
    for pattern in _INSTAGRAM_HANDLES:
        for text in (resource.title, resource.creator or ""):
            match = pattern.search(text.strip())
            if match:
                return match.group(1)
    return None


def _query(resource: ReferencedResource) -> str:
    parts = [resource.title.strip()]
    creator = (resource.creator or "").strip()
    if creator and creator.lower() not in resource.title.lower():
        parts.append(creator)
    return " ".join(p for p in parts if p)


def search_link(resource: ReferencedResource) -> ResourceLink:
    text = _query(resource)
    if is_instagram_resource(resource):
        handle = _instagram_handle(resource)
        if handle:
            url = f"https://www.instagram.com/{handle}/"
        else:
            # Instagram's own search needs a sign-in, so Google searches it.
            url = f"https://www.google.com/search?q={quote_plus(f'site:instagram.com {text}')}"
        return ResourceLink(url=url, label="Find on Instagram", verified=False)
    if is_youtube_resource(resource):
        return ResourceLink(
            url=f"https://www.youtube.com/results?search_query={quote_plus(text)}",
            label="Find on YouTube",
            verified=False,
        )
    platform = (resource.platform or "").strip()
    if resource.kind is ResourceKind.CHANNEL and platform and platform.lower() not in text.lower():
        text = f"{text} {platform}"
    return ResourceLink(
        url=f"https://www.google.com/search?q={quote_plus(text)}", label="Search for it", verified=False
    )


def youtube_video_id(url: str) -> Optional[str]:
    """The 11-character id of a YouTube video URL (watch, youtu.be, shorts,
    live, embed), or None for anything else, a channel included."""
    try:
        parts = urlsplit(url.strip())
    except ValueError:
        return None
    if parts.scheme not in ("http", "https"):
        return None
    host = (parts.hostname or "").lower()
    if host not in _YOUTUBE_HOSTS:
        return None
    path = [p for p in parts.path.split("/") if p]
    candidate: Optional[str] = None
    if host == "youtu.be":
        candidate = path[0] if path else None
    elif path[:1] == ["watch"]:
        candidate = (parse_qs(parts.query).get("v") or [None])[0]
    elif len(path) >= 2 and path[0] in ("shorts", "live", "embed", "v"):
        candidate = path[1]
    if candidate and _VIDEO_ID.match(candidate):
        return candidate
    return None


def youtube_watch_url(video_id: str) -> str:
    return f"https://www.youtube.com/watch?v={video_id}"


def _tokens(text: str) -> set[str]:
    folded = unicodedata.normalize("NFKD", text or "").encode("ascii", "ignore").decode().lower()
    words = re.findall(r"[a-z0-9]+", folded)
    return {w for w in words if w not in _STOPWORDS and (len(w) > 1 or w.isdigit())}


def title_match(expected: str, *candidates: Optional[str]) -> float:
    """The share of `expected`'s meaningful words found in the candidates,
    0..1. One-sided on purpose: a page title usually adds a channel name or
    a site suffix, and a title read off a thumbnail may be cut short."""
    wanted = _tokens(expected)
    if not wanted:
        return 0.0
    found: set[str] = set()
    for candidate in candidates:
        found |= _tokens(candidate or "")
    return len(wanted & found) / len(wanted)


def _href(url: str) -> str:
    # Characters that would end or break a markdown link destination.
    return quote(url, safe=":/?#[]@!$&'*+,;=%~-._")


def _link_markdown(link: ResourceLink) -> str:
    return f"[{link.label}]({_href(link.url)})"


def _escape(text: str) -> str:
    return re.sub(r"([\\`*_\[\]])", r"\\\1", text)


def apply_resource_links(analysis: VideoAnalysis, links: Mapping[int, ResourceLink]) -> VideoAnalysis:
    """`links` is keyed by 1-based position in `analysis.resources`. Each
    marker becomes ` ([label](url))` the first time its resource is marked;
    repeats, markers for an unknown position and markers with no link are
    removed. A linked resource the notes never marked is listed under a
    closing "Links" heading, so no found link is lost. The title and summary
    are plain text, so a marker the model put there is only removed."""
    markdown = analysis.markdown or ""
    placed: set[int] = set()

    def replace(match: re.Match[str]) -> str:
        index = int(match.group(1))
        link = links.get(index)
        if link is None or index in placed or not 1 <= index <= len(analysis.resources):
            return ""
        placed.add(index)
        return f" ({_link_markdown(link)})"

    updated = MARKER.sub(replace, markdown)

    missing = [
        (index, resource)
        for index, resource in enumerate(analysis.resources, start=1)
        if index in links and index not in placed
    ]
    if missing:
        lines = []
        for index, resource in missing:
            name = f"*{_escape(resource.title.strip())}*"
            if resource.creator and resource.creator.strip():
                name += f" by {_escape(resource.creator.strip())}"
            lines.append(f"- {name}: {_link_markdown(links[index])}")
        updated = updated.rstrip() + "\n\n## Links\n\n" + "\n".join(lines) + "\n"

    changes = {
        name: value
        for name, value in (
            ("markdown", updated),
            ("title", MARKER.sub("", analysis.title)),
            ("summary", MARKER.sub("", analysis.summary)),
        )
        if value != (getattr(analysis, name) or "")
    }
    return analysis.model_copy(update=changes) if changes else analysis
