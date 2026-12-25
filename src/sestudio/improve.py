"""One video in, one improved video out: AI frames, a lower resolution or both,
drawn in one pass over the whole of it (docs/SPEC-improved-downloads.md D2)."""

from __future__ import annotations

import contextlib
import os
import re
from collections.abc import Callable
from dataclasses import dataclass
from fractions import Fraction
from pathlib import Path
from typing import Any

from sestudio import downloaded, hls_encode, interpolate
from sestudio.config import load_config
from sestudio.media import ffmpeg_binary
from sestudio.remotefs import media_input

#: How long the pass may make no frame before it counts as stuck, pauses left out.
STALLED_AFTER = 600.0

#: Sound an MP4 holds as it is; any other becomes AAC there.
_MP4_AUDIO = frozenset({"aac", "mp3", "mp2", "ac3", "eac3", "opus", "flac", "alac"})

#: An MP4 names a language in three letters, and drops any other spelling.
_LANG3 = {
    "en": "eng", "fr": "fra", "es": "spa", "de": "deu", "it": "ita", "pt": "por",
    "ja": "jpn", "ko": "kor", "zh": "zho", "ar": "ara", "ru": "rus", "nl": "nld",
    "vf": "fra", "vostfr": "fra",
}  # fmt: skip

_TBR_RE = re.compile(r"([\d.]+) tbr\b")
_MATRIX_RE = re.compile(r"\b(bt709|smpte170m|bt470bg|bt2020n?c|fcc|smpte240m|gbr)\b")


class Failed(Exception):
    """Why the file could not be made, in words for the person who asked."""


@dataclass(frozen=True)
class Work:
    """What there is to do to one file."""

    #: Its own rate, exact.
    source_fps: Fraction
    #: The rate to draw up to, 0 for its own.
    fps: int
    #: The height to scale down to, 0 for its own.
    height: int
    #: The AI rate the file ends with, whether drawn now or already in it.
    ai_fps: int

    @property
    def nothing(self) -> bool:
        return not self.fps and not self.height

    @property
    def suffix(self) -> str:
        return downloaded.version_suffix(self.ai_fps, self.height)


def _video_line(file: Any) -> str:
    report = downloaded._ffmpeg_report(file) or ""
    return next((x for x in report.splitlines() if "Video:" in x), "")


def _source_rate(fps: float, line: str) -> Fraction:
    """The constant rate to read a video at.

    ffmpeg rounds 24000/1001 to 23.98: read at that, a frame would repeat every
    four minutes. A variable one (memes, phone clips) says its average, a little
    under the rate its frames were taken at, which `tbr` gives.
    """
    found = _TBR_RE.search(line)
    tbr = float(found.group(1)) if found else 0.0
    if fps * 1.01 < tbr < fps * 1.5 and tbr <= 60:
        fps = tbr
    whole = round(fps)
    if whole and abs(fps - whole * 1000 / 1001) < 0.006:
        return Fraction(whole * 1000, 1001)
    return Fraction(fps).limit_denominator(1000)


def work_for(file: Any, fps: int, height: int) -> Work:
    """What asking *fps* and *height* of *file* comes to: a rate it already has,
    or a height it does not reach, is nothing to do."""
    tracks = downloaded.tracks_of(file)
    if not tracks.video or not tracks.video_width or not tracks.video_fps:
        raise Failed("This file has no picture to improve")
    source = _source_rate(tracks.video_fps, _video_line(file))
    if tracks.ai_fps or fps <= float(source) + 0.5:
        fps = 0
    if height and not hls_encode._rung_kbps(height, tracks.video_height):
        height = 0
    if fps and (ai := interpolate.status()).get("disabled"):
        raise Failed("AI frame rates are off: turn them on in Settings, Playback")
    if fps and not ai.get("gpu"):
        raise Failed("AI frames need a graphics card this server can use")
    return Work(source, fps, height, fps or tracks.ai_fps)


def make(
    file: Any, out: Path, work: Work, step: Callable[[float], bool]
) -> list[str] | None:
    """Write *file* improved by *work* to *out*, an ``.mp4`` or ``.mkv``.

    *step* is called ahead of each frame with how much is done (0..1): it may
    block, and False calls it off, for which the answer is None. Otherwise it is
    what had to be left out. *out* appears whole or not at all, and *file* is
    only ever read. Raises :class:`Failed`.
    """
    tracks = downloaded.tracks_of(file)
    line = _video_line(file)
    if work.height:
        width, height = hls_encode._rung_size(
            work.height, tracks.video_width, tracks.video_height
        )
    else:  # even, as H.264 needs and a clip off the web may not be
        width = tracks.video_width // 2 * 2
        height = tracks.video_height // 2 * 2
    source = media_input(file)
    head = [ffmpeg_binary(), "-nostdin", "-hide_banner", "-loglevel", "error"]
    # ffmpeg reads a picture that does not name its colours as BT.601; players
    # read an HD one as BT.709.
    untagged = not tracks.video_hdr and not _MATRIX_RE.search(line)
    matrix = "bt709" if tracks.video_height >= 720 else "smpte170m"
    decode = [
        *head,
        "-i",
        source,
        "-map",
        "0:v:0",
        "-an",
        "-sn",
        "-dn",
        "-vf",
        ",".join(
            [
                # From zero: a picture that starts after its sound stays so.
                f"fps={work.source_fps}:start_time=0",
                f"scale={width}:{height}"
                + (f":in_color_matrix={matrix}" if untagged else ""),
                *([hls_encode.TONEMAP] if tracks.video_hdr else []),
                "format=rgb24",
            ]
        ),
        "-fps_mode",
        "passthrough",
        "-f",
        "rawvideo",
        "pipe:1",
    ]
    rate = Fraction(work.fps) if work.fps else work.source_fps
    kbps = hls_encode._rung_kbps(work.height, tracks.video_height) or 0
    if kbps and work.fps:  # as `_draw_segment`: more frames, a few more bits
        kbps = int(kbps * float(rate / work.source_fps) ** 0.5)
    sar = hls_encode._SAR_RE.search(line)
    inputs, sound, left_out = _tracks_args(file, tracks, out.suffix == ".mkv")
    tmp = out.with_name(f".{out.name}.part")
    encode = [
        *head,
        "-f",
        "rawvideo",
        "-pix_fmt",
        "rgb24",
        "-s",
        f"{width}x{height}",
        "-framerate",
        str(rate),
        "-i",
        "pipe:0",
        "-i",
        source,
        *inputs,
        "-map",
        "0:v",
        *sound,
        "-map_chapters",
        "1",
        "-map_metadata",
        "1",
        "-metadata",
        f"comment={downloaded.version_mark(float(work.source_fps), work.ai_fps)}",
        "-vf",
        "scale=out_color_matrix=bt709:out_range=tv"
        + (f",setsar={sar.group(1)}/{sar.group(2)}" if sar else ""),
        "-colorspace",
        "bt709",
        "-color_primaries",
        "bt709",
        "-color_trc",
        "bt709",
        *hls_encode._h264_args(hls_encode.h264_encoder(), 23, kbps),
        # A keyframe every two seconds: a seek lands close.
        "-g",
        str(round(2 * rate)),
        *(
            ["-f", "matroska"]
            if out.suffix == ".mkv"
            else ["-movflags", "+faststart", "-f", "mp4"]
        ),
        "-y",
        str(tmp),
    ]
    total = (downloaded.duration_of(file) or 0) * float(rate)
    seen = 0
    called_off = False

    def ask(written: int) -> bool:
        nonlocal seen, called_off
        seen = written + 1
        called_off = not step(min(written / total, 1.0) if total else 0.0)
        return not called_off

    out.parent.mkdir(parents=True, exist_ok=True)
    try:
        # At its own rate, 1 to 1: every frame falls exactly on one of the source's.
        pair = (float(work.source_fps), float(rate)) if work.fps else (1.0, 1.0)
        ok = interpolate.run_pipeline(
            decode, encode, width, height, *pair, 10**9,
            timeout=STALLED_AFTER, hold=load_config().ai_max_hold, step=ask,
        )  # fmt: skip
        if called_off:
            return None
        if not ok or not tmp.is_file():
            raise Failed("The new file could not be written")
        # ffmpeg ends a file it stops being able to read as if it were over.
        if total and total - seen > max(0.05 * total, 10 * float(rate)):
            raise Failed(
                f"The original could only be read to {100 * seen / total:.0f}%"
            )
        os.replace(tmp, out)
        return left_out
    except OSError as exc:
        raise Failed(f"The new file could not be written: {exc}") from exc
    finally:
        with contextlib.suppress(OSError):
            tmp.unlink(missing_ok=True)


def _tracks_args(
    file: Any, tracks: downloaded.MediaTracks, mkv: bool
) -> tuple[list[str], list[str], list[str]]:
    """The extra inputs, the flags that keep sound and subtitles, and what the
    container cannot hold. The original is input 1; the subtitles written beside
    it come in as inputs of their own, so the new file needs nothing beside it."""
    flags = ["-map", "1:a?"]
    for i, track in enumerate(tracks.audio):
        keep = mkv or track.codec in _MP4_AUDIO
        flags += [f"-c:a:{i}", "copy" if keep else "aac"]
    left_out = []
    count = 0
    for track in tracks.subtitles:
        if not mkv and (not track.text or track.codec == "eia_608"):
            left_out.append("Picture subtitles left out: an MP4 cannot hold them")
            continue
        codec = "copy" if mkv else "mov_text"
        flags += ["-map", f"1:s:{track.index}", f"-c:s:{count}", codec]
        count += 1
    if mkv:  # the fonts its subtitles are drawn with
        flags += ["-map", "1:t?", "-c:t", "copy"]
    inputs: list[str] = []
    for i, (lang, path) in enumerate(downloaded.sidecar_subtitles(file)):
        inputs += ["-i", media_input(path)]
        code = _LANG3.get(lang.lower().split("-")[0], lang)
        flags += [
            "-map",
            f"{2 + i}:s:0",
            f"-c:s:{count}",
            "srt" if mkv else "mov_text",
            f"-metadata:s:s:{count}",
            f"language={code}",
        ]
        count += 1
    return inputs, flags, left_out[:1]
