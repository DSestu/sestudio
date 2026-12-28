"""Improving a whole file (SPEC-improved-downloads D2, D3), with real ffmpeg and a
blend in place of the model."""

from __future__ import annotations

import subprocess
import threading
from pathlib import Path

import numpy as np
import pytest

from sestudio import downloaded, improve, interpolate
from sestudio.media import ffmpeg_binary


def ffmpeg(*args: object) -> str:
    done = subprocess.run(
        [ffmpeg_binary(), "-nostdin", "-hide_banner", "-y", *map(str, args)],
        capture_output=True, text=True, encoding="utf-8", errors="replace",
    )  # fmt: skip
    return done.stderr


def clip(
    path: Path, *, fps="24", seconds=10, size="320x180", vf="null", out=()
) -> Path:
    log = ffmpeg(
        "-f", "lavfi", "-i", f"testsrc2=s={size}:r={fps}:d={seconds}",
        "-f", "lavfi", "-i", f"sine=440:d={seconds}",
        "-vf", vf, "-c:v", "libx264", "-preset", "ultrafast", "-pix_fmt", "yuv420p",
        "-c:a", "aac", *out, path,
    )  # fmt: skip
    assert path.is_file(), log
    return path


def frames(path: Path) -> np.ndarray:
    """Each frame's mean colour."""
    raw = subprocess.run(
        [ffmpeg_binary(), "-v", "error", "-i", str(path), "-map", "0:v:0", "-vf",
         "scale=8:8,format=rgb24", "-fps_mode", "passthrough", "-f", "rawvideo", "-"],
        capture_output=True,
    ).stdout  # fmt: skip
    return np.frombuffer(raw, np.uint8).reshape(-1, 8, 8, 3)


@pytest.fixture(autouse=True)
def machine(monkeypatch):
    """A GPU that draws by blending, and nobody watching."""
    monkeypatch.setattr(interpolate, "status", lambda: {"gpu": True})
    monkeypatch.setattr(
        interpolate,
        "interpolate",
        lambda a, b, t: (a * (1.0 - t) + b * t).astype(np.uint8),
    )


def run(file: Path, out: Path, fps=0, height=0, step=lambda done: True, speed=1):
    work = improve.work_for(file, fps, height, speed)
    return work, improve.make(file, out, work, step)


@pytest.mark.slow
def test_a_clip_drawn_up_to_60_has_every_frame_and_its_length(tmp_path):
    src = clip(tmp_path / "a.mp4")
    before = src.read_bytes()
    out = tmp_path / "a (60 fps AI).mp4"
    _work, left_out = run(src, out, fps=60)
    assert left_out == []
    assert abs(len(frames(out)) - 600) <= 1
    tracks = downloaded.tracks_of(out)
    assert (tracks.video_fps, tracks.ai_fps) == (60, 60)
    assert abs(downloaded.duration_of(out) - 10) < 0.05
    assert src.read_bytes() == before
    assert sorted(p.name for p in tmp_path.iterdir()) == [out.name, src.name]


@pytest.mark.slow
def test_only_smaller_keeps_every_frame_and_draws_none(tmp_path, monkeypatch):
    monkeypatch.setattr(interpolate, "status", dict)  # no GPU needed
    monkeypatch.setattr(interpolate, "interpolate", lambda *a: pytest.fail("drew"))
    src = clip(tmp_path / "a.mp4", fps="24000/1001", seconds=20)
    work, _ = run(src, tmp_path / "b.mp4", height=144)
    assert work.suffix == " (144p)"
    tracks = downloaded.tracks_of(tmp_path / "b.mp4")
    assert (tracks.video_width, tracks.video_height, tracks.ai_fps) == (256, 144, 0)
    assert len(frames(tmp_path / "b.mp4")) == len(frames(src))


@pytest.mark.slow
def test_a_variable_rate_clip_keeps_picture_and_sound_together(tmp_path):
    # White from 9 s on, with every third frame of the middle missing.
    src = clip(
        tmp_path / "v.mp4", fps="30",
        vf="drawbox=c=white:t=fill:enable='gte(t,9)',"
        "select='not(between(t,2,7)*not(mod(n,3)))'",
        out=("-fps_mode", "vfr"),
    )  # fmt: skip
    line = improve._video_line(src)
    assert "30 tbr" in line and "30 fps" not in line
    run(src, tmp_path / "o.mp4", fps=60)
    shown = frames(tmp_path / "o.mp4").mean(axis=(1, 2, 3))
    assert abs(int(np.argmax(shown > 250)) / 60 - 9) <= 0.05
    assert abs(downloaded.duration_of(tmp_path / "o.mp4") - 10) < 0.05


@pytest.mark.slow
def test_every_voice_subtitle_and_chapter_is_kept(tmp_path):
    (tmp_path / "s.srt").write_text("1\n00:00:00,500 --> 00:00:01,500\nBonjour\n")
    (tmp_path / "c.txt").write_text(
        ";FFMETADATA1\n[CHAPTER]\nTIMEBASE=1/1\nSTART=0\nEND=1\ntitle=Opening\n"
    )
    base = clip(tmp_path / "base.mp4", seconds=2)
    for name, subs in (("two.mkv", "srt"), ("two.mp4", "mov_text")):
        src = tmp_path / name
        ffmpeg(
            "-i", base, "-i", tmp_path / "s.srt", "-i", tmp_path / "c.txt",
            "-map", "0:v", "-map", "0:a", "-map", "0:a", "-map", "1", "-map", "1",
            "-map_metadata", "2", "-c:v", "copy", "-c:a:0", "aac", "-c:a:1", "ac3",
            "-c:s", subs, "-metadata:s:a:0", "language=fre",
            "-metadata:s:a:1", "language=eng", "-metadata:s:s:0", "language=fre",
            "-metadata:s:s:1", "language=eng", src,
        )  # fmt: skip
        out = tmp_path / f"out-{name}"
        run(src, out, fps=60)
        had, has = downloaded.tracks_of(src), downloaded.tracks_of(out)
        assert [t.lang for t in has.audio] == [t.lang for t in had.audio]
        assert [t.codec for t in has.audio] == ["aac", "ac3"]
        assert [t.lang for t in has.subtitles] == ["fre", "eng"]
        assert has.ai_fps == 60
        assert "Opening" in ffmpeg("-i", out)


@pytest.mark.slow
def test_a_slowed_clip_lasts_longer_with_everything_in_its_place(tmp_path):
    """docs/SPEC-slow-motion.md: frames drawn for the speed, sound and subtitles
    stretched with the picture."""
    (tmp_path / "c.txt").write_text(
        ";FFMETADATA1\n[CHAPTER]\nTIMEBASE=1/1\nSTART=1\nEND=2\ntitle=Middle\n"
    )
    src = tmp_path / "a.mkv"
    base = clip(tmp_path / "base.mp4", seconds=2)
    ffmpeg("-i", base, "-i", tmp_path / "c.txt", "-map", "0", "-map_metadata", "1",
           "-c", "copy", src)  # fmt: skip
    (tmp_path / "a.fr.vtt").write_text("WEBVTT\n\n00:01.000 --> 00:01.500\nBonjour\n")
    half = tmp_path / "half.mkv"
    work, _ = run(src, half, fps=60, speed=0.5)
    assert work.suffix == " (60 fps AI, 0.5x)"
    # In MKV the picture starts just after the sound: its first frame, 5 drawn ones
    # here, is held once more to fill the gap.
    assert abs(len(frames(half)) - 240) <= 5
    tracks = downloaded.tracks_of(half)
    assert (tracks.video_fps, len(tracks.audio)) == (60, 1)
    assert abs(downloaded.duration_of(half) - 4) < 0.15
    assert "Chapter #0:0: start 2.000000, end 4.000000" in ffmpeg("-i", half)
    subs = tmp_path / "out.srt"
    # `-copyts`: read from the AAC sound's lead-in otherwise, 23 ms before zero.
    ffmpeg("-copyts", "-i", half, "-map", "0:s:0", subs)
    assert "00:00:02,000 --> 00:00:03,000" in subs.read_text()

    # Slower than half, sound is only noise: there is none.
    run(src, tmp_path / "tenth.mkv", fps=30, speed=0.1)
    assert downloaded.tracks_of(tmp_path / "tenth.mkv").audio == []
    # The frame held once more lasts 0.42 s here.
    assert abs(downloaded.duration_of(tmp_path / "tenth.mkv") - 20) < 0.6


def test_subtitles_beside_the_file_come_inside(tmp_path):
    src = clip(tmp_path / "a.mp4", seconds=1)
    (tmp_path / "a.fr.vtt").write_text("WEBVTT\n\n00:00.000 --> 00:01.000\nBonjour\n")
    run(src, tmp_path / "b.mp4", fps=60)
    subs = downloaded.tracks_of(tmp_path / "b.mp4").subtitles
    assert [(t.lang, t.text) for t in subs] == [("fra", True)]


def test_sound_an_mp4_cannot_hold_becomes_aac(tmp_path):
    src = clip(tmp_path / "a.mkv", seconds=1, out=("-c:a", "pcm_s16le"))
    run(src, tmp_path / "b.mp4", fps=60)
    run(src, tmp_path / "b.mkv", fps=60)
    assert downloaded.tracks_of(tmp_path / "b.mp4").audio[0].codec == "aac"
    assert downloaded.tracks_of(tmp_path / "b.mkv").audio[0].codec == "pcm_s16le"


def test_nothing_to_do(tmp_path):
    src = clip(tmp_path / "a.mp4", fps="60", seconds=1)
    assert improve.work_for(src, 60, 0).nothing
    assert improve.work_for(src, 30, 180).nothing
    # Frames drawn by AI are not drawn between again; the mark stays with them.
    run(clip(tmp_path / "c.mp4", seconds=1), tmp_path / "d.mp4", fps=60)
    assert improve.work_for(tmp_path / "d.mp4", 120, 0).nothing
    work, _ = run(tmp_path / "d.mp4", tmp_path / "e.mp4", fps=120, height=144)
    assert work.suffix == " (60 fps AI, 144p)"
    assert downloaded.tracks_of(tmp_path / "e.mp4").ai_fps == 60


def test_no_gpu_says_so(tmp_path, monkeypatch):
    monkeypatch.setattr(interpolate, "status", lambda: {"gpu": False})
    with pytest.raises(improve.Failed, match="graphics card"):
        improve.work_for(clip(tmp_path / "a.mp4", seconds=1), 60, 0)


def test_a_clip_stored_on_its_side_comes_out_upright(tmp_path):
    lying = clip(tmp_path / "lying.mp4", seconds=1)
    src = tmp_path / "phone.mp4"
    ffmpeg("-display_rotation", "90", "-i", lying, "-c", "copy", src)
    tracks = downloaded.tracks_of(src)
    assert (tracks.video_width, tracks.video_height) == (180, 320)
    run(src, tmp_path / "o.mp4", fps=60)
    tracks = downloaded.tracks_of(tmp_path / "o.mp4")
    assert (tracks.video_width, tracks.video_height) == (180, 320)
    assert np.abs(frames(src)[0].astype(int) - frames(tmp_path / "o.mp4")[0]).mean() < 4


@pytest.mark.slow
@pytest.mark.parametrize("size", ["1280x720", "321x181"])
def test_colours_and_odd_sizes(tmp_path, size):
    src = tmp_path / "c.mkv"
    ffmpeg(
        "-f", "lavfi", "-i", f"color=0xC04020:s={size}:r=24:d=1", "-vf",
        f"format=gbrp,scale=out_color_matrix={'bt709' if size == '1280x720' else 'smpte170m'}"
        ":out_range=tv,format=yuv444p,setparams=colorspace=unknown",
        "-c:v", "libx264", "-qp", "1", src,
    )  # fmt: skip
    run(src, tmp_path / "o.mp4", fps=60)
    got = frames(tmp_path / "o.mp4")[5].mean(axis=(0, 1))
    assert np.abs(got - [0xC0, 0x40, 0x20]).max() < 6


def test_calling_it_off_leaves_nothing(tmp_path):
    src = clip(tmp_path / "a.mp4", seconds=2)
    _work, result = run(src, tmp_path / "b.mp4", fps=60, step=lambda done: done < 0.5)
    assert result is None
    assert [p.name for p in tmp_path.iterdir()] == ["a.mp4"]


@pytest.mark.slow
def test_pausing_changes_no_frame(tmp_path):
    src = clip(tmp_path / "a.mp4", seconds=2)
    run(src, tmp_path / "b.mp4", fps=60)
    asked = []

    def step(done: float) -> bool:
        asked.append(done)
        if len(asked) in (10, 50, 90):
            threading.Event().wait(0.3)
        return True

    run(src, tmp_path / "c.mp4", fps=60, step=step)
    assert (tmp_path / "b.mp4").read_bytes() == (tmp_path / "c.mp4").read_bytes()
    assert asked == sorted(asked) and asked[0] == 0


@pytest.mark.slow
def test_a_pause_never_times_out_and_a_stall_does(tmp_path, monkeypatch):
    src = clip(tmp_path / "a.mp4", seconds=1)
    monkeypatch.setattr(improve, "STALLED_AFTER", 1.0)
    waits = iter([2.5])
    step = lambda done: threading.Event().wait(next(waits, 0)) or True  # noqa: E731
    assert run(src, tmp_path / "b.mp4", fps=60, step=step)[1] == []

    def stuck(a, b, t):
        threading.Event().wait(3)
        return a

    monkeypatch.setattr(interpolate, "interpolate", stuck)
    with pytest.raises(improve.Failed):
        run(src, tmp_path / "c.mp4", fps=60)
    assert not list(tmp_path.glob("*c.mp4*"))


def test_an_original_cut_short_fails(tmp_path, monkeypatch):
    src = clip(tmp_path / "a.mp4", seconds=2)
    monkeypatch.setattr(downloaded, "duration_of", lambda f: 60.0)
    with pytest.raises(improve.Failed, match="only be read"):
        run(src, tmp_path / "b.mp4", fps=60)


def test_someone_watching_counts_for_a_while(monkeypatch):
    monkeypatch.setattr(interpolate, "_live", {"running": 0, "ended": float("-inf")})
    assert not interpolate.watched()
    with interpolate.live():
        assert interpolate.watched()
    assert interpolate.watched()
    monkeypatch.setattr(interpolate, "_LIVE_GRACE", 0.0)
    assert not interpolate.watched()
