"""The TV pipe: a file re-encoded as it is sent to a TV, following its settings."""

from __future__ import annotations

import asyncio
import dataclasses
import logging
import subprocess
import threading
import time
from collections.abc import AsyncIterator, Callable, Iterator
from pathlib import Path
from typing import Any

from fastapi import HTTPException, Request
from fastapi.responses import StreamingResponse

from sestudio import downloaded
from sestudio import tv_encode
from sestudio.config import load_config
from sestudio.voices.sound import Ask, Media
from sestudio.web.live_hls import Live
from sestudio.web.streaming import ClosingStreamingResponse
from sestudio.web.voices import ForTv, allowed, for_tv

logger = logging.getLogger(__name__)

# The Google Cast receiver refuses media served without CORS headers, exactly as
# for the stream proxy; DLNA renderers are indifferent. Harmless for browsers.
_CORS_HEADERS = {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Headers": "*",
    "Access-Control-Expose-Headers": "*",
}


def _npt_seconds(value: str) -> float | None:
    """Start position out of a ``TimeSeekRange.dlna.org: npt=…`` header.

    Renderers send either plain seconds or ``HH:MM:SS.mmm``, so both are read.
    """
    text = value.strip()
    if text.lower().startswith("npt="):
        text = text[4:]
    start = text.split("-", 1)[0].strip()
    if not start:
        return None
    try:
        if ":" in start:
            parts = [float(p) for p in start.split(":")]
            while len(parts) < 3:
                parts.insert(0, 0.0)
            return parts[-3] * 3600 + parts[-2] * 60 + parts[-1]
        return float(start)
    except ValueError:
        return None


#: An MPEG-TS packet, and the PID ffmpeg gives the first video stream.
_TS_PACKET = 188
_TS_VIDEO_PID = 0x100


def frame_starts(data: bytes) -> list[tuple[int, int]]:
    """Where each video frame starts in the whole MPEG-TS packets at the head
    of *data*, as (byte offset, timestamp at 90 kHz).

    Read off the bytes, as that is what a TV has been sent: an encode runs
    ahead of it, by more than any position ffmpeg reports.
    """
    found: list[tuple[int, int]] = []
    for at in range(0, len(data) - _TS_PACKET + 1, _TS_PACKET):
        packet = data[at : at + _TS_PACKET]
        pid = ((packet[1] & 0x1F) << 8) | packet[2]
        # A frame's first packet, for the video stream, with a payload.
        if packet[0] != 0x47 or pid != _TS_VIDEO_PID or not packet[1] & 0x40:
            continue
        control = (packet[3] >> 4) & 0x3
        if not control & 0x1:
            continue
        payload = 4 + (1 + packet[4] if control & 0x2 else 0)
        pes = packet[payload:]
        if len(pes) < 14 or pes[:3] != b"\x00\x00\x01" or not pes[7] & 0x80:
            continue
        pts = (
            ((pes[9] >> 1) & 0x07) << 30
            | pes[10] << 22
            | (pes[11] >> 1) << 15
            | pes[12] << 7
            | pes[13] >> 1
        )
        found.append((at, pts))
    return found


class _TvRun:
    """One encode of a TV stream from a point in the film: a single ffmpeg, or
    one decoding to raw frames, AI drawing those in between, and one encoding."""

    def __init__(
        self,
        encode: list[str],
        decode: list[str] | None = None,
        size: tuple[int, int] = (0, 0),
        source_fps: float = 0.0,
        fps: int = 0,
        hold: int = 0,
        voices: ForTv | None = None,
    ) -> None:
        #: The AI voices it is sent with, for as long as it runs.
        self.voices = voices
        self._fps = fps
        self._hold = hold
        #: Whether it draws, and the seconds that waited for frames to draw.
        self.draws = decode is not None
        self._starved = 0.0
        #: How many times faster than playback its frames are drawn; None until
        #: a second of film has been.
        self.speed: float | None = None
        self._waited = 0.0
        self._dec: subprocess.Popen[bytes] | None = None
        if decode is None:
            self._enc = subprocess.Popen(
                encode, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL
            )
        else:
            self._dec = subprocess.Popen(
                decode, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL
            )
            self._enc = subprocess.Popen(
                encode,
                stdin=subprocess.PIPE,
                stdout=subprocess.PIPE,
                stderr=subprocess.DEVNULL,
            )
            threading.Thread(
                target=self._feed, args=(size, source_fps), daemon=True
            ).start()

    def _feed(self, size: tuple[int, int], source_fps: float) -> None:
        from sestudio import interpolate

        assert self._dec is not None and self._dec.stdout is not None
        assert self._enc.stdin is not None
        try:
            # Each in a thread of its own: reading, drawing and writing overlap.
            frames = interpolate.ahead(
                self._timed(interpolate.read_frames(self._dec.stdout, *size))
            )
            drawn = interpolate.frames_at(
                self._awaited(frames), source_fps, self._fps, 10**9, self._hold
            )
            for frame in interpolate.ahead(self._clocked(drawn)):
                self._enc.stdin.write(frame.tobytes())
            self._enc.stdin.close()
        except (OSError, ValueError):  # stopped mid-write
            pass

    def _timed(self, frames: Iterator[Any]) -> Iterator[Any]:
        while True:
            asked = time.monotonic()
            frame = next(frames, None)
            self._starved += time.monotonic() - asked
            if frame is None:
                return
            yield frame

    def _awaited(self, frames: Iterator[Any]) -> Iterator[Any]:
        """*frames*, with the time drawing waits for them."""
        while True:
            asked = time.monotonic()
            frame = next(frames, None)
            self._waited += time.monotonic() - asked
            if frame is None:
                return
            yield frame

    def _clocked(self, frames: Iterator[Any]) -> Iterator[Any]:
        """*frames* as they are drawn, telling how fast: over the last few
        seconds of film, and of work alone. Neither the source's waits nor a
        full TV's, which stops asking for frames, are drawing's."""
        made = worked = 0.0
        while True:
            asked, waited = time.monotonic(), self._waited
            frame = next(frames, None)
            if frame is None:
                return
            worked += time.monotonic() - asked - (self._waited - waited)
            made += 1 / self._fps
            if made >= 1 and worked > 0:
                self.speed = made / worked
            if made >= _LOW:
                made = worked = 0.0
            yield frame

    @property
    def starved(self) -> float:
        return self._starved + (self.voices.waited if self.voices else 0.0)

    def read(self, size: int) -> bytes:
        from sestudio import interpolate

        assert self._enc.stdout is not None
        with interpolate.live():
            return self._enc.stdout.read(size)

    def stop(self) -> None:
        if self.voices:
            self.voices.stop()
        for proc in (self._enc, self._dec):
            if proc is not None:
                proc.kill()
                proc.wait()


#: How far into the film the TV stream has been sent, in seconds.
tv_sent = [0.0]
#: Where the TV plays, as far as can be told from here (see :class:`_Pace`).
tv_played: list[Callable[[], float]] = [lambda: 0.0]
#: Whether what it is sent now has frames drawn by AI.
tv_draws = [False]

#: How many times faster than playback those are drawn, None when none is.
tv_speed: list[Callable[[], float | None]] = [lambda: None]

#: Drawing gives way to the source's rate when it runs slower than playback
#: with less than this many seconds ahead of the TV, judged over as many.
_LOW = 5.0


class _Pace:
    """Whether drawing keeps up with a TV."""

    def __init__(self) -> None:
        #: Seconds the TV is estimated to hold: it plays while the server works,
        #: and when it takes no more, it is full.
        self.held = 0.0
        self.restart(0.0)

    def restart(self, starved: float) -> None:
        self._made = self._worked = 0.0
        self._starved = starved

    def slow(self, made: float, worked: float, starved: float) -> bool:
        """After *worked* more seconds that gave *made* seconds of video; of
        all the run's, *starved* waited for the source, a live one's next
        segment say, and are not drawing's."""
        self.held = max(0.0, self.held + made - worked)
        self._made += made
        self._worked += worked
        if self._worked < _LOW:
            return False
        busy = self._worked - (starved - self._starved)
        slow = self.held < _LOW and self._made < busy
        self.restart(starved)
        return slow


async def _live_piped(
    start: float,
    settings: Callable[[], TvSettings],
    run_from: Callable[[float, TvSettings], _TvRun],
    fall_back: Callable[[], None] | None = None,
) -> AsyncIterator[bytes]:
    """A TV stream, chunk by chunk, that follows its settings as they change.

    Each frame is held back until the next one starts, so the TV is only ever
    sent whole frames. *settings* is read between chunks; when it differs, the
    frame held is dropped, the run in progress stopped, and a new one started at
    that frame, its timestamps on the film's clock — the TV sees one stream go
    on: no reconnect, no black, no frame twice or missing. It shows once the TV
    has played what it had buffered.

    When AI frames come slower than they are played, *fall_back* is called: it
    changes the settings to the source's rate, rather than let the TV stall.

    Async so a disconnect cancels it at the ``await`` and the ``finally`` runs
    there and then — a TV seeks by dropping the connection and opening another,
    and each one left running would be a 4K decode nobody is watching.
    """
    current = settings()
    tv_sent[0] = start
    pace = _Pace()
    # Since when it waits for the encode, the TV playing on meanwhile.
    asked: float | None = None

    def played() -> float:
        gone = 0.0 if asked is None else time.monotonic() - asked
        return tv_sent[0] - max(0.0, pace.held - gone)

    tv_played[0] = played
    run = await asyncio.to_thread(run_from, start, current)
    tv_speed[0] = lambda: run.speed if run.draws else None
    # Bytes from the frame being held on; this run's first frame's timestamp,
    # which is *start*; and the held frame's.
    held = b""
    first: int | None = None
    holding: int | None = None
    tv_draws[0] = run.draws
    asked = time.monotonic()
    try:
        while chunk := await asyncio.to_thread(run.read, 64 * 1024):
            worked = 0.0 if first is None else time.monotonic() - asked
            asked = None
            held += chunk
            before = tv_sent[0]
            starts = frame_starts(held)
            if starts and first is None:
                first = starts[0][1]
            if len(starts) > 1 or (starts and starts[0][0] > 0):
                at, holding = starts[-1]
                yield held[:at]
                held = held[at:]
                if first is not None:
                    tv_sent[0] = start + (holding - first) / 90_000
            late = pace.slow(tv_sent[0] - before, worked, run.starved)
            if late and run.draws and fall_back is not None:
                logger.info("AI frames fall behind the TV: the source's rate instead")
                fall_back()
            # The subtitles made by AI come a few at a time, and are read once
            # a run: at the end of those it has, it waits for more, then starts
            # again with them.
            while run.voices and run.voices.waits(tv_sent[0], pace.held):
                await asyncio.sleep(0.5)
                pace.held = max(0.0, pace.held - 0.5)
            wanted = settings()
            if wanted != current or (run.voices and run.voices.stale(tv_sent[0])):
                if first is not None and holding is not None:
                    start += (holding - first) / 90_000
                await asyncio.to_thread(run.stop)
                current, held, first, holding = wanted, b"", None, None
                run = await asyncio.to_thread(run_from, start, current)
                tv_draws[0] = run.draws
                pace.restart(run.starved)
            asked = time.monotonic()
        if held:
            yield held  # the run's end: its last frame is whole
    finally:
        await asyncio.to_thread(run.stop)


#: What a TV is sent at: rung, frame rate, audio track, the language of the
#: captions burnt in (None for none), and what is asked of AI voices.
TvSettings = tuple[int, int, int, str | None, str]


def live_settings(
    request: Request,
    live: str | None,
    rung: int,
    fps: int,
    audio: int = 0,
    lang: str | None = None,
    ai: str = "",
) -> Callable[[], TvSettings]:
    """What a cast with live id *live* is to be sent at now: its settings if
    they were changed while it played, else those it was asked for."""

    def now() -> TvSettings:
        changed = request.app.state.live.get(live) if live else None
        if not changed:
            return rung, fps, audio, lang, ai
        return (
            rung if changed.get("rung") is None else changed["rung"],
            # Fallen back from AI frames, until a rate is picked again.
            0 if changed.get("fallen") else changed.get("fps", fps),
            changed.get("audio", audio),
            changed["lang"] if "lang" in changed else lang,
            changed.get("ai", ai),
        )

    return now


def tv_run_from(
    file: Path | str,
    hdr: bool,
    source_fps: float,
    stream: downloaded.StreamProbe | None = None,
    subtitle_of: Callable[[str], downloaded.Track | Path | None] | None = None,
    media_of: Callable[[int], Media | None] | None = None,
) -> Callable[[float, TvSettings], _TvRun]:
    """How to start a TV run of *file* from a point, at given settings: the
    captions burnt in are *subtitle_of* their language, and AI voices are made
    of *media_of* its audio track."""

    def run_from(start: float, settings: TvSettings) -> _TvRun:
        rung, asked, audio, lang, ai = settings
        subtitle = subtitle_of(lang) if lang and subtitle_of else None
        voices = (
            for_tv(ai, lambda: media_of(audio), start, tv_played[0])
            if media_of
            else None
        )
        if voices and voices.titles:
            subtitle = voices.titles
        sound = voices.input if voices else None
        fps, drawn = tv_encode.tv_fps(asked, source_fps, rung)
        if drawn:
            return _TvRun(
                tv_encode.tv_drawn_encode(
                    file, start, audio, rung, fps, source_fps, stream, sound=sound
                ),
                tv_encode.tv_stream_command(
                    file, start, audio, subtitle, hdr, rung, stream, raw=True
                ),
                tv_encode.tv_frame(rung),
                source_fps,
                fps,
                load_config().ai_max_hold,
                voices,
            )
        # Below the source's rate, frames are dropped; at it, nothing to do.
        drop = fps if fps and source_fps and fps < source_fps - 0.5 else 0
        return _TvRun(
            tv_encode.tv_stream_command(
                file, start, audio, subtitle, hdr, rung, stream, fps=drop, sound=sound
            ),
            voices=voices,
        )

    return run_from


def tv_live_from(
    live: Live, probe: downloaded.StreamProbe
) -> Callable[[float, TvSettings], _TvRun]:
    """How to start a TV run of a *live* stream. It cannot be seeked: each run
    reads the source's segments from the one being sent, its beginning dropped
    up to the moment asked for. Both of a drawn one read from the same."""
    # The TV's clock less the stream's, set when it starts, and again when AI
    # voices are first asked for: it goes back to where there is time for them.
    offset: float | None = None
    held = False
    # Of the one picture and sound its playlist lists.
    stream = dataclasses.replace(probe, video=0, audio=0)

    def run_from(start: float, settings: TvSettings) -> _TvRun:
        nonlocal offset, held
        voiced = allowed(Ask.read(settings[4])) is not None
        if voiced and not held:
            live.media()  # kept further back from now on
            offset = None
        held = held or voiced
        number, into = live.at(None if offset is None else start - offset, voiced)
        if offset is None:
            segment = live.segments.get(number)
            offset = start - (segment.at + into if segment else 0.0)
        voices = for_tv(settings[4], live.media, start, tv_played[0], offset)
        titles, sound = (voices.titles, voices.input) if voices else (None, None)
        source, rung = live.reading_from(number), settings[0]
        fps, drawn = tv_encode.tv_fps(settings[1], probe.fps, rung)
        if drawn:
            return _TvRun(
                tv_encode.tv_drawn_encode(
                    source, start, 0, rung, fps, probe.fps, stream, into, sound
                ),
                tv_encode.tv_stream_command(
                    source,
                    start,
                    0,
                    titles,
                    probe.hdr,
                    rung,
                    stream,
                    raw=True,
                    into=into,
                ),
                tv_encode.tv_frame(rung),
                probe.fps,
                fps,
                load_config().ai_max_hold,
                voices,
            )
        return _TvRun(
            tv_encode.tv_stream_command(
                source, start, 0, titles, probe.hdr, rung, stream, fps=fps, into=into,
                sound=sound,
            ),
            voices=voices,
        )  # fmt: skip

    return run_from


def tv_seek(request: Request, duration: float | None) -> tuple[float, dict[str, str]]:
    """Where a TV asked a re-encoded stream to start, and the DLNA headers that
    answer it."""
    asked = request.headers.get("TimeSeekRange.dlna.org")
    # ``start`` is how sestudio seeks a TV that never asks for a time range
    # (Freebox Player): it is sent the same URL again, from there.
    try:
        fallback = max(0.0, float(request.query_params.get("start") or 0))
    except ValueError:
        fallback = 0.0
    start = (_npt_seconds(asked) if asked else None) or fallback
    headers = {
        **_CORS_HEADERS,
        "contentFeatures.dlna.org": tv_encode.TV_CONTENT_FEATURES,
        "transferMode.dlna.org": request.headers.get(
            "transferMode.dlna.org", "Streaming"
        ),
    }
    if duration:
        start = min(start, max(0.0, duration - 1))
        if asked:
            headers["TimeSeekRange.dlna.org"] = (
                f"npt={start:.3f}-{duration:.3f}/{duration:.3f}"
            )
    if request.method == "GET" and request.query_params.get("live") == "dlna":
        # A TV that keeps no clock of its own is shown this one (see dlna_status).
        request.app.state.dlna_clock = {
            "pos": start,
            "at": time.monotonic(),
            "duration": duration or 0.0,
        }
    return start, headers


def tv_stream(
    request: Request,
    start: float,
    settings: Callable[[], TvSettings],
    run_from: Callable[[float, TvSettings], _TvRun],
    headers: dict[str, str],
    live: str | None = None,
) -> StreamingResponse:
    """A TV stream from *start*, answered the way TVs want a seek answered.
    *live*: the id its settings are held by."""
    try:
        downloaded.ffmpeg_binary()
    except RuntimeError as exc:  # no ffmpeg
        raise HTTPException(status_code=503, detail=str(exc)) from exc
    # LG webOS seeks with a byte range beside the time range, and drops an
    # answer that is not 206 as unseekable. The bytes are those of the asked
    # time, not that offset — the TV reads its position from the stream — and
    # the end is open, since the stream's length is not known until it ends.
    status = 200
    first = request.headers.get("Range", "").removeprefix("bytes=").split("-")[0]
    if first.isdigit() and int(first) > 0:
        status = 206
        headers["Content-Range"] = f"bytes {first}-{int(first) + 10**12 - 1}/*"

    def fall_back() -> None:
        request.app.state.live.setdefault(live, {})["fallen"] = True

    return ClosingStreamingResponse(
        _live_piped(start, settings, run_from, fall_back if live else None),
        status_code=status,
        media_type=tv_encode.TV_MEDIA_TYPE,
        headers=headers,
    )
