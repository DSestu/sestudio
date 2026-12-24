"""The TV pipe: a file re-encoded as it is sent to a TV, following its settings."""

from __future__ import annotations

import asyncio
import subprocess
import threading
import time
from collections.abc import AsyncIterator, Callable
from pathlib import Path

from fastapi import HTTPException, Request
from fastapi.responses import StreamingResponse

from sestudio import downloaded
from sestudio import tv_encode
from sestudio.config import load_config
from sestudio.web.streaming import ClosingStreamingResponse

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
    ) -> None:
        self._fps = fps
        self._hold = hold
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
            frames = interpolate.ahead(interpolate.read_frames(self._dec.stdout, *size))
            for frame in interpolate.ahead(
                interpolate.frames_at(frames, source_fps, self._fps, 10**9, self._hold)
            ):
                self._enc.stdin.write(frame.tobytes())
            self._enc.stdin.close()
        except (OSError, ValueError):  # stopped mid-write
            pass

    def read(self, size: int) -> bytes:
        assert self._enc.stdout is not None
        return self._enc.stdout.read(size)

    def stop(self) -> None:
        for proc in (self._enc, self._dec):
            if proc is not None:
                proc.kill()
                proc.wait()


#: How far into the film the TV stream has been sent, in seconds.
tv_sent = [0.0]


async def _live_piped(
    start: float,
    settings: Callable[[], TvSettings],
    run_from: Callable[[float, TvSettings], _TvRun],
) -> AsyncIterator[bytes]:
    """A TV stream, chunk by chunk, that follows its settings as they change.

    Each frame is held back until the next one starts, so the TV is only ever
    sent whole frames. *settings* is read between chunks; when it differs, the
    frame held is dropped, the run in progress stopped, and a new one started at
    that frame, its timestamps on the film's clock — the TV sees one stream go
    on: no reconnect, no black, no frame twice or missing. It shows once the TV
    has played what it had buffered.

    Async so a disconnect cancels it at the ``await`` and the ``finally`` runs
    there and then — a TV seeks by dropping the connection and opening another,
    and each one left running would be a 4K decode nobody is watching.
    """
    current = settings()
    tv_sent[0] = start
    run = await asyncio.to_thread(run_from, start, current)
    # Bytes from the frame being held on; this run's first frame's timestamp,
    # which is *start*; and the held frame's.
    held = b""
    first: int | None = None
    holding: int | None = None
    try:
        while chunk := await asyncio.to_thread(run.read, 64 * 1024):
            held += chunk
            starts = frame_starts(held)
            if starts and first is None:
                first = starts[0][1]
            if len(starts) > 1 or (starts and starts[0][0] > 0):
                at, holding = starts[-1]
                yield held[:at]
                held = held[at:]
                if first is not None:
                    tv_sent[0] = start + (holding - first) / 90_000
            wanted = settings()
            if wanted != current:
                if first is not None and holding is not None:
                    start += (holding - first) / 90_000
                await asyncio.to_thread(run.stop)
                current, held, first, holding = wanted, b"", None, None
                run = await asyncio.to_thread(run_from, start, current)
        if held:
            yield held  # the run's end: its last frame is whole
    finally:
        await asyncio.to_thread(run.stop)


#: What a TV is sent at: rung, frame rate, audio track, and the language of
#: the captions burnt in (None for none).
TvSettings = tuple[int, int, int, str | None]


def live_settings(
    request: Request,
    live: str | None,
    rung: int,
    fps: int,
    audio: int = 0,
    lang: str | None = None,
) -> Callable[[], TvSettings]:
    """What a cast with live id *live* is to be sent at now: its settings if
    they were changed while it played, else those it was asked for."""

    def now() -> TvSettings:
        changed = request.app.state.live.get(live) if live else None
        if not changed:
            return rung, fps, audio, lang
        return (
            rung if changed.get("rung") is None else changed["rung"],
            changed.get("fps", fps),
            changed.get("audio", audio),
            changed["lang"] if "lang" in changed else lang,
        )

    return now


def tv_run_from(
    file: Path | str,
    hdr: bool,
    source_fps: float,
    stream: downloaded.StreamProbe | None = None,
    subtitle_of: Callable[[str], downloaded.Track | Path | None] | None = None,
) -> Callable[[float, TvSettings], _TvRun]:
    """How to start a TV run of *file* from a point, at given settings: the
    captions burnt in are *subtitle_of* their language."""

    def run_from(start: float, settings: TvSettings) -> _TvRun:
        rung, asked, audio, lang = settings
        subtitle = subtitle_of(lang) if lang and subtitle_of else None
        fps, drawn = tv_encode.tv_fps(asked, source_fps, rung)
        if drawn:
            return _TvRun(
                tv_encode.tv_drawn_encode(
                    file, start, audio, rung, fps, source_fps, stream
                ),
                tv_encode.tv_stream_command(
                    file, start, audio, subtitle, hdr, rung, stream, raw=True
                ),
                tv_encode.tv_frame(rung),
                source_fps,
                fps,
                load_config().ai_max_hold,
            )
        # Below the source's rate, frames are dropped; at it, nothing to do.
        drop = fps if fps and source_fps and fps < source_fps - 0.5 else 0
        return _TvRun(
            tv_encode.tv_stream_command(
                file, start, audio, subtitle, hdr, rung, stream, fps=drop
            )
        )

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
) -> StreamingResponse:
    """A TV stream from *start*, answered the way TVs want a seek answered."""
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
    return ClosingStreamingResponse(
        _live_piped(start, settings, run_from),
        status_code=status,
        media_type=tv_encode.TV_MEDIA_TYPE,
        headers=headers,
    )
