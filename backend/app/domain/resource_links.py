"""Links for the resources a video points to, as pure functions.

Gemini lists what the media refers to (`VideoAnalysis.resources`) and marks
each one in the notes with `[[link:N]]`. It is never trusted to write a URL:
the links are found and checked afterwards by a `ResourceLinker`, and this
module is the part that needs no network:

- `search_link`: the fallback, a YouTube or Google search for the
  resource's own title and creator. Always correct, one tap further away.
- `title_match` and `youtube_video_id`: what a linker uses to decide whether
  a page it fetched is really the resource.
- `apply_resource_links`: writes the links into the markdown in place of
  the markers, appends any the model forgot to mark, and strips every marker
  whatever happens, so a run whose linking failed or was switched off never
  shows a raw `[[link:N]]`.
"""

import re
import unicodedata
from typing import Mapping, Optional
from urllib.parse import parse_qs, quote, quote_plus, urlsplit

from .entities import ReferencedResource, ResourceKind, ResourceLink, VideoAnalysis

# Tolerates the spacing and backticks a model sometimes adds around it.
# Leading spaces go with it, so a removed marker leaves no double space.
MARKER = re.compile(r"[ \t]*`?\[\[\s*link\s*:\s*(\d+)\s*\]\]`?", re.IGNORECASE)

_YOUTUBE_KINDS = frozenset({ResourceKind.YOUTUBE_VIDEO, ResourceKind.CHANNEL})
_YOUTUBE_HOSTS = frozenset(
    {"youtube.com", "www.youtube.com", "m.youtube.com", "music.youtube.com", "youtu.be"}
)
_VIDEO_ID = re.compile(r"^[A-Za-z0-9_-]{11}$")

_STOPWORDS = frozenset(
    "a an and the of to in on for with by at from is are be how what why your you my i "
    "it its this that or vs via feat ft official video full".split()
)


def is_youtube_resource(resource: ReferencedResource) -> bool:
    if resource.kind in _YOUTUBE_KINDS:
        return True
    return "youtube" in (resource.platform or "").lower()


def _query(resource: ReferencedResource) -> str:
    parts = [resource.title.strip()]
    creator = (resource.creator or "").strip()
    if creator and creator.lower() not in resource.title.lower():
        parts.append(creator)
    return " ".join(p for p in parts if p)


def search_link(resource: ReferencedResource) -> ResourceLink:
    query = quote_plus(_query(resource))
    if is_youtube_resource(resource):
        return ResourceLink(
            url=f"https://www.youtube.com/results?search_query={query}",
            label="Find on YouTube",
            verified=False,
        )
    return ResourceLink(url=f"https://www.google.com/search?q={query}", label="Search for it", verified=False)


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
    closing "Links" heading, so no found link is lost."""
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

    if updated == markdown:
        return analysis
    return analysis.model_copy(update={"markdown": updated})
