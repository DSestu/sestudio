"""HLS encoding: segments of a stored file or a stream, transcoded on demand
and cached on disk, with the cache's pruning."""

from __future__ import annotations

import contextlib
import functools
import hashlib
import io
import math
import os
import re
import subprocess
import tempfile
import threading
import urllib.parse
from collections.abc import Sequence
from pathlib import Path
from typing import Protocol

import httpx

from sestudio import downloaded, private
from sestudio.config import config_dir, load_config
from sestudio.media import ffmpeg_binary
from sestudio.remotefs import media_input


#: Segment length. Six seconds is the usual HLS compromise: short enough that a
#: seek costs one transcode, long enough that process startup is not most of it.
HLS_SEGMENT_SECONDS = 6.0

#: Ceiling on the video cache (HLS segments and audio-track copies together),
#: evicted oldest-first. A phone gets less: the cache sits in the app's own storage.
# ponytail: one global cap; per-title budgets if one film ever starves another.
_VIDEO_CACHE_BYTES = 4 * 1024**3
_PHONE_VIDEO_CACHE_BYTES = 2 * 1024**3


def _video_cache_bytes() -> int:
    # The Android app writes this file on every start; nothing else does.
    on_phone = (config_dir() / "android_storage.json").is_file()
    return _PHONE_VIDEO_CACHE_BYTES if on_phone else _VIDEO_CACHE_BYTES


def _hls_dir() -> Path:
    return config_dir() / "hls"


class LivePiece(Protocol):
    """A segment of a live playlist (`web.live_hls.Piece`), read by itself."""

    seq: int
    seconds: float
    uri: str
    head: tuple[str, ...]


#: A segment's container. Its service is named in marked UTF-8 (the \x15): read
#: back to draw AI frames, any other name crashes the static ffmpeg on Linux,
#: which converts it with character tables it cannot load.
_TS_OUTPUT = [
    "-metadata",
    "service_name=\x15sestudio",
    "-metadata",
    "service_provider=\x15sestudio",
    "-f",
    "mpegts",
]

#: Frames between a segment's keyframes. The picture visibly jumps at each, and
#: encoders put one every 250 frames: every 4 s of a video slowed down to a tenth
#: at 60 frames a second. Not only the first, as a seek decodes from the last one.
_KEYFRAMES = ["-g", "1000"]

#: Hardware H.264 encoders, tried in order before falling back to libx264.
_GPU_ENCODERS = ("h264_nvenc", "h264_qsv", "h264_amf")


def _h264_args(encoder: str, quality: int, kbps: int = 0) -> list[str]:
    """ffmpeg flags encoding 8-bit 4:2:0 H.264 with *encoder* at about *quality* (CRF scale).

    A *kbps* caps the bitrate there too, which is the point of a lighter rung:
    on a slow link the cap, not the quality, is what has to hold.
    """
    q = str(quality)
    cap = ["-maxrate", f"{kbps}k", "-bufsize", f"{2 * kbps}k"] if kbps else []
    # QSV's and AMF's constant-quality modes ignore a cap, so a capped rung
    # runs them in their peak-constrained VBR mode instead.
    if kbps and encoder == "h264_qsv":
        return [
            "-c:v",
            encoder,
            "-preset",
            "veryfast",
            "-b:v",
            f"{kbps}k",
            *cap,
            "-pix_fmt",
            "nv12",
        ]
    if kbps and encoder == "h264_amf":
        return [
            "-c:v",
            encoder,
            "-quality",
            "speed",
            "-rc",
            "vbr_peak",
            "-b:v",
            f"{kbps}k",
            *cap,
            "-pix_fmt",
            "yuv420p",
        ]
    if encoder == "h264_nvenc":
        return [
            "-c:v",
            encoder,
            "-preset",
            "p4",
            "-rc",
            "vbr",
            "-cq",
            q,
            "-b:v",
            "0",
            # Without it the picture visibly jumps at every segment: its opening
            # keyframe differs too much from the frames before. More than 8
            # frames measured no better.
            "-rc-lookahead",
            "8",
            *cap,
            "-pix_fmt",
            "yuv420p",
        ]
    if encoder == "h264_qsv":
        # QSV takes nv12, not yuv420p; both are the same 8-bit 4:2:0 once encoded.
        return [
            "-c:v",
            encoder,
            "-preset",
            "veryfast",
            "-global_quality",
            q,
            "-pix_fmt",
            "nv12",
        ]
    if encoder == "h264_amf":
        return [
            "-c:v",
            encoder,
            "-quality",
            "speed",
            "-rc",
            "cqp",
            "-qp_i",
            q,
            "-qp_p",
            q,
            "-pix_fmt",
            "yuv420p",
        ]
    return [
        "-c:v",
        "libx264",
        "-preset",
        "veryfast",
        "-crf",
        q,
        *cap,
        "-pix_fmt",
        "yuv420p",
    ]


@functools.cache
def h264_encoder() -> str:
    """The first GPU encoder that actually encodes here, else ``libx264``.

    `ffmpeg -encoders` lists NVENC on a machine with no NVIDIA card, so each is
    tried on a tenth of a second of black instead. Probed once per process.
    """
    try:
        binary = ffmpeg_binary()
    except RuntimeError:
        return "libx264"
    for encoder in _GPU_ENCODERS:
        try:
            result = subprocess.run(
                [
                    binary,
                    "-nostdin",
                    "-hide_banner",
                    "-loglevel",
                    "error",
                    "-f",
                    "lavfi",
                    "-i",
                    "color=black:s=256x256:d=0.1",
                    "-frames:v",
                    "1",
                    *_h264_args(encoder, 23),
                    "-f",
                    "null",
                    "-",
                ],
                timeout=15,
                check=False,
                stdout=subprocess.DEVNULL,
                stderr=subprocess.DEVNULL,
            )
        except (OSError, subprocess.SubprocessError):
            continue
        if result.returncode == 0:
            return encoder
    return "libx264"


#: Lighter renditions offered beside the source, as (height, video kb/s). The
#: classic YouTube steps, at about the bitrate YouTube streams them at (its
#: upload recommendations are five to eight times this, too much for a slow link).
HLS_LADDER = (
    (2160, 16000),
    (1440, 9000),
    (1080, 5000),
    (720, 2500),
    (480, 1200),
    (360, 700),
    (240, 400),
    (144, 200),
)


#: Seconds before a segment that one cut from a provider's HLS stream starts
#: reading. ffmpeg seeks such a stream to the first keyframe after the time
#: asked, which a provider puts up to a segment of its own apart (10 s at most
#: is usual): a cut there opened up to that late, and a Chromecast jumped over
#: the hole at every segment, its sound out of step.
HLS_SEEK_LEAD = 10.0


#: Frame rates a viewer can ask for. Above the source's own, the frames in
#: between are drawn by AI; below it, frames are dropped.
FRAME_RATES = (30, 60, 70, 90, 120, 144)

#: How fast a video can be played, 1 being as it was shot (docs/SPEC-slow-motion.md).
SPEEDS = (0.1, 0.25, 0.5, 0.75, 1.0)


def film_rate(fps: int, speed: float) -> int:
    """The frames to draw per second of film for a screen to show *fps* a second
    while it plays at *speed*: 60 at a quarter of the speed takes 240."""
    return round(fps / speed)


#: Every rate a stream can be asked for, in frames per second of film.
FILM_RATES = frozenset(film_rate(r, s) for r in FRAME_RATES for s in SPEEDS)


#: HDR to SDR, for every re-encode. Without it a PQ picture on an SDR stream is
#: grey and flat.
TONEMAP = (
    "zscale=t=linear:npl=100,format=gbrpf32le,zscale=p=bt709,"
    "tonemap=hable:desat=0,zscale=t=bt709:m=bt709:r=tv"
)


def ladder(width: int, height: int) -> list[tuple[int, int, int, int]]:
    """The renditions to offer of a *width* x *height* picture, best first:
    (rung, width, height, b/s).

    Rung 0 is the source's own size; the rest are the ``HLS_LADDER`` steps below
    it, by height. Only the source when the frame size is unknown, since a step
    has to know what it is smaller than.
    """
    # shortcut: the source rung's bandwidth is a guess from the next step up
    # (it is encoded at a quality, not a rate); measure it if hls.js misjudges.
    above = [kbps for h, kbps in HLS_LADDER if height and h >= height] or [
        HLS_LADDER[0][1]
    ]
    variants = [(0, width, height, int(min(above) * 1.5 + 160) * 1000)]
    for rung, kbps in HLS_LADDER:
        if rung < height:
            # Even, as H.264 4:2:0 needs, and in the source's own shape. The
            # audio counts too: the player budgets the whole stream.
            audio = 96 if kbps <= 700 else 160
            variants.append(
                (
                    rung,
                    round(width * rung / height / 2) * 2,
                    rung,
                    (kbps + audio) * 1000,
                )
            )
    return variants


def hls_variants(file: Path) -> list[tuple[int, int, int, int]]:
    """The renditions of *file* to offer (see :func:`ladder`)."""
    tracks = downloaded.tracks_of(file)
    return ladder(tracks.video_width, tracks.video_height)


def segment_durations(total: float | None) -> list[float] | None:
    """Length of each segment of something *total* seconds long, or None when
    its duration is unknown.

    This is the whole trick behind seeking: the playlist built from this lists
    every segment of the film up front, so the player knows the full timeline
    before a single frame has been encoded. Jumping an hour in asks for one
    segment rather than waiting for an hour of video to be transcoded.
    """
    if not total or total <= 0:
        return None
    whole = int(total // HLS_SEGMENT_SECONDS)
    last = total - whole * HLS_SEGMENT_SECONDS
    return [HLS_SEGMENT_SECONDS] * whole + ([last] if last > 0.01 else [])


def hls_segment_durations(file: Path) -> list[float] | None:
    """Length of each segment of *file* (see :func:`segment_durations`)."""
    return segment_durations(downloaded.duration_of(file))


def _rung_kbps(rung: int, source_height: int) -> int | None:
    """The bitrate cap for *rung*, 0 for the source, None for a rung that is not
    on the ladder or would scale the picture up."""
    kbps = dict(HLS_LADDER).get(rung, 0)
    if rung and (not kbps or rung >= (source_height or rung)):
        return None
    return kbps


def hls_segment(
    file: Path, relative: str, index: int, audio: int = 0, rung: int = 0, fps: int = 0
) -> Path | None:
    """One transcoded segment of *file*, cached on disk. None if there is no such
    segment, or it could not be built.

    *rung* is a height from ``HLS_LADDER`` to scale down to and cap the bitrate
    at, or 0 for the source's own size. Every rung is cut at the same times, so
    the player can change rung at any segment boundary. *fps* is a frame rate
    below the source's to drop to; any other plays at the source's own, and
    :func:`hls_drawn` draws the frames above it from this segment.
    """
    durations = hls_segment_durations(file)
    if durations is None or not 0 <= index < len(durations):
        return None
    tracks = downloaded.tracks_of(file)
    fps = _dropped(fps, tracks.video_fps)
    kbps = _rung_kbps(rung, tracks.video_height)
    if kbps is None:
        return None
    try:
        stat = file.stat()
    except OSError:
        return None

    key = hashlib.sha1(
        f"{private.cache_key(relative)}|{int(stat.st_mtime)}|{stat.st_size}"
        f"|s{index}|a{audio}|{HLS_SEGMENT_SECONDS}|even"
        f"{f'|r{rung}' if rung else ''}{f'|f{fps}' if fps else ''}"
        f"{'|sdr' if tracks.video_hdr else ''}".encode()
    ).hexdigest()
    # `?` so a file with no audio, or a missing track, still yields a segment
    # rather than failing the whole run.
    maps = ["-map", "0:v:0", "-map", f"0:a:{audio}?"]
    return _encode_segment(
        [],
        media_input(file),
        maps,
        key,
        index,
        durations[index],
        rung,
        kbps,
        fps,
        tracks.video_fps,
        hdr=tracks.video_hdr,
    )


@functools.cache
def _drops_packets() -> bool:
    """Whether this ffmpeg can drop packets by number (5.0 on), for `_even_sound`."""
    try:
        said = subprocess.run(
            [ffmpeg_binary(), "-hide_banner", "-h", "bsf=noise"],
            capture_output=True, timeout=15, check=False,
        ).stdout  # fmt: skip
    except (RuntimeError, OSError, subprocess.SubprocessError):
        return False
    return b"-drop " in said


#: An AAC frame's samples, and the rate every segment's sound is sent at.
_AAC_FRAME = 1024
_SOUND_RATE = 48000


def _even_sound(start: float, seconds: float, into: float) -> list[str]:
    """ffmpeg flags giving the segment at *start* only the AAC frames that are
    its own, so that segments encoded apart follow each other to the sample.
    *into*: how far into what is read the segment starts.

    An encoder opens on a frame of silence, and 6 s is no whole number of frames:
    each segment had 37 ms too much sound, and a player that joins them end to
    end plays it later and later. So the frames of the whole film are counted
    from zero, and a segment holds those that start in it. Two more are encoded
    past its end, as a frame is only whole with the next, then dropped.
    """

    def frame_at(t: float) -> int:
        return math.ceil(round(t * _SOUND_RATE) / _AAC_FRAME)

    first, count = frame_at(start), frame_at(start + seconds) - frame_at(start)
    begin = round(into * _SOUND_RATE) + first * _AAC_FRAME - round(start * _SOUND_RATE)
    end = begin + (count + 2) * _AAC_FRAME
    return [
        "-af",
        f"aresample={_SOUND_RATE},atrim=start_pts={begin}:end_pts={end}",
        "-bsf:a",
        # Dropped where not zero: packet 0, and those past *count*. No commas,
        # which would end the filter.
        f"noise=drop=not(n)+floor(n/{count + 1})",
    ]


def _encode_segment(
    input_opts: list[str],
    source: str,
    maps: list[str],
    key: str,
    index: int,
    seconds: float,
    rung: int,
    kbps: int,
    fps: int = 0,
    source_fps: float = 0.0,
    lead: float = 0.0,
    hdr: bool = False,
    into: float | None = None,
) -> Path | None:
    """Segment *index* of *source* (a file, or a URL ffmpeg reads), cached
    under *key*, at *fps* if that is below *source_fps* (frames dropped).

    *lead* is how far before the segment to start reading a source whose seek
    lands on the first keyframe *after* the time asked (see ``HLS_SEEK_LEAD``);
    what is read before the segment is decoded and dropped. *into* is for a
    source already cut near the segment (see ``_near``): how far into it the
    segment starts. An *hdr* source is converted to SDR, last, so a lighter rung
    converts fewer pixels.

    Each is encoded on its own from the source, which is what makes a seek cheap
    and is why they are independently decodable: a fresh encode opens on a
    keyframe. ``-output_ts_offset`` stamps the segment with its real position, so
    the player stitches them into one timeline instead of a run of clips.

    The video is always re-encoded, even when the codec would have played, since
    cutting a stream with ``-c:v copy`` only works on the source's own keyframes.
    Paying for the encode buys segment boundaries we choose.
    """
    out = _hls_dir() / f"{key}.ts"
    if out.is_file() and out.stat().st_size > 0:
        # Touched so eviction reads it as recently used, not merely old.
        out.touch()
        return out

    try:
        binary = ffmpeg_binary()
    except RuntimeError:
        return None
    out.parent.mkdir(parents=True, exist_ok=True)
    start = index * HLS_SEGMENT_SECONDS
    dropped = bool(fps and source_fps and fps < source_fps - 0.5)

    # Before -i: ffmpeg seeks by keyframe and then decodes forward to the exact
    # position, which costs the same at two hours in as at the start. After -i
    # it would decode the whole film to get there. None at all for the first:
    # on an HLS stream whose clock starts past zero (1.4 s is usual), `-ss 0`
    # shifts that segment's video two seconds late and its audio a second early.
    seek = ["-ss", f"{start:.3f}"] if start else []
    skip = 0.0  # how far into what is read the segment starts
    if into is not None:
        seek, skip = [], into
    elif start and lead:
        before = max(0.0, start - lead)
        seek = ["-ss", f"{before:.3f}"] if before else []
        skip = start - before
    trim = ["-ss", f"{skip:.3f}"] if skip else []
    head = [binary, "-nostdin", "-hide_banner", "-loglevel", "error"]
    tmp = out.with_name(f"{key}.{os.getpid()}.{threading.get_ident()}.tmp.ts")
    tail = [
        # Pixel format forced, not inherited: a 10-bit source (the x265 anime
        # rips) would otherwise be encoded 10-bit again, which is the High 10
        # profile no browser decodes — the very thing being fixed here.
        *_h264_args(h264_encoder(), 23, kbps),
        *_KEYFRAMES,
        # No B-frames, so decode order matches presentation order. Each segment
        # here is encoded on its own rather than cut from one long run, and with
        # reordering on, the frames at a boundary carry decode timestamps that
        # run backwards against the segment before them. The browser rejects the
        # append outright: `CHUNK_DEMUXER_ERROR_APPEND_FAILED: Parsed buffers not
        # in DTS sequence`, twenty milliseconds into playback.
        "-bf",
        "0",
        "-c:a",
        "aac",
        "-b:a",
        # Thinner on the lowest rungs, where 160k would be a third of it.
        "96k" if kbps and kbps <= 700 else "160k",
        # Downmixed, because a 5.1 AAC track inside MPEG-TS is rejected by Media
        # Source Extensions: hls.js reports `bufferAppendError` and nothing
        # plays. Stereo is what a browser is going to output anyway.
        "-ac",
        "2",
        # Where this segment sits on the film's timeline.
        "-output_ts_offset",
        f"{start:.3f}",
        "-muxdelay",
        "0",
        "-muxpreload",
        "0",
        *_TS_OUTPUT,
        "-y",
        str(tmp),
    ]
    even = _even_sound(start, seconds, skip) if _drops_packets() else []
    # Its sound may end a little past its picture, which then ends by itself.
    filters = [f"trim=end={skip + seconds:.3f}"] if even else []
    if rung:
        filters.append(f"scale=-2:{rung}")
    if dropped:
        filters.append(f"fps={fps}")
    if hdr:
        filters.append(TONEMAP)
    from sestudio import interpolate

    try:
        with interpolate.live():
            result = subprocess.run(
                [
                    *head,
                    *seek,
                    *input_opts,
                    "-i",
                    source,
                    *trim,
                    "-t",
                    f"{seconds + (0.1 if even else 0):.3f}",
                    *maps,
                    "-sn",
                    *(["-vf", ",".join(filters)] if filters else []),
                    *even,
                    *tail,
                ],
                # A segment is a second of work; a minute means something is
                # wrong and the player is better told so than left waiting.
                timeout=120,
                check=False,
                stdout=subprocess.DEVNULL,
                stderr=subprocess.DEVNULL,
            )
        if result.returncode == 0 and tmp.is_file() and tmp.stat().st_size > 0:
            os.replace(tmp, out)
            _prune_video_cache(keep=out)
            return out
        return None
    except (OSError, subprocess.SubprocessError):
        return None
    finally:
        # Windows can hold a file a moment past its writer (an antivirus scan):
        # left for the cache's pruning rather than failing the segment.
        with contextlib.suppress(OSError):
            tmp.unlink(missing_ok=True)


def _drawable(fps: int, source_fps: float) -> int:
    """*fps*, or 0 for the source's own when it would need AI frames this
    machine cannot draw fast enough (no GPU): drawing would fall far behind
    playback. Decided before the cache key, so a segment is only ever cached
    under the rate it really has."""
    from sestudio import interpolate

    if fps and source_fps and fps > source_fps + 0.5:
        return fps if interpolate.status().get("gpu") else 0
    return fps


def _dropped(fps: int, source_fps: float) -> int:
    """*fps* if it is below *source_fps*, so frames are dropped; else 0, the
    source's own. Frames above it are drawn apart, by :func:`hls_drawn`."""
    return fps if fps and source_fps and fps < source_fps - 0.5 else 0


def draws(fps: int, source_fps: float) -> bool:
    """Whether *fps* is above *source_fps* and this machine can draw it."""
    return bool(fps and source_fps and fps > source_fps + 0.5) and bool(
        _drawable(fps, source_fps)
    )


def _rung_size(rung: int, width: int, height: int) -> tuple[int, int]:
    """The picture size of *rung* (0 for the source's own), even both ways."""
    if rung and height:
        return round(width * rung / height / 2) * 2, rung
    return width // 2 * 2, height // 2 * 2


_SAR_RE = re.compile(r"\bSAR (\d+):(\d+)")


def _sar_of(segment: Path) -> str | None:
    """The pixel shape of *segment*'s picture, as `setsar` takes it ("159/160"),
    or None when square or unknown."""
    try:
        text = subprocess.run(
            [ffmpeg_binary(), "-hide_banner", "-i", str(segment)],
            capture_output=True,
            text=True,
            timeout=15,
        ).stderr
    except (OSError, RuntimeError, subprocess.SubprocessError):
        return None
    found = _SAR_RE.search(text)
    if not found or found.group(1) == found.group(2):
        return None
    return f"{found.group(1)}/{found.group(2)}"


def _last_frames(segment: Path, size: tuple[int, int], count: int, fps: float) -> list:
    """The last *count* frames of *segment* at *size*, as :func:`_draw_segment`
    reads its own: none if they cannot be read."""
    from sestudio import interpolate

    width, height = size
    try:
        out = subprocess.run(
            [
                ffmpeg_binary(),
                "-nostdin",
                "-hide_banner",
                "-loglevel",
                "error",
                "-sseof",
                f"-{(count + 1) / fps:.3f}",
                "-i",
                str(segment),
                "-map",
                "0:v:0",
                "-vf",
                f"scale={width}:{height},format=rgb24",
                "-f",
                "rawvideo",
                "pipe:1",
            ],
            capture_output=True,
            timeout=30,
        ).stdout
    except (OSError, RuntimeError, subprocess.SubprocessError):
        return []
    return list(interpolate.read_frames(io.BytesIO(out), width, height))[-count:]


def _draw_segment(
    raw: Path,
    following: Path | None,
    index: int,
    seconds: float,
    fps: int,
    source_fps: float,
    size: tuple[int, int],
    kbps: int,
    previous: Path | None = None,
    hold: int = 0,
    at: float | None = None,
) -> Path | None:
    """Segment *index* at *fps*, with the frames in between drawn by AI.

    Made from *raw* — the same segment at the source's rate, already at the size
    and quality being sent — and *following*, the next, which gives its last
    frames a right-hand neighbour. Read from disk rather than the source, so
    drawing never waits on a host, and from a picture already scaled down: a
    lighter rung is cheaper to draw. The audio is *raw*'s, copied.

    With *hold* (see ``AppConfig.ai_max_hold``), held drawings are drawn across
    as one: *previous*, the segment before, says where one held into this
    segment started, and *following* where the last one ends.

    *at* is the time of its first picture, where that is not its place on a
    film: a live stream's keeps the source's clock. Its sound stays at its own.
    """
    from sestudio import interpolate

    at = index * HLS_SEGMENT_SECONDS if at is None else at
    # Numbered: those drawn before small movements were (see ``interpolate._still``)
    # are in the cache under the name without.
    out = _hls_dir() / f"{raw.stem}-2-f{fps}{f'-h{hold}' if hold else ''}.ts"
    if out.is_file() and out.stat().st_size > 0:
        out.touch()
        return out
    try:
        binary = ffmpeg_binary()
    except RuntimeError:
        return None
    out.parent.mkdir(parents=True, exist_ok=True)
    width, height = size
    # Raw frames carry no pixel shape: the source's, put back, or a film with
    # non-square pixels would widen a little each time AI frames take over.
    sar = _sar_of(raw)
    if kbps:
        # More frames need more bits to look the same; not twice as many, as
        # the frames drawn in between are close to their neighbours.
        kbps = int(kbps * (fps / source_fps) ** 0.5)
    # Played slowed down (see ``film_rate``) there are more than H.264 has a level
    # for: encoded at the pace they are shown, their times drawn together after.
    pace = max(1.0, fps / FRAME_RATES[-1])
    squeeze = (
        f"setts=time_base=1/90000:ts=({at:.6f}+(TS*TB-{at:.6f})/{pace:.6f})/TB_OUT"
        f":duration=DURATION*TB/{pace:.6f}/TB_OUT"
    )
    head = [binary, "-nostdin", "-hide_banner", "-loglevel", "error"]
    tmp = out.with_name(f"{out.stem}.{os.getpid()}.{threading.get_ident()}.tmp.ts")
    decode = [
        *head,
        "-i",
        f"concat:{raw}|{following}" if following else str(raw),
        "-t",
        # Past the end, so the last in-betweens have their right side: a
        # drawing held up to *hold* frames needs as many more.
        f"{seconds + (hold + 2) / source_fps:.3f}",
        "-map",
        "0:v:0",
        "-an",
        "-sn",
        "-vf",
        f"scale={width}:{height},format=rgb24",
        "-f",
        "rawvideo",
        "pipe:1",
    ]
    encode = [
        *head,
        "-copyts",
        "-itsoffset",
        f"{at:.6f}",
        "-f",
        "rawvideo",
        "-pix_fmt",
        "rgb24",
        "-s",
        f"{width}x{height}",
        # -r would number the frames from zero, dropping the offset above.
        "-framerate",
        str(fps if pace == 1 else FRAME_RATES[-1]),
        "-i",
        "pipe:0",
        "-i",
        str(raw),
        "-map",
        "0:v",
        "-map",
        "1:a?",
        "-sn",
        # RGB back to the BT.709 YUV an HD picture is tagged as.
        "-vf",
        "scale=out_color_matrix=bt709:out_range=tv" + (f",setsar={sar}" if sar else ""),
        "-colorspace",
        "bt709",
        "-color_primaries",
        "bt709",
        "-color_trc",
        "bt709",
        *_h264_args(h264_encoder(), 23, int(kbps / pace)),
        *_KEYFRAMES,
        # No B-frames, as in _encode_segment.
        "-bf",
        "0",
        *(["-bsf:v", squeeze] if pace > 1 else []),
        "-c:a",
        "copy",
        "-muxdelay",
        "0",
        "-muxpreload",
        "0",
        *_TS_OUTPUT,
        "-y",
        str(tmp),
    ]
    before = _last_frames(previous, size, hold, source_fps) if previous and hold else []
    try:
        # Generous: drawn frames cost far more than encoded ones, and a GPU that
        # cannot keep up should still finish rather than leave a hole.
        with interpolate.live():
            ok = interpolate.run_pipeline(
                decode, encode, width, height, source_fps, fps,
                round(seconds * fps), timeout=600, hold=hold, before=before,
            )  # fmt: skip
        if ok and tmp.is_file() and tmp.stat().st_size > 0:
            os.replace(tmp, out)
            _prune_video_cache(keep=out)
            return out
        return None
    except OSError:
        return None
    finally:
        # Windows can hold a file a moment past its writer (an antivirus scan):
        # left for the cache's pruning rather than failing the segment.
        with contextlib.suppress(OSError):
            tmp.unlink(missing_ok=True)


def hls_drawn(
    file: Path, relative: str, index: int, audio: int = 0, rung: int = 0, fps: int = 0
) -> Path | None:
    """Segment *index* of *file* at *fps*, above the source's rate, drawn from
    :func:`hls_segment`'s at the source's rate. None where this machine cannot
    draw, or there is no such segment."""
    durations = hls_segment_durations(file)
    if durations is None or not 0 <= index < len(durations):
        return None
    tracks = downloaded.tracks_of(file)
    kbps = _rung_kbps(rung, tracks.video_height)
    if kbps is None or not draws(fps, tracks.video_fps):
        return None
    raw = hls_segment(file, relative, index, audio, rung)
    last = index + 1 >= len(durations)
    following = None if last else hls_segment(file, relative, index + 1, audio, rung)
    if raw is None:
        return None
    hold = load_config().ai_max_hold
    previous = (
        hls_segment(file, relative, index - 1, audio, rung) if hold and index else None
    )
    size = _rung_size(rung, tracks.video_width, tracks.video_height)
    return _draw_segment(
        raw, following, index, durations[index], fps, tracks.video_fps, size, kbps,
        previous, hold,
    )  # fmt: skip


def stream_segment(
    url: str, index: int, rung: int, *, hls: bool, fps: int = 0
) -> Path | None:
    """One transcoded segment of the stream at *url*, as :func:`hls_segment`
    is of a file. None if there is no such segment, or it could not be built.

    *url* is the server's own proxy of a provider's stream, which carries the
    headers the host wants and decrypts nothing itself: ffmpeg's HLS reader
    fetches the keys through the same proxy and decrypts as it goes.
    """
    probe = downloaded.probe_stream(url, hls=hls)
    durations = segment_durations(probe.duration if probe else None)
    if probe is None or durations is None or not 0 <= index < len(durations):
        return None
    kbps = _rung_kbps(rung, probe.height)
    if kbps is None:
        return None
    fps = _dropped(fps, probe.fps)
    # shortcut: keyed on the URL, which for a host that signs its links changes
    # each time the episode is resolved; key on the embed if re-watches matter.
    key = hashlib.sha1(
        f"{url}|s{index}|{HLS_SEGMENT_SECONDS}|even|r{rung}|f{fps}"
        f"{'|sdr' if probe.hdr else ''}".encode()
    ).hexdigest()
    maps = ["-map", f"0:v:{probe.video}", "-map", f"0:a:{probe.audio}?"]
    opts = downloaded.stream_input_opts(probe, hls=hls)
    with tempfile.TemporaryDirectory(
        prefix="sestudio-cut-", ignore_cleanup_errors=True
    ) as folder:
        source, into = url, None
        if hls and index and not (_hls_dir() / f"{key}.ts").is_file():
            try:
                near = _near(
                    url, index * HLS_SEGMENT_SECONDS, durations[index], Path(folder)
                )
            except (httpx.HTTPError, OSError, ValueError):
                return None
            if near is not None:
                source, into = str(near[0]), near[1]
                opts = [*opts, *WRITTEN_PLAYLIST]
        return _encode_segment(
            opts,
            source,
            maps,
            key,
            index,
            durations[index],
            rung,
            kbps,
            fps,
            probe.fps,
            HLS_SEEK_LEAD if hls else 0.0,
            probe.hdr,
            into,
        )


def stream_sound(url: str, at: float, seconds: float, *, hls: bool) -> tuple[
    list[str], str, list[str], tempfile.TemporaryDirectory[str]
]:  # fmt: skip
    """What ffmpeg is told to read *seconds* of the stream at *url* from *at* on:
    its options, its input, then how to cut it there and which sound to take.
    The input may be in the folder, to be kept until it is read. Read as
    :func:`stream_segment` reads it, so the two line up."""
    probe = downloaded.probe_stream(url, hls=hls)
    if probe is None:
        raise ValueError("that stream could not be read")
    opts = downloaded.stream_input_opts(probe, hls=hls)
    track = ["-map", f"0:a:{probe.audio}"]
    folder = tempfile.TemporaryDirectory(
        prefix="sestudio-cut-", ignore_cleanup_errors=True
    )
    if hls and at:
        near = _near(url, at, seconds, Path(folder.name))
        if near is not None:
            cut = ["-ss", f"{near[1]:.3f}", *track]
            return [*opts, *WRITTEN_PLAYLIST], str(near[0]), cut, folder
        before = max(0.0, at - HLS_SEEK_LEAD)
        seek = ["-ss", f"{before:.3f}"] if before else []
        return [*seek, *opts], url, ["-ss", f"{at - before:.3f}", *track], folder
    return [*(["-ss", f"{at:.3f}"] if at else []), *opts], url, track, folder


#: Seconds read on each side of a segment by ``_near``: the lengths a playlist
#: states are rounded, and a piece may start a little later than they add up to.
_NEAR_MARGIN = 1.0


def _near(
    url: str, start: float, seconds: float, folder: Path
) -> tuple[Path, float] | None:
    """The HLS stream at *url* cut down to its pieces around *start*, as a
    playlist written in *folder*, and how far into it *start* is. None for one
    with no fragmented MP4 in it (no ``#EXT-X-MAP``): YouTube's sound is not.

    ffmpeg cannot seek those: it drops every packet it reads after the seek,
    down to the end of the video, and the segment is never made. Twitch and
    YouTube both send them. Every playlist of a master is kept, in its order,
    so the streams keep the numbers the probe gave them.
    """
    from sestudio.web.live_hls import parse_media

    # The server's own proxy, which may be its self-signed HTTPS front.
    with httpx.Client(verify=False, timeout=30, follow_redirects=True) as client:

        def read(address: str) -> tuple[str, str]:
            found = client.get(address).raise_for_status()
            return found.text, str(found.url)

        opened: list[float] = []
        fragmented = False

        def cut(text: str, base: str) -> str:
            nonlocal fragmented
            pieces, at, first = [], 0.0, 0.0
            for piece in parse_media(text, base)[0]:
                end = at + piece.seconds
                if end > start - _NEAR_MARGIN and at < start + seconds + _NEAR_MARGIN:
                    first = first if pieces else at
                    pieces.append(piece)
                at = end
            if not pieces:
                raise ValueError(f"nothing at {start} s")
            fragmented |= any("#EXT-X-MAP" in x for p in pieces for x in p.head)
            into = _written(pieces, folder / f"{len(opened)}.m3u8")
            opened.append(first)
            return into.name

        text, base = read(url)
        if "#EXT-X-STREAM-INF" not in text:
            name = cut(text, base)
            return (folder / name, start - opened[0]) if fragmented else None
        lines = []
        for line in filter(None, map(str.strip, text.splitlines())):
            uri = re.search(r'URI="([^"]*)"', line)
            if line.startswith("#EXT-X-MEDIA:") and "TYPE=SUBTITLES" in line:
                continue
            address = line if line[0] != "#" else uri and uri.group(1)
            if address:
                name = cut(*read(urllib.parse.urljoin(base, address)))
                line = line.replace(address, name)
            lines.append(line)
    if not fragmented:
        return None
    master = folder / "master.m3u8"
    master.write_text("\n".join(lines) + "\n", encoding="utf-8")
    # ffmpeg counts from the earliest of the streams it opens.
    return master, start - min(opened)


def stream_drawn(
    url: str, index: int, rung: int, *, hls: bool, fps: int = 0
) -> Path | None:
    """Segment *index* of the stream at *url* at *fps*, as :func:`hls_drawn`
    is of a file: drawn from the segments :func:`stream_segment` made."""
    probe = downloaded.probe_stream(url, hls=hls)
    durations = segment_durations(probe.duration if probe else None)
    if probe is None or durations is None or not 0 <= index < len(durations):
        return None
    kbps = _rung_kbps(rung, probe.height)
    if kbps is None or not draws(fps, probe.fps):
        return None
    raw = stream_segment(url, index, rung, hls=hls)
    last = index + 1 >= len(durations)
    following = None if last else stream_segment(url, index + 1, rung, hls=hls)
    if raw is None:
        return None
    hold = load_config().ai_max_hold
    previous = stream_segment(url, index - 1, rung, hls=hls) if hold and index else None
    size = _rung_size(rung, probe.width, probe.height)
    return _draw_segment(
        raw, following, index, durations[index], fps, probe.fps, size, kbps,
        previous, hold,
    )  # fmt: skip


#: How ffmpeg is let read a playlist written here (see ``playlist_of``), whose
#: pieces are still read over HTTP.
WRITTEN_PLAYLIST = [
    "-protocol_whitelist",
    "file,http,https,tcp,tls,crypto,data",
    "-allowed_extensions",
    "ALL",
]


def playlist_of(pieces: Sequence[LivePiece]) -> str:
    """A playlist of *pieces*, which follow each other: how ffmpeg reads them with
    their key and their header, which a segment opened by itself lacks."""
    lines = [
        "#EXTM3U",
        "#EXT-X-VERSION:7",
        f"#EXT-X-TARGETDURATION:{int(max(p.seconds for p in pieces)) + 1}",
        # Its own number: a key without an IV is applied with it.
        f"#EXT-X-MEDIA-SEQUENCE:{pieces[0].seq}",
    ]
    said: tuple[str, ...] = ()
    for piece in pieces:
        # A header or a key stands until the next one; a byte range does not.
        lines += [x for x in piece.head if x not in said or "BYTERANGE:" in x]
        lines += [f"#EXTINF:{piece.seconds:.6f},", piece.uri]
        said = piece.head
    return "\n".join([*lines, "#EXT-X-ENDLIST"]) + "\n"


def _written(pieces: Sequence[LivePiece], into: Path) -> Path:
    into.write_text(playlist_of(pieces))
    return into


def live_segment(
    name: str,
    video: LivePiece,
    audio: LivePiece | None,
    probe: downloaded.StreamProbe,
    rung: int,
    fps: int,
) -> Path | None:
    """One segment of a live stream re-encoded at *rung* and *fps*, as a file
    whose name starts with *name*. Its timestamps are the source's: segments
    made apart follow each other as the source's do, and its sound, kept as it
    is where a browser plays it, is never cut."""
    from sestudio import interpolate

    kbps = _rung_kbps(rung, probe.height)
    if kbps is None:
        return None
    fps = _dropped(fps, probe.fps)
    out = _hls_dir() / f"{name}r{rung}-f{fps}.ts"
    if out.is_file() and out.stat().st_size > 0:
        return out
    out.parent.mkdir(parents=True, exist_ok=True)
    tmp = out.with_name(f"{out.stem}.{os.getpid()}.{threading.get_ident()}.tmp.ts")
    filters = [f"scale=-2:{rung}"] if rung else []
    if fps:
        filters.append(f"fps={fps}")
    if probe.hdr:
        filters.append(TONEMAP)
    sound = (
        ["-c:a", "copy"]
        if probe.plain_sound
        else ["-c:a", "aac", "-b:a", "160k", "-ac", "2"]
    )
    try:
        with tempfile.TemporaryDirectory(prefix="sestudio-live-") as folder:
            source = _written([video], Path(folder) / "v.m3u8")
            if audio is not None:
                _written([audio], Path(folder) / "a.m3u8")
                source = Path(folder) / "m.m3u8"
                source.write_text(
                    "#EXTM3U\n"
                    '#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="a",NAME="a",DEFAULT=YES,'
                    'URI="a.m3u8"\n'
                    '#EXT-X-STREAM-INF:BANDWIDTH=1,AUDIO="a"\nv.m3u8\n'
                )
            with interpolate.live():
                result = subprocess.run(
                [
                    ffmpeg_binary(), "-nostdin", "-hide_banner", "-loglevel", "error",
                    "-copyts",
                    *WRITTEN_PLAYLIST,
                    *(["-extension_picky", "0"] if downloaded._extension_picky() else []),
                    "-i", str(source), "-map", "0:v:0", "-map", "0:a:0?", "-sn",
                    *(["-vf", ",".join(filters)] if filters else []),
                    # No B-frames, as in _encode_segment.
                    *_h264_args(h264_encoder(), 23, kbps), *_KEYFRAMES, "-bf", "0",
                    *sound,
                    "-muxdelay", "0", "-muxpreload", "0", *_TS_OUTPUT, "-y", str(tmp),
                ],
                timeout=60,
                check=False,
                stdout=subprocess.DEVNULL,
                stderr=subprocess.DEVNULL,
            )  # fmt: skip
        if result.returncode == 0 and tmp.is_file() and tmp.stat().st_size > 0:
            os.replace(tmp, out)
            _prune_video_cache(keep=out)
            return out
        return None
    except (RuntimeError, OSError, subprocess.SubprocessError):
        return None
    finally:
        with contextlib.suppress(OSError):
            tmp.unlink(missing_ok=True)


def live_drawn(
    raw: Path,
    following: Path | None,
    previous: Path | None,
    probe: downloaded.StreamProbe,
    rung: int,
    fps: int,
) -> Path | None:
    """*raw*, a segment :func:`live_segment` made at the source's rate, at *fps*
    with AI frames. None when its own rate is not the stream's: an advert's,
    which would play too fast or too slow."""
    kbps = _rung_kbps(rung, probe.height)
    times = downloaded._packet_times([], str(raw), "0:v:0")
    if kbps is None or len(times) < 3:
        return None
    first, frames = times[0], len(times) - 1
    seconds = frames / probe.fps
    span = times[-2] - first + 1 / probe.fps
    if abs(span - seconds) > 0.05 * seconds:
        return None
    hold = load_config().ai_max_hold
    size = _rung_size(rung, probe.width, probe.height)
    return _draw_segment(
        raw, following, 0, seconds, fps, probe.fps, size, kbps,
        previous if hold else None, hold, at=first,
    )  # fmt: skip


def _video_cache_files() -> list[tuple[float, int, Path]]:
    """(mtime, size, path) of every HLS segment and audio-track copy, in-progress ones included."""
    files = [*_hls_dir().glob("*.ts"), *downloaded._audio_dir().glob("*.mp4")]
    found = []
    for f in files:
        with contextlib.suppress(OSError):  # gone since the glob
            stat = f.stat()
            found.append((stat.st_mtime, stat.st_size, f))
    return found


def video_cache_size() -> int:
    """Bytes the video cache holds now."""
    return sum(size for _, size, _ in _video_cache_files())


def clear_video_cache() -> int:
    """Delete the whole video cache; bytes freed. A file in use where that
    blocks deleting it (Windows) stays, for the next prune."""
    freed = 0
    for _, size, path in _video_cache_files():
        with contextlib.suppress(OSError):
            path.unlink()
            freed += size
    return freed


def _prune_video_cache(keep: Path | None = None) -> None:
    """Drop the oldest segments and audio-track copies once the cache passes its ceiling.

    Watching a film through leaves about a gigabyte behind, and it is worth
    keeping: a re-watch, or a seek back to a scene, then costs nothing. Worth
    keeping, but not for ever. An audio-track copy is a whole film, so it
    shares the one budget instead of growing on its own. *keep*, the file just
    made for the player, is never dropped, even when it alone is over budget.
    """
    files = _video_cache_files()
    total = sum(size for _, size, _ in files)
    budget = _video_cache_bytes()
    if total <= budget:
        return
    for _, size, path in sorted(files):
        if path == keep:
            continue
        try:
            path.unlink()
        except OSError:  # pragma: no cover — raced with another prune
            continue
        total -= size
        # To 90%, so this does not run again on the very next segment.
        if total <= budget * 0.9:
            return
