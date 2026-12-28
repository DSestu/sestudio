"""The one rule that decides how a video is played (docs/SPEC-stream-fixes.md F10):
untouched, re-encoded, or with frames drawn by AI, for every source and screen."""

from __future__ import annotations

import asyncio
import urllib.parse
from typing import Any, Literal

import httpx
from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel, Field

from sestudio import downloaded, hls_encode, interpolate, tv_encode
from sestudio import private as pstore
from sestudio import storage as storages
from sestudio.voices.sound import Ask
from sestudio.web import voices
from sestudio.web.proxy import master_variants
from sestudio.web.routes.downloaded import (
    _on,
    _resolved,
    check_fps,
    check_speed,
    media_key,
    offered_rung,
    private_key,
)
from sestudio.web.routes.stream import (
    _text_of,
    short_token,
    source_qualities,
    transcode_source,
)

router = APIRouter()

MIME_BY_KIND = {
    "mp4": "video/mp4",
    "hls": "application/vnd.apple.mpegurl",
    # Live MPEG-TS: the station, and what the server encodes for a TV.
    "ts": tv_encode.TV_MEDIA_TYPE,
}

#: What a picture of unknown size is judged as, for what AI costs on it.
_UNKNOWN_SIZE = (1280, 720)

Rendition = tuple[int, int, int, int]


class PlanRequest(BaseModel):
    #: The video, by any URL this server hands out for it: untouched, cut to
    #: one of its qualities, or re-encoded.
    url: str
    #: What the URL is, for one that is neither a stored file nor a stream.
    kind: str = "mp4"
    screen: Literal["browser", "chromecast", "dlna"]
    #: A height; 0 for the source's own.
    quality: int = Field(default=0, ge=0)
    #: A browser choosing the quality by itself, from the link's speed.
    auto: bool = False
    #: A frame rate; 0 for the source's own, which one not offered counts as.
    fps: int = 0
    #: How fast a browser plays it; any other screen always at 1.
    speed: float = 1
    #: The audio track of a stored file; the URL's own when left out.
    audio: int | None = Field(default=None, ge=0)
    #: The language of captions to burn in, for a TV.
    lang: str | None = None
    #: What is asked of AI voices (see ``sestudio.voices.sound.Ask``).
    ai: str = ""


class Playable(BaseModel):
    url: str
    kind: str
    mime: str


class MediaPlan(Playable):
    """What to play. A re-encoded URL for a browser or a Chromecast says neither
    quality nor rate: those go to ``/cast/live`` under the ``live=`` id the
    player adds, so that they can change later without a reload."""

    mode: Literal["untouched", "reencoded", "ai"] = "untouched"
    duration: float | None = None
    #: The frame rate it is re-encoded at, per second of film: more than was asked
    #: for a slowed video (`hls_encode.film_rate`). 0 for the source's own.
    fps: int = 0
    #: The rate of the AI frames saved in the file itself, 0 for none.
    saved_fps: int = 0
    #: The pass a private file's URLs carry off this browser, else "".
    pt: str = ""
    #: The same video untouched, when it is not and this screen can play it:
    #: what to fall back on.
    untouched: Playable | None = None


def stored_in(url: str) -> tuple[str, str]:
    """The key of the stored file *url* plays ("" for anything else), and the pass
    it carries."""
    parsed = urllib.parse.urlparse(url)
    if not parsed.path.startswith("/api/downloaded/"):
        return "", ""
    q = urllib.parse.parse_qs(parsed.query)
    key = media_key(q.get("storage", [storages.LOCAL])[0], q.get("path", [""])[0])
    return key, q.get("pt", [""])[0]


def private_ok(request: Request, url: str) -> bool:
    """Whether *url*, one of this server's media URLs, may reach a private storage
    for this caller: a live session, or the ``pt=`` pass the URL carries."""
    key, pt = stored_in(url)
    return pstore.session(request) or pstore.pass_ok(pt, key)


def size_at(variants: list[Rendition], rung: int) -> tuple[int, int]:
    """The picture's size at *rung*, for what drawing on it costs."""
    found = next(((w, h) for step, w, h, _b in variants if step == rung), (0, 0))
    return found if all(found) else _UNKNOWN_SIZE


@router.post("/media/plan")
async def media_plan(body: PlanRequest, request: Request) -> MediaPlan:
    """How to play a video on a screen, as asked: the only place that decides."""
    return await plan_media(body, request)


async def plan_media(body: PlanRequest, request: Request) -> MediaPlan:
    """The plan for *body*.

    1. Nothing asked beyond the source, and the screen can play it: untouched.
    2. Only a height the source holds itself: that one, untouched (re-encoded
       for a DLNA TV when it is HLS, which few follow).
    3. A higher frame rate, if this machine draws it fast enough: AI frames.
    4. Anything else: re-encoded.
    """
    check_fps(body.fps)
    check_speed(body.speed)
    speed = body.speed if body.screen == "browser" else 1
    fps = hls_encode.film_rate(body.fps, speed)
    body = body.model_copy(update={"fps": fps, "speed": speed})
    path = urllib.parse.urlparse(body.url).path
    if path.startswith("/api/downloaded/"):
        return await _plan_stored(body, request)
    if path.startswith("/api/stream/"):
        return await _plan_stream(body, request)
    return MediaPlan(
        url=body.url, kind=body.kind, mime=MIME_BY_KIND.get(body.kind, "video/mp4")
    )


def voiced(body: PlanRequest) -> bool:
    """Whether AI voices change what is sent, so it cannot go untouched."""
    ask = voices.allowed(Ask.read(body.ai))
    # A TV shows no subtitles itself.
    return ask is not None and (ask.remade or body.screen == "dlna")


def _mode(fps: int, source_fps: float) -> Literal["reencoded", "ai"]:
    return "ai" if fps and fps > source_fps else "reencoded"


async def _plan_stored(body: PlanRequest, request: Request) -> MediaPlan:
    query = urllib.parse.parse_qs(urllib.parse.urlparse(body.url).query)
    stored = query.get("path", [""])[0]
    on = query.get("storage", [storages.LOCAL])[0]
    private = private_ok(request, body.url)
    target = await asyncio.to_thread(_resolved, stored, on, private)
    pt = ""
    if private_key(stored, on) and body.screen != "browser":
        # Off this browser only with a pass for this one cast (SPEC-private-cast):
        # a session alone sends nothing to a TV.
        key, pt = stored_in(body.url)
        if not pstore.pass_ok(pt, key):
            raise HTTPException(403, "Casting a private video asks for the passphrase")
    if downloaded.media_type_for(stored).startswith("audio/"):
        return await _plan_sound(body, target, stored, on, pt)
    audio = int(query.get("audio", ["0"])[0]) if body.audio is None else body.audio
    tv = body.screen == "dlna"

    def look() -> tuple[bool, bool, int, int, downloaded.MediaTracks, float | None]:
        tracks = downloaded.tracks_of(target)
        plays = (
            downloaded.chromecast_can_play
            if body.screen == "chromecast"
            else downloaded.browser_can_play
        )(target)
        # Captions reach a TV only inside the picture.
        burn = bool(tv and body.lang and tv_encode.tv_subtitle(target, body.lang))
        variants = hls_encode.hls_variants(target)
        rung = offered_rung(variants, body.quality) if body.quality else 0
        size = tv_encode.tv_frame(rung) if tv else size_at(variants, rung)
        rate = interpolate.offered(body.fps, tracks.base_fps, *size, body.speed)
        return plays, burn, rung, rate, tracks, downloaded.duration_of(target)

    plays, burn, rung, rate, tracks, duration = await asyncio.to_thread(look)
    # Any voice but the one the screen plays of the file itself.
    first = next((t.index for t in tracks.audio if t.default), 0) if tv else 0
    voice = len(tracks.audio) > 1 and audio != first
    base = f"path={urllib.parse.quote(stored)}{_on(on)}"
    token = f"&pt={pt}" if pt else ""
    # As it is (mkv, avi…), and a TV told "video/mp4" for one answers "file
    # cannot be recognized", so declare what it really is. A browser goes by
    # what is inside, and refuses mkv by name.
    plain = Playable(
        url=f"/api/downloaded/file?{base}{token}",
        kind="mp4",
        mime=downloaded.media_type_for(stored) if tv else MIME_BY_KIND["mp4"],
    )
    asked = burn or rung or rate or voice or (body.auto and not tv) or voiced(body)
    # Without a length there is no playlist of segments to make.
    if (plays and not asked) or (not tv and not duration):
        return MediaPlan(
            **plain.model_dump(), duration=duration, saved_fps=tracks.ai_fps, pt=pt
        )
    if tv:
        url = f"/api/downloaded/tv?{base}&audio={audio}"
        if burn and body.lang:
            url += f"&lang={urllib.parse.quote(body.lang)}"
        url += f"&rung={rung}" if rung else ""
        url += f"&fps={rate}" if rate else ""
        url += f"&ai={urllib.parse.quote(body.ai)}" if voiced(body) else ""
        # Its settings can then change without the TV reconnecting.
        url += "&live=dlna"
    else:
        url = f"/api/downloaded/hls?{base}&audio={audio}"
    kind = "ts" if tv else "hls"
    return MediaPlan(
        url=url + token,
        kind=kind,
        mime=MIME_BY_KIND[kind],
        mode=_mode(rate, tracks.video_fps),
        duration=duration,
        fps=rate,
        saved_fps=tracks.ai_fps,
        pt=pt,
        untouched=plain if plays and not voice else None,
    )


#: Sound every screen plays as it is; a TV knows fewer.
_TV_SOUNDS = ("mp3", "aac", "flac", "pcm_")
_SOUNDS = (*_TV_SOUNDS, "opus", "vorbis")


async def _plan_sound(
    body: PlanRequest, target: Any, stored: str, on: str, pt: str
) -> MediaPlan:
    """An audio file (docs/SPEC-media-listen.md §7): as it is, or as the WAV this
    server makes of it when it is dubbed or balanced, or in a format the screen
    may not know."""

    def look() -> tuple[bool, float | None]:
        heard = downloaded.tracks_of(target).audio
        known = _TV_SOUNDS if body.screen == "dlna" else _SOUNDS
        plays = not heard or heard[0].codec.startswith(known)
        return plays, downloaded.duration_of(target)

    plays, duration = await asyncio.to_thread(look)
    ask = voices.allowed(Ask.read(body.ai))
    made = ask is not None and ask.sounds
    of = f"path={urllib.parse.quote(stored)}{_on(on)}{f'&pt={pt}' if pt else ''}"
    plain = Playable(
        url=f"/api/downloaded/file?{of}",
        kind="audio",
        mime=downloaded.media_type_for(stored),
    )
    if plays and not made:
        return MediaPlan(**plain.model_dump(), duration=duration, pt=pt)
    said = f"&ask={urllib.parse.quote(body.ai)}" if made else ""
    return MediaPlan(
        url=f"/api/downloaded/voiced.wav?{of}{said}",
        kind="audio",
        mime="audio/wav",
        mode="reencoded",
        duration=duration,
        pt=pt,
        untouched=plain if plays else None,
    )


async def _plan_stream(body: PlanRequest, request: Request) -> MediaPlan:
    query = urllib.parse.parse_qs(urllib.parse.urlparse(body.url).query)
    token = query.get("token", [""])[0]
    own = source_qualities(request, token)
    tv = body.screen == "dlna"
    # A quality of a master that holds its own is read alone, not encoded down
    # from the best; one it lacks is encoded, as for any other stream.
    height = lacks = 0
    if own and body.quality:
        steps, held = _with_steps(await _own_variants(request, token))
        step = offered_rung(steps, body.quality) if steps else body.quality
        height, lacks = (0, step) if steps and step not in held else (step, 0)
    source, hls = transcode_source(request, token, height if tv else 0)
    # LG webOS cuts a long URL (see `short_token`).
    base = urllib.parse.urlencode({"token": short_token(token) if tv else token})
    kind = "hls" if hls else "mp4"
    plain = Playable(
        url=f"/api/stream/proxy?{base}", kind=kind, mime=MIME_BY_KIND[kind]
    )
    if body.screen == "chromecast" and hls:
        # Never the whole master: left to pick from it, a Chromecast starts,
        # and stays, at a low bitrate.
        plain.url += f"&height={body.quality}" if own and body.quality else "&best=1"
    auto = body.auto and not own and not tv
    ai = voiced(body)
    # On a live stream AI subtitles come in the picture (see `voices.live_segment`).
    titled = hls and voices.allowed(Ask.read(body.ai)) is not None
    asked = bool(body.fps or auto or (lacks if own else body.quality) or ai)
    # A master with its own qualities is made for players; the rest may be
    # HEVC, or sound a Chromecast does not decode.
    sure = body.screen == "browser" or (own and not tv) or (tv and not hls)
    if sure and not asked and not titled:
        return MediaPlan(**plain.model_dump())
    probe = await asyncio.to_thread(downloaded.probe_stream, source, hls=hls)
    ai = ai or bool(titled and probe and not probe.duration)
    if tv and height and probe and hls and not probe.duration:
        # A live one is read at its best whatever the quality, which then
        # changes in place: another picture of it cannot be started where the
        # TV is.
        height, lacks = 0, height
        source, hls = transcode_source(request, token, 0)
        probe = await asyncio.to_thread(downloaded.probe_stream, source, hls=hls)
    plays = sure or bool(not tv and probe and probe.cast)

    def judge() -> tuple[int, int]:
        if probe is None:
            return 0, 0
        variants = hls_encode.ladder(probe.width, probe.height)
        rung = 0
        if body.quality and not (height and tv):
            rung = offered_rung(variants, body.quality)
        size = tv_encode.tv_frame(rung) if tv else size_at(variants, rung)
        return rung, interpolate.offered(body.fps, probe.fps, *size, body.speed)

    rung, rate = await asyncio.to_thread(judge)
    source_fps = probe.fps if probe else 0.0
    duration = (probe.duration or None) if probe else None
    lighter = auto or (rung and not height)
    # Without a length there is no playlist of segments to make, but a live
    # one, which grows as the source's does (see `live_hls`).
    if (plays and not lighter and not rate and not ai) or (
        not tv and not duration and not hls
    ):
        return MediaPlan(**plain.model_dump(), duration=duration)
    if tv:
        url = f"/api/stream/tv?{base}"
        url += f"&rung={rung}" if rung else ""
        url += f"&fps={rate}" if rate else ""
        url += f"&height={height}" if height else ""
        url += f"&ai={urllib.parse.quote(body.ai)}" if ai else ""
        url += "&live=dlna"
    else:
        url = f"/api/stream/hls?{base}"
    kind = "ts" if tv else "hls"
    return MediaPlan(
        url=url,
        kind=kind,
        mime=MIME_BY_KIND[kind],
        mode=_mode(rate, source_fps),
        duration=duration,
        fps=rate,
        untouched=plain if plays else None,
    )


async def _own_variants(request: Request, token: str) -> list[Rendition]:
    """The pictures a provider's master holds itself, each its own rung."""
    source, _hls = transcode_source(request, token)
    whole = urllib.parse.urlparse(source)._replace(
        query=urllib.parse.urlencode({"token": token})
    )
    try:
        text = await asyncio.to_thread(_text_of, whole.geturl())
    except httpx.HTTPError:
        return []
    return [(h, w, h, bits) for w, h, bits in master_variants(text)]


def _with_steps(own: list[Rendition]) -> tuple[list[Rendition], set[int]]:
    """A master's *own* pictures with the ladder's steps below its best that it
    lacks, and the heights it holds. One within a tenth of a step is that step:
    a wide film's 358 lines are its 360p."""
    held = {h for _step, _w, h, _b in own}
    if not own:
        return [], held
    _step, width, height, _bits = own[0]
    lacking = [
        v
        for v in hls_encode.ladder(width, height)[1:]
        if all(abs(v[0] - h) > v[0] / 10 for h in held)
    ]
    return sorted(own + lacking, key=lambda v: -v[2]), held


async def variants_for(
    request: Request, url: str, private: bool = False
) -> tuple[list[Rendition], float, set[int], float | bool | None, int] | None:
    """The renditions of the media at *url*, its own frame rate, which heights
    the source holds itself (none when it has no qualities of its own), its
    length in seconds (0: not known; None: being measured; True: not known and
    not needed, as for a live one), and the rate of the AI frames saved in it
    (0: none); None when it is not a stored file or a provider's stream, or
    cannot be read."""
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
        tracks = await asyncio.to_thread(downloaded.tracks_of, target)
        length = await asyncio.to_thread(downloaded.duration_of, target)
        known = None if downloaded.measuring(target) else length or 0.0
        return variants, tracks.video_fps, set(), known, tracks.ai_fps
    if parsed.path.startswith("/api/stream/"):
        token = query.get("token", [""])[0]
        source, hls = transcode_source(request, token)
        probe = await asyncio.to_thread(downloaded.probe_stream, source, hls=hls)
        if probe is None:
            return None
        # A live one needs none.
        length = None if downloaded.measuring(source) else probe.duration or hls
        if source_qualities(request, token):
            variants, held = _with_steps(await _own_variants(request, token))
            if variants:
                return variants, probe.fps, held, length, 0
        ladder = hls_encode.ladder(probe.width, probe.height)
        return ladder, probe.fps, set(), length, 0
    return None
