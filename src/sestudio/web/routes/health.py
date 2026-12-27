from __future__ import annotations

import asyncio
import shutil
import time
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

from fastapi import APIRouter, HTTPException, Request

from sestudio import storage
from sestudio.watchers import store as watcher_store
from sestudio.config import load_config
from sestudio.http_client import BROWSER_UA, new_client
from sestudio.web.routes import servers

router = APIRouter()

# Home asks on every visit; the sites shouldn't hear from us that often.
SITE_TTL_SECONDS = 600
PROBE_TIMEOUT_SECONDS = 5
SEARCH_TIMEOUT_SECONDS = 8  # as long as a search on the page waits for a site
LOW_DISK_BYTES = 10 * 10**9
LOW_DISK_RATIO = 0.05


def _iso(ts: float | None) -> str | None:
    return None if ts is None else datetime.fromtimestamp(ts, UTC).isoformat()


def _probe(url: str) -> str | None:
    """Fetch a site's front page; None when it answered, else why not.

    A 4xx still counts as up: a Cloudflare challenge or a bot 403 means the
    site is there, and the scrapers deal with those on their own.
    """
    try:
        with new_client(
            timeout=PROBE_TIMEOUT_SECONDS, headers={"User-Agent": BROWSER_UA}
        ) as client:
            status = client.get(url).status_code
    except Exception as exc:
        return str(exc) or type(exc).__name__
    return f"HTTP {status}" if status >= 500 else None


def _self_test(site: Any) -> str | None:
    """The site's own deeper check (its search works), past the front page."""
    return site.self_test()


async def _search_fault(site: Any) -> str | None:
    try:
        return await asyncio.wait_for(
            asyncio.to_thread(_self_test, site), SEARCH_TIMEOUT_SECONDS
        )
    except TimeoutError:
        return f"search didn't answer in {SEARCH_TIMEOUT_SECONDS} s"
    except Exception as exc:  # one site's parser must not fail the whole page
        return str(exc) or type(exc).__name__


async def _check_site(request: Request, site: Any) -> dict[str, Any]:
    now = time.time()
    error = await asyncio.to_thread(_probe, site.home_url)
    # A front page that answers can still be a landing page with no search
    # behind it: fstream.top once was, and Health said FStream was up.
    broken = None if error else await _search_fault(site)
    entry = {
        "id": site.id,
        "label": site.display_name,
        "up": error is None and broken is None,
        "checked_at": _iso(now),
        "error": error or broken,
        "search_failing": broken is not None,
    }
    request.app.state.site_health[site.id] = (time.monotonic(), entry)
    return entry


async def _sites(request: Request) -> list[dict[str, Any]]:
    disabled = set(load_config().disabled_sites)
    cache = request.app.state.site_health
    sites = [
        s
        for s in request.app.state.sites.values()
        if s.id not in disabled and s.home_url
    ]

    async def one(site: Any) -> dict[str, Any]:
        hit = cache.get(site.id)
        if hit and time.monotonic() - hit[0] < SITE_TTL_SECONDS:
            return hit[1]
        return await _check_site(request, site)

    return list(await asyncio.gather(*(one(s) for s in sites)))


def _watchers() -> dict[str, Any]:
    watchers = [w for w in watcher_store.watcher_list() if w["enabled"]]
    polled = [w["last_polled_at"] for w in watchers if w["last_polled_at"]]
    return {
        "count": len(watchers),
        "last_run_at": _iso(max(polled)) if polled else None,
        "failing": [
            {
                "id": w["id"],
                "label": w["label"]
                or w["config"].get("series_name")
                or w["config"].get("name")
                or f"#{w['id']}",
                "error": w["last_error"],
                # The table keeps no first-failure time; the last failed poll
                # is the closest it can tell.
                "since": _iso(w["last_polled_at"]),
            }
            for w in watchers
            if w["last_error"]
        ],
    }


def _disk(output_root: str) -> dict[str, Any]:
    path = Path(output_root).resolve()
    # Not created until the first download; its drive is what fills up anyway.
    while not path.exists() and path != path.parent:
        path = path.parent
    try:
        usage = shutil.disk_usage(path)
    except OSError as exc:  # an unmounted or inaccessible drive
        return {
            "path": str(path),
            "free_bytes": None,
            "total_bytes": None,
            "low": False,
            "error": str(exc) or type(exc).__name__,
        }
    return {
        "path": str(path),
        "free_bytes": usage.free,
        "total_bytes": usage.total,
        "low": usage.free < LOW_DISK_BYTES or usage.free < usage.total * LOW_DISK_RATIO,
    }


def _storages() -> list[dict[str, Any]]:
    """Every folder storage and whether it answers (SPEC-storage S8)."""
    folders = [s for s in storage.all_storages() if s["kind"] == storage.FOLDER]
    return [
        {k: s[k] for k in ("id", "label", "path", "download")} | st
        for s, st in zip(folders, storage.state_many(folders))
    ]


@router.get("/health")
async def get_health(request: Request, test_sites: bool = True) -> dict[str, Any]:
    """What Home's Health widget and footer line show: sites up, watchers
    failing, disk free, and the issues among them, worst first. Another sestudio
    asking whether this one is up skips the sites, which can take seconds."""
    sites = await _sites(request) if test_sites else []
    watchers = await asyncio.to_thread(_watchers)
    rows = await asyncio.to_thread(_storages)
    target = next(r for r in rows if r["download"])
    # Never asked of a storage that is away: a share whose server is off can
    # hold the call for a minute (SPEC-storage S13).
    disk = (
        await asyncio.to_thread(_disk, target["path"])
        if target["state"] == "online"
        else {
            "path": target["path"],
            "free_bytes": None,
            "total_bytes": None,
            "low": False,
            "error": "offline",
        }  # fmt: skip
    ) | {"storage": target["id"], "label": target["label"]}

    # Worst first: a full disk fails every download, a site down fails
    # everything on it, a failing watcher is often just its site being down.
    issues: list[dict[str, Any]] = []
    if target["state"] == "offline":
        issues.append(
            {
                "kind": "disk",
                "id": target["id"],
                "message": f"Downloads go to {target['label']}, which is offline",
                "retry": None,
            }
        )
    elif "error" in disk:
        issues.append(
            {
                "kind": "disk",
                "id": target["id"],
                "message": f"{target['label']} unavailable for downloads",
                "retry": None,
            }
        )
    if disk["low"]:
        issues.append(
            {
                "kind": "disk",
                "id": target["id"],
                "message": f"{target['label']} almost full: "
                f"{disk['free_bytes'] // 10**9} GB free",
                "retry": None,
            }
        )
    issues += [
        {
            "kind": "storage",
            "id": r["id"],
            "message": f"{r['label']} is offline",
            "retry": None,
        }
        for r in rows
        if r["state"] == "offline" and not r["download"]
    ]
    issues += [
        {
            "kind": "site",
            "id": s["id"],
            "message": f"{s['label']} search is failing"
            if s["search_failing"]
            else f"{s['label']} is down",
            "retry": "site",
        }
        for s in sites
        if not s["up"]
    ]
    issues += [
        {
            "kind": "watcher",
            "id": str(w["id"]),
            "message": f"Watcher '{w['label']}' failed",
            "retry": "watcher",
        }
        for w in watchers["failing"]
    ]
    return {
        "ok": not issues,
        "checked_at": _iso(time.time()),
        # Another sestudio reads this to show what this one runs (routes/servers.py).
        "version": servers.version(),
        "instance": servers.INSTANCE,
        "sites": sites,
        "watchers": watchers,
        "disk": disk,
        "storages": rows,
        "issues": issues,
    }


@router.post("/health/sites/{site_id}/retry")
async def retry_site(site_id: str, request: Request) -> dict[str, Any]:
    """Probe one site now, past the cache: the Health widget's Retry."""
    site = request.app.state.sites.get(site_id)
    if site is None or not site.home_url:
        raise HTTPException(status_code=404, detail="Unknown site")
    return await _check_site(request, site)
