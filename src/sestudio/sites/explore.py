"""Where YouTube leads from a video, a channel or a subject, without an account
(docs/SPEC-youtube-explore.md): a channel's games and playlists, the channels
like it, and a subject's videos."""

from __future__ import annotations

import json
import re
import threading
import time
from collections import Counter
from collections.abc import Iterator
from itertools import zip_longest
from typing import Any

from sestudio.catalogs import parallel
from sestudio.config import config_dir
from sestudio.http_client import BROWSER_UA, new_client
from sestudio.sites import creators
from sestudio.sites.base import SiteError

Video = dict[str, Any]

#: Uploads read for "By game": about a year of a busy channel, one yt-dlp run.
UPLOADS = 200
#: Followed channels read for "Channels like yours" and a subject's "My channels".
MOST_CHANNELS = 12

# --- games ------------------------------------------------------------------

# "BEST OF (Minecraft Hardcore)", or "… (CS2) ft. Squeezie".
_ENDING = re.compile(
    r"\(([^()]{2,60})\)\s*(?:(?:ft|feat|with|avec)\b.*)?$", re.IGNORECASE
)
# Endings in brackets that name no game: parts, guests, kinds of video.
_NO_GAME = re.compile(
    r"^(?:part|partie|ep|episode|épisode|vol|ft|feat|with|avec)\b|^[\W\d]+$"
    r"|\b(?:compilation|best of|official|officiel|lyrics|audio|trailer|teaser|clip"
    r"|replay|rediff|live|vod|vf|vostfr|hd|4k)\b",
    re.IGNORECASE,
)


def game_name(title: str) -> str:
    """The game a title ends on, in brackets; '' without one."""
    match = _ENDING.search(title.strip())
    name = match.group(1).strip() if match else ""
    return "" if _NO_GAME.search(name) else name


def by_game(videos: list[Video]) -> list[dict[str, Any]]:
    """The games at least two of *videos* are about, the most played first. Each
    video carries its own ``game``: "Minecraft Hardcore" sits under "Minecraft",
    but is a series of its own."""
    named = [(game_name(v["title"]), v) for v in videos]
    names = {name.casefold(): name for name, _ in named if name}

    def family(key: str) -> str:
        """The shortest name this one extends, a sequel's number aside."""
        for other in sorted(names, key=len):
            rest = key.removeprefix(other + " ")
            if len(other) > 2 and rest != key and not rest[0].isdigit():
                return other
        return key

    groups: dict[str, list[Video]] = {}
    for name, video in named:
        if name:
            groups.setdefault(family(name.casefold()), []).append(
                {**video, "game": name}
            )
    return [
        {"name": names[key], "videos": group}
        for key, group in sorted(groups.items(), key=lambda g: -len(g[1]))
        if len(group) > 1
    ]


def youtube_uploads(channel_id: str) -> list[Video]:
    """A channel's last uploads, newest first, with YouTube's rough dates."""
    listing = creators.ytdlp_json(
        "--flat-playlist",
        "--playlist-end",
        str(UPLOADS),
        "--extractor-args",
        "youtubetab:approximate_date",
        f"https://www.youtube.com/channel/{channel_id}/videos",
    )
    return _of_channel(listing, listing.get("channel") or "", channel_id)


def _of_channel(listing: dict[str, Any], name: str, channel_id: str) -> list[Video]:
    url = f"https://www.youtube.com/channel/{channel_id}"
    return [
        {
            **creators.video_card(entry, "youtube"),
            "channel": name,
            "channel_url": url,
        }
        for entry in listing.get("entries") or []
    ]


# --- YouTube's own page data ------------------------------------------------


def _find(node: Any, key: str) -> Iterator[Any]:
    """Every value under *key*, at any depth: YouTube moves things around."""
    if isinstance(node, dict):
        for k, v in node.items():
            if k == key:
                yield v
            yield from _find(v, key)
    elif isinstance(node, list):
        for v in node:
            yield from _find(v, key)


def _videos_count(text: str) -> int:
    return creators._count(text) if re.search(r"\bvideos?\b", text) else 0


def parse_playlists(body: dict[str, Any]) -> list[dict[str, Any]]:
    """A channel's playlists from its Playlists tab, in its own order, without
    those that hold half the channel or more: they are the channel again."""
    header = body.get("header") or {}
    whole = max(
        (_videos_count(t) for t in _find(header, "content") if isinstance(t, str)),
        default=0,
    )
    out = []
    for item in _find(body.get("contents") or {}, "lockupViewModel"):
        if item.get("contentType") != "LOCKUP_CONTENT_TYPE_PLAYLIST":
            continue
        badges = [
            b.get("text") or ""
            for b in _find(item.get("contentImage"), "thumbnailBadgeViewModel")
        ]
        count = max((_videos_count(b) for b in badges), default=0)
        sources = next(_find(item.get("contentImage"), "sources"), None) or [{}]
        title = next(_find(item.get("metadata"), "title"), None) or {}
        if not count or (count > 100 and whole and count * 2 >= whole):
            continue
        out.append(
            {
                "title": title.get("content") or "",
                "url": f"https://www.youtube.com/playlist?list={item['contentId']}",
                "thumbnail": sources[-1].get("url") or "",
                "count": count,
            }
        )
    return out


def youtube_playlists(channel_id: str) -> list[dict[str, Any]]:
    return parse_playlists(
        # The tab's own address, as YouTube's page sends it.
        creators.innertube(
            "browse", browseId=channel_id, params="EglwbGF5bGlzdHPyBgQKAkIA"
        )
    )


def youtube_playlist(url: str) -> list[Video]:
    """A playlist's videos in its order. A private or removed one has no channel."""
    listing = creators.ytdlp_json(
        "--flat-playlist", "--playlist-end", str(UPLOADS), url
    )
    return [
        creators.video_card(entry, "youtube")
        for entry in listing.get("entries") or []
        if entry.get("channel_id")
    ]


def parse_channel_search(
    body: dict[str, Any], channel_id: str, now: float | None = None
) -> list[Video]:
    now = time.time() if now is None else now
    out = []
    for item in _find(body, "videoRenderer"):
        video_id = item.get("videoId")
        runs = (item.get("title") or {}).get("runs") or []
        if not video_id or not runs:
            continue

        def text(key: str, item: dict[str, Any] = item) -> str:
            return (item.get(key) or {}).get("simpleText") or ""

        when = text("publishedTimeText").removeprefix("Streamed ")
        out.append(
            {
                "source": "youtube",
                "page_url": f"https://www.youtube.com/watch?v={video_id}",
                "title": "".join(r.get("text") or "" for r in runs),
                "channel": "",
                "channel_url": f"https://www.youtube.com/channel/{channel_id}",
                "thumbnail": f"https://i.ytimg.com/vi/{video_id}/mqdefault.jpg",
                "duration": creators._duration(text("lengthText")),
                "is_live": False,
                "timestamp": creators._ago(when, now),
                "view_count": creators._count(text("viewCountText")),
            }
        )
    return out


def youtube_channel_search(channel_id: str, query: str) -> list[Video]:
    """What a channel has on *query*, by its page's own search box: it answers
    loosely, so only the titles that hold every word are kept."""
    body = creators.innertube(
        "browse", browseId=channel_id, params="EgZzZWFyY2jyBgQKAloA", query=query
    )
    words = query.casefold().split()
    return [
        v
        for v in parse_channel_search(body, channel_id)
        if all(word in v["title"].casefold() for word in words)
    ]


def topic_search(query: str) -> list[Video]:
    """YouTube's search in French, like the related lists: in English it
    translates French titles and puts English channels first."""
    found = creators.ytdlp_json(
        "--flat-playlist",
        "--extractor-args",
        "youtube:lang=fr",
        f"ytsearch24:{query}",
    )
    # yt-dlp reads the French "190 k vues" as 190 views: none is better.
    return [
        {**creators.video_card(e, "youtube"), "view_count": 0}
        for e in found.get("entries") or []
    ]


# --- channels like others ---------------------------------------------------


def led_to(lists: list[list[Video]], leave_out: set[str], at_least: int) -> list[Video]:
    """The channels at least so many related *lists* agree on, those most agreed
    on first: one video from each, then a second from each, and so on. One list
    alone is noisy; what several share is what they have in common."""
    seen = Counter(
        url for videos in lists for url in {v["channel_url"] for v in videos}
    )
    mine: dict[str, dict[str, Video]] = {}
    for videos in lists:
        for v in videos:
            url = v["channel_url"]
            if url not in leave_out and seen[url] >= at_least:
                mine.setdefault(url, {}).setdefault(v["page_url"], v)
    ranked = sorted(mine, key=lambda url: -seen[url])
    turns = zip_longest(*(mine[url].values() for url in ranked))
    return [v for turn in turns for v in turn if v][:24]


def interleave(lists: list[list[Video]]) -> list[Video]:
    """The first of each list, then the second of each, and so on."""
    return [v for turn in zip_longest(*lists) for v in turn if v]


def original_titles(videos: list[Video]) -> list[Video]:
    """*videos* named as their channel wrote them: related lists translate some
    titles to English. One light request each; a failed one keeps its title."""

    def ask(video: Video) -> str:
        with new_client(headers={"User-Agent": BROWSER_UA}) as client:
            resp = client.get(
                "https://www.youtube.com/oembed",
                params={"format": "json", "url": video["page_url"]},
            )
            resp.raise_for_status()
            return resp.json()["title"]

    titles = parallel([lambda v=v: ask(v) for v in videos])
    return [
        {**v, "title": title or v["title"]}
        for v, title in zip(videos, titles, strict=True)
    ]


# --- subjects, from what was watched ----------------------------------------

_tags_lock = threading.Lock()
_TAGS_KEEP = 300
# Tags that say what kind of video it is rather than what it is about.
_TOO_WIDE = set(
    "gaming game games gameplay jeu jeux youtube video videos vidéo vidéos fr français "
    "france humour drôle fun funny live stream twitch replay".split()
) | {
    "jeu vidéo",
    "jeux vidéo",
    "jeux vidéos",
    "let's play",
    "video game",
    "video games",
}


def _tags_path():
    return config_dir() / "youtube_tags.json"


def _read_tags() -> dict[str, dict[str, Any]]:
    try:
        return json.loads(_tags_path().read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {}


def keep_tags(info: dict[str, Any]) -> None:
    """Remember a played video's tags: they come with it, and suggest subjects."""
    video_id, tags = info.get("id"), info.get("tags")
    if not video_id or not tags:
        return
    with _tags_lock:
        kept = _read_tags()
        kept.pop(video_id, None)
        kept[video_id] = {"channel": info.get("channel") or "", "tags": tags[:30]}
        try:
            _tags_path().write_text(
                json.dumps(dict(list(kept.items())[-_TAGS_KEEP:])), encoding="utf-8"
            )
        except OSError:
            pass  # a suggestion is a nicety: the video plays all the same


def topic_ideas(watched: list[tuple[str, str]]) -> list[dict[str, str]]:
    """Subjects to suggest from *watched* (address, title), most recent first:
    the games in the titles, then the tags two channels share (a channel puts
    its own name and motto on all of its videos)."""
    ideas: dict[str, dict[str, str]] = {}

    def add(name: str, video_id: str) -> None:
        ideas.setdefault(
            name.casefold(),
            {
                "name": name,
                "thumbnail": f"https://i.ytimg.com/vi/{video_id}/mqdefault.jpg",
            },
        )

    for url, title in watched:
        name, video_id = game_name(title), creators.youtube_video_id(url)
        if name and video_id:
            add(name, video_id)
    by_tag: dict[str, dict[str, tuple[str, str]]] = {}
    for video_id, entry in reversed(_read_tags().items()):
        for tag in entry["tags"]:
            key = tag.casefold().strip()
            if len(key) > 2 and key not in _TOO_WIDE:
                by_tag.setdefault(key, {}).setdefault(entry["channel"], (tag, video_id))
    for channels in sorted(by_tag.values(), key=lambda c: -len(c)):
        if len(channels) > 1:
            add(*next(iter(channels.values())))
    return list(ideas.values())[:8]


def related_lists(video_ids: list[str], ask) -> list[list[Video]]:
    """The related list of each video, two at a time; the ones that fail are left
    out, unless all of them do."""
    failed: list[SiteError] = []

    def one(video_id: str) -> list[Video]:
        try:
            return ask(video_id)
        except SiteError as exc:
            failed.append(exc)
            return []

    lists: list[list[Video]] = []
    for i in range(0, len(video_ids), 2):
        lists += [
            found or []
            for found in parallel([lambda v=v: one(v) for v in video_ids[i : i + 2]])
        ]
    if failed and len(failed) == len(video_ids):
        raise failed[0]
    return lists
