"""Ten frames of an online video (docs/SPEC-casting.md): a clip whose colour
changes with time, served as MP4 and HLS through the server's own proxy."""

from __future__ import annotations

import subprocess
import threading
import time
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from types import SimpleNamespace

import httpx
import pytest
import uvicorn

from sestudio import hls_encode
from sestudio import private as pstore
from sestudio.media import ffmpeg_binary
from sestudio.web import hls as hls_builds
from sestudio.web import stream_frames, tv
from sestudio.web.app import create_app
from sestudio.web.proxy import best_variant, sign
from sestudio.web.routes.cast import DlnaPlayRequest
from tests.conftest import encode, make_clip

RED, GREEN, BLUE = (1, 0, 0), (0, 1, 0), (0, 0, 1)


@pytest.fixture(scope="module")
def clips(tmp_path_factory):
    folder = tmp_path_factory.mktemp("frames")
    make_clip(folder / "clip.mp4")
    # Noise: a segment under 1 kB is not taken for MPEG-TS.
    clip = ["-i", str(folder / "clip.mp4"), "-vf", "scale=320:180,noise=alls=9",
            "-force_key_frames", "expr:gte(t,n_forced)"]  # fmt: skip
    # Named so the static ffmpeg can read it back (see hls_encode._TS_OUTPUT).
    cut = [*hls_encode._TS_OUTPUT[:4],
           "-f", "hls", "-hls_time", "1", "-hls_list_size", "0"]  # fmt: skip
    encode(folder / "clip.m3u8", *clip, *cut)
    # ffmpeg cannot seek these: read whole, they never answered.
    encode(folder / "fmp4.m3u8", *clip, *cut, "-hls_segment_type", "fmp4")
    ended = (folder / "clip.m3u8").read_text()
    (folder / "live.m3u8").write_text(ended.replace("#EXT-X-ENDLIST", ""))
    return folder


def _serve(server) -> None:
    threading.Thread(target=server.serve_forever, args=(0.01,), daemon=True).start()


@pytest.fixture()
def served(clips, monkeypatch):
    """The source on one port, the app on another, as ffmpeg needs both real."""
    asked: list[str] = []

    class Handler(SimpleHTTPRequestHandler):
        def do_GET(self):
            asked.append(self.path)
            super().do_GET()

        def log_message(self, *args):
            pass

    source = ThreadingHTTPServer(("127.0.0.1", 0), partial(Handler, directory=clips))
    _serve(source)
    app = create_app(live_domain="https://fs03.lol")
    server = uvicorn.Server(
        uvicorn.Config(app, port=0, log_level="error", lifespan="off", ws="none")
    )
    serving = threading.Thread(target=server.run, daemon=True)
    serving.start()
    while not server.started:
        time.sleep(0.01)
    app.state.http_port = server.servers[0].sockets[0].getsockname()[1]
    base = f"http://127.0.0.1:{source.server_port}"

    def url(name: str) -> str:
        token = sign(app.state.proxy_secret, f"{base}/{name}", base, "voe", ttl=60)
        return f"/api/stream/proxy?token={token}"

    with httpx.Client(base_url=f"http://127.0.0.1:{app.state.http_port}") as client:
        yield SimpleNamespace(app=app, client=client, url=url, asked=asked)
    server.should_exit = True
    serving.join(5)
    source.shutdown()
    stream_frames._videos.clear()
    stream_frames._wanted.clear()


@pytest.fixture()
def runs(monkeypatch):
    """Every ffmpeg the frames start."""
    started: list[list[str]] = []
    run = subprocess.run

    def spy(command, **kwargs):
        started.append(command)
        return run(command, **kwargs)

    monkeypatch.setattr(stream_frames, "subprocess", SimpleNamespace(
        run=spy, DEVNULL=subprocess.DEVNULL))  # fmt: skip
    return started


def _ask(served, url: str, n: int = 0, position: float = 0) -> httpx.Response:
    params = {"n": n, "position": position, "url": url}
    answer = served.client.get("/api/media/frame", params=params)
    if answer.status_code < 300:
        assert answer.headers["cache-control"] == "no-store"
    return answer


def _made(served, url: str, n: int = 0) -> httpx.Response:
    end = time.monotonic() + 15
    while (answer := _ask(served, url, n)).status_code == 202:
        assert time.monotonic() < end, "too long"
        time.sleep(0.02)
    return answer


def _colour(jpeg: bytes) -> tuple[int, ...]:
    pixel = subprocess.run(
        [ffmpeg_binary(), "-v", "error", "-i", "pipe:0", "-vf", "scale=1:1",
         "-f", "rawvideo", "-pix_fmt", "rgb24", "-"],
        input=jpeg, capture_output=True, check=True,
    ).stdout  # fmt: skip
    return tuple(round(c / 255) for c in pixel[:3])


@pytest.mark.parametrize("name", ["clip.mp4", "clip.m3u8", "fmp4.m3u8"])
def test_each_frame_is_of_its_moment(served, name):
    url = served.url(name)
    assert _ask(served, url).status_code == 202
    for n, colour in ((0, RED), (4, GREEN), (9, BLUE)):
        answer = _made(served, url, n)
        assert answer.headers["content-type"] == "image/jpeg"
        assert _colour(answer.content) == colour
    assert _ask(served, url).status_code == 200


def test_a_live_stream_has_none(served, runs):
    assert _made(served, served.url("live.m3u8")).status_code == 204
    assert not runs


def test_too_long_a_file_has_none(served, runs, monkeypatch):
    monkeypatch.setattr(stream_frames, "_LONGEST_FILE", 1)
    assert _made(served, served.url("clip.mp4")).status_code == 204
    assert not runs


def test_two_failures_end_it(served, runs, monkeypatch):
    url = served.url("clip.mp4")
    assert _made(served, url).status_code == 200

    def refused(command, **kwargs):
        runs.append(command)
        raise subprocess.TimeoutExpired(command, 10)

    monkeypatch.setattr(stream_frames.subprocess, "run", refused)
    assert [_made(served, url, n).status_code for n in (1, 2, 3)] == [204] * 3
    assert len(runs) == 3  # the good one, then two
    assert _ask(served, url).status_code == 200  # what was made stays


def test_the_film_comes_first(served, runs, monkeypatch):
    url = served.url("clip.mp4")
    media = _media(served, url)
    monkeypatch.setitem(hls_builds.RAW.built, media, ((), {0: Path("x")}, set()))
    assert _ask(served, url).status_code == 202
    monkeypatch.setattr(tv, "tv_sent", [20.0])
    sent = url.replace("/proxy?", "/tv?")
    assert _ask(served, sent, position=11).status_code == 202
    served.app.state.dlna_dmr = object()
    served.app.state.dlna_play = DlnaPlayRequest(
        renderer_udn="tv", proxy_url=url, title="x"
    )
    served.app.state.dlna_live = True
    assert _ask(served, url, position=11).status_code == 202
    assert not stream_frames._wanted and not runs and not served.asked
    assert _made(served, url).status_code == 200


def _media(served, url: str) -> str:
    from sestudio.web.routes.cast import _media_of

    return _media_of(SimpleNamespace(app=served.app), url)


def test_the_tvs_video_and_who_may_see_it(served, monkeypatch):
    url = served.url("clip.mp4")
    served.app.state.dlna_dmr = object()
    served.app.state.dlna_play = DlnaPlayRequest(
        renderer_udn="tv", proxy_url=url, title="x"
    )
    assert _made(served, url).status_code == 200
    served.app.state.dlna_private = True
    assert _ask(served, url).status_code == 204
    monkeypatch.setattr(pstore, "session", lambda request: True)
    assert _ask(served, url).status_code == 200
    stream_frames.forget_tv()
    assert not stream_frames._videos


def test_refused(served, runs):
    assert _ask(served, "/api/stream/proxy?token=nope").status_code == 403
    assert _ask(served, "/api/downloaded/file?path=a.mp4").status_code == 204
    assert _ask(served, served.url("clip.mp4"), n=10).status_code == 422
    assert not runs


def test_nothing_is_written(served, tmp_path, monkeypatch):
    opened: list[str] = []
    real = open

    def watch(file, mode="r", *args, **kwargs):
        if set(mode) & set("wax+"):
            opened.append(str(file))
        return real(file, mode, *args, **kwargs)

    monkeypatch.setattr("builtins.open", watch)
    assert _made(served, served.url("clip.m3u8")).status_code == 200
    assert not opened


def test_the_lightest_picture_is_read():
    master = "#EXTM3U\n" + "".join(
        f"#EXT-X-STREAM-INF:{attrs}\n{name}.m3u8\n"
        for name, attrs in (
            ("sound", "BANDWIDTH=64000"),
            ("big", "BANDWIDTH=5,RESOLUTION=1920x1080"),
            ("small", "BANDWIDTH=2,RESOLUTION=854x480"),
        )
    )
    assert best_variant(master, stream_frames.HEIGHT).split()[-1] == "small.m3u8"
