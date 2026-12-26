from __future__ import annotations

import asyncio
import logging
from typing import Any

from sestudio import library
from sestudio.watchers import store as watcher_store
from sestudio.config import AppConfig, load_config
from sestudio.models import Episode
from sestudio.sites import site_for
from sestudio.sites.base import ContentSite
from sestudio.watchers.models import Watcher
from sestudio.voices.sound import Ask
from sestudio.web import voices
from sestudio.web.download_service import DownloadSpec, queue_download
from sestudio.web.worker import JobStore

logger = logging.getLogger(__name__)

# Turning a fired event into a download needs the episode's embed URLs, which the
# event does not carry — and could not: an episode that arrived in a language
# other than the one the poll fetched comes back with an empty embed map. So the
# page is re-fetched once per language that actually produced something.


def _episodes_by_number(
    site: ContentSite, page_url: str, lang: str
) -> dict[int, Episode]:
    page = site.fetch_page(page_url, lang)
    return {episode.number: episode for episode in page.episodes}


def _spec_for(
    watcher: Watcher, event: dict[str, Any], episode: Episode, site: ContentSite
) -> DownloadSpec | None:
    if not episode.embed_urls:
        return None
    candidates = site.stream_candidates(episode.embed_urls)
    if not candidates:
        return None
    data = event.get("data") or {}
    return DownloadSpec(
        episode_name=str(data.get("episode_name") or episode.filename),
        series_name=str(data.get("series_name") or watcher.label),
        season=int(data.get("season") or 0),
        embed_url=candidates[0].embed_url,
        provider=candidates[0].provider,
        lang=str(data.get("lang") or ""),
        all_providers=dict(episode.embed_urls),
        poster_url=str(watcher.config.get("poster_url") or ""),
        page_url=str(data.get("page_url") or ""),
        source=site.id,
    )


def _speaks(lang: str, dub: str) -> bool:
    """Whether an episode listed as *lang* is spoken in *dub* already."""
    return (
        lang.lower() in {"fr": ("vf", "vff", "vfq", "truefrench"), "en": ("en",)}[dub]
    )


def _dub_of(events: list[dict[str, Any]], watcher: Watcher, cfg: AppConfig) -> str:
    """The AI dub the series is watched with, when its new episodes are to be
    prepared by themselves; "" otherwise."""
    if not cfg.ai_prepare_new or watcher.kind == "channel" or not events:
        return ""
    name = str((events[0].get("data") or {}).get("series_name") or watcher.label)
    ask = voices.allowed(Ask.read(str(library.get_pref(voices.preference(name)) or "")))
    return ask.voice if ask else ""


def _undubbed(events: list[dict[str, Any]], dub: str) -> list[dict[str, Any]]:
    """Of *events*, one for each episode that did not come spoken in *dub* too."""
    first: dict[Any, dict[str, Any]] = {}
    real = set()
    for data, event in ((e.get("data") or {}, e) for e in events):
        first.setdefault(data.get("number"), event)
        if _speaks(str(data.get("lang") or ""), dub):
            real.add(data.get("number"))
    return [event for number, event in first.items() if number not in real]


async def auto_download(
    watcher: Watcher,
    events: list[dict[str, Any]],
    *,
    store: JobStore,
    sites: dict[str, ContentSite],
    cfg: AppConfig | None = None,
) -> int:
    """Queue downloads for the episodes a watcher just reported. Returns the count.

    Runs after the events are committed, so a failure here costs a download but
    never a notification. Anything that cannot be queued is recorded on its event
    rather than un-seen: re-notifying every hour is worse than a download the row
    invites you to retry.
    """
    cfg = cfg or load_config()
    dub = _dub_of(events, watcher, cfg)
    if not watcher.auto_download and not dub:
        return 0
    if watcher.kind == "channel":
        return await _queue_videos(watcher, events, store=store, sites=sites, cfg=cfg)
    downloadable = [
        event
        for event in events
        if (event.get("data") or {}).get("kind") == "episode"
        and (event.get("data") or {}).get("page_url")
    ]
    to_dub = _undubbed(downloadable, dub) if dub else []
    if not watcher.auto_download:
        downloadable = to_dub  # fetched only for their dub
    if not downloadable:
        return 0
    page_url = str((downloadable[0].get("data") or {}).get("page_url") or "")
    source = str(watcher.config.get("source") or "") or None
    try:
        site = site_for(sites, source, page_url)
    except KeyError:
        logger.warning("Watcher %d: unknown source %r", watcher.id, source)
        return 0

    # One fetch per language, not per episode: a whole season landing in VF is
    # one page fetch, not twenty-four.
    langs = {str((e.get("data") or {}).get("lang") or "") for e in downloadable}
    pages: dict[str, dict[int, Episode]] = {}
    for lang in sorted(langs):
        try:
            pages[lang] = await asyncio.to_thread(
                _episodes_by_number, site, page_url, lang
            )
        except Exception as exc:
            logger.warning(
                "Watcher %d: could not re-fetch %s for %s: %s",
                watcher.id,
                page_url,
                lang,
                exc,
            )
            pages[lang] = {}

    queued = 0
    for event in downloadable:
        data = event.get("data") or {}
        lang = str(data.get("lang") or "")
        number = data.get("number")
        episode = pages.get(lang, {}).get(int(number)) if number is not None else None
        spec = _spec_for(watcher, event, episode, site) if episode else None
        if spec is None:
            _mark(event, None, "error")
            continue
        if event in to_dub:
            spec.prepare = (dub,)
        queued += await _queue(watcher, event, spec, store=store, sites=sites, cfg=cfg)

    if queued:
        logger.info("Watcher %d auto-queued %d download(s)", watcher.id, queued)
    return queued


async def _queue_videos(
    watcher: Watcher,
    events: list[dict[str, Any]],
    *,
    store: JobStore,
    sites: dict[str, ContentSite],
    cfg: AppConfig | None,
) -> int:
    """Queue a followed channel's new videos (not its live streams: Twitch lists
    each one as a broadcast once it ends, and that is what gets archived)."""
    queued = 0
    for event in events:
        data = event.get("data") or {}
        if data.get("kind") != "video" or not data.get("page_url"):
            continue
        source = str(data.get("source") or "")
        spec = DownloadSpec(
            episode_name=str(data.get("episode_name") or f"{event.get('title')}.mp4"),
            series_name=str(data.get("channel") or watcher.label),
            season=0,
            embed_url=str(data["page_url"]),
            provider=source,
            lang="vo",
            all_providers={source: str(data["page_url"])},
            poster_url=str(event.get("poster_url") or ""),
            page_url=str(data["page_url"]),
            source=source,
        )
        queued += await _queue(watcher, event, spec, store=store, sites=sites, cfg=cfg)
    return queued


async def _queue(
    watcher: Watcher,
    event: dict[str, Any],
    spec: DownloadSpec,
    *,
    store: JobStore,
    sites: dict[str, ContentSite],
    cfg: AppConfig | None,
) -> bool:
    """Queue one download and record the outcome on its event. True when it was queued."""
    try:
        outcome = await queue_download(
            spec, store=store, sites=sites, cfg=cfg, lane="watcher"
        )
    except Exception as exc:
        logger.warning(
            "Watcher %d: queueing %s failed: %s", watcher.id, spec.episode_name, exc
        )
        _mark(event, None, "error")
        return False
    if outcome.status == "queued" and outcome.job is not None:
        _mark(event, outcome.job.id, "queued")
        return True
    _mark(event, None, "skipped" if outcome.status == "skipped" else "error")
    return False


def _mark(event: dict[str, Any], job_id: str | None, state: str) -> None:
    event["job_id"] = job_id
    event["download_state"] = state
    event_id = event.get("id")
    if isinstance(event_id, int):
        try:
            watcher_store.watcher_set_event_download(
                event_id, job_id=job_id, download_state=state
            )
        except Exception as exc:  # pragma: no cover — a bad DB must not stop the poll
            logger.warning(
                "Could not record download state for event %s: %s", event_id, exc
            )
