from __future__ import annotations

import logging
import os
import shutil
import sys
from urllib.parse import urlsplit

logger = logging.getLogger(__name__)

if sys.platform == "linux":
    # The bundled ffmpeg is static: it crashes loading the character tables of a newer
    # system (Ubuntu 26.04), to read the service name of an MPEG-TS. Finding none, it goes on.
    # Set for every process started from here, yt-dlp's own ffmpeg included.
    os.environ.setdefault("GCONV_PATH", "/nonexistent")


def is_hls(url: str) -> bool:
    """Whether the stream at *url* is HLS, by its name: ``.m3u8``, or the
    ``master.txt`` some hosts hide a playlist behind."""
    return ".m3u8" in url or urlsplit(url).path.endswith(".txt")


def ffmpeg_binary() -> str:
    """Absolute path to an ffmpeg executable (system first, else bundled).

    Unlike :func:`ffmpeg_location` (for yt-dlp's flag, None with a system one), this is the
    executable itself, for running ffmpeg directly — e.g. remuxing an HLS
    stream to MP4 on the fly.
    """
    system = shutil.which("ffmpeg")
    if system:
        return system
    try:
        import imageio_ffmpeg
    except ImportError as exc:  # pragma: no cover — packaging guarantees it
        raise RuntimeError("No ffmpeg available (system or bundled)") from exc
    return imageio_ffmpeg.get_ffmpeg_exe()


def ffmpeg_location() -> str | None:
    """What to pass to yt-dlp's ``--ffmpeg-location``, or None.

    Prefer a system ffmpeg when one is on PATH: yt-dlp then also finds a real
    ffprobe and a fuller codec set, and we add no flag (returns None). Otherwise
    fall back to the static ffmpeg bundled by imageio-ffmpeg so `uvx sestudio`
    works with no manually installed ffmpeg. ffprobe is not required for the
    HLS->mp4 download path.
    """
    if shutil.which("ffmpeg"):
        return None
    try:
        import imageio_ffmpeg
    except ImportError:
        logger.warning("No system ffmpeg on PATH and imageio-ffmpeg is not installed")
        return None
    # The file, not its folder: it is named after its version, not "ffmpeg".
    return imageio_ffmpeg.get_ffmpeg_exe()
