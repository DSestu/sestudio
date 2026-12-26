"""Every source of an episode tried at once (`/api/stream/race`)."""

from __future__ import annotations

import json
import subprocess
import sys
import threading
import time

import httpx
import pytest
import uvicorn
from fastapi.testclient import TestClient

from sestudio import downloaded
from sestudio.models import StreamSource
from sestudio.providers.base import ProviderError
from sestudio.web.app import create_app
from sestudio.web.routes import race


class _Host:
    def __init__(self, url: str = "", after: threading.Event | None = None) -> None:
        self.url, self.after = url, after

    def get_stream_url(self, embed_url: str) -> StreamSource:
        if self.after and not self.after.wait(5):
            raise ProviderError("the others never answered")
        if not self.url:
            raise ProviderError("gone")
        return StreamSource(url=self.url, referer="https://h/", provider="h")


def _seen(width: int, height: int, cast: bool = True) -> downloaded.StreamProbe:
    return downloaded.StreamProbe(
        1440.0, width, height, video=0, audio=0, hdr=False, hls=False, cast=cast
    )


def _race(hosts: dict[str, _Host]) -> list[dict]:
    app = create_app(live_domain="https://fs03.lol")
    app.state.providers = hosts
    app.state.http_port = 1
    entrants = [
        {"id": f"id-{name}", "provider": name, "embed_url": "https://e/x"}
        for name in hosts
    ]
    resp = TestClient(app).post("/api/stream/race", json={"entrants": entrants})
    assert resp.status_code == 200
    return [json.loads(line) for line in resp.text.splitlines()]


def test_the_first_to_load_is_told_before_the_slow_ones(monkeypatch):
    measured = threading.Event()

    def glance(url, **_):
        measured.set()
        return _seen(1920, 800)

    monkeypatch.setattr(race, "_load", lambda url, token, hls: [])
    monkeypatch.setattr(downloaded, "glance_stream", glance)
    # The first listed answers only once the second was measured: tried one after
    # the other, it would fail.
    lines = _race(
        {
            "uqload": _Host("https://cdn/a.mp4", after=measured),
            "vidzy": _Host("https://cdn/b.mp4"),
            "netu": _Host(),
        }
    )
    of = {
        i: [x for x in lines if x["id"] == i]
        for i in ("id-uqload", "id-vidzy", "id-netu")
    }
    assert of["id-netu"] == [{"id": "id-netu", "error": "gone"}]
    assert of["id-uqload"][0]["stream"]["kind"] == "mp4"
    assert lines.index(of["id-vidzy"][0]) < lines.index(of["id-uqload"][0])
    # A wide film's 800 lines are a 1080p picture.
    assert of["id-vidzy"][1] == {
        "id": "id-vidzy", "lines": 1080, "duration": 1440.0, "safe": True,
    }  # fmt: skip


def test_a_master_s_tallest_picture_counts(monkeypatch):
    monkeypatch.setattr(race, "_load", lambda url, token, hls: [(3840, 2160)])
    monkeypatch.setattr(downloaded, "glance_stream", lambda url, **_: _seen(1920, 1080))
    lines = _race({"vidzy": _Host("https://cdn/m.m3u8")})
    assert lines[1]["lines"] == 2160


def test_one_that_loads_and_cannot_be_read_is_still_playable(monkeypatch):
    monkeypatch.setattr(race, "_load", lambda url, token, hls: [])
    monkeypatch.setattr(downloaded, "glance_stream", lambda url, **_: None)
    lines = _race({"vidzy": _Host("https://cdn/a.mp4")})
    assert "stream" in lines[0]
    assert lines[1] == {"id": "id-vidzy", "lines": 0, "duration": 0, "safe": False}


def test_an_empty_race_ends():
    assert _race({}) == []


def test_glancing_at_a_stream_ends_with_the_race(monkeypatch):
    started: list[subprocess.Popen] = []
    popen = subprocess.Popen

    def spawn(*args, **kwargs):
        started.append(popen(*args, **kwargs))
        return started[-1]

    monkeypatch.setattr(
        downloaded,
        "_open_command",
        lambda url, hls: [sys.executable, "-c", "import time; time.sleep(60)"],
    )
    monkeypatch.setattr(subprocess, "Popen", spawn)
    stop = threading.Event()
    threading.Timer(0.3, stop.set).start()
    began = time.monotonic()
    assert downloaded.glance_stream("http://x", hls=False, stop=stop) is None
    assert time.monotonic() - began < 5
    assert started[0].poll() is not None


@pytest.mark.parametrize("hls", [True, False])
def test_glancing_reads_what_ffmpeg_says(monkeypatch, hls):
    report = (
        "  Duration: 00:24:00.00, start: 0.0\n"
        "  Stream #0:0: Video: h264 (High), yuv420p(tv), 1280x720, 25 fps\n"
        "  Stream #0:1: Audio: aac (LC), 44100 Hz, stereo, fltp\n"
    )
    monkeypatch.setattr(
        downloaded,
        "_open_command",
        lambda url, hls: [
            sys.executable, "-c", f"import sys; sys.stderr.write({report!r})",
        ],
    )  # fmt: skip
    seen = downloaded.glance_stream("http://x", hls=hls, stop=threading.Event())
    assert seen is not None
    assert (seen.width, seen.height, seen.duration, seen.cast) == (
        1280,
        720,
        1440,
        True,
    )


def test_closing_the_request_ends_what_is_still_tried(monkeypatch):
    """Through a real server: the test client reads a response whole."""
    ended = threading.Event()

    def glance(url, *, hls, stop):
        if stop.wait(10):
            ended.set()

    monkeypatch.setattr(race, "_load", lambda url, token, hls: [])
    monkeypatch.setattr(downloaded, "glance_stream", glance)
    app = create_app(live_domain="https://fs03.lol")
    app.state.providers = {"uqload": _Host("https://cdn/a.mp4")}
    app.state.http_port = 1
    server = uvicorn.Server(
        uvicorn.Config(app, port=0, log_level="error", lifespan="off", ws="none")
    )
    serving = threading.Thread(target=server.run, daemon=True)
    serving.start()
    while not server.started:
        time.sleep(0.02)
    port = server.servers[0].sockets[0].getsockname()[1]
    entrant = {"id": "a", "provider": "uqload", "embed_url": "https://e/x"}
    url = f"http://127.0.0.1:{port}/api/stream/race"
    try:
        with httpx.stream("POST", url, json={"entrants": [entrant]}) as resp:
            lines = resp.iter_lines()  # kept: dropping it closes the request
            assert "stream" in json.loads(next(lines))
            assert not ended.is_set()
        assert ended.wait(2)
    finally:
        server.should_exit = True
        serving.join(5)
