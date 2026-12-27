"""Ten frames of an online video, fetched one at a time as a cast gets near them
(docs/SPEC-casting.md). Kept in memory, never on disk."""

from __future__ import annotations

import logging
import subprocess
import threading
from collections import OrderedDict
from dataclasses import dataclass, field

from sestudio import downloaded
from sestudio.media import ffmpeg_binary
from sestudio.tv_encode import FRAME_CELL, KEYFRAMES, frame_times

logger = logging.getLogger(__name__)

#: The height the source is read at: its lightest quality, or close to it.
HEIGHT = 360
#: "Being made, or waiting": ask again.
WAIT = "wait"

_TIMEOUT = 10
_VIDEOS = 3
_FAILURES = 2


@dataclass
class _Video:
    source: str
    hls: bool
    #: The DLNA TV's: forgotten when its cast ends.
    tv: bool = False
    #: By index; None for one that could not be made.
    frames: dict[int, bytes | None] = field(default_factory=dict)
    failures: int = 0
    #: A live stream, or a source that failed twice: not asked again.
    over: bool = False
    making: int | None = None


_videos: OrderedDict[str, _Video] = OrderedDict()
#: The one frame waiting for each video, the last asked at the end.
_wanted: OrderedDict[str, int] = OrderedDict()
_asked = threading.Condition()
_worker: threading.Thread | None = None


def frame(
    media: str,
    n: int,
    source: str,
    *,
    hls: bool,
    start: bool,
    tv: bool = False,
) -> bytes | str | None:
    """Frame *n* of *media*, read from *source*: a JPEG, ``WAIT`` or None when
    there is none. Without *start*, one not made yet is left for later."""
    global _worker
    with _asked:
        video = _videos.get(media)
        if video is not None:
            _videos.move_to_end(media)
            video.tv |= tv
            if n in video.frames:
                return video.frames[n]
            if video.over:
                return None
        if not start:
            _wanted.pop(media, None)
            return WAIT
        if video is None:
            video = _videos[media] = _Video(source, hls, tv)
            while len(_videos) > _VIDEOS:
                _wanted.pop(_videos.popitem(last=False)[0], None)
        if video.making == n:
            _wanted.pop(media, None)
        else:
            _wanted[media] = n
            _wanted.move_to_end(media)
            if _worker is None or not _worker.is_alive():
                # Daemon: exiting never waits for a source.
                _worker = threading.Thread(target=_work, name="frames", daemon=True)
                _worker.start()
            _asked.notify()
    return WAIT


def forget_tv() -> None:
    """The DLNA TV's cast is over: its frames go with it."""
    with _asked:
        for media in [m for m, video in _videos.items() if video.tv]:
            del _videos[media]
            _wanted.pop(media, None)


def _work() -> None:
    while True:
        with _asked:
            _asked.wait_for(lambda: _wanted)
            media, n = _wanted.popitem()
            video = _videos[media]
            video.making = n
        try:
            made = _make(video, n)
        except Exception as exc:  # noqa: BLE001 — the one worker must live on
            logger.debug("No frame of a stream: %s", exc)
            made = None
        with _asked:
            video.making = None
            if made == b"":
                video.over = True
            else:
                video.frames[n] = made
                video.failures = 0 if made else video.failures + 1
                video.over = video.failures >= _FAILURES
            if video.over and _videos.get(media) is video:
                _wanted.pop(media, None)


def _make(video: _Video, n: int) -> bytes | None:
    """The JPEG; b"" for a stream without a length, None when it failed."""
    probe = downloaded.probe_stream(video.source, hls=video.hls)
    if probe is None:
        return None
    if not probe.duration:
        return b""
    done = subprocess.run(
        [ffmpeg_binary(), "-v", "error", "-nostdin",
         *downloaded.stream_input_opts(probe, hls=video.hls), *KEYFRAMES,
         # The keyframe at or before the moment: nothing is decoded up to it.
         "-noaccurate_seek", "-ss", f"{frame_times(probe.duration)[n]:.2f}",
         "-i", video.source, "-an", "-sn", "-frames:v", "1", "-vf", FRAME_CELL,
         "-q:v", "5", "-c:v", "mjpeg", "-f", "image2pipe", "-"],
        timeout=_TIMEOUT, check=False, stdin=subprocess.DEVNULL, capture_output=True,
    )  # fmt: skip
    return done.stdout or None
