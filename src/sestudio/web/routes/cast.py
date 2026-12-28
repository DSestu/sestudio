from __future__ import annotations

import asyncio
import datetime
import logging
import re
import socket
import time
import urllib.parse
from collections.abc import Awaitable
from typing import Any

import httpx
from fastapi import APIRouter, HTTPException, Query, Request, Response
from pydantic import BaseModel, Field

from async_upnp_client.exceptions import UpnpActionError
from async_upnp_client.profiles.dlna import TransportState

from sestudio import dlna, downloaded, interpolate, metrics
from sestudio import hls_encode
from sestudio import tv_encode
from sestudio import private as pstore
from sestudio import storage as storages
from sestudio.web import forward
from sestudio.web import hls as hls_builds
from sestudio.web import live_hls, stream_frames
from sestudio.web import tv as tv_pipe
from sestudio.web.routes.downloaded import (
    check_fps,
    check_speed,
    media_key,
    offered_rung,
    private_key,
)
from sestudio.web.routes.plan import (
    PlanRequest,
    plan_media,
    private_ok,
    size_at,
    stored_in,
    variants_for,
)
from sestudio.web.routes.stream import source_qualities, transcode_source

logger = logging.getLogger(__name__)

router = APIRouter()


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
    try:
        renderers = await dlna.discover_renderers()
    except OSError as exc:
        logger.warning("Looking for TVs failed: %s", exc)
        raise HTTPException(502, "The server could not search its network.") from exc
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
    #: What is asked of AI voices (see ``sestudio.voices.sound.Ask``).
    ai: str = ""


class CastPlan(BaseModel):
    """What a TV is sent for a stream (see ``plan_cast``)."""

    proxy_url: str
    mime_type: str
    duration: float | None = None
    #: The pass a private file's URLs (a Chromecast's HLS too) carry, else "".
    pt: str = ""


async def plan_cast(body: DlnaPlayRequest, request: Request) -> CastPlan:
    """The path, type and length a TV is sent for ``body`` (see ``plan_media``).
    Runs where the files are: on the server in use, through ``/api/cast/plan``,
    when another is in use."""
    planned = await plan_media(
        PlanRequest(
            url=body.proxy_url,
            kind=body.kind,
            screen="dlna",
            quality=body.quality,
            fps=body.fps,
            lang=body.subtitle_lang,
            ai=body.ai,
        ),
        request,
    )
    return CastPlan(
        proxy_url=planned.url,
        mime_type=planned.mime,
        duration=planned.duration,
        pt=planned.pt,
    )


@router.post("/cast/plan")
async def cast_plan(body: DlnaPlayRequest, request: Request) -> CastPlan:
    return await plan_cast(body, request)


@router.post("/cast/dlna/play")
async def dlna_play(body: DlnaPlayRequest, request: Request) -> dict[str, Any]:
    """Push a (proxied) stream URL to a previously discovered renderer."""
    pt = stored_in(body.proxy_url)[1]
    if pt and pt == request.app.state.dlna_pt:
        # A pass is for one cast, and that one has started.
        raise HTTPException(403, "Casting a private video asks for the passphrase")
    return await _send(body, request)


async def _end_pass(app) -> None:
    """The cast on the DLNA TV is over: so is the pass it read a private file with."""
    pt, app.state.dlna_pt = app.state.dlna_pt, ""
    if not pt:
        return
    if upstream := getattr(app.state, "upstream", None):
        try:
            await forward.request(upstream, "POST", "/api/private/cast/end", {"pt": pt})
        except httpx.HTTPError as exc:
            logger.debug("The pass was not ended: %s", exc)
    else:
        pstore.end_pass(pt)


async def _send(body: DlnaPlayRequest, request: Request) -> dict[str, Any]:
    """Send *body* to its TV: a new cast, or the one running at other settings."""
    renderers: dict[str, str] = getattr(request.app.state, "dlna_renderers", {})
    location = renderers.get(body.renderer_udn)
    if location is None:
        raise HTTPException(
            status_code=404, detail="It is not there any more. Look for TVs again."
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
        planned = await plan_cast(body, request)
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
        logger.warning("The TV did not start a video: %s", exc)
        # The TV's own refusal has a code; anything else is a TV that is not there.
        refused = isinstance(exc, UpnpActionError)
        raise HTTPException(
            502,
            "It refused the video, and may not play this kind."
            if refused
            else "It did not answer. Check that it is on, and on the same network.",
        ) from exc

    # Cache the device so the session can be controlled (play/pause/seek/etc).
    request.app.state.dlna_dmr = dmr
    request.app.state.dlna_title = body.title
    # Kept so the quality can be changed later from any page, even one opened
    # after the cast began: only the server knows what the TV was sent.
    request.app.state.dlna_play = body
    # A new video starts from what it was asked for, not the last one's changes.
    request.app.state.live.pop("dlna", None)
    request.app.state.dlna_live = "&live=dlna" in proxy_url
    secret = bool(planned.pt)
    request.app.state.dlna_private = secret
    if request.app.state.dlna_pt != planned.pt:
        await _end_pass(request.app)
        request.app.state.dlna_pt = planned.pt
    request.app.state.dlna_stopped_at = None
    # The pass in media_url is for the TV, not for a device with no session.
    shown = not secret or pstore.session(request)
    return {
        "status": "playing",
        "renderer": body.renderer_udn,
        "media_url": media_url if shown else "",
    }


# Seconds to write one frame of a file, whatever its size.
# shortcut: measured once, on an RTX 4090 PC; measure it if other machines are off.
_WRITE_COST = 0.005


@router.get("/media/options")
async def media_options(
    request: Request,
    url: str | None = None,
    quality: int | None = None,
    speed: float = 1,
) -> dict[str, Any]:
    """What *url* can be played at: its heights, the source's own first, the
    frame rates on offer, and the source's own rate.

    *url* is any media URL this server hands out for a stored file or a
    provider's stream. Without it, the video last sent to a DLNA TV, so a page
    opened after the cast began can still offer the right lists. Heights are
    empty when the size is unknown; the caller then offers fixed steps the
    server clamps.

    A frame rate above the source's is drawn by AI, so it is only offered where
    that runs on a GPU: on the CPU it would not keep up with playback. Judged at
    *quality*, the height picked (0: the source's), as a lighter one costs less.

    Played at *speed*, all is per second on screen: fewer of the source's own
    frames, and fewer bits, go into each.
    """
    check_speed(speed)
    none = {"heights": [], "bandwidths": [], "fps": 0, "frame_rates": []}
    tv = url is None
    if url is None:
        last: DlnaPlayRequest | None = getattr(request.app.state, "dlna_play", None)
        if last is None:
            return none
        url, mine = last.proxy_url, True
        quality = last.quality if quality is None else quality
    else:
        mine = private_ok(request, url)
    found = await variants_for(request, url, mine)
    if found is None:
        return none
    variants, fps, own, length, saved = found
    if not tv and not length:
        # Played as it is: there is no playlist to make without a length.
        fps = 0.0
        variants = [v for v in variants if v[2] in own]

    def drawn_at(step: int) -> tuple[int, int]:
        """The size AI draws at for a quality: a DLNA TV is sent a frame of its
        own size, whatever the picture's."""
        return (
            tv_encode.tv_frame(0 if step in own else step)
            if tv
            else size_at(variants, step)
        )

    ai = await asyncio.to_thread(interpolate.status) if fps > 0 else {}
    gpu = ai.get("gpu", False)
    # Judged at the quality picked, or at what the TV is now sent.
    at = drawn_at(
        offered_rung(variants, quality)
        if quality and variants
        else variants[0][0]
        if variants
        else 0
    )
    sizes = [drawn_at(step) for step, _w, h, _b in variants if h]

    def speeds(rate: int) -> list[float | None]:
        """Film seconds a second, drawing up to *rate* on screen at each quality;
        None for a drop."""
        film = hls_encode.film_rate(rate, speed)
        if film <= fps + 0.5:
            return [None] * len(sizes)
        found = [interpolate.realtime(film, fps, w, h) for w, h in sizes]
        # JSON has no infinity: a cost measured as nothing is as fast as can be.
        return [None if s is None else min(s, 99.0) for s in found]

    # A thread: the first ask measures the GPU, which runs the model.
    def work() -> tuple[list[int], list[list[float | None]]]:
        # Frames AI already drew play at their own rate: none go on top of them.
        found = [
            r
            for r in hls_encode.FRAME_RATES
            if not saved
            and interpolate.offered(hls_encode.film_rate(r, speed), fps, *at, speed)
        ]
        return found, [[s and s / speed for s in speeds(rate)] for rate in found]

    rates, ai_speeds = await asyncio.to_thread(work)
    drawable = [
        r for r in hls_encode.FRAME_RATES if fps and not saved and r > fps * speed + 0.5
    ]
    # With the same margin as playback: decoding and encoding cost too. Only with
    # a GPU: measuring runs the model, for minutes on a CPU.
    file_speeds = await asyncio.to_thread(
        lambda: [
            [
                s and 1 / (1 / (s * interpolate.HEADROOM) + r / speed * _WRITE_COST)
                for s in speeds(r)
            ]
            for r in (drawable if gpu else [])
        ]
    )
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
        # Those the source holds itself: sent as they are, not re-encoded.
        "own_heights": [h for _step, _w, h, _b in variants if h in own],
        # Bits a second each needs at the source's rate, as the master lists.
        "bandwidths": [
            round(bits * speed) for _step, _w, height, bits in variants if height
        ],
        "fps": fps * speed,
        # The rate of the AI frames saved in the file, 0 for none.
        "saved_fps": saved,
        "frame_rates": rates,
        # Per rate offered, per height: how many times faster than playback
        # the GPU draws it, as measured once (see `interpolate.realtime`).
        "ai_speeds": ai_speeds,
        # Fetching the AI runtime on first use: ask again shortly for its rates.
        "preparing": preparing,
        # Reading the file through for its length, before which it cannot be
        # re-encoded: ask again shortly for its qualities and rates.
        "measuring": length is None,
        "ai": state,
        # The rates AI could draw above the source's, offered or not: shown
        # as getting ready while preparing, and named where none can be.
        "drawable_rates": drawable,
        # Times real time to make a file at each of those, for each of `heights`:
        # one has no deadline, so none is refused as too slow.
        "file_speeds": file_speeds,
        # Seconds it plays, 0 when not known.
        "length": 0 if length is True else length or 0,
    }


@router.get("/media/metrics")
async def media_metrics(
    request: Request,
    url: str | None = None,
    position: float = 0,
    buffered: float = 0,
) -> dict[str, Any]:
    """The machine's load, and how many seconds past *position* the server has
    ready of the media at *url*: ``ahead`` at the source's rate, one segment
    after another; ``sent``, those the player asked for, which a Chromecast
    does not say itself; ``ai_ahead`` drawn by AI, wherever they fall. Of the
    *buffered* seconds the player holds past *position*,
    ``client_ai`` were sent drawn; ``ai_pieces``: which segments those are
    (see ``hls.ai_pieces``). ``working``: whether it is making any of it
    now; if not, having none ready is not it being slow. Without *url*, of the DLNA TV: ``ahead`` is
    what it has been sent beyond *position*, buffered in the TV, and
    ``ai_speed`` how fast its frames are drawn. None for a URL
    that is not one of the server's re-encodings."""
    load = await asyncio.to_thread(metrics.system)
    none = {
        "sent": None,
        "ai_ahead": None,
        "client_ai": None,
        "ai_pieces": None,
        "ai_speed": None,
        "working": None,
    }
    if url is None:
        sent = max(0.0, tv_pipe.tv_sent[0] - position)
        return {**load, **none, "ahead": sent, "ai_speed": tv_pipe.tv_speed[0]()}
    media = _media_of(request, url)
    if not media:
        return {**load, **none, "ahead": None}
    if live_hls.shown(media):  # a live one has no segments to count from its start
        return {**load, **none, "ahead": None, "ai_speed": live_hls.speed(media)}
    raw, drawn = hls_builds.RAW, hls_builds.DRAWN
    return {
        **load,
        "ahead": raw.ahead(media, position),
        "sent": hls_builds.sent_ahead(media, position),
        "ai_ahead": drawn.beyond(media, position),
        "client_ai": drawn.sent_within(media, position, position + buffered),
        "ai_pieces": hls_builds.ai_pieces(media, position),
        # How many times faster than playback its AI frames were last drawn.
        "ai_speed": hls_builds.draw_speed(media),
        "working": raw.working(media) or drawn.working(media),
    }


#: Seconds of video to hold ahead before a frame is fetched: the film comes first.
_FRAME_ROOM = 10.0


@router.get("/media/frame")
async def media_frame(
    request: Request,
    url: str,
    n: int = Query(ge=0, le=9),
    position: float = 0,
) -> Response:
    """One of ten frames of the online video at *url*: 200 a JPEG, 202 while it
    is made or must wait, 204 when there is none."""
    headers = {"Cache-Control": "no-store"}
    none = Response(status_code=204, headers=headers)
    state = request.app.state
    last: DlnaPlayRequest | None = getattr(state, "dlna_play", None)
    tv = last is not None and url == last.proxy_url
    hidden = getattr(state, "dlna_private", False) and not pstore.session(request)
    if tv and hidden:
        return none
    parsed = urllib.parse.urlparse(url)
    if not parsed.path.startswith("/api/stream/"):
        return none
    token = urllib.parse.parse_qs(parsed.query).get("token", [""])[0]
    source, hls = transcode_source(
        request, token, stream_frames.HEIGHT, cache=False
    )  # also what refuses a bad token
    media = _media_of(request, url)
    # A TV sent a re-encoding holds what it was sent ahead.
    sent = getattr(state, "dlna_live", False) if tv else parsed.path == "/api/stream/tv"
    if sent:
        room = tv_pipe.tv_sent[0] - position >= _FRAME_ROOM
    else:
        # With nothing built or building, the receiver reads the source itself.
        raw = hls_builds.RAW
        room = not (media in raw.built or raw.working(media)) or (
            raw.ahead(media, position) >= _FRAME_ROOM
        )
    found = stream_frames.frame(media, n, source, hls=hls, start=room, tv=tv)
    if found == stream_frames.WAIT:
        return Response(status_code=202, headers=headers)
    if not found:
        return none
    return Response(found, media_type="image/jpeg", headers=headers)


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
    if media and (live := live_hls.shown(media)):
        return {"shown": live[1]}
    index = int(position // hls_encode.HLS_SEGMENT_SECONDS)
    built = hls_builds.DRAWN.built.get(media or "")
    return {"shown": bool(built and index in built[2])}


class PlayheadRequest(BaseModel):
    #: The playlist playing: one of the server's re-encodings.
    url: str
    position: float = Field(ge=0)
    paused: bool = False
    speed: float = 1


@router.post("/media/playhead")
async def media_playhead(body: PlayheadRequest, request: Request) -> dict[str, Any]:
    """Where a browser plays, so AI frames are drawn from just past there.
    ``swap`` — the next ones are ready: fetch them again to show them now
    rather than after what it buffered at the source's rate. ``ready`` —
    seconds drawn past the segment playing, one after another: how far it can
    read ahead and be sent AI frames throughout. ``shown`` — the segment playing
    was sent drawn: AI frames are on screen. ``remade`` — paused or slowed down,
    the segment playing is ready too, that was sent without: fetch it again as
    well."""
    check_speed(body.speed)
    media = _media_of(request, body.url)
    if not media:
        return {"swap": False, "ready": 0.0, "shown": False}
    if live := live_hls.shown(media):
        # Its playlist only lists what there was time to draw: read all of it.
        return {"swap": False, "ready": 30.0, "shown": live[1]}
    swap, ready, shown = hls_builds.playhead(
        media, body.position, body.paused, body.speed
    )
    remade = (
        hls_builds.remade(media, body.position)
        if body.paused
        else body.speed < 1 and hls_builds.remade_slowly(media, body.position)
    )
    return {"swap": swap, "ready": ready, "shown": shown, "remade": remade}


async def _is_live(request: Request, token: str) -> bool:
    source, hls = transcode_source(request, token)
    probe = await asyncio.to_thread(downloaded.probe_stream, source, hls=hls)
    return bool(probe and hls and not probe.duration)


class CastLiveRequest(BaseModel):
    #: "dlna" for the TV, else the id a Chromecast load carries as `live=`.
    id: str = Field(pattern=r"^[A-Za-z0-9_-]{1,64}$")
    #: A height (see ``DlnaPlayRequest``); 0 for the best.
    quality: int = 0
    #: A frame rate; 0 for the source's own.
    fps: int = 0
    #: What is asked of AI voices (see ``sestudio.voices.sound.Ask``); as it was
    #: when left out.
    ai: str | None = None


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
        if body.ai is not None:
            live["ai"] = body.ai
        return {"restarted": False}
    _active_dmr(request)
    last: DlnaPlayRequest | None = getattr(request.app.state, "dlna_play", None)
    if last is None:
        raise HTTPException(status_code=409, detail="No active DLNA session")
    ai = last.ai if body.ai is None else body.ai
    wanted = last.model_copy(update={"quality": body.quality, "fps": fps, "ai": ai})
    token = urllib.parse.parse_qs(urllib.parse.urlparse(last.proxy_url).query).get(
        "token", [""]
    )[0]
    # Another variant of a master is another stream to read: started again. Not
    # a live one, always read at its best.
    if not getattr(request.app.state, "dlna_live", False) or (
        token
        and source_qualities(request, token)
        and not await _is_live(request, token)
    ):
        return {**await _send(wanted, request), "restarted": True}
    found = await variants_for(request, last.proxy_url, True)
    rung = offered_rung(found[0], body.quality) if found and body.quality else 0
    live = request.app.state.live.setdefault("dlna", {})
    live.update(rung=rung, fps=fps, ai=ai)
    live.pop("fallen", None)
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
    else:
        live = ""  # none yet: a Chromecast on the file itself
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
    shown = private_ok(request, url) if url else pstore.session(request)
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
    return {**await _send(wanted, request), "restarted": True}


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
        try:
            found = await dlna.discover_renderers()
        except OSError as exc:
            logger.debug("Looking for a lost cast's TV failed: %s", exc)
            return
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


#: How long a TV stays stopped before its cast is over: one sent the video again,
#: at other settings, stops for a moment too.
_STOPPED_FOR = 60.0


async def _end_when_stopped(app, transport: TransportState | None) -> None:
    if transport not in (TransportState.STOPPED, TransportState.NO_MEDIA_PRESENT):
        app.state.dlna_stopped_at = None
    elif app.state.dlna_stopped_at is None:
        app.state.dlna_stopped_at = time.monotonic()
    elif time.monotonic() - app.state.dlna_stopped_at > _STOPPED_FOR:
        stream_frames.forget_tv()
        await _end_pass(app)


#: How long a TV gets to say how it plays, and how long one that says nothing
#: is still taken to: past that it is off, not slow.
_ANSWER_WITHIN = 2.0
_SILENT_FOR = 600.0


@router.get("/cast/dlna/status")
async def dlna_status(request: Request) -> dict[str, Any]:
    """Current DLNA session state for the control UI: disconnected only when
    there is no session. A TV that does not answer keeps the last it said, with
    ``answering`` false: it may well be playing on."""
    dmr = getattr(request.app.state, "dlna_dmr", None)
    if dmr is None:
        _look_for_lost_cast(request.app)
        return {"connected": False}
    app = request.app
    said = app.state.dlna_said if app.state.dlna_said[0] is dmr else None
    now = time.monotonic()
    try:
        await asyncio.wait_for(dmr.async_update(), _ANSWER_WITHIN)
        transport = dmr.transport_state
        await _end_when_stopped(app, transport)
        position, duration = dmr.media_position or 0, dmr.media_duration or 0
        clock = _server_clock(app.state, dmr)
        if clock is not None:
            position, duration = clock
        plays: dict[str, Any] = {
            "state": getattr(transport, "value", str(transport)) if transport else "",
            "position": position,
            "duration": duration,
            "volume": dmr.volume_level if dmr.volume_level is not None else 1.0,
            "muted": bool(dmr.is_volume_muted),
            "can_pause": bool(dmr.can_pause),
        }
        answering = True
        app.state.dlna_said = (dmr, plays, now)
    except Exception as exc:  # noqa: BLE001 — renderer gone, slow or odd
        logger.debug("DLNA status update failed: %s", exc)
        if app.state.dlna_dmr is not dmr:
            return {"connected": False}  # stopped, or replaced, meanwhile
        if said is None:
            said = app.state.dlna_said = (dmr, _NOTHING_SAID, now)
        if now - said[2] > _SILENT_FOR:
            app.state.dlna_dmr = None
            return {"connected": False}
        plays, answering = said[1], False
    hidden = getattr(app.state, "dlna_private", False) and not pstore.session(request)
    if hidden:
        return {
            "connected": True,
            "answering": answering,
            "title": "Something is playing",
            **plays,
            "mode": _sent_mode(app),
            "media": "",
        }
    play: DlnaPlayRequest | None = getattr(app.state, "dlna_play", None)
    return {
        "connected": True,
        "answering": answering,
        "title": getattr(app.state, "dlna_title", "") or (dmr.media_title or ""),
        **plays,
        "mode": _sent_mode(app),
        # What it was sent: the player tells the station's stream from a video.
        "media": play.proxy_url if play else "",
        "device": getattr(dmr, "name", None) or "",
        "quality": play.quality if play else None,
        "fps": play.fps if play else None,
        "fallen": bool((app.state.live.get("dlna") or {}).get("fallen")),
    }


#: What stands for a TV's answer until it gives one.
_NOTHING_SAID: dict[str, Any] = {
    "state": "", "position": 0, "duration": 0,
    "volume": 1.0, "muted": False, "can_pause": True,
}  # fmt: skip


def _sent_mode(app) -> str:
    """How the TV is sent its video now: AI frames give way when they fall behind."""
    if not getattr(app.state, "dlna_live", False):
        return "untouched"
    return "ai" if tv_pipe.tv_draws[0] else "reencoded"


async def _tell(command: Awaitable[Any]) -> None:
    """Have the TV do *command*; a refusal is said, its code only logged."""
    try:
        await command
    except Exception as exc:  # noqa: BLE001 — whatever a TV answers with
        logger.warning("The TV did not take a command: %s", exc)
        raise HTTPException(502, "The TV did not take it") from exc


class DlnaSeekRequest(BaseModel):
    seconds: float


class DlnaVolumeRequest(BaseModel):
    level: float  # 0..1


class DlnaMuteRequest(BaseModel):
    muted: bool


@router.post("/cast/dlna/pause")
async def dlna_pause(request: Request) -> dict[str, Any]:
    await _tell(_active_dmr(request).async_pause())
    return {"status": "paused"}


@router.post("/cast/dlna/resume")
async def dlna_resume(request: Request) -> dict[str, Any]:
    await _tell(_active_dmr(request).async_play())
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
            logger.warning("The TV did not take a seek: %s", exc)
            raise HTTPException(502, "The TV did not take it") from exc
        return {"status": "ok"}
    # DLNA REL_TIME seek targets the absolute position within the track.
    await _tell(dmr.async_seek_rel_time(datetime.timedelta(seconds=seconds)))
    return {"status": "ok"}


@router.post("/cast/dlna/volume")
async def dlna_volume(body: DlnaVolumeRequest, request: Request) -> dict[str, Any]:
    level = max(0.0, min(1.0, body.level))
    await _tell(_active_dmr(request).async_set_volume_level(level))
    return {"status": "ok"}


@router.post("/cast/dlna/mute")
async def dlna_mute(body: DlnaMuteRequest, request: Request) -> dict[str, Any]:
    await _tell(_active_dmr(request).async_mute_volume(body.muted))
    return {"status": "ok"}


@router.post("/cast/dlna/stop")
async def dlna_stop(request: Request) -> dict[str, Any]:
    dmr = getattr(request.app.state, "dlna_dmr", None)
    if dmr is not None:
        try:
            await dmr.async_stop()
        except Exception as exc:  # noqa: BLE001 — best-effort; clear regardless
            logger.debug("DLNA stop failed: %s", exc)
    stream_frames.forget_tv()
    await _end_pass(request.app)
    request.app.state.dlna_dmr = None
    request.app.state.dlna_title = ""
    return {"status": "stopped"}
