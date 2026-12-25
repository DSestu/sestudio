"""Every source of an episode tried at once, for the player to start on the first
that loads and move to the one with the best picture."""

from __future__ import annotations

import asyncio
import json
import logging
import threading
import urllib.parse
from collections.abc import AsyncIterator, Callable
from concurrent.futures import ThreadPoolExecutor
from typing import Any

import httpx
from fastapi import APIRouter, Request
from pydantic import BaseModel, Field

from sestudio import downloaded
from sestudio.sites import site_for
from sestudio.sites.base import StreamCandidate
from sestudio.web.proxy import master_variants
from sestudio.web.routes.stream import described, transcode_source
from sestudio.web.streaming import ClosingStreamingResponse

logger = logging.getLogger(__name__)

router = APIRouter()

#: ffmpegs measuring at once, over every race: a phone runs this server too.
_measuring = threading.Semaphore(6)


class Entrant(BaseModel):
    #: The caller's own name for it, on every line about it.
    id: str
    source: str = "fstream"
    provider: str
    embed_url: str


class RaceRequest(BaseModel):
    entrants: list[Entrant] = Field(max_length=200)


@router.post("/stream/race")
async def race_streams(body: RaceRequest, request: Request) -> ClosingStreamingResponse:
    """Try every entrant at once; a line of JSON each time one has news:

    - ``{"id", "stream"}``: it loads. The descriptor ``/stream/resolve`` gives.
    - ``{"id", "lines", "duration", "safe"}``: then its picture's height (as 16:9,
      so a wide film's 800 lines are 1080), its length (0: unknown), and whether
      any browser decodes it.
    - ``{"id", "error"}``: it does not load.

    One request rather than one per entrant: a browser opens six connections to
    a server, and slow hosts held them all while the video waited for its own.
    Closing it ends whatever is still being tried.
    """
    loop = asyncio.get_running_loop()
    news: asyncio.Queue[dict[str, Any] | None] = asyncio.Queue()
    stop = threading.Event()

    def tell(line: dict[str, Any]) -> None:
        if not stop.is_set():
            loop.call_soon_threadsafe(news.put_nowait, line)

    def run(entrant: Entrant) -> None:
        try:
            _try(request, entrant, stop, tell)
        except Exception as exc:  # noqa: BLE001 — one failing never ends the race
            logger.debug("%s failed to load: %s", entrant.id, exc)
            tell({"id": entrant.id, "error": str(exc) or type(exc).__name__})

    async def lines() -> AsyncIterator[bytes]:
        # Its own threads: the shared ones serve the video already playing.
        pool = ThreadPoolExecutor(min(64, len(body.entrants)) or 1, "race")
        try:
            runs = [loop.run_in_executor(pool, run, e) for e in body.entrants]
            ended = asyncio.gather(*runs, return_exceptions=True)
            ended.add_done_callback(lambda _: news.put_nowait(None))
            while (line := await news.get()) is not None:
                yield json.dumps(line).encode() + b"\n"
        finally:
            stop.set()
            pool.shutdown(wait=False, cancel_futures=True)

    return ClosingStreamingResponse(lines(), media_type="application/x-ndjson")


def _try(
    request: Request,
    entrant: Entrant,
    stop: threading.Event,
    tell: Callable[[dict[str, Any]], None],
) -> None:
    state = request.app.state
    try:
        site = site_for(state.sites, entrant.source)
    except KeyError:
        raise ValueError(f"Unknown source: {entrant.source}") from None
    found = site.resolve_candidate(
        StreamCandidate(entrant.provider, entrant.embed_url), state.providers
    )
    if stop.is_set():
        return
    stream = described(state.proxy_secret, entrant.provider, found)
    token = urllib.parse.parse_qs(urllib.parse.urlparse(stream["url"]).query)["token"]
    url, hls = transcode_source(request, token[0])
    sizes = _load(url, token[0], hls)
    tell({"id": entrant.id, "stream": stream})

    with _measuring:
        if stop.is_set():
            return
        seen = downloaded.glance_stream(url, hls=hls, stop=stop)
    if seen:
        # What ffmpeg reads of a master stops at 1080p; the player's does not.
        sizes.append((seen.width, seen.height))
    tell(
        {
            "id": entrant.id,
            "lines": max((max(h, w * 9 // 16) for w, h in sizes), default=0),
            "duration": seen.duration if seen else 0,
            "safe": bool(seen and seen.cast),
        }
    )


def _load(url: str, token: str, hls: bool) -> list[tuple[int, int]]:
    """Read the start of a stream through this server's own proxy, raising if it
    does not load; the picture sizes its master lists."""
    whole = urllib.parse.urlparse(url)._replace(
        query=urllib.parse.urlencode({"token": token})
    )
    # The loopback HTTPS front has the server's self-signed cert.
    with httpx.Client(verify=False, timeout=30) as client:
        ranged = {} if hls else {"Range": "bytes=0-1"}
        with client.stream("GET", whole.geturl(), headers=ranged) as resp:
            if not resp.is_success:
                raise ValueError(f"source returned HTTP {resp.status_code}")
            text = resp.read().decode("utf-8", "replace") if hls else ""
    if hls and "#EXTM3U" not in text:
        raise ValueError("source sent no playlist")
    return [(w, h) for w, h, _bits in master_variants(text)]
