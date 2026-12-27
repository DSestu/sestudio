"""TV encoding: a stored file re-encoded for a TV, and the stills of the library."""

from __future__ import annotations

import subprocess
import time
from pathlib import Path

from sestudio import downloaded, hls_encode, interpolate, lengths, private
from sestudio.config import config_dir
from sestudio.downloaded import StreamProbe, Track
from sestudio.media import ffmpeg_binary
from sestudio.remotefs import media_input
from sestudio.util import write_bytes_atomic


#: What the TV stream is sent as. MPEG-TS is the one container every DLNA TV
#: takes, and the only one that can be written front to back to a pipe and
#: still be joined part way through.
TV_MEDIA_TYPE = "video/mpeg"

#: Time-seek only (OP=10): there are no bytes to range over in a stream that
#: does not exist yet. CI=1 says it is converted, so the TV expects no index.
TV_CONTENT_FEATURES = (
    "DLNA.ORG_OP=10;DLNA.ORG_CI=1;DLNA.ORG_FLAGS=01700000000000000000000000000000"
)

#: Height of the frame a TV is sent by default. A rung is its own frame, above
#: this too when the source is bigger.
TV_HEIGHT = 1080


def tv_frame(rung: int) -> tuple[int, int]:
    """The 16:9 frame for *rung* (a height from ``hls_encode.HLS_LADDER``), 1080p for 0."""
    height = rung if rung > 0 else TV_HEIGHT
    return round(height * 16 / 9 / 2) * 2, height


def _tv_fit(width: int, height: int) -> str:
    # Into a fixed frame, letterboxed, the way the TV would show it anyway. A
    # fixed frame is also what a picture subtitle's canvas is drawn against.
    return (
        f"scale={width}:{height}:force_original_aspect_ratio=decrease:force_divisible_by=2,"
        f"pad={width}:{height}:-1:-1"
    )


def _same_lang(a: str, b: str) -> bool:
    # shortcut: two-letter prefix, so fr/fre/fra meet but de/ger do not; map the
    # ISO 639-2 B/T pairs if a language that differs between them turns up.
    a, b = a.lower(), b.lower()
    return bool(a) and bool(b) and (a == b or a[:2] == b[:2])


def tv_subtitle(file: Path, lang: str) -> Track | Path | None:
    """The subtitle to burn into the TV stream for *lang*.

    An embedded track first — text or picture, since burning in takes either —
    else a `.vtt` beside the file. None when the file has nothing in *lang*.
    """
    for track in downloaded.tracks_of(file).subtitles:
        if _same_lang(track.lang, lang):
            return track
    for found, path in downloaded.sidecar_subtitles(file):
        if _same_lang(found, lang):
            return path
    return None


def _filter_value(value: str) -> str:
    """*value* escaped for a filter option inside a filtergraph.

    ffmpeg unescapes twice — once for the graph, once for the option — so a
    Windows drive colon or an apostrophe in a title has to survive both.
    """
    for special in ("\\", "'", ":"):
        value = value.replace(special, "\\" + special)
    for special in ("\\", "'", "[", "]", ",", ";"):
        value = value.replace(special, "\\" + special)
    return value


#: From the first segment listed, not three from the end as ffmpeg would.
_LIVE_OPTS = ["-live_start_index", "0"]


def _live_cut(into: float, kind: str = "") -> str:
    """The filter dropping what a live stream has before *into* seconds. Its
    sound (*kind* "a") is also filled where the source left a hole."""
    cut = f"{kind}trim=start={into:.3f},{kind}setpts=PTS-{into:.3f}/TB"
    return cut + (",aresample=async=1:first_pts=0" if kind else "")


def tv_stream_command(
    file: Path | str,
    start: float,
    audio: int,
    subtitle: Track | Path | None,
    hdr: bool,
    rung: int = 0,
    stream: StreamProbe | None = None,
    fps: int = 0,
    raw: bool = False,
    into: float | None = None,
    sound: list[str] | None = None,
) -> list[str]:
    """ffmpeg, re-encoding *file* from *start* for a TV, to stdout.

    H.264 and stereo AAC in MPEG-TS at 1080p: what every DLNA TV decodes, and
    what one core keeps ahead of playback even from a 4K HDR source. Nothing is
    written to disk — seeking is a new run from the new *start*.

    A *rung* sends that rung's frame capped at its bitrate: smaller for a TV on
    a link that cannot keep up, larger than 1080p when the source is.

    With *stream*, *file* is a URL of a provider's stream that it describes, and
    its best picture and the audio beside it are what is sent.

    An *fps* below the source's drops frames down to it. With *raw*, the
    picture is written as raw RGB frames instead, picture only, for frames to
    be drawn between them (see :func:`tv_drawn_encode`).

    *into* is for a live stream, which cannot be seeked: *file* is a playlist
    that starts near there (see ``Live.reading_from``), and what comes before
    *into* seconds of it is read and dropped.

    *sound* is an input of its own to hear in place of the file's, already from
    *start* on (see ``web/voices.py`` `ForTv`).
    """
    width, height = tv_frame(rung)
    kbps = dict(hls_encode.HLS_LADDER).get(height, 0) if rung else 0
    # None from the very start, as for a segment (see ``_encode_segment``).
    seek = ["-ss", f"{start:.3f}"] if start and into is None else []
    opts = downloaded.stream_input_opts(stream, hls=False) if stream else []
    opts += _LIVE_OPTS if into is not None else []
    v = stream.video if stream else 0
    audio = stream.audio if stream else audio
    inputs = [*seek, *opts, "-i", media_input(file)]
    video = (
        f"{_tv_fit(width, height)},{hls_encode.TONEMAP + ',' if hdr else ''}"
        f"{f'fps={fps},' if fps else ''}format={'rgb24' if raw else 'yuv420p'}"
    )
    if into is not None and stream:
        # An advert at another rate is brought to the stream's: raw frames carry
        # no time, and it would play faster or slower than its sound.
        video = f"{_live_cut(into)},fps={stream.fps:g},{video}"
    if isinstance(subtitle, Track) and not subtitle.text:
        # A picture subtitle is overlaid from a second reading of the same file.
        # Read from the first, its sparse packets stall the demuxer behind the
        # audio: a TrueHD film then encodes at a fifth of real time.
        inputs += [*seek, "-i", media_input(file)]
        graph = (
            f"[0:v:{v}]{video}[b];[1:s:{subtitle.index}]scale={width}:{height}[s];"
            "[b][s]overlay=eof_action=pass[v]"
        )
    elif subtitle is not None:
        source = file if isinstance(subtitle, Track) else subtitle
        # Forward slashes: ffmpeg takes them on Windows, and they need no escape.
        name = _filter_value(str(source).replace("\\", "/"))
        index = f":si={subtitle.index}" if isinstance(subtitle, Track) else ""
        # The input seek restarts the clock at zero, and libass times cues by it,
        # so the film's own time is put back for the render and taken off after.
        clock = f"setpts=PTS+{start:.3f}/TB"
        timed = f"{clock},{video}" if into is None else f"{video},{clock}"
        graph = (
            f"[0:v:{v}]{timed},subtitles=filename={name}{index},setpts=PTS-STARTPTS[v]"
        )
    else:
        graph = f"[0:v:{v}]{video}[v]"
    heard = f"0:a:{audio}?"
    if sound and not raw:
        heard = f"{inputs.count('-i')}:a"
        inputs += sound
    head = [ffmpeg_binary(), "-nostdin", "-hide_banner", "-loglevel", "error"]
    if raw:
        return [
            *head,
            *inputs,
            "-filter_complex",
            graph,
            "-map",
            "[v]",
            "-an",
            "-f",
            "rawvideo",
            "pipe:1",
        ]
    return [
        *head,
        *inputs,
        "-filter_complex",
        graph,
        "-map",
        "[v]",
        "-map",
        heard,
        *(["-af", _live_cut(into, "a")] if into is not None and not sound else []),
        *hls_encode._h264_args(hls_encode.h264_encoder(), 21, kbps),
        # Frames in display order, so a change mid-stream can continue right
        # after the last one sent (see web/tv.py `_live_piped`).
        "-bf",
        "0",
        "-c:a",
        "aac",
        "-b:a",
        "96k" if kbps and kbps <= 700 else "192k",
        "-ac",
        "2",
        # Timestamps on the film's own clock, so a seek reads as that position.
        "-output_ts_offset",
        f"{start:.3f}",
        *hls_encode._TS_OUTPUT,
        "pipe:1",
    ]


def tv_drawn_encode(
    file: Path | str,
    start: float,
    audio: int,
    rung: int,
    fps: int,
    source_fps: float,
    stream: StreamProbe | None = None,
    into: float | None = None,
    sound: list[str] | None = None,
) -> list[str]:
    """ffmpeg encoding raw RGB frames on stdin at *fps* — the picture of
    :func:`tv_stream_command` with ``raw``, frames drawn between — with the
    audio read again from *file*, for a TV, to stdout. *into* and *sound* as there."""
    width, height = tv_frame(rung)
    kbps = dict(hls_encode.HLS_LADDER).get(height, 0) if rung else 0
    if kbps:
        kbps = int(kbps * (fps / source_fps) ** 0.5)
    seek = ["-ss", f"{start:.3f}"] if start and into is None else []
    opts = downloaded.stream_input_opts(stream, hls=False) if stream else []
    opts += _LIVE_OPTS if into is not None else []
    audio = stream.audio if stream else audio
    return [
        ffmpeg_binary(),
        "-nostdin",
        "-hide_banner",
        "-loglevel",
        "error",
        "-f",
        "rawvideo",
        "-pix_fmt",
        "rgb24",
        "-s",
        f"{width}x{height}",
        "-r",
        str(fps),
        "-i",
        "pipe:0",
        *(sound or [*seek, *opts, "-i", media_input(file)]),
        "-map",
        "0:v",
        "-map",
        "1:a" if sound else f"1:a:{audio}?",
        *(["-af", _live_cut(into, "a")] if into is not None and not sound else []),
        "-vf",
        "scale=out_color_matrix=bt709:out_range=tv",
        "-colorspace",
        "bt709",
        "-color_primaries",
        "bt709",
        "-color_trc",
        "bt709",
        *hls_encode._h264_args(hls_encode.h264_encoder(), 21, kbps),
        # Frames in display order, so a change mid-stream can continue right
        # after the last one sent (see web/tv.py `_live_piped`).
        "-bf",
        "0",
        "-c:a",
        "aac",
        "-b:a",
        "96k" if kbps and kbps <= 700 else "192k",
        "-ac",
        "2",
        "-output_ts_offset",
        f"{start:.3f}",
        *hls_encode._TS_OUTPUT,
        "pipe:1",
    ]


def tv_fps(fps: int, source_fps: float, rung: int = 0) -> tuple[int, bool]:
    """The rate a TV is sent for an asked *fps*, and whether it is drawn by AI.

    The source's own (0) where this machine cannot draw it fast enough at
    *rung*'s frame: the TV's one stream would stall. Not capped at what a TV
    decodes: that is the viewer's call.
    """
    fps = interpolate.offered(fps, source_fps, *tv_frame(rung))
    return fps, bool(fps and fps > source_fps)


#: Which frame a still is: part of its name, so a new rule makes new ones.
_STILL_RULE = "v2"


def _thumb_dir() -> Path:
    return config_dir() / "thumbs"


def _still_path(relative: str, mtime: float, size: int, kind: str = "") -> Path:
    """Where the still of a file, or its strip of *kind* "ten", lives, made or not.

    Keyed on the file's path, size and mtime, so replacing a file makes a new
    still and nothing has to be invalidated by hand. One of a private file is a
    picture of it: it is kept sealed (SPEC-media §8).
    """
    ending = "bin" if private.holds(relative) else "jpg"
    name = lengths.key_of(private.cache_key(relative), mtime, size)
    return _thumb_dir() / f"{name}{kind}.{_STILL_RULE}.{ending}"


def drop_thumbnails(files: list[tuple[str, float, int]]) -> None:
    """Delete the stills of *files* (``(key, mtime, size)``), made or not: what a
    disconnected share leaves behind (SPEC-storage §10, B16)."""
    for relative, mtime, size in files:
        for kind in ("", "ten"):
            _still_path(relative, mtime, size, kind).unlink(missing_ok=True)


def drop_old_stills() -> None:
    """Delete the stills another rule made: nothing asks for them any more."""
    for still in _thumb_dir().glob("*"):
        if f".{_STILL_RULE}." not in still.name:
            still.unlink(missing_ok=True)


def cached_thumbnail(file: Path, relative: str, kind: str = "") -> bytes | None:
    """The still for *file* if it has already been made, else None. No ffmpeg."""
    try:
        stat = file.stat()
        blob = _still_path(relative, stat.st_mtime, stat.st_size, kind).read_bytes()
        return private.open_bytes(blob) if private.holds(relative) else blob
    except (OSError, private.Unreadable):
        return None


def thumbnail(file: Path, relative: str) -> bytes | None:
    """A cached still from *file*, or None when one cannot be made.

    Most of a personal collection is not on TMDB — a rip with an odd name, a
    title that never had an English release — and a wall of blank posters is a
    poor shelf. A frame from the file itself is always available and always
    right, so it stands in wherever a real poster is missing.
    """
    if made := cached_thumbnail(file, relative):
        return made
    try:
        stat = file.stat()
        binary = ffmpeg_binary()
    except (OSError, RuntimeError):
        return None  # gone, or no ffmpeg — the shelf falls back to a blank poster

    # One third in: past the logos and the cold open, before the end is told.
    # A length nobody can read falls back to two minutes, then five seconds.
    length = lengths.of(file, relative)
    for offset in [length / 3] if length else [120, 5]:
        try:
            # Read from a pipe: a private frame never touches the disk in the clear.
            # -ss before -i, so the seek is by keyframe and costs the same on a 40GB
            # file as on a small one.
            image = subprocess.run(
                [binary, "-nostdin", "-loglevel", "error", "-ss", f"{offset:.2f}",
                 "-i", media_input(file), "-frames:v", "1", "-vf", "scale=400:-2",
                 "-q:v", "5", "-c:v", "mjpeg", "-f", "image2pipe", "-"],
                timeout=30, check=False, stdin=subprocess.DEVNULL,
                stdout=subprocess.PIPE, stderr=subprocess.DEVNULL,
            ).stdout  # fmt: skip
        except (OSError, subprocess.SubprocessError):
            return None
        if image:
            out = _still_path(relative, stat.st_mtime, stat.st_size)
            write_bytes_atomic(
                out, private.seal_bytes(image) if private.holds(relative) else image
            )
            return image
    return None


#: How long ten frames may take. A sound file takes under two seconds, even at
#: 28 GB; one whose download broke has no index to jump by, and can take 16.
_FRAMES_TIMEOUT = 10
#: Where the strips nobody could make would be: not tried again.
_NO_FRAMES: set[Path] = set()


def frame_times(length: float) -> list[float]:
    """Ten moments of a video, evenly spread: past its logos, before its credits."""
    return [length * (0.05 + 0.85 * k / 9) for k in range(10)]


def _jumps(file: Path, length: float) -> str:
    """The list that makes ffmpeg open *file* at each moment in turn (its concat format)."""
    name = file.as_posix().replace("'", "'\\''")
    return "ffconcat version 1.0\n" + "".join(
        f"file 'file:{name}'\ninpoint {t:.3f}\noutpoint {t + 0.05:.3f}\n"
        for t in frame_times(length)
    )


def no_frames(file: Path, relative: str) -> bool:
    """Whether *file* cannot have a strip: elsewhere, or tried in vain."""
    # Over a network each frame costs seconds. A line break would end the file's
    # name in the list and start an order of its own.
    if not isinstance(file, Path) or "\n" in file.name or "\r" in file.name:
        return True
    stat = file.stat()
    return _still_path(relative, stat.st_mtime, stat.st_size, "ten") in _NO_FRAMES


#: One picture of the strip, whatever the shape of the video.
FRAME_CELL = (
    "scale=320:180:force_original_aspect_ratio=increase,crop=320:180,"
    "setsar=1,format=yuvj420p"
)
KEYFRAMES = ["-skip_frame", "nokey", "-threads", "1"]


def _strip(
    binary: str, args: list[str], until: float, frames: int, given: str = ""
) -> bytes | None:
    """The strip *args* draw, a JPEG; None when it was not drawn from *frames*."""
    # Through pipes both ways: a private frame, or name, never touches the disk.
    done = subprocess.run(
        [binary, "-hide_banner", *args, "-fps_mode", "passthrough", "-frames:v", "1",
         "-q:v", "5", "-c:v", "mjpeg", "-f", "image2pipe", "-"],
        timeout=max(1, until - time.monotonic()), check=False,
        input=given.encode(), capture_output=True,
    )  # fmt: skip
    # showinfo says a line for each frame it lets through.
    return done.stdout if done.stderr.count(b" pts_time:") >= frames else None


def _ten_frames(binary: str, file: Path, length: float) -> bytes | None:
    until = time.monotonic() + _FRAMES_TIMEOUT
    # One decoder that jumps from keyframe to keyframe and decodes nothing between
    # them: a second or less, where decoding up to each exact moment took six on a
    # 4K film. A frame is then some seconds away from its moment.
    listed = ["-protocol_whitelist", "file,pipe", *KEYFRAMES]
    listed += ["-f", "concat", "-safe", "0", "-i", "pipe:0", "-an", "-sn"]
    listed += ["-vf", f"{FRAME_CELL},showinfo,tile=10x1"]
    if strip := _strip(binary, listed, until, 10, _jumps(file, length)):
        return strip
    # An AVI holds its sound ahead of its picture, and the list leaves a moment at the
    # first packet past it: some give no frame. Then a decoder for each, which on a 4K
    # film would take over a gigabyte of memory.
    apart: list[str] = []
    for t in frame_times(length):
        apart += ["-noaccurate_seek", *KEYFRAMES, "-ss", f"{t:.2f}", "-i", str(file)]
    cells = ";".join(f"[{k}:v:0]trim=end_frame=1,{FRAME_CELL}[v{k}]" for k in range(10))
    row = "".join(f"[v{k}]" for k in range(10)) + "hstack=10"
    # The row comes out once, from its ten.
    apart += ["-filter_complex", f"{cells};{row},showinfo"]
    return _strip(binary, apart, until, frames=1)


def make_frames(file: Path, relative: str) -> None:
    """Make the strip of ten frames of *file*, side by side (SPEC-media §7)."""
    if cached_thumbnail(file, relative, "ten"):
        return
    try:
        stat = file.stat()
        binary = ffmpeg_binary()
        length = lengths.of(file, relative)
        if not length:
            return
        with file.open("rb") as asleep:  # a disk can take 20 s to wake: not counted
            asleep.seek(stat.st_size // 2)
            asleep.read(1)
    except (OSError, RuntimeError):
        return
    out = _still_path(relative, stat.st_mtime, stat.st_size, "ten")
    try:
        strip = _ten_frames(binary, file, length)
    except (OSError, subprocess.SubprocessError):
        strip = None
    if strip:
        write_bytes_atomic(
            out, private.seal_bytes(strip) if private.holds(relative) else strip
        )
    else:
        _NO_FRAMES.add(out)
