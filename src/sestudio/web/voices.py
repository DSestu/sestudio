"""AI voices for what plays (docs/SPEC-ai-voices.md): a stored file or a stream as
:mod:`sestudio.voices.sound` takes it, and its segments with the sound asked for."""

from __future__ import annotations

import asyncio
import hashlib
import re
import time
from collections.abc import Callable
from pathlib import Path
from typing import Any

import httpx

from sestudio import downloaded, hls_encode, private, tv_encode
from sestudio.config import config_dir, load_config
from sestudio.remotefs import RemoteFile, media_input
from sestudio.voices import engine, sound
from sestudio.voices.sound import Ask, Media

#: Tracks that hold only part of what is said, or none of it.
_PARTIAL = re.compile(
    r"\b(signs?|songs?|forced|forc[ée]e?s?|karaoke|commentary)\b", re.I
)
#: Fewer lines than one in so many seconds: not subtitles of all that is said.
_SPARSE = 25.0


def allowed(ask: Ask | None) -> Ask | None:
    """*ask* less what is switched off in the settings; None when nothing is left
    or AI voices cannot be used now."""
    if ask is None or not engine.available():
        return None
    cfg = load_config()
    left = Ask(
        ask.voice if cfg.ai_dubbing else "",
        ask.balance if cfg.ai_balance else 0,
        ask.subs if cfg.ai_subtitles else "",
        ask.burn and cfg.ai_subtitles,
    )
    return left if left != Ask() else None


def _short(lang: str) -> str:
    """A track's language as the worker knows those it translates into."""
    return next((g for g in sound.DUBS if tv_encode._same_lang(g, lang)), lang)


def _best(
    tracks: list[tuple[str, str, Callable[[], str | None]]], duration: float
) -> tuple[list[list[Any]], str] | None:
    """The first of *tracks* (language, name, reader) that holds all that is said:
    those a dub is made in first, as nothing is then left to translate."""
    order = sorted(
        (t for t in tracks if not _PARTIAL.search(t[1])),
        key=lambda t: _short(t[0]) not in sound.DUBS,
    )
    for lang, _name, read in order:
        cues = sound.vtt_cues(read() or "")
        if len(cues) >= duration / _SPARSE:
            return cues, _short(lang)
    return None


def _made_by_ai(name: str) -> bool:
    return name.startswith("ai-")


def stored(file: Path, key: str, audio: int) -> Media | None:
    """The stored file *file*, known as *key*, with its sound track *audio*."""
    duration = downloaded.duration_of(file)
    tracks = downloaded.tracks_of(file)
    if not duration or not tracks.audio:
        return None
    stat = file.stat()
    name = hashlib.sha1(
        f"{private.cache_key(key)}|{int(stat.st_mtime)}|{stat.st_size}|a{audio}".encode()
    ).hexdigest()

    def extract(at: float, seconds: float, to: Path) -> None:
        seek = ["-ss", f"{at:.3f}"] if at else []
        cut = ["-map", f"0:a:{audio}"]
        sound.write_sound(seek, media_input(file), cut, seconds, to)

    def cues() -> tuple[list[list[Any]], str] | None:
        def inside(index: int) -> str | None:
            found = downloaded.extracted_subtitle(file, key, index)
            return found.read_text("utf-8", "replace") if found else None

        found: list[tuple[str, str, Callable[[], str | None]]] = [
            (t.lang, t.label, lambda i=t.index: inside(i))
            for t in tracks.subtitles
            if t.text
        ]
        found += [
            (lang, "", lambda p=path: p.read_bytes().decode("utf-8", "replace"))
            for lang, path in downloaded.sidecar_subtitles(file)
            if not _made_by_ai(lang)
        ]
        return _best(found, duration)

    # Beside a file on a server, or an only track of several, it cannot go by name.
    beside = file
    if isinstance(file, RemoteFile) or audio:
        beside = config_dir() / "voices" / "prepared" / f"{name}{file.suffix}"
    return Media(name, duration, extract, cues, beside)


def streamed(
    url: str, hls: bool, base: str, captions: list[dict[str, str]]
) -> Media | None:
    """The stream read at *url* (see ``transcode_source``), which has *captions*
    of its own: ``{url, lang, label}``, addresses of this server at *base*."""
    probe = downloaded.probe_stream(url, hls=hls)
    if probe is None or not probe.duration:
        return None
    duration = probe.duration

    def extract(at: float, seconds: float, to: Path) -> None:
        options, source, cut, folder = hls_encode.stream_sound(
            url, at, seconds, hls=hls
        )
        with folder:
            sound.write_sound(options, source, cut, seconds, to)

    def text(path: str) -> str | None:
        with httpx.Client(verify=False, timeout=30) as client:
            return client.get(base + path).raise_for_status().text

    def cues() -> tuple[list[list[Any]], str] | None:
        found = [
            (c["lang"], c["label"], lambda p=c["url"]: text(p))
            for c in captions
            # Never an address of a client's choosing.
            if c["url"].startswith("/api/stream/proxy?")
        ]
        return _best(found, duration)

    key = hashlib.sha1(url.encode()).hexdigest()
    return Media(key, duration, extract, cues, captioned=bool(captions))


#: Media asked for lately: their segments come every few seconds.
_known: dict[tuple[Any, ...], tuple[float, Media | None]] = {}


def media_once(key: tuple[Any, ...], make: Callable[[], Media | None]) -> Media | None:
    """What *make* says of *key*, kept a minute: it reads the disk or a host."""
    now = time.monotonic()
    found = _known.get(key)
    if found is None or now - found[0] > 60:
        for old in [k for k, (at, _) in _known.items() if now - at > 60]:
            _known.pop(old, None)
        found = _known[key] = (now, make())
    return found[1]


async def segment(
    plain: Path, ask: Ask | None, media: Callable[[], Media | None],
    index: int, durations: list[float],
) -> Path:  # fmt: skip
    """Segment *index*, *plain*, with the sound *ask* wants: *plain* itself when
    nothing is asked, or while that is not ready."""
    ask = allowed(ask)
    if ask is None or not ask.remade:
        return plain
    start = index * hls_encode.HLS_SEGMENT_SECONDS

    def made() -> Path:
        found = media()
        if found is None:
            return plain
        take = sound.take(found)
        heard = sound.WANTS.get(found.key)
        if heard is None or heard.ask != ask or time.monotonic() - heard.at > 8:
            # A Chromecast does not say where it plays: near what it fetches.
            sound.want(take, ask, start)
        return sound.segment(take, ask, plain, index, start, durations[index])

    return await asyncio.to_thread(made)
