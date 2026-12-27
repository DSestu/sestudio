"""What a player asks of AI voices, and how far they are (docs/SPEC-ai-voices.md)."""

from __future__ import annotations

import asyncio
import re
import urllib.parse
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Query, Request, Response
from pydantic import BaseModel, Field

from sestudio import downloaded
from sestudio import storage as storages
from sestudio.config import load_config
from sestudio.sites import SiteError
from sestudio.voices import engine, sound
from sestudio.voices.sound import Ask, Media
from sestudio.web import hls as hls_builds
from sestudio.web import listen, live_hls
from sestudio.web import tv as tv_pipe
from sestudio.web import voices
from sestudio.web.routes.downloaded import (
    _resolved,
    _transfer,
    media_gate,
    media_key,
    session_gate,
)
from sestudio.web.routes.plan import private_ok
from sestudio.web.routes.stream import transcode_source
from sestudio.web.streaming import ClosingStreamingResponse

router = APIRouter()

#: A track of the music queue, with the sound asked for.
TRACK_PATH = "/api/music/voiced.wav"


class Caption(BaseModel):
    url: str
    lang: str = ""
    label: str = ""


class StateRequest(BaseModel):
    #: The video, by any URL this server hands out for it.
    url: str
    position: float = Field(default=0, ge=0)
    #: What is asked, as :class:`sestudio.voices.sound.Ask` writes it; "" to only
    #: learn what can be; None for what a cast is being sent with.
    ask: str | None = ""
    #: That cast: "dlna", or the id its URL carries.
    live: str = Field(default="", max_length=64)
    playing: bool = True
    #: The sound track of a stored file; the URL's own when left out.
    audio: int | None = Field(default=None, ge=0)
    #: A stream's own subtitles, for its lines.
    captions: list[Caption] = Field(default=[], max_length=60)
    #: The page is made of its lines: each with its voice, and all its languages.
    reading: bool = False
    #: The `lines_at` of the lines the player holds.
    have: str = ""


class WakeRequest(BaseModel):
    #: As in :class:`StateRequest`.
    ask: str


@router.post("/voices/wake", status_code=204)
def wake(body: WakeRequest) -> None:
    """A page with a video that asks this is open: what makes it loads meanwhile."""
    voices.wake(Ask.read(body.ask))


def _base(source: str) -> str:
    parsed = urllib.parse.urlparse(source)
    return f"{parsed.scheme}://{parsed.netloc}"


def media_at(
    request: Request, url: str, private: bool, audio: int | None = None,
    captions: list[dict[str, str]] | None = None,
) -> tuple[Media | None, str]:  # fmt: skip
    """The media at *url*, and what its segments are made under."""
    parsed = urllib.parse.urlparse(url)
    query = urllib.parse.parse_qs(parsed.query)
    if parsed.path.startswith("/api/downloaded/"):
        path = query.get("path", [""])[0]
        on = query.get("storage", [storages.LOCAL])[0]
        track = int(query.get("audio", ["0"])[0]) if audio is None else audio
        file = _resolved(path, on, private)
        key = media_key(on, path)
        return (
            voices.media_once(
                ("file", key, track), lambda: voices.stored(file, key, track)
            ),
            key,
        )
    if parsed.path == TRACK_PATH:
        asked = Ask.read(query.get("ask", [""])[0])
        ids = [query.get(x, [""])[0] for x in ("library", "track")]
        return (voices.track_media(ids[0], ids[1], asked) if asked else None), ""
    if parsed.path.startswith("/api/stream/"):
        source, hls = transcode_source(request, query.get("token", [""])[0])
        # Its captions are known to the player alone: not lost on a segment's ask.
        made = voices.media_once(
            ("stream", source, bool(captions)),
            lambda: voices.streamed(source, hls, _base(source), captions or []),
        )
        return made, source
    return None, ""


def asked_of_cast(request: Request, live: str, url: str) -> str:
    """What a cast is sent with now."""
    was = urllib.parse.parse_qs(urllib.parse.urlparse(url).query).get("ai", [""])[0]
    if live == "dlna":
        last = getattr(request.app.state, "dlna_play", None)
        was = last.ai if last else ""
    return (request.app.state.live.get(live) or {}).get("ai", was)


@router.post("/voices/state")
async def voices_state(body: StateRequest, request: Request) -> dict[str, Any]:
    """Where *ask* is for a video, and what else may be asked of it. A player
    says this every couple of seconds: it is also what keeps the work going."""
    cfg = load_config()
    can = engine.wanted(cfg) and engine.refused() is None
    found: dict[str, Any] = {
        "dub": can and cfg.ai_dubbing,
        "subtitles": can and cfg.ai_subtitles,
        "balance": can and cfg.ai_balance,
        "setup": None,
    }
    if not can:
        return found
    if not engine.available():
        found["setup"] = engine.info()
        return found
    written = body.ask
    if written is None:
        written = found["asked"] = asked_of_cast(request, body.live, body.url)
    ask = voices.allowed(Ask.read(written), body.reading)
    if ask is None:
        return found
    private = private_ok(request, body.url)
    # A cast's voice is changed in place: its URL still says the one it began with.
    changed = request.app.state.live.get(body.live) or {}
    audio = changed.get("audio") if body.audio is None else body.audio

    def look_live() -> dict[str, Any] | None:
        """A live stream's, where its segments get their sound as they are sent:
        told on the player's own clock, which starts when it did. None for
        what has a length."""
        parsed = urllib.parse.urlparse(body.url)
        if not parsed.path.startswith("/api/stream/"):
            return None
        token = urllib.parse.parse_qs(parsed.query).get("token", [""])[0]
        source, hls = transcode_source(request, token)
        probe = downloaded.probe_stream(source, hls=hls) if hls else None
        if probe is None or probe.duration:
            return None
        followed = live_hls.LIVES.get(source)
        if followed is None or not followed.voiced():
            return {"live": True, "starts": None, "until": None}
        at = followed.heard()
        state = sound.state(sound.take(followed.media()), ask, at)
        if state["until"] is not None:
            state["until"] = round(state["until"] - at + body.position, 1)
        for said in state["speech"]:
            said["a"] = round(said["a"] - at + body.position, 1)
            said["b"] = round(said["b"] - at + body.position, 1)
        return {
            **state,
            "live": True,
            "crowded": engine.ENGINE.crowded,
            "loading": engine.ENGINE.loading,
        }

    def look() -> dict[str, Any]:
        if (live := look_live()) is not None:
            return live
        media, segments = media_at(
            request, body.url, private, audio,
            [c.model_dump() for c in body.captions],
        )  # fmt: skip
        if media is None:
            raise HTTPException(status_code=422, detail="AI voices cannot read that")
        take = sound.take(media)
        sound.want(take, ask, body.position, body.playing)
        state = sound.state(take, ask, body.position, body.playing)
        #: Other programs hold the graphics card's memory: slower.
        state["crowded"] = engine.ENGINE.crowded
        state["loading"] = engine.ENGINE.loading
        # Both at work, and one of them too slow: the user says which goes.
        if body.live == "dlna":  # taken to keep up until it is measured
            drawn = (tv_pipe.tv_speed[0]() or 1.0) if tv_pipe.tv_draws[0] else None
        elif segments in hls_builds.DRAWN.built:
            drawn = hls_builds.draw_speed(segments)
        else:
            drawn = None
        state["clash"] = bool(
            ask.sounds
            and not state["done"]
            and state["speed"] is not None
            and drawn is not None
            and min(state["speed"], drawn) < 1
        )
        if body.reading:
            lines = take.lines()
            state["read"] = listen.heard(take)
            at = "-".join(str(sum(g in x for x in lines)) for g in ("src", *sound.DUBS))
            state["lines_at"] = at
            if at != body.have:
                state["lines"] = [listen.line(x) for x in lines]
        elif ask.subs:
            lines = take.lines()
            at = f"{ask.subs}{len(lines)}-{sum(ask.subs in x for x in lines)}"
            state["lines_at"] = at
            if at != body.have:
                state["lines"] = [
                    {"a": x["a"], "b": x["b"], "text": x[ask.subs]}
                    # Lyrics are read in both.
                    | ({"src": x["src"]} if body.url.startswith(TRACK_PATH) else {})
                    for x in lines
                    if x.get(ask.subs)
                ]
        return state

    return {**found, **await asyncio.to_thread(look)}


@router.get("/music/voiced.wav")
async def voiced_track(
    request: Request, library: str, track: str, ask: str
) -> Response:
    """A track with the sound *ask* wants: a file as long as the track, whose
    parts are made as they are read, and are its own until they can be."""
    asked = voices.allowed(Ask.read(ask))
    if asked is None or not asked.sounds:
        raise HTTPException(status_code=404, detail="Nothing is made of that track")
    try:
        media = await asyncio.to_thread(voices.track_media, library, track, asked)
    except SiteError as exc:
        raise HTTPException(status_code=502, detail=str(exc)) from exc
    if media is None:
        raise HTTPException(status_code=404, detail="No such track")
    return _wav(request, media, asked)


@router.api_route("/downloaded/voiced.wav", methods=["GET", "HEAD"])
async def voiced_file(
    request: Request,
    path: str = Query(...),
    storage: str = Query(storages.LOCAL),
    ask: str = "",
    private: bool = Depends(media_gate),
) -> Response:
    """A stored file's sound alone, with what *ask* wants of it; its own when
    nothing is asked or can be, for a browser that cannot play the file."""
    asked = voices.allowed(Ask.read(ask)) if ask else None
    file = await asyncio.to_thread(_resolved, path, storage, private)
    key = media_key(storage, path)
    media = await asyncio.to_thread(
        voices.media_once, ("file", key, 0), lambda: voices.stored(file, key, 0)
    )
    if media is None:
        raise HTTPException(status_code=422, detail="That file has no sound to play")
    return _wav(request, media, asked or Ask())


def _wav(request: Request, media: Media, asked: Ask) -> Response:
    size = len(voices.wav_head(0)) + round(media.duration * sound.RATE) * 4
    wanted = re.fullmatch(r"bytes=(\d+)-(\d*)", request.headers.get("range", ""))
    start = int(wanted[1]) if wanted else 0
    end = min(size, int(wanted[2]) + 1) if wanted and wanted[2] else size
    if start >= end:
        raise HTTPException(416, headers={"Content-Range": f"bytes */{size}"})
    headers = {"Accept-Ranges": "bytes", "Content-Length": str(end - start)}
    if wanted:
        headers["Content-Range"] = f"bytes {start}-{end - 1}/{size}"
    headers["Cache-Control"] = "no-store"
    status = 206 if wanted else 200
    if request.method == "HEAD":  # a TV asks what it is before playing it
        return Response(status_code=status, media_type="audio/wav", headers=headers)
    return ClosingStreamingResponse(
        voices.track_sound(media, asked, start, end),
        status_code=status,
        media_type="audio/wav",
        headers=headers,
    )


# --- what is said in a folder's audio (docs/SPEC-media-listen.md) ------------------


def _files(
    response: Response,
    storage: str = Query(...),
    path: str = Query(""),
    private: bool = Depends(session_gate),
) -> tuple[str, str, bool]:
    response.headers["Cache-Control"] = "no-store"
    return storage, path, private


def _heard(find: Any, *args: Any, **kw: Any) -> Any:
    try:
        return _transfer(find, *args, **kw)
    except listen.Missing:
        raise HTTPException(404, "No such file") from None


@router.get("/voices/lines")
def voices_lines(at: tuple[str, str, bool] = Depends(_files)) -> dict[str, Any]:
    """What was heard so far in one audio file."""
    return listen.lines(_heard(listen.one, *at))


@router.get("/voices/ribbons")
def voices_ribbons(at: tuple[str, str, bool] = Depends(_files)) -> dict[str, Any]:
    """Who speaks when, in each audio file of a folder."""
    return {"files": [listen.ribbon(f) for f in _heard(listen.files, *at)]}


@router.get("/voices/search")
def voices_search(
    at: tuple[str, str, bool] = Depends(_files),
    q: str = Query(..., min_length=1, max_length=200),
) -> dict[str, Any]:
    """Where *q* is said in the audio of a folder and of those below it."""
    return listen.search(_heard(listen.files, *at, below=True), q)


@router.get("/voices/shape")
def voices_shape(at: tuple[str, str, bool] = Depends(_files)) -> dict[str, str]:
    """How loud an audio file is all along, for one nobody speaks in."""
    storage, path, private = at
    file = _resolved(path, storage, private)
    return {"shape": listen.shape(file, media_key(storage, path))}
