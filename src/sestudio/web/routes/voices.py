"""What a player asks of AI voices, and how far they are (docs/SPEC-ai-voices.md)."""

from __future__ import annotations

import asyncio
import urllib.parse
from typing import Any

from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel, Field

from sestudio import storage as storages
from sestudio.config import load_config
from sestudio.voices import engine, sound
from sestudio.voices.sound import Ask, Media
from sestudio.web import hls as hls_builds
from sestudio.web import voices
from sestudio.web.routes.downloaded import _resolved, media_key
from sestudio.web.routes.plan import private_ok
from sestudio.web.routes.stream import transcode_source

router = APIRouter()


class Caption(BaseModel):
    url: str
    lang: str = ""
    label: str = ""


class StateRequest(BaseModel):
    #: The video, by any URL this server hands out for it.
    url: str
    position: float = Field(default=0, ge=0)
    #: What is asked, as :class:`sestudio.voices.sound.Ask` writes it; "" to only
    #: learn what can be.
    ask: str = ""
    playing: bool = True
    #: The sound track of a stored file; the URL's own when left out.
    audio: int | None = Field(default=None, ge=0)
    #: A stream's own subtitles, for its lines.
    captions: list[Caption] = Field(default=[], max_length=60)
    #: The `lines_at` of the lines the player holds.
    have: str = ""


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
    if parsed.path.startswith("/api/stream/"):
        source, hls = transcode_source(request, query.get("token", [""])[0])
        # Its captions are known to the player alone: not lost on a segment's ask.
        made = voices.media_once(
            ("stream", source, bool(captions)),
            lambda: voices.streamed(source, hls, _base(source), captions or []),
        )
        return made, source
    return None, ""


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
    ask = voices.allowed(Ask.read(body.ask))
    if ask is None:
        return found
    private = private_ok(request, body.url)

    def look() -> dict[str, Any]:
        media, segments = media_at(
            request, body.url, private, body.audio,
            [c.model_dump() for c in body.captions],
        )  # fmt: skip
        if media is None:
            raise HTTPException(status_code=422, detail="AI voices cannot read that")
        take = sound.take(media)
        sound.want(take, ask, body.position, body.playing)
        state = sound.state(take, ask, body.position)
        #: Other programs hold the graphics card's memory: slower.
        state["crowded"] = engine.ENGINE.crowded
        # Both at work, and one of them too slow: the user says which goes.
        drawn = hls_builds.draw_speed(segments)
        state["clash"] = bool(
            ask.sounds
            and not state["done"]
            and segments in hls_builds.DRAWN.built
            and state["speed"] is not None
            and drawn is not None
            and min(state["speed"], drawn) < 1
        )
        if ask.subs:
            lines = take.lines()
            at = f"{ask.subs}{len(lines)}-{sum(ask.subs in x for x in lines)}"
            state["lines_at"] = at
            if at != body.have:
                state["lines"] = [
                    {"a": x["a"], "b": x["b"], "text": x[ask.subs]}
                    for x in lines
                    if x.get(ask.subs)
                ]
        return state

    return {**found, **await asyncio.to_thread(look)}
