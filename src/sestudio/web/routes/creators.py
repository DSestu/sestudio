from __future__ import annotations

import asyncio
from typing import Any

import csv
import io
import re

from fastapi import APIRouter, HTTPException, Query, Request
from pydantic import BaseModel, Field

from sestudio import private
from sestudio.watchers import store as watcher_store
from sestudio.catalogs import TtlCache, parallel
from sestudio.sites.base import SiteError
from sestudio.sites.creators import (
    _TWITCH_LIVE,
    _YtDlpSite,
    restricted_urls,
    twitch_gql,
    twitch_live,
    youtube_related,
    youtube_video_id,
)
from sestudio.watchers.models import validate_config
from sestudio.watchers.poller import initial_next_poll

router = APIRouter()


def _creator_site(request: Request, url: str) -> _YtDlpSite:
    for site in request.app.state.sites.values():
        if isinstance(site, _YtDlpSite) and site.owns_url(url):
            return site
    raise HTTPException(status_code=400, detail="Not a YouTube or Twitch link")


def _link_site(request: Request, url: str) -> _YtDlpSite:
    """The site that plays a pasted link: YouTube, Twitch, or any other page."""
    for site in request.app.state.sites.values():
        if site.owns_url(url):
            if isinstance(site, _YtDlpSite):
                return site
            raise HTTPException(
                status_code=400,
                detail=f"That is a {site.display_name} page: search for its title instead",
            )
    return request.app.state.sites["web"]


@router.get("/link")
async def get_link(url: str, request: Request) -> dict[str, Any]:
    """What a pasted link points at, for its card."""
    site = _link_site(request, url)
    try:
        return await asyncio.to_thread(site.video, url)
    except SiteError as exc:
        raise HTTPException(status_code=502, detail=str(exc)) from exc


@router.get("/videos/search")
async def search_videos(q: str, request: Request) -> list[dict[str, Any]]:
    """YouTube videos matching a query, for search's Videos kind."""
    query = q.strip()
    if not query or private.is_passphrase_search(q):
        return []
    try:
        return await asyncio.to_thread(
            request.app.state.sites["youtube"].search_videos, query
        )
    except SiteError as exc:
        raise HTTPException(status_code=502, detail=str(exc)) from exc


@router.get("/channels/search")
async def search_channels(
    q: str, request: Request, source: str = "twitch"
) -> list[dict[str, Any]]:
    """Channels matching a query on one site (``twitch`` or ``youtube``)."""
    query = q.strip()
    if (
        not query
        or source not in ("twitch", "youtube")
        or private.is_passphrase_search(q)
    ):
        return []
    try:
        return await asyncio.to_thread(
            request.app.state.sites[source].search_channels, query
        )
    except SiteError as exc:
        raise HTTPException(status_code=502, detail=str(exc)) from exc


@router.get("/channel")
async def get_channel(url: str, request: Request, tab: str = "") -> dict[str, Any]:
    """A YouTube or Twitch channel and its latest videos on one of its tabs."""
    site = _creator_site(request, url)
    try:
        return await asyncio.to_thread(site.channel, url, tab)
    except SiteError as exc:
        raise HTTPException(status_code=502, detail=str(exc)) from exc


# Every followed channel is one request; the page is opened often, uploads
# land by the hour.
_latest = TtlCache(300)


def _latest_videos(follows: list[dict[str, Any]], sites: dict) -> list[dict[str, Any]]:
    def one(w: dict[str, Any]):
        config = w["config"]
        site = sites.get(config.get("source"))
        if not isinstance(site, _YtDlpSite):
            return []
        videos, _live = site.latest(config.get("channel_url") or "")
        name = config.get("name") or w["label"]
        return [
            {**v, "channel": name, "channel_url": config["channel_url"]} for v in videos
        ]

    merged = [
        v
        for batch in parallel([lambda w=w: one(w) for w in follows])
        for v in batch or []
    ]
    return sorted(merged, key=lambda v: v["timestamp"], reverse=True)[:60]


def _with_restricted(videos: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Mark the VODs a play found to be for subscribers only (asked fresh, not
    cached: a mark lands the moment a play fails)."""
    restricted = restricted_urls()
    return [{**v, "restricted": v["page_url"] in restricted} for v in videos]


@router.get("/creators/latest")
async def creators_latest(request: Request) -> list[dict[str, Any]]:
    """The newest videos across every followed channel, newest first. A channel
    that fails to load is left out rather than failing the page."""
    follows = [
        w
        for w in await asyncio.to_thread(watcher_store.watcher_list)
        if w["kind"] == "channel"
    ]
    key = "|".join(sorted(w["config"].get("channel_url") or "" for w in follows))
    sites = request.app.state.sites
    videos = await asyncio.to_thread(
        _latest.get, key, lambda: _latest_videos(follows, sites)
    )
    return await asyncio.to_thread(_with_restricted, videos)


# Related lists change slowly, and each ask counts toward YouTube's rate limit.
_related = TtlCache(6 * 3600)


def _related_to(url: str) -> list[dict[str, Any]]:
    video_id = youtube_video_id(url)
    if not video_id:
        return []
    return _related.get(video_id, lambda: youtube_related(video_id))


@router.get("/videos/related")
async def related_videos(url: str) -> list[dict[str, Any]]:
    """YouTube's own related videos for one of its videos; [] for Twitch,
    which has no such list."""
    try:
        return (await asyncio.to_thread(_related_to, url))[:20]
    except SiteError as exc:
        raise HTTPException(status_code=502, detail=str(exc)) from exc


def for_you(
    lists: list[list[dict[str, Any]]], followed: set[str], seen: set[str]
) -> list[dict[str, Any]]:
    """Related lists merged in turn (one from each, then the next of each), so
    every recent video counts; videos from followed channels or already given
    are left out, as is a repeat."""
    out: list[dict[str, Any]] = []
    taken = set(seen)
    for rank in range(max((len(x) for x in lists), default=0)):
        for videos in lists:
            if rank >= len(videos):
                continue
            v = videos[rank]
            if v["page_url"] in taken or v["channel_url"] in followed:
                continue
            taken.add(v["page_url"])
            out.append(v)
    return out[:20]


_for_you = TtlCache(3600)


@router.get("/creators/for-you")
async def creators_for_you(u: list[str] = Query(default=[])) -> list[dict[str, Any]]:
    """Videos related to the given recently watched ones (the browser sends its
    last five YouTube videos), from channels not followed yet. A video whose
    list fails is skipped; YouTube's rate limit fails the whole ask."""
    urls = [url for url in u if youtube_video_id(url)][:5]
    if not urls:
        return []
    followed = {
        str(w["config"].get("channel_url") or "")
        for w in await asyncio.to_thread(watcher_store.watcher_list)
        if w["kind"] == "channel"
    }

    def build() -> list[dict[str, Any]]:
        lists = []
        for url in urls:
            try:
                lists.append(_related_to(url))
            except SiteError as exc:
                if "rate-limiting" in str(exc):
                    raise
        return for_you(
            lists,
            followed,
            {f"https://www.youtube.com/watch?v={youtube_video_id(x)}" for x in urls},
        )

    key = "|".join(urls) + "#" + "|".join(sorted(followed))
    try:
        return await asyncio.to_thread(_for_you.get, key, build)
    except SiteError as exc:
        raise HTTPException(status_code=502, detail=str(exc)) from exc


@router.get("/live")
async def get_live() -> list[dict[str, Any]]:
    """The followed channels live now (Twitch; YouTube has no cheap live check)."""
    logins = [
        str(w["config"].get("channel_url") or "").rstrip("/").rsplit("/", 1)[-1].lower()
        for w in await asyncio.to_thread(watcher_store.watcher_list)
        if w["kind"] == "channel" and w["config"].get("source") == "twitch"
    ]
    try:
        return await asyncio.to_thread(
            twitch_live, [login for login in logins if login]
        )
    except SiteError as exc:
        raise HTTPException(status_code=502, detail=str(exc)) from exc


class ImportBody(BaseModel):
    # Google Takeout's subscriptions.csv, as text (it is a few kB at most).
    youtube_csv: str = Field(default="", max_length=2_000_000)
    # Twitch names or channel links, one per line (or separated by spaces/commas).
    twitch: str = Field(default="", max_length=100_000)


def youtube_subscriptions(text: str) -> list[tuple[str, str]]:
    """(channel id, title) for each row of a Takeout subscriptions.csv."""
    rows = csv.reader(io.StringIO(text.lstrip("\ufeff")))
    out = []
    for row in rows:
        if row and re.fullmatch(r"UC[\w-]{22}", row[0].strip()):
            out.append((row[0].strip(), row[2].strip() if len(row) > 2 else ""))
    return out


def twitch_logins(text: str) -> list[str]:
    """Twitch logins from names or twitch.tv links, deduplicated, in order."""
    logins = []
    for token in re.split(r"[\s,;]+", text):
        login = token.strip().rstrip("/").rsplit("/", 1)[-1].lstrip("@").lower()
        if re.fullmatch(r"\w{3,25}", login) and login not in logins:
            logins.append(login)
    return logins


@router.post("/follows/import")
async def import_follows(body: ImportBody) -> dict[str, Any]:
    """Follow every channel in a Takeout CSV and/or a list of Twitch names,
    skipping the ones already followed."""
    followed = {
        w["config"].get("channel_url")
        for w in await asyncio.to_thread(watcher_store.watcher_list)
        if w["kind"] == "channel"
    }
    wanted: list[dict[str, str]] = [
        {
            "channel_url": f"https://www.youtube.com/channel/{cid}",
            "source": "youtube",
            "name": title,
        }
        for cid, title in youtube_subscriptions(body.youtube_csv)
    ]
    unknown: list[str] = []
    logins = twitch_logins(body.twitch)
    if logins:
        try:
            users = await asyncio.to_thread(
                lambda: (
                    twitch_gql(_TWITCH_LIVE, {"logins": logins[:100]}).get("users")
                    or []
                )
            )
        except SiteError as exc:
            raise HTTPException(status_code=502, detail=str(exc)) from exc
        found = {u["login"]: u for u in users if u}
        unknown = [login for login in logins if login not in found]
        wanted += [
            {
                "channel_url": f"https://www.twitch.tv/{u['login']}",
                "source": "twitch",
                "name": u.get("displayName") or u["login"],
                "avatar": u.get("profileImageURL") or "",
            }
            for u in found.values()
        ]

    added = 0
    for config in wanted:
        if config["channel_url"] in followed:
            continue
        followed.add(config["channel_url"])
        await asyncio.to_thread(
            watcher_store.watcher_create,
            "channel",
            validate_config("channel", config),
            label=config["name"],
            next_poll_at=initial_next_poll(),
        )
        added += 1
    return {"added": added, "skipped": len(wanted) - added, "unknown": unknown}
