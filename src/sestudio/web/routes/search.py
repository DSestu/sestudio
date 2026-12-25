from __future__ import annotations

import asyncio
import dataclasses
import json
import logging
import time
from collections.abc import AsyncIterator
from concurrent.futures import ThreadPoolExecutor
from typing import Any

from fastapi import APIRouter, HTTPException, Request

from sestudio import availability, private
from sestudio.config import load_config
from sestudio.sites import ContentSite
from sestudio.web.streaming import ClosingStreamingResponse

logger = logging.getLogger(__name__)

router = APIRouter()


# How long one site may take before it is reported as timed out. Its thread
# keeps running (threads can't be cancelled); the page just stops waiting.
SITE_TIMEOUT_S = 8.0


# Each site searches on its own few threads: one that stops answering holds them
# past its timeout, and must not take the threads the rest of the app runs on.
SITE_THREADS = 4
_pools: dict[str, ThreadPoolExecutor] = {}


def _pool(site_id: str) -> ThreadPoolExecutor:
    if site_id not in _pools:
        _pools[site_id] = ThreadPoolExecutor(SITE_THREADS, f"search-{site_id}")
    return _pools[site_id]


async def _search_site(site: ContentSite, q: str) -> dict[str, Any]:
    """One site's cards and its report: a status (ok / empty / failed / timeout),
    how many cards it found and the milliseconds it took."""
    start = time.monotonic()
    result: list[Any] = []
    try:
        result = await asyncio.wait_for(
            asyncio.get_running_loop().run_in_executor(_pool(site.id), site.search, q),
            SITE_TIMEOUT_S,
        )
        status = "ok" if result else "empty"
    except TimeoutError:
        logger.warning(
            "Search timed out for site %s after %ss", site.id, SITE_TIMEOUT_S
        )
        status = "timeout"
    except Exception as exc:
        logger.warning("Search failed for site %s: %s", site.id, exc)
        status = "failed"
    return {
        "cards": [dataclasses.asdict(c) for c in result],
        "source": {
            "id": site.id,
            "name": site.display_name,
            "status": status,
            "count": len(result),
            "ms": round((time.monotonic() - start) * 1000),
        },
    }


def _chosen_sites(request: Request, sites: str = "") -> list[ContentSite]:
    registered: dict[str, ContentSite] = request.app.state.sites
    cfg = load_config()
    disabled = set(cfg.disabled_sites)
    wanted = set(filter(None, sites.split(",")))
    chosen = [
        s
        for sid, s in registered.items()
        if s.searchable and sid not in disabled and (not wanted or sid in wanted)
    ]
    # Results are listed per site, so ordering the sites is what puts the
    # preferred one's listings at the top.
    chosen.sort(key=lambda s: s.id != cfg.preferred_site)
    return chosen


@router.get("/search")
async def search(q: str, request: Request, sites: str = "") -> dict[str, Any]:
    """Search every enabled site, or only `sites` (comma-separated ids, to retry
    one), and report how each fared; one site being down never kills the page."""
    if private.is_passphrase_search(q):
        return {"cards": [], "sources": []}
    answers = await asyncio.gather(
        *(_search_site(site, q) for site in _chosen_sites(request, sites))
    )
    report = [a["source"] for a in answers]
    if report and all(r["status"] in ("failed", "timeout") for r in report):
        raise HTTPException(
            status_code=502,
            detail="; ".join(f"{r['id']}: {r['status']}" for r in report),
        )
    return {"cards": [c for a in answers for c in a["cards"]], "sources": report}


@router.get("/search/stream")
async def search_stream(q: str, request: Request) -> ClosingStreamingResponse:
    """The same search as JSON lines, so a slow site never holds back the others:
    first the sites being asked, then each one's cards and report as it answers."""
    chosen = [] if private.is_passphrase_search(q) else _chosen_sites(request)

    async def lines() -> AsyncIterator[bytes]:
        asked = [{"id": s.id, "name": s.display_name} for s in chosen]
        yield json.dumps({"sources": asked}).encode() + b"\n"
        tasks = [asyncio.create_task(_search_site(site, q)) for site in chosen]
        try:
            for answer in asyncio.as_completed(tasks):
                yield json.dumps(await answer).encode() + b"\n"
        finally:
            for task in tasks:
                task.cancel()

    return ClosingStreamingResponse(lines(), media_type="application/x-ndjson")


@router.get("/sources/check")
async def check_sources(
    title: str, request: Request, year: int = 0, film: bool = True
) -> dict[str, Any]:
    """Which enabled sites list this title, and which ones didn't answer."""
    if private.is_passphrase_search(title):
        return {"found": [], "silent": [], "checked": 0}
    registered: dict[str, ContentSite] = request.app.state.sites
    disabled = set(load_config().disabled_sites)
    sites = [s for sid, s in registered.items() if s.searchable and sid not in disabled]
    return await availability.check(sites, title, year, film)
