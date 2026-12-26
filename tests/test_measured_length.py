"""Videos whose header gives no length or frame rate (docs/SPEC-stream-fixes.md
F13): both are measured, on real clips."""

from __future__ import annotations

import subprocess
import threading
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer

import pytest

from sestudio import downloaded, hls_encode
from sestudio.media import ffmpeg_binary


def _piped(path, *args: str) -> None:
    """A 25 fps clip written to a pipe, so its header is never finished."""
    run = subprocess.run(
        [ffmpeg_binary(), "-v", "error", "-f", "lavfi", "-i",
         "testsrc=s=320x180:r=25:d=12", "-c:v", "libx264", "-preset", "ultrafast",
         "-g", "50", *args, "-f", "matroska", "pipe:1"],
        capture_output=True, check=True,
    )  # fmt: skip
    path.write_bytes(run.stdout)


@pytest.fixture()
def served(tmp_path):
    class Quiet(SimpleHTTPRequestHandler):
        def __init__(self, *args):
            super().__init__(*args, directory=str(tmp_path))

        def log_message(self, *args):
            pass

    server = ThreadingHTTPServer(("127.0.0.1", 0), Quiet)
    threading.Thread(target=server.serve_forever, args=(0.01,), daemon=True).start()
    yield f"http://127.0.0.1:{server.server_port}"
    server.shutdown()


def test_a_file_without_a_length_is_measured_from_its_end(tmp_path):
    film = tmp_path / "film.mkv"
    _piped(film)
    assert "Duration: N/A" in downloaded._ffmpeg_report(film)
    assert downloaded.duration_of(film) == pytest.approx(12, abs=0.1)
    assert not downloaded.measuring(film)
    assert sum(hls_encode.hls_segment_durations(film)) == pytest.approx(12, abs=0.1)


def test_a_recording_that_starts_late_counts_from_its_start(tmp_path):
    film = tmp_path / "late.mkv"
    _piped(film, "-output_ts_offset", "100")
    assert downloaded.duration_of(film) == pytest.approx(12, abs=0.1)


def test_a_file_read_through_plays_as_it_is_meanwhile(tmp_path, monkeypatch):
    """Its end gives nothing: all of it is read, and nobody waits for that."""
    film = tmp_path / "long.mkv"
    _piped(film)
    reads, go = [], threading.Event()

    def slow(before, source, stream):
        reads.append(before)
        if "360000" in before:
            return []
        go.wait(30)
        return [0.0, 7200.0]

    monkeypatch.setattr(downloaded, "_packet_times", slow)
    monkeypatch.setattr(threading.Thread, "join", lambda self, timeout=None: None)
    assert downloaded.duration_of(film) is None
    assert downloaded.measuring(film)
    assert downloaded.duration_of(film) is None
    go.set()
    for _ in range(100):
        if not downloaded.measuring(film):
            break
        threading.Event().wait(0.05)
    assert downloaded.duration_of(film) == 7200.0
    assert len(reads) == 3  # its end, all of it, its start; not once per ask


def test_a_missing_rate_is_measured(tmp_path, monkeypatch):
    film = tmp_path / "film.mkv"
    _piped(film)
    report = downloaded._ffmpeg_report(film)
    assert " 25 fps" in report
    monkeypatch.setattr(
        downloaded, "_ffmpeg_report", lambda f: report.replace("25 fps, ", "")
    )
    assert downloaded.tracks_of(film).video_fps == 25


def test_cover_art_is_no_video_to_measure(tmp_path, monkeypatch):
    song = tmp_path / "song.mp3"
    song.touch()
    line = "  Stream #0:1: Video: mjpeg, yuvj420p, 600x600 (attached pic)\n"
    monkeypatch.setattr(downloaded, "_ffmpeg_report", lambda f: line)
    assert downloaded.tracks_of(song).video_fps == 0


def test_a_stream_without_a_length_is_measured(tmp_path, served):
    _piped(tmp_path / "v.mkv")
    probe = downloaded.probe_stream(f"{served}/v.mkv", hls=False)
    assert probe.duration == pytest.approx(12, abs=0.1)


def test_a_recorded_playlist_s_segments_are_added_up(tmp_path, served):
    (tmp_path / "m.m3u8").write_text(
        "#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=1,RESOLUTION=1920x1080,FRAME-RATE=60.000\nsub/v.m3u8\n"
    )
    (tmp_path / "sub").mkdir()
    media = "#EXTM3U\n#EXTINF:6.0,\na.ts\n#EXTINF:4.5,x\nb.ts\n"
    (tmp_path / "sub/v.m3u8").write_text(media + "#EXT-X-ENDLIST\n")
    assert downloaded._playlist_facts(f"{served}/m.m3u8")[0] == 10.5
    (tmp_path / "sub/v.m3u8").write_text(media)  # live: it has no end
    assert downloaded._playlist_facts(f"{served}/m.m3u8") == (0, (1920, 1080, 60))


def test_a_live_stream_is_what_its_master_says_not_its_opening_advert(
    monkeypatch,
):
    """Twitch opens on an advert at 30 fps, of a stream at 60."""
    report = (
        "  Duration: N/A, start: 60.0\n"
        "  Stream #0:0: Video: h264 (High), yuv420p(tv), 1280x720, 30 fps, 30 tbr\n"
    )
    monkeypatch.setattr(
        subprocess, "run",
        lambda *a, **k: subprocess.CompletedProcess(a, 1, b"", report.encode()),
    )  # fmt: skip
    monkeypatch.setattr(
        downloaded, "_playlist_facts", lambda url: (0.0, (1920, 1080, 60.0))
    )
    probe = downloaded.probe_stream("http://live/master.m3u8", hls=True)
    assert (probe.width, probe.height, probe.fps) == (1920, 1080, 60)
