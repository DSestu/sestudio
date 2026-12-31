"""HDR in the HLS builder (SPEC-stream-fixes F4): segments are SDR, drawn or not."""

from __future__ import annotations

import subprocess
from pathlib import Path

import numpy as np
import pytest

from sestudio import downloaded, hls_encode, interpolate
from sestudio.media import ffmpeg_binary

SIZE = (320, 180)


def _clip(path: Path, trc: str) -> Path:
    tags = f"colorprim=bt2020:transfer={trc}:colormatrix=bt2020nc"
    subprocess.run(
        [ffmpeg_binary(), "-v", "error", "-f", "lavfi",
         "-i", f"testsrc2=s={SIZE[0]}x{SIZE[1]}:r=24:d=1", "-vf", "format=yuv420p10le",
         "-c:v", "libx264", "-preset", "ultrafast", "-x264-params", tags, str(path)],
        check=True, stderr=subprocess.DEVNULL,
    )  # fmt: skip
    assert trc in _video_line(path)
    return path


def _video_line(path: Path) -> str:
    text = subprocess.run(
        [ffmpeg_binary(), "-hide_banner", "-i", str(path)],
        capture_output=True, text=True,
    ).stderr  # fmt: skip
    return next(x for x in text.splitlines() if "Video:" in x)


def _mean(path: Path) -> np.ndarray:
    raw = subprocess.run(
        [ffmpeg_binary(), "-v", "error", "-i", str(path), "-frames:v", "1",
         "-f", "rawvideo", "-pix_fmt", "rgb24", "pipe:1"],
        capture_output=True,
    ).stdout  # fmt: skip
    return np.frombuffer(raw, np.uint8).reshape(-1, 3).mean(axis=0)


@pytest.fixture(autouse=True)
def _config(tmp_path, monkeypatch):
    monkeypatch.setenv("SESTUDIO_CONFIG", str(tmp_path / "config.json"))
    downloaded.invalidate()


@pytest.mark.parametrize("trc", ["smpte2084", "arib-std-b67"])
def test_an_hdr_file_gives_sdr_segments_drawn_or_not(tmp_path, monkeypatch, trc):
    monkeypatch.setattr(interpolate, "status", lambda: {"gpu": True})
    monkeypatch.setattr(interpolate, "interpolate", lambda a, b, t: a)
    film = _clip(tmp_path / "film.mkv", trc)
    raw = hls_encode.hls_segment(film, "film.mkv", 0)
    assert (
        raw is not None and "bt709" in _video_line(raw) and trc not in _video_line(raw)
    )
    size = (SIZE[0], SIZE[1])
    drawn = hls_encode._draw_segment(raw, None, 0, 1.0, 60, 24.0, size, 0)
    assert drawn is not None and "bt709" in _video_line(drawn)
    assert np.abs(_mean(raw) - _mean(drawn)).max() < 3


def test_an_sdr_file_is_encoded_as_before(tmp_path, monkeypatch):
    seen: list[list[str]] = []
    film = tmp_path / "film.mkv"
    film.write_bytes(b"x")
    monkeypatch.setattr(downloaded, "duration_of", lambda f: 6.0)
    monkeypatch.setattr(
        hls_encode, "_encode_segment", lambda *a, **kw: seen.append([*a, kw])
    )
    keys = []
    for hdr in (False, True):
        tracks = downloaded.MediaTracks(audio=[], subtitles=[], video_hdr=hdr)
        monkeypatch.setattr(downloaded, "tracks_of", lambda f, t=tracks: t)
        hls_encode.hls_segment(film, "film.mkv", 0)
        keys.append(seen[-1][3])
    assert seen[0][-1] == {"hdr": False} and seen[1][-1] == {"hdr": True}
    assert keys[0] != keys[1]  # an HDR segment cached before is not served again


def test_a_segment_for_a_slowed_video_holds_every_frame_evenly(tmp_path, monkeypatch):
    """600 a second of film, for 60 on screen at a tenth of the speed: more than
    an encoder says it takes (docs/SPEC-slow-motion.md)."""
    monkeypatch.setattr(interpolate, "status", lambda: {"gpu": True})
    monkeypatch.setattr(interpolate, "interpolate", lambda a, b, t: a)
    film = _clip(tmp_path / "film.mkv", "bt709")
    raw = hls_encode.hls_segment(film, "film.mkv", 0)
    drawn = hls_encode._draw_segment(raw, None, 0, 1.0, 600, 24.0, tuple(SIZE), 0)
    assert drawn is not None
    listed = subprocess.run(
        [ffmpeg_binary(), "-v", "error", "-copyts", "-i", str(drawn), "-map", "0:v",
         "-enc_time_base", "1:90000", "-fps_mode", "passthrough", "-f", "framecrc",
         "-"],
        capture_output=True, text=True,
    ).stdout  # fmt: skip
    times = [int(x.split(",")[2]) for x in listed.splitlines() if x[0] != "#"]
    assert abs(len(times) - 600) <= 25
    gaps = np.diff(times)
    assert gaps.min() >= 149 and gaps.max() <= 151
    packets = subprocess.run(
        [ffmpeg_binary(), "-v", "error", "-i", str(drawn), "-map", "0:v",
         "-c", "copy", "-f", "framecrc", "-"],
        capture_output=True, text=True,
    ).stdout  # fmt: skip
    keys = [x for x in packets.splitlines() if x[0] != "#" and "F=0x0" not in x]
    assert len(keys) == 1  # the picture jumps at each
