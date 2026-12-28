from __future__ import annotations

import asyncio
import logging
import urllib.parse
from collections.abc import Iterator
from typing import Any, Literal

from fastapi import APIRouter, HTTPException, Request
from fastapi.responses import FileResponse, StreamingResponse
from pydantic import BaseModel, Field
import httpx

from sestudio import hls_encode, private, storage, warp
from sestudio.media import is_hls
from sestudio.config import load_config
from sestudio.downloaded import media_type_for
from sestudio.http_client import BROWSER_UA, new_client
from sestudio.models import sanitize_path_component
from sestudio.sites import site_for
from sestudio.web.download_service import (
    DownloadSpec,
    NoOriginal,
    episode_path,
    improved_name,
    improved_path,
    is_prepared,
    on_disk,
    queue_download,
)
from sestudio.web import voices
from sestudio.web.proxy import TokenError, verify
from sestudio.web.routes.downloaded import check_speed
from sestudio.web.routes.stream import upstream_of
from sestudio.web.streaming import ClosingStreamingResponse
from sestudio.web.worker import DownloadJob

logger = logging.getLogger(__name__)
router = APIRouter()


class ImproveRequest(BaseModel):
    """A new file made of the whole video: with AI frames up to *fps*, scaled down
    to *height*, 0 for its own, and slowed down to *speed*."""

    fps: int = 0
    height: int = Field(default=0, ge=0)
    speed: float = 1


class DownloadRequest(BaseModel):
    embed_url: str
    provider: str
    episode_name: str
    series_name: str
    season: int
    lang: str = ""  # VF / VOSTFR / VO — becomes a subfolder in the output path
    # All available providers for this episode, in priority order
    all_providers: dict[str, str] = {}
    # Recorded alongside the file so the local library can show a poster and
    # offer a way back to the title's page. Neither survives in the path.
    poster_url: str = ""
    page_url: str = ""
    # Download for the browser to collect afterwards instead of into the
    # library: the file goes to a temp dir and is served by /downloads/{id}/file.
    to_device: bool = False
    # Id of the ContentSite that produced the embeds; it owns their resolution.
    source: str = "fstream"
    audio_only: bool = False
    # A private storage to save to (needs a live private session).
    storage: str | None = None
    improve: ImproveRequest | None = None
    # The video already on disk, as `/downloaded` names it: improved from there.
    original: str = ""
    # The AI voices and subtitles to make of it once it is here (`voices.PARTS`).
    prepare: list[Literal["fr", "en", "subs_fr", "subs_en", "apart"]] = []

    def to_spec(self) -> DownloadSpec:
        asked = self.improve
        return DownloadSpec(
            **self.model_dump(exclude={"improve", "prepare"}),
            improve=(asked.fps, asked.height, asked.speed) if asked else None,
            prepare=tuple(self.prepare),
        )


def _job_to_dict(job: DownloadJob) -> dict[str, Any]:
    return {
        "id": job.id,
        "episode_name": job.episode_name,
        "status": job.status,
        "progress": job.progress,
        "speed": job.speed,
        "eta": job.eta,
        "error": job.error,
        "phase": job.phase,
        "detail": job.detail,
        "total_size": job.total_size,
        "fragment": job.fragment,
        "provider": job.source.provider,
        "to_device": job.to_device,
        # "watcher" marks a job a watcher queued rather than the user.
        "lane": job.lane,
        "finished_at": job.finished_at,
        "series": job.series,
        "season": job.season,
        "poster_url": job.poster_url,
        "lang": job.spec.lang if job.spec else "",
        # Its key in `/downloaded`, once it is there.
        "file": (
            f"{job.kept_in}{job.output_path.name}" if job.kept_in is not None else None
        ),
        "improve": (
            {
                "fps": job.improve.fps,
                "height": job.improve.height,
                "speed": job.improve.speed,
            }
            if job.improve
            else None
        ),
        # Its AI voices are made too: the video can be watched before they are.
        "prepare": voices.named(job.prepare.asks) if job.prepare else [],
    }


def _attachment_headers(filename: str) -> dict[str, str]:
    """Content-Disposition per RFC 6266: ASCII fallback + UTF-8 full name."""
    ascii_name = filename.encode("ascii", "replace").decode("ascii").replace('"', "")
    return {
        "Content-Disposition": (
            f'attachment; filename="{ascii_name}"; '
            f"filename*=UTF-8''{urllib.parse.quote(filename)}"
        )
    }


@router.get("/downloads/{job_id}/file")
def download_job_file(job_id: str, request: Request) -> FileResponse:
    """Serve a finished device-bound job's file to the browser.

    HLS can't be relayed as a single file on the fly, so those downloads run as
    a normal server job first (real progress, provider fallback, retries) and
    the browser fetches the result here once it's done.
    """
    store = request.app.state.job_store
    job = store.get(job_id)
    if job is None or (job.hidden and not private.session(request)):
        raise HTTPException(status_code=404, detail="Job not found")
    if job.status != "done":
        raise HTTPException(
            status_code=409, detail=f"Job is not finished (status: {job.status})"
        )
    if not job.output_path.exists():
        raise HTTPException(status_code=410, detail="File is no longer available")
    return FileResponse(
        job.output_path,
        media_type=media_type_for(job.output_path),
        headers=_attachment_headers(job.episode_name),
    )


@router.get("/downloads/stream")
def download_stream(token: str, filename: str, request: Request) -> StreamingResponse:
    """Forward an already-resolved stream to the client as a file download.

    "Download to this device": the browser can't fetch provider streams itself
    (they need the provider Referer/UA the server injects), so this endpoint
    relays the bytes with a ``Content-Disposition: attachment`` header. The
    stream is identified by the same HMAC-sealed token the play proxy uses, so
    the raw upstream URL never reaches the client and only URLs this process
    resolved can be downloaded.

    HLS sources need an ffmpeg remux to become a single file — not supported
    yet, so they get a 501 (the UI offers a server download instead).
    """
    secret = request.app.state.proxy_secret
    try:
        payload = verify(secret, token)
    except TokenError as exc:
        raise HTTPException(status_code=403, detail=str(exc)) from exc

    target_url: str = payload["u"]
    referer: str = payload["r"]

    safe_name = sanitize_path_component(filename).strip() or "video.mp4"
    if not safe_name.lower().endswith(".mp4"):
        safe_name += ".mp4"

    # HLS is a playlist of segments, not a file — it can't be relayed directly.
    # The UI routes those through a server job instead (see /downloads/{id}/file).
    if is_hls(target_url.lower()):
        raise HTTPException(
            status_code=409,
            detail="HLS sources are downloaded via a server job, not relayed",
        )

    upstream_headers = {
        "User-Agent": BROWSER_UA,
        "Referer": referer,
        "Accept-Encoding": "identity",
        # Mirrors the play proxy: some CDNs 403 without browser-like headers.
        "Sec-Fetch-Dest": "empty",
        "Sec-Fetch-Mode": "cors",
        "Sec-Fetch-Site": "cross-site",
    }
    via = upstream_of(payload)
    client = via.client() if via else new_client(proxy=warp.for_sources(target_url))
    release = via.release if via else httpx.Client.close
    if via:
        upstream_headers = via.dress(upstream_headers)
    req = client.build_request("GET", target_url, headers=upstream_headers)
    upstream = client.send(req, stream=True)
    if upstream.status_code >= 400:
        upstream.close()
        release(client)
        raise HTTPException(
            status_code=502, detail=f"Upstream returned HTTP {upstream.status_code}"
        )

    relay = {
        **_attachment_headers(safe_name),
        "Content-Type": upstream.headers.get("content-type", "video/mp4"),
    }
    if "content-length" in upstream.headers:
        relay["Content-Length"] = upstream.headers["content-length"]

    def body() -> Iterator[bytes]:
        try:
            yield from upstream.iter_bytes()
        finally:
            upstream.close()
            release(client)

    return ClosingStreamingResponse(body(), status_code=200, headers=relay)


@router.post("/downloads/check")
async def check_downloads(items: list[DownloadRequest], request: Request) -> list[str]:
    """Return episode_names that already exist on disk."""
    root = storage.download_target()["path"]
    sites = request.app.state.sites
    cfg = load_config()
    live = private.session(request)

    def scan() -> list[str]:  # stat() can block on a sleeping disk
        existing: list[str] = []
        for item in items:
            spec = item.to_spec()
            if spec.prepare:
                try:
                    here = on_disk(spec, sites, cfg, live)
                except NoOriginal:
                    continue
                if here and is_prepared(spec, here):
                    existing.append(item.episode_name)
                continue
            if spec.original and not spec.improve and not spec.embed_url:
                existing.append(item.episode_name)  # only on disk: nothing to fetch
                continue
            found = None
            if spec.improve:
                try:
                    found = on_disk(spec, sites, cfg, live)
                except NoOriginal:
                    continue
            if found and spec.improve:
                out_path = improved_path(*found, spec.improve)
            else:
                # A title only on disk has no site, so this is for the others.
                out_path = episode_path(root, spec, site_for(sites, item.source))
                if spec.improve:
                    out_path = out_path.with_name(
                        improved_name(out_path.name, spec.improve)
                    )
            if out_path.exists() and out_path.stat().st_size > 0:
                existing.append(item.episode_name)
        return existing

    return await asyncio.to_thread(scan)


@router.post("/downloads")
async def post_downloads(
    items: list[DownloadRequest],
    request: Request,
) -> list[dict[str, Any]]:
    store = request.app.state.job_store
    cfg = load_config()
    sites = request.app.state.sites
    live = private.session(request)
    for item in items:
        if item.improve:
            asked = item.improve
            if asked.fps and asked.fps not in hls_encode.FRAME_RATES:
                raise HTTPException(422, "No such frame rate")
            check_speed(asked.speed)
            if not (asked.fps or asked.height or asked.speed != 1):
                raise HTTPException(
                    422, "Nothing to improve: pass fps, height or speed"
                )
        # A private id without a session is as unknown as any other id.
        if item.storage and not (live and item.storage in storage.private_ids()):
            raise storage.Invalid(f"unknown storage: {item.storage}")
    root = (await asyncio.to_thread(storage.download_target))["path"]

    # One item per target file: a repeat in the same request would resolve a
    # stream only to be skipped as "already downloading".
    first: dict[Any, int] = {}
    unique: list[int] = []
    for i, item in enumerate(items):
        spec = item.to_spec()
        key = (
            ("device", i)
            if spec.to_device or spec.original
            else episode_path(root, spec, site_for(sites, spec.source))
        )
        if key not in first:
            first[key] = i
            unique.append(i)

    # Resolving a stream is slow network work: a season resolves four at a time.
    # The queueing itself lives in download_service, which the watcher poller
    # shares — one path for resolution, paths, metadata and the skip check.
    # Improving files that are here resolves nothing: one by one, so that they are
    # made in the order asked.
    here = all((i.improve or i.prepare) and i.original for i in items)
    gate = asyncio.Semaphore(1 if here else 4)

    async def queue(item: DownloadRequest) -> Any:
        async with gate:
            return await queue_download(
                item.to_spec(),
                store=store,
                sites=sites,
                cfg=cfg,
                lane="user",
                live=live,
            )

    done = dict(zip(unique, await asyncio.gather(*(queue(items[i]) for i in unique))))
    results: list[dict[str, Any]] = []
    for i, item in enumerate(items):
        if i not in done:
            results.append(
                {"episode_name": item.episode_name, "status": "skipped", "error": None}
            )
            continue
        outcome = done[i]
        if outcome.status == "queued" and outcome.job is not None:
            results.append(_job_to_dict(outcome.job))
        elif outcome.status == "skipped":
            results.append(
                {
                    "episode_name": outcome.episode_name,
                    "status": "skipped",
                    "error": None,
                }
            )
        else:
            results.append(
                {"episode_name": outcome.episode_name, "error": outcome.error}
            )

    return results


@router.get("/downloads")
async def get_downloads(request: Request) -> list[dict[str, Any]]:
    store = request.app.state.job_store
    live = private.session(request)
    return [_job_to_dict(j) for j in store.all_jobs() if live or not j.hidden]


@router.delete("/downloads")
async def clear_history(request: Request) -> dict[str, Any]:
    store = request.app.state.job_store
    count = store.clear_terminal()
    return {"cleared": count}


@router.post("/downloads/{job_id}/retry")
async def retry_download(job_id: str, request: Request) -> dict[str, Any]:
    """Ask again for what failed or was cancelled; the new job takes its place."""
    store = request.app.state.job_store
    live = private.session(request)
    job = store.get(job_id)
    if job is None or job.spec is None or (job.hidden and not live):
        raise HTTPException(status_code=404, detail="Job not found")
    if job.status not in ("failed", "cancelled"):
        raise HTTPException(status_code=409, detail=f"Job is {job.status}")
    outcome = await queue_download(
        job.spec, store=store, sites=request.app.state.sites, live=live
    )
    if outcome.status == "error":
        raise HTTPException(status_code=502, detail=outcome.error)
    store.clear_terminal(job_id)
    if outcome.job is None:
        return {"episode_name": outcome.episode_name, "status": "skipped"}
    return _job_to_dict(outcome.job)


@router.delete("/downloads/{job_id}")
async def cancel_download(job_id: str, request: Request) -> dict[str, Any]:
    store = request.app.state.job_store
    job = store.get(job_id)
    found = not (job and job.hidden and not private.session(request)) and store.cancel(
        job_id
    )
    if not found:
        from fastapi import HTTPException

        raise HTTPException(status_code=404, detail="Job not found or already terminal")
    return {"id": job_id, "status": "cancelled"}
