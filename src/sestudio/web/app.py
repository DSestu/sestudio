from __future__ import annotations

import asyncio
import ipaddress
import logging
import os
import secrets
import socket
from collections.abc import AsyncGenerator
from contextlib import asynccontextmanager, suppress
from functools import cache
from pathlib import Path
from urllib.parse import urlsplit

from fastapi import APIRouter, FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from starlette.datastructures import Headers
from starlette.middleware.gzip import GZipResponder
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles

from sestudio.awake import AwakeWhilePlaying
from sestudio import errors, interpolate, private
from sestudio.config import load_config
from sestudio.logging_config import capture_logs
from sestudio.music import libraries, runner
from sestudio.models import StreamSource
from sestudio.providers.filmoon import FilmoonProvider
from sestudio.providers.luluvid import LuluvidProvider
from sestudio.providers.netu import NetuProvider
from sestudio.providers.premium import PremiumProvider
from sestudio.providers.uqload import UqloadProvider
from sestudio.providers.vidzy import VidzyProvider
from sestudio.providers.voe import VoeProvider
from sestudio.catalogs import build_catalogs
from sestudio.sites import build_sites
from sestudio.web.routes import (
    cast,
    catalogs,
    creators,
    downloads,
    explore,
    health,
    library,
    music_flows,
    music_playlists,
    music_queue,
    music_station,
    downloaded,
    home,
    music,
    music_libraries,
    plan,
    race,
    private as private_routes,
    search,
    seasons,
    servers,
    settings,
    storages,
    sites,
    stream,
    tmdb,
    watchers,
    voices,
)
from sestudio.voices import engine as voices_engine
from sestudio.watchers.poller import run_poller, watchers_enabled
from sestudio.web import forward
from sestudio.web.routes.stream import _proxy_url, keep_upstream
from sestudio.web.worker import JobStore

logger = logging.getLogger(__name__)

# How often the rotating site domains are re-resolved while the server runs.
SITE_REFRESH_SECONDS = 900

_PROVIDERS = {
    "uqload": UqloadProvider(),
    "vidzy": VidzyProvider(),
    "premium": PremiumProvider(),
    "netu": NetuProvider(),
    "luluvid": LuluvidProvider(),
    "filmoon": FilmoonProvider(),
    "voe": VoeProvider(),
}

# An installed wheel bundles the built frontend at sestudio/web/static (via
# force-include); a source checkout has no such dir and uses frontend/dist at
# the repo root (app.py is 4 parents deep) instead.
_MODULE_STATIC = Path(__file__).parent / "static"
_REPO_DIST = Path(__file__).parent.parent.parent.parent / "frontend" / "dist"


def _frontend_dist() -> Path | None:
    for candidate in (_MODULE_STATIC, _REPO_DIST):
        if candidate.exists():
            return candidate
    return None


async def _refresh_sites(app: FastAPI) -> None:
    """Re-resolve every site's rotating domain, tolerating failures."""
    sites = list(app.state.sites.values())
    results = await asyncio.gather(
        *(asyncio.to_thread(site.refresh) for site in sites),
        return_exceptions=True,
    )
    for site, result in zip(sites, results):
        if isinstance(result, BaseException):
            logger.warning("Could not refresh site %s: %s", site.id, result)


async def _refresh_loop(app: FastAPI) -> None:
    while True:
        await asyncio.sleep(SITE_REFRESH_SECONDS)
        await _refresh_sites(app)


def _tidy_after_restart(app: FastAPI) -> None:
    """Nothing a dead process left behind stays stuck: downloads recorded as
    queued under jobs that no longer exist (before the poller can queue new ones)."""
    from sestudio.watchers import store as watcher_store

    try:
        live = {j.id for j in app.state.job_store.all_jobs()}
        watcher_store.watcher_reset_lost_downloads(live)
    except Exception:
        logger.exception("Tidying up after the last run failed")


def _sweep_parts() -> None:
    from sestudio import transfers, tv_encode

    try:
        tv_encode.drop_old_stills()
        transfers.sweep_stale_parts()  # walks the storages: off the request path
    except Exception:
        logger.exception("Sweeping old stills and half-copied files failed")


@asynccontextmanager
async def _lifespan(app: FastAPI) -> AsyncGenerator[None]:
    """Resolve rotating domains up front, then keep them fresh.

    Senpai moves to a new TLD often enough that resolving once per process is
    not enough on a server left running for days. Doing it at startup also
    means the first search does not pay for the lookup.

    Startup is not blocked by a failure: a site that cannot be reached now
    falls back to resolving on demand.

    The watcher poller joins the same task list. It is skipped when
    SESTUDIO_WATCHERS=0 so tests can enter the lifespan without it reaching the
    network.

    SESTUDIO_AI_WARMUP=1 (the Colab notebook) prepares AI frames at startup.
    """
    capture_logs()
    private.ensure()
    libraries.sync_defaults()
    runner.kick(load_config().output_root)
    if os.environ.get("SESTUDIO_AI_WARMUP") == "1":
        # Fetches and times it in the background, instead of when a video first asks.
        interpolate.status()
    voices_engine.keep_ready()
    try:
        await asyncio.to_thread(music_playlists.migrate_mixes)
    except Exception:  # the old mixes stay in their table and are retried next start
        logger.exception("Carrying the mixes over to playlists failed")
    await asyncio.to_thread(_tidy_after_restart, app)
    asyncio.get_running_loop().run_in_executor(None, _sweep_parts)
    await _refresh_sites(app)
    tasks = [asyncio.create_task(_refresh_loop(app))]
    if watchers_enabled():
        tasks.append(asyncio.create_task(run_poller(app)))
    try:
        yield
    finally:
        app.state.job_store.shutdown()  # cancels running downloads, kills yt-dlp
        await asyncio.to_thread(voices_engine.ENGINE.stop)
        for task in tasks:
            task.cancel()
        for task in tasks:
            with suppress(asyncio.CancelledError):
                await task


def _host_allowed(host: str) -> bool:
    """Whether a Host header names this machine rather than a rebinding site."""
    name = (urlsplit("//" + host).hostname or "").lower()
    if not name:
        return False
    try:
        ipaddress.ip_address(name)
        return True
    except ValueError:
        pass
    me = socket.gethostname().lower()
    extra = os.environ.get("SESTUDIO_ALLOWED_HOSTS", "").lower().split(",")
    return name in (
        "localhost",
        "testserver",
        me,
        me.split(".")[0],
        *(h.strip() for h in extra),
    ) or name.endswith((".ts.net", ".local"))


async def _host_guard(request: Request, call_next):
    """Refuse DNS-rebinding hosts and cross-site writes (a page on the web must
    not drive this server through the browser of someone on the network)."""
    if not _host_allowed(request.headers.get("host", "")):
        return JSONResponse({"detail": "Host not allowed"}, status_code=400)
    if (
        request.method in ("POST", "PUT", "PATCH", "DELETE")
        and request.headers.get("sec-fetch-site") == "cross-site"
    ):
        return JSONResponse({"detail": "Cross-site request refused"}, status_code=403)
    return await call_next(request)


_GZIP_TYPES = frozenset(
    {
        "application/json",
        "text/html",
        "text/css",
        "application/javascript",
        "text/javascript",
        "image/svg+xml",
    }
)


class _TextGZip(GZipResponder):
    """Starlette's gzip, but only for text bodies: never media (already
    compressed, and a ranged read must keep its byte offsets), never a 206."""

    passthrough = False

    async def send_with_compression(self, message):
        if message["type"] == "http.response.start":
            headers = Headers(raw=message["headers"])
            kind = headers.get("content-type", "").split(";")[0].strip().lower()
            self.passthrough = (
                kind not in _GZIP_TYPES
                or message["status"] == 206
                or "content-range" in headers
            )
        # Skipped responses bypass the parent entirely: Starlette 1.10 holds the
        # start message back, so flagging it afterwards dropped it (500s).
        if self.passthrough:
            await self.send(message)
        else:
            await super().send_with_compression(message)


class _GZipText:
    def __init__(self, app, minimum_size: int = 1024) -> None:
        self.app = app
        self.minimum_size = minimum_size

    async def __call__(self, scope, receive, send) -> None:
        if scope["type"] == "http" and "gzip" in Headers(scope=scope).get(
            "accept-encoding", ""
        ):
            await _TextGZip(self.app, self.minimum_size)(scope, receive, send)
        else:
            await self.app(scope, receive, send)


@cache
def _api() -> APIRouter:
    """Every API route, built once: FastAPI takes a tenth of a second over them, which
    the tests would pay for each app they make."""
    api = APIRouter()
    api.include_router(search.router, prefix="/api")
    api.include_router(seasons.router, prefix="/api")
    api.include_router(downloads.router, prefix="/api")
    api.include_router(settings.router, prefix="/api")
    api.include_router(voices.router, prefix="/api")
    api.include_router(library.router, prefix="/api")
    api.include_router(downloaded.router, prefix="/api")
    api.include_router(downloaded.video_share, prefix="/api")
    api.include_router(storages.bridge_share, prefix="/api")
    api.include_router(music_queue.router, prefix="/api")
    api.include_router(music_station.router, prefix="/api")
    api.include_router(music_playlists.router, prefix="/api")
    api.include_router(music_flows.router, prefix="/api")
    api.include_router(stream.router, prefix="/api")
    api.include_router(race.router, prefix="/api")
    api.include_router(cast.router, prefix="/api")
    api.include_router(plan.router, prefix="/api")
    api.include_router(tmdb.router, prefix="/api")
    api.include_router(sites.router, prefix="/api")
    api.include_router(catalogs.router, prefix="/api")
    api.include_router(watchers.router, prefix="/api")
    api.include_router(creators.router, prefix="/api")
    api.include_router(explore.router, prefix="/api")
    api.include_router(home.router, prefix="/api")
    api.include_router(music.router, prefix="/api")
    api.include_router(music_libraries.router, prefix="/api")
    api.include_router(music_libraries.share, prefix="/api")
    api.include_router(health.router, prefix="/api")
    api.include_router(servers.router, prefix="/api")
    api.include_router(storages.router, prefix="/api")
    api.include_router(private_routes.router, prefix="/api")
    return api


def create_app(live_domain: str | None = None) -> FastAPI:
    app = FastAPI(title="sestudio", docs_url="/api/docs", lifespan=_lifespan)

    app.add_middleware(
        CORSMiddleware,
        allow_origins=["http://localhost:5173"],  # Vite dev server
        allow_methods=["*"],
        allow_headers=["*"],
    )

    app.add_middleware(_GZipText)
    app.add_middleware(AwakeWhilePlaying)

    @app.exception_handler(errors.Invalid)
    async def _invalid(_: Request, exc: errors.Invalid) -> JSONResponse:
        return JSONResponse({"detail": str(exc)}, status_code=400)

    app.state.sites = build_sites(live_domain)
    app.state.catalogs = build_catalogs(app.state.sites)
    app.state.providers = _PROVIDERS
    app.state.proxy_secret = secrets.token_bytes(32)
    app.state.site_health = {}  # site id -> (monotonic, entry): routes/health.py
    app.state.dlna_renderers = {}  # udn -> control location, populated by discovery
    app.state.dlna_dmr = None  # active DmrDevice for the current cast session
    #: The last a TV said of how it plays: (its device, the answer, when).
    app.state.dlna_said = (None, {}, 0.0)
    app.state.dlna_title = ""
    app.state.dlna_pt = ""  # the pass its TV reads a private file with
    app.state.dlna_stopped_at = None
    # When a lost cast was last looked for, and the TVs last discovered for
    # it (routes/cast.py `adopt_lost_cast`).
    app.state.dlna_adopt_at = app.state.dlna_discovered_at = float("-inf")
    app.state.dlna_adopt_task = None
    # Settings of a cast in progress that can change while it plays, by its
    # live id ("dlna" for the TV, a random one per Chromecast load): see
    # web/tv.py `live_settings`.
    app.state.live = {}
    # The direct HTTP port uvicorn listens on. Cast devices fetch media over
    # plain HTTP on this port even when the UI is fronted by HTTPS (Caddy), so
    # it must be the real listen port, not whatever the browser connected to.
    # None means "no HTTP server" (serve --no-http): media then goes over HTTPS.
    app.state.http_port = 8080
    app.state.https_port = None

    def local_proxy(source: StreamSource) -> str | None:
        """This server's proxy URL for a stream, for yt-dlp to download from: plain
        HTTP, the loopback listener with --no-http (yt-dlp refuses the self-signed cert).
        """
        port = getattr(app.state, "local_http_port", None) or app.state.http_port
        if port is None:
            return None
        path = _proxy_url(
            app.state.proxy_secret,
            source.url,
            source.referer,
            source.provider,
            keep_upstream(source.upstream),
        )
        return f"http://127.0.0.1:{port}{path}"

    app.state.sites["web"].local_url = local_proxy

    app.state.job_store = JobStore(
        provider_registry=_PROVIDERS,
        sites=app.state.sites,
        watcher_max_concurrent=load_config().watcher_max_concurrent,
        local_proxy=local_proxy,
    )

    app.router.routes.extend(_api().routes)
    servers.restore(app)
    # Switched to another server: /api goes there (web/forward.py).
    app.middleware("http")(forward.middleware)
    # Added last, so it runs first.
    app.middleware("http")(_host_guard)

    # Serve built frontend if available (installed static dir or source dist)
    dist = _frontend_dist()
    if dist is not None:
        app.mount("/assets", StaticFiles(directory=str(dist / "assets")), name="assets")

        @app.get("/{full_path:path}", include_in_schema=False)
        async def spa_fallback(full_path: str) -> FileResponse:
            # The build's top-level files (manifest, service worker, icons) as
            # themselves, so the app installs. Resolved, so "..", "\" and
            # symlinks cannot reach outside dist.
            file = (dist / full_path).resolve()
            if file.parent == dist.resolve() and file.is_file():
                return FileResponse(str(file))
            return FileResponse(str(dist / "index.html"))

    return app
