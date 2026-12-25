"""A GIF as an MP4: no player, TV or Chromecast takes a GIF as a video."""

from __future__ import annotations

import subprocess
import tempfile
import threading
from collections.abc import Callable
from functools import lru_cache
from pathlib import Path

import httpx

from sestudio.media import ffmpeg_binary

MOST_BYTES = 100 * 1024 * 1024
SIGNATURES = (b"GIF87a", b"GIF89a")

_lock = threading.Lock()


def as_mp4(read: Callable[[], bytes]) -> bytes:
    """The MP4 of the GIF *read* gives. The last few are kept: a player asks for
    a file in several pieces."""
    with _lock:  # those pieces are asked for at once: one conversion, not three
        return _made(read)


@lru_cache(maxsize=8)
def _made(read: Callable[[], bytes]) -> bytes:
    data = read()
    if len(data) > MOST_BYTES:
        raise httpx.TransportError("This GIF is too big to convert")
    with tempfile.TemporaryDirectory(prefix="sestudio-gif-") as folder:
        made = Path(folder, "made.mp4")
        # H.264 wants even sizes, and players only take yuv420p.
        even = "scale=ceil(iw/2)*2:ceil(ih/2)*2,format=yuv420p"
        args = [ffmpeg_binary(), "-loglevel", "error", "-f", "gif", "-i", "pipe:0"]
        args += ["-vf", even, "-c:v", "libx264", "-preset", "veryfast", "-crf", "18"]
        args += ["-movflags", "+faststart", str(made)]
        try:
            subprocess.run(args, input=data, check=True, timeout=120)
            return made.read_bytes()
        except (subprocess.SubprocessError, OSError) as exc:
            raise httpx.TransportError("This GIF could not be converted") from exc
