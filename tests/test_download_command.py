"""The yt-dlp command line itself.

Worth asserting because a wrong flag here is invisible: yt-dlp exits 0, the file
lands at the name it was asked for, and nothing goes wrong until a player tries
to decode it.
"""

from __future__ import annotations

import io
from pathlib import Path

from sestudio import downloader
from sestudio.models import StreamSource


class _FakeProc:
    """Enough of Popen for `download` to run: no output, exits non-zero."""

    def __init__(self) -> None:
        self.stdout = io.StringIO()
        self.stderr = io.StringIO()
        self.returncode = 1

    def wait(self) -> int:
        return self.returncode


def _argv_for(url: str, tmp_path: Path, monkeypatch) -> list[str]:
    captured: list[list[str]] = []

    def fake_popen(cmd, **_kwargs):
        captured.append(list(cmd))
        return _FakeProc()

    monkeypatch.setattr(downloader, "check_yt_dlp", lambda: "yt-dlp")
    # Keeps the fake Popen to the one call under test: resolving ffmpeg shells
    # out too, and would otherwise be answered by it.
    monkeypatch.setattr(downloader, "ffmpeg_location", lambda: None)
    monkeypatch.setattr(downloader.subprocess, "Popen", fake_popen)
    # No sleeping between the retries this failure provokes.
    monkeypatch.setattr(downloader.time, "sleep", lambda _s: None)

    source = StreamSource(url=url, referer="https://example.test/", provider="vidzy")
    assert downloader.download(source, tmp_path / "S01E01 - Pilot.mp4") is False
    assert captured
    return captured[0]


def test_hls_download_is_remuxed_into_the_container_its_name_claims(
    tmp_path, monkeypatch
):
    """An HLS manifest yields MPEG-TS unless yt-dlp is told to remux.

    `--merge-output-format` does not cover this: it governs *merging* separate
    audio and video streams, so a single stream was written in its native
    container under an `.mp4` name. Browsers refused it outright
    (MEDIA_ERR_SRC_NOT_SUPPORTED) while the player sat on a spinner, and the
    extension misled every client that types media by it.
    """
    argv = _argv_for("https://cdn.example.test/hls/master.m3u8", tmp_path, monkeypatch)

    assert "--remux-video" in argv
    assert argv[argv.index("--remux-video") + 1] == "mp4"


def test_output_path_is_passed_through_unchanged(tmp_path, monkeypatch):
    """Remuxing must not cost the caller control of where the file lands."""
    argv = _argv_for("https://cdn.example.test/hls/master.m3u8", tmp_path, monkeypatch)

    assert argv[argv.index("-o") + 1] == str(tmp_path / "S01E01 - Pilot.mp4")


def test_accept_language_is_dropped(tmp_path, monkeypatch):
    """Luluvid's CDN 403s any Accept-Language; yt-dlp sends one unless emptied."""
    argv = _argv_for("https://cdn.example.test/hls/master.m3u8", tmp_path, monkeypatch)

    assert "Accept-Language:" in argv


def test_vidzy_download_impersonates_chrome(tmp_path, monkeypatch):
    """vidzy's CDN 403s yt-dlp's own TLS fingerprint."""
    argv = _argv_for("https://cdn.example.test/hls/master.m3u8", tmp_path, monkeypatch)

    assert argv[argv.index("--impersonate") + 1] == "chrome"


def test_node_is_named_when_deno_is_missing(tmp_path, monkeypatch):
    """YouTube needs a JS runtime, and yt-dlp only enables deno by itself."""
    monkeypatch.setattr(
        downloader.shutil, "which", lambda name: "/bin/node" if name == "node" else None
    )
    argv = _argv_for("https://www.youtube.com/watch?v=x", tmp_path, monkeypatch)

    assert argv[argv.index("--js-runtimes") + 1] == "node"


def test_no_runtime_flag_when_deno_is_there_or_nothing_is(monkeypatch):
    monkeypatch.setattr(downloader.shutil, "which", lambda name: "/bin/deno")
    assert downloader.js_runtime_args() == []
    monkeypatch.setattr(downloader.shutil, "which", lambda name: None)
    assert downloader.js_runtime_args() == []
    assert downloader.js_runtime() == ""


def test_a_page_is_downloaded_by_yt_dlp_itself_at_its_best(tmp_path, monkeypatch):
    """YouTube's 1080p is split into video and audio: yt-dlp must pick and merge."""
    captured: list[list[str]] = []
    monkeypatch.setattr(downloader, "check_yt_dlp", lambda: "yt-dlp")
    monkeypatch.setattr(downloader, "ffmpeg_location", lambda: None)
    monkeypatch.setattr(
        downloader.subprocess,
        "Popen",
        lambda cmd, **_k: captured.append(list(cmd)) or _FakeProc(),
    )
    monkeypatch.setattr(downloader.time, "sleep", lambda _s: None)
    source = StreamSource(
        url="https://gv/18",
        referer="https://www.youtube.com/watch?v=x",
        provider="youtube",
        extract_url="https://www.youtube.com/watch?v=x",
    )
    downloader.download(source, tmp_path / "v.mp4")

    argv = captured[0]
    assert argv[-1] == "https://www.youtube.com/watch?v=x"
    assert argv[argv.index("-f") + 1].startswith("bv*[vcodec^=avc1]")


def test_the_url_follows_a_double_dash_so_it_cannot_be_read_as_an_option(
    tmp_path, monkeypatch
):
    argv = _argv_for("https://cdn.example.test/a.m3u8", tmp_path, monkeypatch)
    assert argv[-2:] == ["--", "https://cdn.example.test/a.m3u8"]


def test_a_url_that_is_not_http_is_refused_without_running_anything(
    tmp_path, monkeypatch
):
    ran: list[object] = []
    monkeypatch.setattr(downloader, "check_yt_dlp", lambda: "yt-dlp")
    monkeypatch.setattr(downloader, "ffmpeg_location", lambda: None)
    monkeypatch.setattr(
        downloader.subprocess, "Popen", lambda *a, **k: ran.append(a) or _FakeProc()
    )
    for bad in ("--exec=calc", "file:///etc/passwd", "ftp://x/y"):
        source = StreamSource(url=bad, referer="https://e.test/", provider="vidzy")
        assert downloader.download(source, tmp_path / "v.mp4") is False
    assert ran == []


def test_a_short_clip_is_kept_and_its_subtitles_lose_their_shapes(
    tmp_path, monkeypatch
):
    out, titles = tmp_path / "v.mp4", tmp_path / "v.fr.vtt"

    def fake_popen(cmd, **_k):
        out.write_bytes(b"x" * 200_000)  # a 200 KB clip, well under the old 5 MB floor
        titles.write_text("WEBVTT\n\n00:01.000 --> 00:02.000\nm 0 0 l 9 0 9 5\n")
        proc = _FakeProc()
        proc.returncode = 0
        return proc

    monkeypatch.setattr(downloader, "check_yt_dlp", lambda: "yt-dlp")
    monkeypatch.setattr(downloader, "ffmpeg_location", lambda: None)
    monkeypatch.setattr(downloader.subprocess, "Popen", fake_popen)
    monkeypatch.setattr(downloader, "download_subtitles", lambda *a, **k: None)
    source = StreamSource(
        url="https://c.test/a.m3u8", referer="https://e.test/", provider="vidzy"
    )
    assert downloader.download(source, out) is True
    assert titles.read_text() == "WEBVTT"


def test_a_gif_of_a_few_kilobytes_is_kept(tmp_path, monkeypatch):
    out = tmp_path / "v.mp4"

    def fake_popen(cmd, **_k):
        out.write_bytes(b"x" * 40_000)
        proc = _FakeProc()
        proc.returncode = 0
        return proc

    monkeypatch.setattr(downloader, "check_yt_dlp", lambda: "yt-dlp")
    monkeypatch.setattr(downloader, "ffmpeg_location", lambda: None)
    monkeypatch.setattr(downloader.subprocess, "Popen", fake_popen)
    monkeypatch.setattr(downloader.time, "sleep", lambda _s: None)
    source = StreamSource(
        url="https://c.test/a.mp4", referer="https://e.test/", provider="web", loop=True
    )
    assert downloader.download(source, out) is True
    source.loop = False
    assert downloader.download(source, out) is False


import sys  # noqa: E402

import pytest  # noqa: E402


def _silent_yt_dlp(tmp_path: Path, monkeypatch) -> Path:
    """A fake yt-dlp that prints nothing and sleeps in a child process."""
    script = tmp_path / "yt-dlp"
    pidfile = tmp_path / "child.pid"
    script.write_text(f"#!/bin/sh\nsleep 60 &\necho $! > {pidfile}\nwait\n")
    script.chmod(0o755)
    monkeypatch.setattr(downloader, "check_yt_dlp", lambda: str(script))
    monkeypatch.setattr(downloader, "ffmpeg_location", lambda: None)
    return pidfile


def _source() -> StreamSource:
    return StreamSource(
        url="https://cdn.example.test/a.mp4",
        referer="https://example.test/",
        provider="vidzy",
    )


@pytest.mark.skipif(sys.platform == "win32", reason="POSIX process groups")
def test_cancel_kills_a_silent_process_and_its_children(tmp_path, monkeypatch):
    import os
    import threading
    import time

    pidfile = _silent_yt_dlp(tmp_path, monkeypatch)
    monkeypatch.setattr(downloader, "_WATCH_POLL", 0.05)
    cancel = threading.Event()
    threading.Timer(0.5, cancel.set).start()
    start = time.time()
    ok = downloader.download(_source(), tmp_path / "a.mp4", cancel_event=cancel)
    assert ok is False and time.time() - start < 8
    child = int(pidfile.read_text())
    time.sleep(0.2)
    with pytest.raises(ProcessLookupError):
        os.kill(child, 0)


@pytest.mark.skipif(sys.platform == "win32", reason="POSIX process groups")
def test_a_process_silent_past_the_deadline_is_killed_and_fails(tmp_path, monkeypatch):
    _silent_yt_dlp(tmp_path, monkeypatch)
    monkeypatch.setattr(downloader, "_WATCH_POLL", 0.05)
    monkeypatch.setattr(downloader, "_INACTIVITY_SECONDS", 0.3)
    seen: list[tuple[str, str]] = []
    ok = downloader.download(
        _source(), tmp_path / "a.mp4", on_status=lambda p, d: seen.append((p, d))
    )
    assert ok is False and seen[-1][0] == "failed"
