from __future__ import annotations

import asyncio
import datetime
import logging
import re
import socket
import time
import urllib.parse
from typing import Any

import httpx
from fastapi import APIRouter, HTTPException, Request
from fastapi.responses import Response
from pydantic import BaseModel, Field

from async_upnp_client.profiles.dlna import TransportState

from sestudio import dlna, downloaded, interpolate, metrics
from sestudio import hls_encode
from sestudio import tv_encode
from sestudio import private as pstore
from sestudio import storage as storages
from sestudio.web import forward
from sestudio.web import hls as hls_builds
from sestudio.web import ptoken
from sestudio.web import tv as tv_pipe
from sestudio.web.routes.downloaded import (
    _on,
    _resolved,
    check_fps,
    media_key,
    offered_rung,
    private_key,
)
from sestudio.web.proxy import master_variants
from sestudio.web.routes.stream import short_token, source_qualities, transcode_source

logger = logging.getLogger(__name__)

router = APIRouter()

_MIME_BY_KIND = {
    "mp4": "video/mp4",
    "hls": "application/vnd.apple.mpegurl",
    # The station: live MPEG-TS, which a TV is told about like the encoded streams.
    "ts": tv_encode.TV_MEDIA_TYPE,
}


def _local_ip_for(host: str) -> str:
    """Return this host's IP on the interface that routes to *host*.

    The renderer fetches the stream itself, so it must be handed our LAN IP —
    not whatever the browser used (often localhost, which points the TV at
    itself and yields UPnP 716 "Resource not found").
    """
    sock = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    try:
        sock.connect((host, 80))
        return sock.getsockname()[0]
    finally:
        sock.close()


@router.get("/tls-permission")
async def tls_permission() -> Response:
    """Allow-any permission endpoint for Caddy's on-demand TLS (see start.bat).

    Caddy calls this before minting a self-signed cert for whatever host/IP a
    client connects by, so the HTTPS front works over a port-forward regardless
    of the address used. This is a trusted single-user LAN tool, so any host is
    allowed (a 200 response means "issue the cert").
    """
    return Response(status_code=200)


@router.get("/cast/http-port")
async def http_port(request: Request) -> dict[str, Any]:
    """The direct HTTP port cast devices should fetch media on (see app.state.http_port).

    Used by the browser to build a plain-HTTP media URL for Chromecast even when
    the UI itself is served over HTTPS (Caddy) — Chromecast can't verify a local
    CA, so the media must not go through the HTTPS proxy.

    ``null`` when there is no HTTP server at all (``serve --no-http``): the
    browser must then keep the media on the page's own HTTPS origin. Handing out
    an ``http://`` URL on the TLS port instead — what this used to do — leaves
    the receiver fetching plaintext from a TLS socket, so it buffers at 00:00
    until it times out.

    ``lan_host``: this machine's LAN address now, for a page opened on
    localhost, whose own host would point the receiver at itself.
    """
    lan_state = getattr(request.app.state, "lan", None) or {}
    return {"http_port": request.app.state.http_port, "lan_host": lan_state.get("ip")}


@router.get("/cast/dlna/renderers")
async def list_renderers(request: Request) -> list[dict[str, str]]:
    """Discover DLNA renderers and cache their control locations for /play."""
    renderers = await dlna.discover_renderers()
    request.app.state.dlna_renderers = {r["udn"]: r["location"] for r in renderers}
    return [{"name": r["name"], "udn": r["udn"]} for r in renderers]


class DlnaPlayRequest(BaseModel):
    renderer_udn: str
    proxy_url: str
    kind: str = "mp4"
    title: str = "sestudio"
    #: The browser player's caption language, burnt in for a stored file.
    subtitle_lang: str | None = None
    #: A lighter rung's height (see ``hls_encode.HLS_LADDER``) for a stored
    #: file, re-encoded down to it; 0 sends the best the TV takes.
    quality: int = 0
    #: A frame rate (see ``hls_encode.FRAME_RATES``); 0 for the source's own.
    fps: int = 0


def _other_rate(fps: int, source_fps: float) -> bool:
    """Whether *fps* asks for a rate other than the source's own."""
    return bool(fps and source_fps and abs(fps - source_fps) > 0.5)


class CastPlan(BaseModel):
    """What a TV is sent for a stream (see ``plan_cast``)."""

    proxy_url: str
    mime_type: str
    duration: float | None = None
    #: The token a private file's URLs (a Chromecast's HLS too) carry, else "".
    pt: str = ""


def _private_ok(request: Request, url: str) -> bool:
    """Whether *url*, one of this server's media URLs, may reach a private storage
    for this caller: a live session, or the ``pt=`` token the URL carries."""
    if pstore.session(request):
        return True
    parsed = urllib.parse.urlparse(url)
    if not parsed.path.startswith("/api/downloaded/"):
        return False
    q = urllib.parse.parse_qs(parsed.query)
    key = media_key(q.get("storage", [storages.LOCAL])[0], q.get("path", [""])[0])
    return ptoken.ok(request.app.state.proxy_secret, key, q.get("pt", [""])[0])


def _is_private(url: str) -> bool:
    parsed = urllib.parse.urlparse(url)
    if not parsed.path.startswith("/api/downloaded/"):
        return False
    q = urllib.parse.parse_qs(parsed.query)
    return private_key(q.get("path", [""])[0], q.get("storage", [storages.LOCAL])[0])


async def plan_cast(
    body: DlnaPlayRequest, request: Request, private: bool | None = None
) -> CastPlan:
    """The path, type and length a TV is sent for ``body``: the file as it is,
    or re-encoded (a caption to burn, a lighter quality, another frame rate,
    another voice, a format a TV cannot read). Runs where the files are: on
    the server in use, through ``/api/cast/plan``, when another is in use."""
    check_fps(body.fps)
    if private is None:  # a cast already running replays its own URL with True
        private = pstore.session(request)
    mime_type = _MIME_BY_KIND.get(body.kind, "video/mp4")
    proxy_url = body.proxy_url
    duration: float | None = None
    parsed = urllib.parse.urlparse(proxy_url)
    if parsed.path == "/api/downloaded/file":
        query = urllib.parse.parse_qs(parsed.query)
        stored = query.get("path", [""])[0]
        on = query.get("storage", [storages.LOCAL])[0]
        target = await asyncio.to_thread(_resolved, stored, on, private)
        audio = int(query.get("audio", ["0"])[0])
        lang = body.subtitle_lang or ""
        burn = (
            bool(lang)
            and (await asyncio.to_thread(tv_encode.tv_subtitle, target, lang))
            is not None
        )
        # What a browser cannot play is what a TV is least likely to, and a
        # caption can only reach the TV inside the picture: both are re-encoded.
        # A lighter quality is an encode too: the file as stored is the best one.
        # One at or above the file's own size is that best one, not an encode.
        rung = (
            offered_rung(
                await asyncio.to_thread(hls_encode.hls_variants, target), body.quality
            )
            if body.quality
            else 0
        )
        lighter = rung != 0
        # Another frame rate is an encode too, and the file has only its own.
        tracks = await asyncio.to_thread(downloaded.tracks_of, target)
        rate = _other_rate(body.fps, tracks.video_fps)
        # And a voice other than the file's default, which is the one a TV
        # plays of the file itself.
        default = next((t.index for t in tracks.audio if t.default), 0)
        voice = len(tracks.audio) > 1 and audio != default
        if (
            burn
            or lighter
            or rate
            or voice
            or not await asyncio.to_thread(downloaded.browser_can_play, target)
        ):
            proxy_url = (
                f"/api/downloaded/tv?path={urllib.parse.quote(stored)}"
                f"{_on(on)}&audio={audio}"
            )
            if burn:
                proxy_url += f"&lang={urllib.parse.quote(lang)}"
            if lighter:
                proxy_url += f"&rung={rung}"
            if rate:
                proxy_url += f"&fps={body.fps}"
            # Its settings can then change without the TV reconnecting.
            proxy_url += "&live=dlna"
            mime_type = tv_encode.TV_MEDIA_TYPE
            duration = await asyncio.to_thread(downloaded.duration_of, target)
        else:
            # Sent as it is — mkv, avi… — and a TV told "video/mp4" for one
            # answers "file cannot be recognized", so declare what it really is.
            mime_type = downloaded.media_type_for(stored)
        if private_key(stored, on):
            # The TV has no cookie: it gets a token for this one file (§14.0).
            token = ptoken.mint(request.app.state.proxy_secret, media_key(on, stored))
            proxy_url += f"&pt={token}"
    elif parsed.path == "/api/stream/proxy":
        token = urllib.parse.parse_qs(parsed.query).get("token", [""])[0]
        # A quality of a master that holds its own is read alone, not encoded
        # down from the best: the TV gets that variant, re-encoded as it is.
        height = body.quality if source_qualities(request, token) else 0
        source, hls = transcode_source(request, token, height)
        probe = (
            await asyncio.to_thread(downloaded.probe_stream, source, hls=hls)
            if hls or body.quality or body.fps
            else None
        )
        rung = (
            offered_rung(hls_encode.ladder(probe.width, probe.height), body.quality)
            if probe and body.quality and not height
            else 0
        )
        rate = bool(probe) and _other_rate(body.fps, probe.fps)
        # Few TVs follow HLS, and a lighter quality or another frame rate is an
        # encode: each gets the provider's stream re-encoded into one stream.
        if hls or rung or rate:
            proxy_url = "/api/stream/tv?" + urllib.parse.urlencode({"token": token})
            if rung:
                proxy_url += f"&rung={rung}"
            if rate:
                proxy_url += f"&fps={body.fps}"
            if height:
                proxy_url += f"&height={height}"
            proxy_url += "&live=dlna"
            mime_type = tv_encode.TV_MEDIA_TYPE
            duration = probe.duration if probe else None
        proxy_url = proxy_url.replace(token, short_token(token))
    token = urllib.parse.parse_qs(urllib.parse.urlparse(proxy_url).query).get(
        "pt", [""]
    )[0]
    return CastPlan(
        proxy_url=proxy_url, mime_type=mime_type, duration=duration, pt=token
    )


@router.post("/cast/plan")
async def cast_plan(body: DlnaPlayRequest, request: Request) -> CastPlan:
    return await plan_cast(body, request)


@router.post("/cast/dlna/play")
async def dlna_play(
    body: DlnaPlayRequest, request: Request, private: bool | None = None
) -> dict[str, Any]:
    """Push a (proxied) stream URL to a previously discovered renderer."""
    renderers: dict[str, str] = getattr(request.app.state, "dlna_renderers", {})
    location = renderers.get(body.renderer_udn)
    if location is None:
        raise HTTPException(
            status_code=404, detail="Unknown renderer — re-scan and try again"
        )

    upstream = getattr(request.app.state, "upstream", None)
    if upstream:
        # The files are over there: it decides what the TV is sent; the TV
        # fetches it from here, and the forwarder streams it from there.
        try:
            r = await forward.request(
                upstream, "POST", "/api/cast/plan", body.model_dump()
            )
        except httpx.HTTPError as exc:
            raise HTTPException(502, f"{upstream['name']} is not answering") from exc
        if r.status_code >= 400:
            detail = (
                r.json().get("detail")
                if "json" in r.headers.get("content-type", "")
                else r.text
            )
            raise HTTPException(r.status_code, detail)
        planned = CastPlan(**r.json())
    else:
        planned = await plan_cast(body, request, private)
    proxy_url, mime_type, duration = (
        planned.proxy_url,
        planned.mime_type,
        planned.duration,
    )

    # The renderer fetches the stream itself, so build an absolute HTTP URL on
    # our LAN IP facing the renderer (browsing via localhost would otherwise
    # point the TV at itself). DLNA is plain HTTP on the direct server port.
    renderer_host = urllib.parse.urlparse(location).hostname or ""
    lan_ip = _local_ip_for(renderer_host)
    http_port = request.app.state.http_port
    if http_port is not None:
        media_url = f"http://{lan_ip}:{http_port}{proxy_url}"
    else:
        # HTTPS-only (serve --no-http). A renderer that rejects the self-signed
        # cert cannot play this, but an https URL is at least well-formed —
        # http:// on the TLS port never is.
        media_url = f"https://{lan_ip}:{request.app.state.https_port}{proxy_url}"

    try:
        dmr = await dlna.play_on_renderer(
            location, media_url, body.title, mime_type, duration
        )
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"DLNA play failed: {exc}") from exc

    # Cache the device so the session can be controlled (play/pause/seek/etc).
    request.app.state.dlna_dmr = dmr
    request.app.state.dlna_title = body.title
    # Kept so the quality can be changed later from any page, even one opened
    # after the cast began: only the server knows what the TV was sent.
    request.app.state.dlna_play = body
    # A new video starts from what it was asked for, not the last one's changes.
    request.app.state.live.pop("dlna", None)
    request.app.state.dlna_live = "&live=dlna" in proxy_url
    secret = _is_private(body.proxy_url)
    request.app.state.dlna_private = secret
    # The token in media_url is for the TV, not for a device with no session.
    shown = not secret or pstore.session(request)
    return {
        "status": "playing",
        "renderer": body.renderer_udn,
        "media_url": media_url if shown else "",
    }


@router.get("/media/options")
async def media_options(request: Request, url: str | None = None) -> dict[str, Any]:
    """What *url* can be played at: its heights, the source's own first, the
    frame rates on offer, and the source's own rate.

    *url* is any media URL this server hands out for a stored file or a
    provider's stream. Without it, the video last sent to a DLNA TV, so a page
    opened after the cast began can still offer the right lists. Heights are
    empty when the size is unknown; the caller then offers fixed steps the
    server clamps.

    A frame rate above the source's is drawn by AI, so it is only offered where
    that runs on a GPU: on the CPU it would not keep up with playback.
    """
    none = {"heights": [], "bandwidths": [], "fps": 0, "frame_rates": []}
    if url is None:
        last: DlnaPlayRequest | None = getattr(request.app.state, "dlna_play", None)
        if last is None:
            return none
        url, mine = last.proxy_url, True
    else:
        mine = _private_ok(request, url)
    found = await _variants_for(request, url, mine)
    if found is None:
        return none
    variants, fps = found
    ai = await asyncio.to_thread(interpolate.status) if fps > 0 else {}
    gpu = ai.get("gpu", False)
    # Judged at the source's own size: what is drawn at Source quality, the
    # player's default, and what has to keep up.
    width, height = next(((w, h) for _s, w, h, _b in variants if w and h), (1280, 720))

    def offered(rate: int) -> bool:
        if rate < fps - 0.5:
            return True  # dropping frames costs nothing
        if rate <= fps + 0.5 or not gpu:
            return False  # the source's own, or AI that cannot keep up
        return interpolate.sustains(rate, fps, width, height)

    sizes = [(w or width, h) for _step, w, h, _b in variants if h]

    def speeds(rate: int) -> list[float | None]:
        """× real time drawing up to *rate* at each quality; None for a drop."""
        if rate <= fps + 0.5:
            return [None] * len(sizes)
        found = [interpolate.realtime(rate, fps, w, h) for w, h in sizes]
        # JSON has no infinity: a cost measured as nothing is as fast as can be.
        return [None if s is None else min(s, 99.0) for s in found]

    # A thread: the first ask measures the GPU, which runs the model.
    def work() -> tuple[list[int], list[list[float | None]]]:
        found = [rate for rate in hls_encode.FRAME_RATES if fps and offered(rate)]
        return found, [speeds(rate) for rate in found]

    rates, ai_speeds = await asyncio.to_thread(work)
    preparing = ai.get("preparing", False)
    state = (
        "disabled"
        if ai.get("disabled")
        else "preparing"
        if preparing
        else "ready"
        if gpu
        else "no_gpu"
    )
    return {
        "heights": [height for _step, _w, height, _b in variants if height],
        # Bits a second each needs at the source's rate, as the master lists.
        "bandwidths": [bits for _step, _w, height, bits in variants if height],
        "fps": fps,
        "frame_rates": rates,
        # Per rate offered, per height: how many times faster than playback
        # the GPU draws it, as measured once (see `interpolate.realtime`).
        "ai_speeds": ai_speeds,
        # Fetching the AI runtime on first use: ask again shortly for its rates.
        "preparing": preparing,
        "ai": state,
        # The rates AI could draw above the source's, offered or not: shown
        # as getting ready while preparing, and named where none can be.
        "drawable_rates": [r for r in hls_encode.FRAME_RATES if fps and r > fps + 0.5],
    }


async def _variants_for(
    request: Request, url: str, private: bool = False
) -> tuple[list[tuple[int, int, int, int]], float] | None:
    """The renditions of the media at *url*, and its own frame rate; None when
    it is not a stored file or a provider's stream, or cannot be read."""
    parsed = urllib.parse.urlparse(url)
    query = urllib.parse.parse_qs(parsed.query)
    if parsed.path.startswith("/api/downloaded/"):
        target = await asyncio.to_thread(
            _resolved,
            query.get("path", [""])[0],
            query.get("storage", [storages.LOCAL])[0],
            private,
        )
        variants = await asyncio.to_thread(hls_encode.hls_variants, target)
        fps = (await asyncio.to_thread(downloaded.tracks_of, target)).video_fps
        return variants, fps
    if parsed.path.startswith("/api/stream/"):
        token = query.get("token", [""])[0]
        source, hls = transcode_source(request, token)
        probe = await asyncio.to_thread(downloaded.probe_stream, source, hls=hls)
        if probe is None:
            return None
        if source_qualities(request, token):
            # The master's own pictures, each its own rung: picked, not encoded.
            whole = urllib.parse.urlparse(source)._replace(
                query=urllib.parse.urlencode({"token": token})
            )
            text = await asyncio.to_thread(_text_of, whole.geturl())
            own = [(h, w, h, bits) for w, h, bits in master_variants(text)]
            return own or hls_encode.ladder(probe.width, probe.height), probe.fps
        return hls_encode.ladder(probe.width, probe.height), probe.fps
    return None


def _text_of(url: str) -> str:
    """The body at *url*, one of this server's own (see `transcode_source`)."""
    # The loopback HTTPS front has the server's self-signed cert.
    with httpx.Client(verify=False, timeout=30) as client:
        return client.get(url).text


@router.get("/media/metrics")
async def media_metrics(
    request: Request,
    url: str | None = None,
    position: float = 0,
    buffered: float = 0,
) -> dict[str, Any]:
    """The machine's load, and how many seconds past *position* the server has
    ready of the media at *url*: ``ahead`` at the source's rate, one segment
    after another; ``ai_ahead`` drawn by AI, wherever they fall. Of the *buffered* seconds the player holds past *position*,
    ``client_ai`` were sent drawn. ``working``: whether it is making any of it
    now; if not, having none ready is not it being slow. Without *url*, of the DLNA TV: ``ahead`` is
    what it has been sent beyond *position*, buffered in the TV. None for a URL
    that is not one of the server's re-encodings."""
    load = await asyncio.to_thread(metrics.system)
    none = {"ai_ahead": None, "client_ai": None, "ai_speed": None, "working": None}
    if url is None:
        sent = max(0.0, tv_pipe.tv_sent[0] - position)
        return {**load, **none, "ahead": sent}
    media = _media_of(request, url)
    if not media:
        return {**load, **none, "ahead": None}
    raw, drawn = hls_builds.RAW, hls_builds.DRAWN
    return {
        **load,
        "ahead": raw.ahead(media, position),
        "ai_ahead": drawn.beyond(media, position),
        "client_ai": drawn.sent_within(media, position, position + buffered),
        # How many times faster than playback its AI frames were last drawn.
        "ai_speed": hls_builds.draw_speed(media),
        "working": raw.working(media) or drawn.working(media),
    }


def _media_of(request: Request, url: str) -> str | None:
    """What segments of the media at *url* are made under: a stored file's
    path, or a provider's stream as the server reads it."""
    parsed = urllib.parse.urlparse(url)
    query = urllib.parse.parse_qs(parsed.query)
    if parsed.path.startswith("/api/downloaded/"):
        return query.get("path", [""])[0] or None
    if parsed.path.startswith("/api/stream/"):
        return transcode_source(request, query.get("token", [""])[0])[0]
    return None


@router.get("/media/ai-shown")
async def media_ai_shown(
    request: Request, url: str, position: float
) -> dict[str, bool]:
    """Whether the segment playing at *position* of the media at *url* was
    sent drawn by AI, or at the source's rate while those were not ready: what
    a Chromecast shows, which it does not say itself."""
    media = _media_of(request, url)
    index = int(position // hls_encode.HLS_SEGMENT_SECONDS)
    built = hls_builds.DRAWN.built.get(media or "")
    return {"shown": bool(built and index in built[2])}


class PlayheadRequest(BaseModel):
    #: The playlist playing: one of the server's re-encodings.
    url: str
    position: float = Field(ge=0)


@router.post("/media/playhead")
async def media_playhead(body: PlayheadRequest, request: Request) -> dict[str, Any]:
    """Where a browser plays, so AI frames are drawn from just past there.
    ``swap`` — the next ones are ready: fetch them again to show them now
    rather than after what it buffered at the source's rate. ``ready`` —
    seconds drawn past the segment playing, one after another: how far it can
    read ahead and be sent AI frames throughout. ``shown`` — the segment playing
    was sent drawn: AI frames are on screen."""
    media = _media_of(request, body.url)
    if not media:
        return {"swap": False, "ready": 0.0, "shown": False}
    swap, ready, shown = hls_builds.playhead(media, body.position)
    return {"swap": swap, "ready": ready, "shown": shown}


class CastLiveRequest(BaseModel):
    #: "dlna" for the TV, else the id a Chromecast load carries as `live=`.
    id: str = Field(pattern=r"^[A-Za-z0-9_-]{1,64}$")
    #: A height (see ``DlnaPlayRequest``); 0 for the best.
    quality: int = 0
    #: A frame rate; 0 for the source's own.
    fps: int = 0


@router.post("/cast/live")
async def cast_live(body: CastLiveRequest, request: Request) -> dict[str, Any]:
    """Change the quality and frame rate of a cast in progress, in place.

    The next segments a Chromecast fetches, or the next part of the stream a
    TV is sent, come at the new settings: no reload, no black, shown once the
    receiver has played what it had buffered. The one exception is a TV still
    playing the file itself, which has to move to the re-encoded stream once:
    that restarts it, said by ``restarted``, and the caller seeks it back.
    """
    check_fps(body.fps)
    fps = body.fps
    if body.id != "dlna":
        # 0 leaves the rung to the receiver, which picks one from the master.
        live = request.app.state.live.setdefault(body.id, {})
        live.update(rung=body.quality or None, fps=fps)
        return {"restarted": False}
    _active_dmr(request)
    last: DlnaPlayRequest | None = getattr(request.app.state, "dlna_play", None)
    if last is None:
        raise HTTPException(status_code=409, detail="No active DLNA session")
    wanted = last.model_copy(update={"quality": body.quality, "fps": fps})
    token = urllib.parse.parse_qs(urllib.parse.urlparse(last.proxy_url).query).get(
        "token", [""]
    )[0]
    # Another variant of a master is another stream to read: started again.
    if not getattr(request.app.state, "dlna_live", False) or (
        token and source_qualities(request, token)
    ):
        return {**await dlna_play(wanted, request, True), "restarted": True}
    found = await _variants_for(request, last.proxy_url, True)
    rung = offered_rung(found[0], body.quality) if found and body.quality else 0
    request.app.state.live.setdefault("dlna", {}).update(rung=rung, fps=fps)
    request.app.state.dlna_play = wanted
    return {"restarted": False}


def _cast_file(request: Request, url: str | None) -> tuple[str, str, int, str | None]:
    """What is cast, for its tracks: its live id, the stored file's path ("" for
    anything else), and the audio track and captions it was sent with. Without
    *url*, the DLNA TV's."""
    live, lang = "dlna", None
    if url is None:
        last: DlnaPlayRequest | None = getattr(request.app.state, "dlna_play", None)
        if last is None:
            return live, "", 0, None
        url, lang = last.proxy_url, last.subtitle_lang
    parsed = urllib.parse.urlparse(url)
    query = urllib.parse.parse_qs(parsed.query)
    if parsed.path.startswith("/api/stream/"):
        return query.get("live", [""])[0], "", 0, None
    live = query.get("live", [live])[0]
    path = media_key(
        query.get("storage", [storages.LOCAL])[0], query.get("path", [""])[0]
    )
    return live, path, int(query.get("audio", ["0"])[0]), lang


@router.get("/cast/tracks")
async def cast_tracks(request: Request, url: str | None = None) -> dict[str, Any]:
    """The audio and caption tracks of the stored file being cast — at *url*,
    a Chromecast's playlist, or without it the DLNA TV's — and those playing.
    Empty for a provider's stream, which comes with one of each."""
    live, path, audio, lang = _cast_file(request, url)
    shown = _private_ok(request, url) if url else pstore.session(request)
    # The TV's own file, asked without a session, says nothing; a URL is judged
    # like any other media URL (an unknown id's own answer).
    if not path or (url is None and not shown and private_key(path)):
        return {"audio": [], "subtitles": [], "audio_now": 0, "lang_now": None}
    from sestudio.web.routes.downloaded import get_downloaded_tracks

    found = await get_downloaded_tracks(path, storages.LOCAL, shown)
    changed = request.app.state.live.get(live) or {}
    return {
        **found,
        "audio_now": changed.get("audio", audio),
        "lang_now": changed["lang"] if "lang" in changed else lang,
    }


class CastTracksRequest(BaseModel):
    #: "dlna" for the TV, else the id a Chromecast load carries as `live=`.
    id: str = Field(pattern=r"^[A-Za-z0-9_-]{1,64}$")
    #: The audio track to hear; None leaves it.
    audio: int | None = Field(default=None, ge=0)
    #: The language of the captions burnt into a TV's picture, "" for none;
    #: None leaves them. A Chromecast shows its own, changed on the receiver.
    lang: str | None = Field(default=None, max_length=16)


@router.post("/cast/tracks")
async def cast_set_tracks(body: CastTracksRequest, request: Request) -> dict[str, Any]:
    """Change the audio track or captions of a cast in progress, in place, as
    ``/cast/live`` changes its quality — or, for a TV still playing the file
    itself, by restarting it on the re-encoded stream (``restarted``)."""
    changes: dict[str, Any] = {}
    if body.audio is not None:
        changes["audio"] = body.audio
    if body.lang is not None:
        changes["lang"] = body.lang or None
    if body.id != "dlna" or getattr(request.app.state, "dlna_live", False):
        request.app.state.live.setdefault(body.id, {}).update(changes)
        return {"restarted": False}
    _active_dmr(request)
    last: DlnaPlayRequest | None = getattr(request.app.state, "dlna_play", None)
    if last is None:
        raise HTTPException(status_code=409, detail="No active DLNA session")
    parsed = urllib.parse.urlparse(last.proxy_url)
    query = urllib.parse.parse_qs(parsed.query)
    if "audio" in changes:
        query["audio"] = [str(changes["audio"])]
    wanted = last.model_copy(
        update={
            "proxy_url": parsed._replace(
                query=urllib.parse.urlencode(query, doseq=True)
            ).geturl(),
            "subtitle_lang": changes.get("lang", last.subtitle_lang),
        }
    )
    return {**await dlna_play(wanted, request, True), "restarted": True}


def _active_dmr(request: Request):
    dmr = getattr(request.app.state, "dlna_dmr", None)
    if dmr is None:
        raise HTTPException(status_code=409, detail="No active DLNA session")
    return dmr


#: How often a lost cast is looked for, and the TVs discovered for it.
_ADOPT_EVERY = 30.0
_DISCOVER_EVERY = 300.0


def _look_for_lost_cast(app) -> None:
    """Start :func:`adopt_lost_cast` in the background, at most once per
    ``_ADOPT_EVERY``: a status request never waits on a TV."""
    state = app.state
    task = state.dlna_adopt_task
    if (task is not None and not task.done()) or (
        time.monotonic() - state.dlna_adopt_at < _ADOPT_EVERY
    ):
        return
    state.dlna_adopt_at = time.monotonic()
    state.dlna_adopt_task = asyncio.create_task(adopt_lost_cast(app))


async def adopt_lost_cast(app) -> None:
    """Take back a cast this server sent but no longer holds (a Play that timed
    out, a restart): the first known TV playing or paused on a URI of this
    server becomes the session. A cast started meanwhile wins."""
    state = app.state
    if not state.dlna_renderers and (
        time.monotonic() - state.dlna_discovered_at >= _DISCOVER_EVERY
    ):
        state.dlna_discovered_at = time.monotonic()
        found = await dlna.discover_renderers()
        state.dlna_renderers = {r["udn"]: r["location"] for r in found}
    ports = {state.http_port, state.https_port} - {None}
    for location in list(state.dlna_renderers.values()):
        try:
            dmr = await dlna.make_device(location)
            await dmr.async_update()
            ours = _local_ip_for(urllib.parse.urlparse(location).hostname or "")
        except Exception as exc:  # noqa: BLE001 — a TV off or gone
            logger.debug("DLNA %s not answering: %s", location, exc)
            continue
        if dmr.transport_state not in (
            TransportState.PLAYING,
            TransportState.PAUSED_PLAYBACK,
        ):
            continue
        uri = urllib.parse.urlparse(dmr.av_transport_uri or dmr.current_track_uri or "")
        if (
            uri.hostname != ours
            or uri.port not in ports
            or not uri.path.startswith("/api/")
        ):
            continue
        if state.dlna_dmr is None:
            state.dlna_dmr, state.dlna_title = dmr, ""
            # What it was sent is not known again: no quality or rate changes.
            state.dlna_play, state.dlna_live = None, False
        return


@router.get("/cast/dlna/status")
async def dlna_status(request: Request) -> dict[str, Any]:
    """Current DLNA session state for the control UI. Reports disconnected when
    there is no session or the renderer is unreachable."""
    dmr = getattr(request.app.state, "dlna_dmr", None)
    if dmr is None:
        _look_for_lost_cast(request.app)
        return {"connected": False}
    try:
        await dmr.async_update()
        state = dmr.transport_state
        position, duration = dmr.media_position or 0, dmr.media_duration or 0
        clock = _server_clock(request.app.state, dmr)
        if clock is not None:
            position, duration = clock
        hidden = getattr(request.app.state, "dlna_private", False) and not (
            pstore.session(request)
        )
        return {
            "connected": True,
            "title": "Something is playing"
            if hidden
            else getattr(request.app.state, "dlna_title", "")
            or (dmr.media_title or ""),
            "state": getattr(state, "value", str(state)) if state is not None else "",
            "position": position,
            "duration": duration,
            "volume": dmr.volume_level if dmr.volume_level is not None else 1.0,
            "muted": bool(dmr.is_volume_muted),
            "can_pause": bool(dmr.can_pause),
            # What it was sent: the player tells the station's stream from a video.
            "media": ""
            if hidden
            else getattr(
                getattr(request.app.state, "dlna_play", None), "proxy_url", ""
            ),
        }
    except Exception as exc:  # noqa: BLE001 — renderer gone/unreachable
        logger.debug("DLNA status update failed: %s", exc)
        return {"connected": False}


class DlnaSeekRequest(BaseModel):
    seconds: float


class DlnaVolumeRequest(BaseModel):
    level: float  # 0..1


class DlnaMuteRequest(BaseModel):
    muted: bool


@router.post("/cast/dlna/pause")
async def dlna_pause(request: Request) -> dict[str, Any]:
    await _active_dmr(request).async_pause()
    return {"status": "paused"}


@router.post("/cast/dlna/resume")
async def dlna_resume(request: Request) -> dict[str, Any]:
    await _active_dmr(request).async_play()
    return {"status": "playing"}


def _clockless_tv(dmr) -> bool:
    """A re-encoded TV stream on a renderer that reports no length (Freebox
    Player): it keeps no clock, and does not seek by itself."""
    path = urllib.parse.urlparse(dmr.av_transport_uri or "").path
    return not dmr.media_duration and path.endswith("/tv")


def _sent_length(dmr) -> float:
    """The length a cast was sent with, from its DIDL ``res duration``."""
    meta = dmr._state_variable("AVT", "AVTransportURIMetaData")
    found = re.search(r'duration="(\d+):(\d+):([\d.]+)"', (meta and meta.value) or "")
    if not found:
        return 0.0
    hours, minutes, seconds = found.groups()
    return int(hours) * 3600 + int(minutes) * 60 + float(seconds)


def _server_clock(state, dmr) -> tuple[float, float] | None:
    """Position and length of a clockless TV's stream, as the server counts
    them: from where its encode last started, frozen while it is paused."""
    if not _clockless_tv(dmr):
        return None
    now = time.monotonic()
    clock = getattr(state, "dlna_clock", None)
    if clock is None:
        # A cast found playing (adopted): its place is not known, but the
        # length it was sent with is, so it can at least be seeked.
        clock = state.dlna_clock = {
            "pos": 0.0,
            "at": now,
            "duration": _sent_length(dmr),
        }
    if dmr.transport_state == TransportState.PLAYING:
        clock["pos"] += now - clock["at"]
    clock["at"] = now
    duration = clock["duration"]
    if duration:
        clock["pos"] = min(clock["pos"], duration)
    return clock["pos"], duration


@router.post("/cast/dlna/seek")
async def dlna_seek(body: DlnaSeekRequest, request: Request) -> dict[str, Any]:
    dmr = _active_dmr(request)
    seconds = max(0.0, body.seconds)
    if _clockless_tv(dmr):
        # It would ignore a Seek: it is sent the stream again, from there.
        parts = urllib.parse.urlparse(dmr.av_transport_uri)
        query = [
            (k, v) for k, v in urllib.parse.parse_qsl(parts.query) if k != "start"
        ] + [("start", f"{seconds:.3f}")]
        url = parts._replace(query=urllib.parse.urlencode(query)).geturl()
        clock = getattr(request.app.state, "dlna_clock", None) or {}
        try:
            request.app.state.dlna_dmr = await dlna.play_on_renderer(
                dmr.device.device_url,
                url,
                request.app.state.dlna_title or dmr.media_title or "",
                tv_encode.TV_MEDIA_TYPE,
                clock.get("duration") or None,
            )
        except Exception as exc:
            raise HTTPException(502, f"DLNA seek failed: {exc}") from exc
        return {"status": "ok"}
    # DLNA REL_TIME seek targets the absolute position within the track.
    await dmr.async_seek_rel_time(datetime.timedelta(seconds=seconds))
    return {"status": "ok"}


@router.post("/cast/dlna/volume")
async def dlna_volume(body: DlnaVolumeRequest, request: Request) -> dict[str, Any]:
    await _active_dmr(request).async_set_volume_level(max(0.0, min(1.0, body.level)))
    return {"status": "ok"}


@router.post("/cast/dlna/mute")
async def dlna_mute(body: DlnaMuteRequest, request: Request) -> dict[str, Any]:
    await _active_dmr(request).async_mute_volume(body.muted)
    return {"status": "ok"}


@router.post("/cast/dlna/stop")
async def dlna_stop(request: Request) -> dict[str, Any]:
    dmr = getattr(request.app.state, "dlna_dmr", None)
    if dmr is not None:
        try:
            await dmr.async_stop()
        except Exception as exc:  # noqa: BLE001 — best-effort; clear regardless
            logger.debug("DLNA stop failed: %s", exc)
    request.app.state.dlna_dmr = None
    request.app.state.dlna_title = ""
    return {"status": "stopped"}
