"""Where a video, a channel and the follows lead (docs/SPEC-youtube-explore.md).

Every list is a row of its own on the page, asked for by itself: they take from
a tenth of a second to ten, and one that fails only hides its row.
"""

from __future__ import annotations

import asyncio
import re
from collections.abc import Callable
from typing import Any, Literal

from fastapi import APIRouter, HTTPException, Query

from sestudio import private
from sestudio.catalogs import StaleCache, parallel
from sestudio.sites import explore
from sestudio.sites.base import SiteError
from sestudio.sites.creators import youtube_feed
from sestudio.watchers import store as watcher_store
from sestudio.web.routes.creators import _related_to

router = APIRouter()

Video = dict[str, Any]

_lists = StaleCache(6 * 3600)
_suggestions = StaleCache(12 * 3600)


async def _ask(
    cache: StaleCache, key: str, compute: Callable[[], Any], version: str = ""
) -> Any:
    try:
        return await asyncio.to_thread(cache.get, key, compute, version)
    except SiteError as exc:
        raise HTTPException(status_code=502, detail=str(exc)) from exc


def _channel_id(url: str) -> str:
    """The id in a YouTube channel's /channel/ address, the one the app keys
    channels by."""
    match = re.fullmatch(
        r"https://www\.youtube\.com/channel/(UC[\w-]{1,40})", url.rstrip("/")
    )
    if not match:
        raise HTTPException(status_code=400, detail="Not a YouTube channel address")
    return match.group(1)


def _followed() -> list[dict[str, str]]:
    """The followed YouTube channels: id, address and name."""
    out = []
    for w in watcher_store.watcher_list():
        url = str(w["config"].get("channel_url") or "")
        match = re.search(r"youtube\.com/channel/(UC[\w-]+)", url)
        if w["kind"] == "channel" and match:
            name = str(w["config"].get("name") or w["label"] or "")
            out.append({"id": match.group(1), "url": url, "name": name})
    return out


def _feed(channel_id: str, playlist: str, name: str = "") -> list[Video]:
    """A channel's feed as video cards; [] when it fails."""
    try:
        entries = youtube_feed(channel_id, playlist)
    except SiteError:
        return []
    return [
        {
            **explore.creators.video_card(e, "youtube", e["page_url"]),
            "channel": name,
            "channel_url": f"https://www.youtube.com/channel/{channel_id}",
        }
        for e in entries
    ]


def _telling(channel_id: str, popular: int, newest: int) -> list[str]:
    """The videos whose related lists say what a channel is like: its most
    viewed and its newest, as ids."""
    top, new = parallel(
        [lambda: _feed(channel_id, "UULP"), lambda: _feed(channel_id, "UULF")]
    )
    urls = [v["page_url"] for v in [*(top or [])[:popular], *(new or [])[:newest]]]
    return [explore.creators.youtube_video_id(u) for u in dict.fromkeys(urls)]


def _related(video_id: str) -> list[Video]:
    return _related_to(f"https://www.youtube.com/watch?v={video_id}")


@router.get("/channel/games")
async def channel_games(url: str) -> list[dict[str, Any]]:
    """A YouTube channel's last uploads by the game their titles end on."""
    channel_id = _channel_id(url)
    return await _ask(
        _lists,
        f"games:{channel_id}",
        lambda: explore.by_game(explore.youtube_uploads(channel_id)),
    )


@router.get("/channel/playlists")
async def channel_playlists(url: str) -> list[dict[str, Any]]:
    channel_id = _channel_id(url)
    return await _ask(
        _lists,
        f"playlists:{channel_id}",
        lambda: explore.youtube_playlists(channel_id),
    )


@router.get("/playlist")
async def playlist(url: str) -> list[Video]:
    """A YouTube playlist's videos, in its order."""
    if not re.fullmatch(r"https://www\.youtube\.com/playlist\?list=[\w-]+", url):
        raise HTTPException(status_code=400, detail="Not a YouTube playlist address")
    return await _ask(_lists, f"playlist:{url}", lambda: explore.youtube_playlist(url))


@router.get("/channel/similar")
async def channel_similar(url: str) -> list[Video]:
    """Videos from the channels that the related lists of several of this one's
    videos share, without those already followed."""
    channel_id = _channel_id(url)

    def build() -> list[Video]:
        lists = explore.related_lists(_telling(channel_id, 3, 2), _related)
        return explore.original_titles(explore.led_to(lists, {url.rstrip("/")}, 2))

    videos = await _ask(_suggestions, f"like:{channel_id}", build)
    followed = {c["url"] for c in await asyncio.to_thread(_followed)}
    return [v for v in videos if v["channel_url"] not in followed]


@router.get("/creators/similar")
async def creators_similar() -> list[Video]:
    """Videos from channels not followed that at least two followed ones lead to."""
    follows = await asyncio.to_thread(_followed)
    followed = {c["url"] for c in follows}

    def build() -> list[Video]:
        # shortcut: the channels followed last, 48 requests in all; rotate
        # through the others if someone follows many more.
        lists = []
        failed: SiteError | None = None
        for c in follows[-explore.MOST_CHANNELS :]:
            try:
                found = explore.related_lists(_telling(c["id"], 1, 1), _related)
            except SiteError as exc:
                failed = exc
                continue
            lists.append([v for videos in found for v in videos])
        if failed and not lists:
            raise failed
        return explore.original_titles(explore.led_to(lists, followed, 2))

    if len(follows) < 2:
        return []
    # Following one of them refreshes the list behind it, rather than emptying
    # the row for the seconds it takes to make.
    videos = await _ask(_suggestions, "yours", build, "|".join(sorted(followed)))
    return [v for v in videos if v["channel_url"] not in followed]


@router.get("/creators/classics")
async def creators_classics() -> list[Video]:
    """The most viewed videos of every followed YouTube channel, taking turns."""
    follows = await asyncio.to_thread(_followed)

    def build() -> list[Video]:
        feeds = parallel(
            [lambda c=c: _feed(c["id"], "UULP", c["name"]) for c in follows]
        )
        return explore.interleave([f for f in feeds if f])[:120]

    if not follows:
        return []
    version = "|".join(sorted(c["url"] for c in follows))
    videos = await _ask(_suggestions, "classics", build, version)
    urls = {c["url"] for c in follows}
    return [v for v in videos if v["channel_url"] in urls]


@router.get("/topics/videos")
async def topic_videos(
    q: str = Query(max_length=80), whose: Literal["all", "mine"] = "all"
) -> list[Video]:
    """A subject's videos: YouTube's search with the followed channels' first,
    or only what the followed channels have on it, newest first."""
    query = " ".join(q.split())
    if not query or private.is_passphrase_search(q):
        return []
    follows = await asyncio.to_thread(_followed)
    if whose == "all":
        videos = await _ask(
            _lists, f"topic:{query.casefold()}", lambda: explore.topic_search(query)
        )
        followed = {c["url"] for c in follows}
        return sorted(videos, key=lambda v: v["channel_url"] not in followed)

    def build() -> list[Video]:
        def one(c: dict[str, str]) -> list[Video]:
            found = explore.youtube_channel_search(c["id"], query)
            return [{**v, "channel": c["name"]} for v in found]

        found = parallel(
            [lambda c=c: one(c) for c in follows[-explore.MOST_CHANNELS :]]
        )
        if follows and all(f is None for f in found):
            raise SiteError("YouTube did not answer")
        videos = [v for f in found for v in f or []]
        return sorted(videos, key=lambda v: v["timestamp"], reverse=True)[:60]

    version = "|".join(sorted(c["url"] for c in follows))
    return await _ask(_lists, f"mine:{query.casefold()}", build, version)


@router.get("/topics/ideas")
async def topic_ideas(
    u: list[str] = Query(default=[]), t: list[str] = Query(default=[])
) -> list[dict[str, str]]:
    """Subjects suggested by the videos watched lately (*u* their addresses, *t*
    their titles) and by the tags of those played."""
    watched = list(zip(u[:40], t[:40], strict=False))
    return await asyncio.to_thread(explore.topic_ideas, watched)
