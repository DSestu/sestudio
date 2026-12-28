"""AI voices for what plays (docs/SPEC-ai-voices.md): a stored file or a stream as
:mod:`sestudio.voices.sound` takes it, and its segments with the sound asked for."""

from __future__ import annotations

import asyncio
import contextlib
import hashlib
import logging
import math
import re
import socket
import struct
import subprocess
import threading
import time
import wave
from collections.abc import AsyncIterator, Callable, Iterable
from dataclasses import replace
from pathlib import Path
from typing import Any

import httpx
import numpy as np

from sestudio import downloaded, hls_encode, tv_encode
from sestudio.config import config_dir, load_config
from sestudio.music import libraries, online
from sestudio.remotefs import media_input
from sestudio.voices import engine, kept, sound
from sestudio.voices.sound import Ask, Media
from sestudio.web.live_hls import Live, clock_of

logger = logging.getLogger(__name__)

#: Tracks that hold only part of what is said, or none of it.
_PARTIAL = re.compile(
    r"\b(signs?|songs?|forced|forc[ée]e?s?|karaoke|commentary)\b", re.I
)
#: Fewer lines than one in so many seconds: not subtitles of all that is said.
_SPARSE = 25.0


def allowed(ask: Ask | None, reading: bool = False) -> Ask | None:
    """*ask* less what is switched off in the settings; None when nothing is left
    or AI voices cannot be used now. *reading*: its lines are the page, which
    dubs alone are enough for."""
    if ask is None or not engine.available():
        return None
    cfg = load_config()
    left = Ask(
        ask.voice if cfg.ai_dubbing else "",
        ask.balance if cfg.ai_balance else 0,
        ask.subs if cfg.ai_subtitles or (reading and cfg.ai_dubbing) else "",
        ask.burn,
    )
    return left if left.sounds or left.subs else None


def wake(ask: Ask | None) -> None:
    """Have what *ask* needs load: the video is open, and about to play."""
    if (ask := allowed(ask)) is None:
        return
    needs = {
        "separate": True,
        "listen": ask.text,
        "translate": ask.to,
        "speak": ask.voice,
    }
    engine.ENGINE.wake([part for part in engine.PARTS if needs[part]])


def preference(series: str) -> str:
    """The preference a series' choice of AI voices is kept under: the same as
    the page makes (``voicesPreference``)."""
    return "ai_voices:" + re.sub(r"[\W_]+", "-", series.lower()).strip("-")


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
        cues = sound.spoken_cues(sound.vtt_cues(read() or ""))
        if len(cues) >= duration / _SPARSE:
            return cues, _short(lang)
    return None


def stored(file: Path, key: str, audio: int) -> Media | None:
    """The stored file *file*, known as *key*, with its sound track *audio*."""
    duration = downloaded.duration_of(file)
    tracks = downloaded.tracks_of(file)
    if not duration or not tracks.audio:
        return None
    name = kept.name_of(file, key, audio)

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
        ]
        return _best(found, duration)

    return Media(name, duration, extract, cues, kept.beside(file, key, audio))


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


#: The longest a song is, in seconds: past that it is a show, or an hour of mix.
_SONG = 900.0


def track(library: str, track_id: str, spoken: bool) -> Media | None:
    """The track of a music library, or streamed. *spoken*: it is to be dubbed,
    as speech is, a piece at a time; a song is made whole."""
    if (vid := online.video_id(track_id)) is not None:
        length = online.resolve(vid)["info"].get("duration")
        if not length:
            return None

        def extract(at: float, seconds: float, to: Path) -> None:
            seek = ["-ss", f"{at:.3f}"] if at else []
            # Asked each time: its address is good for a few hours.
            sound.write_sound(seek, online.resolve(vid)["url"], [], seconds, to)

        name = hashlib.sha1(track_id.encode()).hexdigest()
        found = Media(name, float(length), extract)
    else:
        file = libraries.file_for(track_id, library)
        kept_as = stored(file, f"{library}:{track_id}", 0) if file else None
        if kept_as is None:
            return None
        found = replace(kept_as, beside=None)
    if spoken or found.duration > _SONG:
        return replace(found, key=f"{found.key}-s")
    songs = config_dir() / "voices" / "songs"
    return replace(found, whole=True, beside=songs / f"{found.key}.x")


def track_media(library: str, track_id: str, ask: Ask) -> Media | None:
    """:func:`track`, as *ask* needs it."""
    spoken = bool(ask.voice)
    return media_once(
        ("track", library, track_id, spoken), lambda: track(library, track_id, spoken)
    )


def wav_head(seconds: float) -> bytes:
    """The start of a WAV file of *seconds*."""
    size = round(seconds * sound.RATE) * 4
    # shortcut: a length over 4 GB, six hours, does not fit; use RF64 then.
    return struct.pack(
        "<4sI4s4sIHHIIHH4sI", b"RIFF", min(size + 36, 2**32 - 1), b"WAVE", b"fmt ", 16,
        1, 2, sound.RATE, sound.RATE * 4, 4, 16, b"data", min(size, 2**32 - 1),
    )  # fmt: skip


async def track_sound(
    media: Media, ask: Ask, start: int, end: int
) -> AsyncIterator[bytes]:
    """The bytes from *start* to *end* of the WAV file of a track, with the sound
    *ask* wants: its own where that is not made yet, once it is to play, and all
    along when nothing is asked."""
    take, own = sound.take(media), _Own(sound.take(media))
    head = wav_head(media.duration)
    if start < len(head):
        yield head[start : min(len(head), end)]
    at = max(0, start - len(head))
    # From a tenth of a second on: an exact place for ffmpeg, told milliseconds.
    skip, left = at % (sound.RATE // 10 * 4), end - max(start, len(head))
    t = (at - skip) / 4 / sound.RATE
    missed = sound.MISSED_SECONDS.setdefault(media.key, set())
    try:
        while left > 0:
            whole = not ask.sounds or all(take.whole(w) for w in sound._sounds(ask))
            seconds = min(5.0 if whole else 1.0, media.duration - t)
            if seconds < 1 / sound.RATE:
                yield bytes(left)
                return
            piece = None
            if ask.sounds:
                piece = await asyncio.to_thread(take.window, t, seconds, ask)
            sent = set(range(round(t), round(t + seconds)))
            missed -= sent
            while piece is None:
                heard = sound.WANTS.get(media.key)
                if not ask.sounds or heard is None or t - heard.now() < 4:
                    piece = await asyncio.to_thread(own.read, t, seconds)
                    if ask.sounds:
                        missed |= sent
                else:  # what a browser reads far ahead may yet be made
                    await asyncio.sleep(0.3)
                    piece = await asyncio.to_thread(take.window, t, seconds, ask)
            yield piece[skip : skip + left]
            left -= len(piece) - skip
            t, skip = t + seconds, 0
    finally:
        own.close()


#: Seconds put at once in what the station plays.
_FILLED = 5.0


def fill_track(
    item: dict[str, Any], ask: str, full: np.ndarray, gain: float,
    place: Callable[[], float | None],
) -> None:  # fmt: skip
    """Put in *full*, the sound of a queue's *item* as the station plays it, what
    *ask* wants of it as it is made. *place* says where in it the station is;
    None once it plays something else."""
    asked = allowed(Ask.read(ask))
    media = track_media(item["library"], item["track_id"], asked) if asked else None
    if asked is None or media is None or not asked.sounds:
        return
    take, louder, told = sound.take(media), 10 ** (gain / 20), float("-inf")
    end = min(media.duration, len(full) / sound.RATE)
    left = list(range(math.ceil(end / _FILLED)))
    while left and (at := place()) is not None:
        if time.monotonic() - told > 2:
            told = time.monotonic()
            sound.want(take, asked, at)
        # What plays next first, then what was played, to go back to.
        near = [n for n in left if (n + 1) * _FILLED > at]
        for n in (near + left)[: None if media.whole else 40]:
            a = n * _FILLED
            piece = take.window(a, min(_FILLED, end - a), asked)
            if piece is not None:
                made = np.frombuffer(piece, "<i2").reshape(-1, 2) * louder
                first = round(a * sound.RATE)
                full[first : first + len(made)] = np.clip(made, -32768, 32767)
                left.remove(n)
                break
        else:
            time.sleep(0.3)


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
        if ask.burn:
            _wait(take, ask, start, start + durations[index])
        return sound.segment(take, ask, plain, index, start, durations[index])

    return await asyncio.to_thread(made)


async def live_segment(plain: Path, ask: Ask | None, live: Live, number: int) -> Path:
    """Segment *number* of a live stream, *plain*, with the sound *ask* wants, as
    :func:`segment` does. Its AI subtitles, or the lines of a late dub, come in
    the picture: they are ready before it is sent, and a live player's clock is
    its own."""
    ask, piece = allowed(ask), live.segments.get(number)
    if ask is None or piece is None:
        return plain
    ask = replace(ask, burn=True)

    def made() -> Path:
        take = sound.take(live.media())
        sound.want(take, ask, piece.at)
        return sound.segment(
            take, ask, plain, number, piece.at, piece.video.seconds, clock_of(plain)
        )

    return await asyncio.to_thread(made)


#: The longest a Chromecast, which holds several segments, is kept waiting.
_PATIENCE = 6.0


def _wait(take: sound.Take, ask: Ask, start: float, end: float) -> None:
    """Wait for what is asked from *start* to *end*, when it is almost ready."""
    if ask.sounds and all(take.whole(w) for w in sound._sounds(ask)):
        return
    until = time.monotonic() + _PATIENCE
    end = min(end, take.media.duration) - 0.05
    while (made := take.reaches(start, take.made(ask))) < end:
        left = until - time.monotonic()
        speed = sound.SPEED.get(take.media.key)
        if not speed or (end - made) / speed > left:
            return
        time.sleep(0.2)


# --- a TV's stream ----------------------------------------------------------------

#: Seconds sent ahead of a DLNA TV under which it is no longer kept waiting for
#: a dub almost ready: it would run dry.
_HOLD = 10.0


class ForTv:
    """AI voices in one run of the stream a TV is sent (see ``web/tv.py``), from
    *start* on. The stream is made ahead of the TV, one that cannot be sent again:
    a dub not ready yet is waited for as long as the TV has enough to play, then
    the video's own sound is sent, a second at a time.

    :attr:`input` is that sound for ffmpeg, read from a socket of this machine;
    :attr:`titles` the subtitles made by AI that are ready, None when none is
    to be shown."""

    def __init__(
        self, take: sound.Take, ask: Ask, start: float, played: Callable[[], float],
        shift: float = 0.0,
    ) -> None:  # fmt: skip
        #: What the TV's clock is ahead of the video's: a live stream's starts
        #: before the TV does.
        self._shift = shift
        self._take, self._ask, self._played = take, ask, lambda: played() - shift
        start -= shift
        #: Seconds the run waited for a dub, which are not the encoder's fault.
        self.waited = 0.0
        #: Whether the sound sent last is the video's own, for want of the dub.
        self.late = False
        self._over = threading.Event()
        self.input: list[str] | None = None
        self.titles: Path | None = None
        #: The second :attr:`titles` go up to.
        self.until = start
        self._show(start)
        if ask.sounds:
            server = socket.create_server(("127.0.0.1", 0))
            self.input = ["-f", "s16le", "-ar", str(sound.RATE), "-ac", "2", "-i"]
            self.input.append(f"tcp://127.0.0.1:{server.getsockname()[1]}")
            threading.Thread(
                target=self._feed, args=(server, start), daemon=True
            ).start()
        threading.Thread(target=self._ask_on, daemon=True).start()

    def stop(self) -> None:
        self._over.set()

    def _ask_on(self) -> None:
        while not self._over.is_set():
            sound.want(self._take, self._ask, max(0.0, self._played()))
            self._over.wait(3)

    # --- its lines

    def _written(self, at: float) -> float:
        return self._take.reaches(at, lambda s: s.has(self._ask))

    def _show(self, start: float) -> None:
        """The lines from *start* on: all that are ready, or while a dub is late,
        those of the next seconds."""
        ask = self._ask
        language, end = ask.subs, self._written(start)
        if not language:
            ready = self._take.ready(start, ask) if ask.voice else (start, start)
            if ready is not None and ready[0] <= start + 1:
                return
            language, end = ask.voice, min(end, start + 20)
        lines = [x for x in self._take.lines() if x["b"] > start and x["a"] < end]
        self.until = end
        if lines:
            self.titles = self._take.folder / "tv.vtt"
            self.titles.write_text(
                sound.as_vtt(lines, language, self._shift), encoding="utf-8"
            )

    def stale(self, at: float) -> bool:
        """Whether, sent up to *at*, there are lines it does not have."""
        at -= self._shift
        end = self._take.media.duration
        return (
            (bool(self._ask.subs) or self.late)
            and self.until - 0.1 <= at < end - 1
            and self._written(at) >= min(at + 3, end - 0.1)
        )

    def waits(self, at: float, held: float) -> bool:
        """Whether it is better to send nothing past *at* yet, the TV holding
        *held* seconds: its subtitles are on their way."""
        return (
            bool(self._ask.subs)
            and held > _HOLD
            and self.until - 0.1 <= at - self._shift < self._take.media.duration - 1
            and not self.stale(at)
        )

    # --- its sound

    def _feed(self, server: socket.socket, t: float) -> None:
        take, ask, media = self._take, self._ask, self._take.media
        own = _Own(take)
        try:
            with server:
                server.settimeout(60)
                to, _ = server.accept()
            with to:
                while not self._over.is_set():
                    if media.live and t + 1 > media.duration:
                        self._over.wait(0.25)  # not there yet
                        continue
                    if t >= media.duration - 0.01:
                        return
                    whole = all(take.whole(w) for w in sound._sounds(ask))
                    seconds = min(6.0 if whole else 1.0, media.duration - t)
                    piece = take.window(t, seconds, ask)
                    asked = time.monotonic()
                    while piece is None and t - self._played() > _HOLD:
                        if self._over.wait(0.25):
                            return
                        piece = take.window(t, seconds, ask)
                    self.waited += time.monotonic() - asked
                    self.late = piece is None
                    to.sendall(piece or own.read(t, seconds))
                    t += seconds
        except (OSError, subprocess.SubprocessError) as exc:  # its ffmpeg is gone
            logger.debug("A TV's sound ended: %s", exc)
        finally:
            own.close()


class _Own:
    """A video's own sound, read in long pieces as it is asked for in short ones."""

    PIECE = 30.0

    def __init__(self, take: sound.Take) -> None:
        self._take = take
        self._from, self._pcm = 0.0, b""
        # Two may read the same: two pages on a song.
        self._file = take.folder / f"own-{id(self)}.wav"

    def read(self, at: float, seconds: float) -> bytes:
        size = round(seconds * sound.RATE) * 4
        skip = round((at - self._from) * sound.RATE) * 4
        if skip < 0 or skip + size > len(self._pcm):
            warm = min(at, sound.WARM)
            self._take.folder.mkdir(parents=True, exist_ok=True)
            file = self._file
            there = self._take.media.duration - at if self._take.media.live else 1e9
            piece = max(min(self.PIECE, there), seconds)
            self._take.media.extract(at - warm, warm + piece, file)
            with wave.open(str(file), "rb") as f:
                f.setpos(min(f.getnframes(), round(warm * sound.RATE)))
                self._pcm = f.readframes(f.getnframes())
            self._from, skip = at, 0
        # Its sound may end before its picture.
        return self._pcm[skip : skip + size].ljust(size, b"\0")

    def close(self) -> None:
        with contextlib.suppress(OSError):
            self._file.unlink(missing_ok=True)


def for_tv(
    ai: str,
    media: Callable[[], Media | None],
    start: float,
    played: Callable[[], float],
    shift: float = 0.0,
) -> ForTv | None:
    """The AI voices *ai* asks for in a TV's stream from *start* on; None when it
    asks for none, or they cannot be had."""
    ask = allowed(Ask.read(ai))
    found = media() if ask else None
    if ask is None or found is None:
        return None
    return ForTv(sound.take(found), ask, start, played, shift)


# --- prepared ahead ----------------------------------------------------------------

#: What may be prepared of a video, by the names a client gives them.
PARTS: dict[str, Ask] = {
    "fr": Ask("fr"),
    "en": Ask("en"),
    "subs_fr": Ask(subs="fr"),
    "subs_en": Ask(subs="en"),
    "apart": Ask(balance=100),
}


def preparable(parts: Iterable[str] = tuple(PARTS)) -> list[Ask]:
    """What *parts* ask for, of what is switched on in the settings."""
    return [
        ask for part, ask in PARTS.items() if part in parts and allowed(ask) is not None
    ]


def named(asks: list[Ask]) -> list[str]:
    """The names *asks* go by in :data:`PARTS`."""
    return [part for part, ask in PARTS.items() if ask in asks]


class Room:
    """Whether the card has the memory the voices need: not while a game, or any
    other program, wants it. Asked of its driver every few seconds at most."""

    #: Seconds between two questions to the driver.
    EVERY = 15

    def __init__(self) -> None:
        self._asked = float("-inf")
        self._left: float | None = None
        self._ok = True

    def __call__(self) -> bool:
        now = time.monotonic()
        if now - self._asked < self.EVERY:
            return self._ok
        self._asked = now
        free = engine.free()
        if free is None:
            return True
        if not engine.ENGINE.running() or engine.ENGINE.parked:
            self._left, self._ok = None, free >= engine.ROOM_GB
        elif self._left is None:
            self._left = free  # with all of it loaded
        elif free < self._left - 1.5:
            # Another program came for it, and has it as soon as this lets go.
            engine.ENGINE.let_go()
            self._left, self._ok = None, False
        return self._ok
