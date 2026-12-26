"""A live stream re-encoded as it is published (docs/SPEC-stream-fixes.md F2),
from a real playlist that advances, served here."""

from __future__ import annotations

import asyncio
import re
import subprocess
import sys
import threading
import time
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlparse

import numpy as np
import pytest
from fastapi.testclient import TestClient

from sestudio import downloaded, hls_encode, interpolate
from sestudio.config import update_config
from sestudio.media import ffmpeg_binary
from sestudio.voices import engine
from sestudio.voices import sound as voices
from sestudio.voices.sound import Ask
from sestudio.web import hls as hls_builds
from sestudio.web import live_hls, tv
from sestudio.web import voices as playing
from sestudio.web.app import create_app
from sestudio.web.proxy import sign
from sestudio.web.routes import plan, stream
from sestudio.web.routes import voices as told

FPS, COUNT, WINDOW = 30, 20, 8


@pytest.fixture(scope="module")
def clips(tmp_path_factory):
    """Twenty segments of a second: with their sound, and with it apart."""
    folder = tmp_path_factory.mktemp("live")
    source = [
        ffmpeg_binary(), "-v", "error",
        # A white picture and a beep together every two seconds, over a faint
        # noise: a second of silence is too few bytes for ffmpeg to know as TS.
        "-f", "lavfi", "-i",
        f"testsrc2=s=640x360:r={FPS}:d={COUNT},"
        "drawbox=c=white:t=fill:enable='lt(mod(t,2),0.2)'",
        "-f", "lavfi", "-i",
        f"aevalsrc='if(lt(mod(t,2),0.2),0.8*sin(2*PI*1000*t),0.02*random(0))':s=48000:d={COUNT}",
    ]  # fmt: skip
    picture = [
        "-c:v", "libx264", "-preset", "ultrafast", "-bf", "0", "-g", str(FPS),
        "-pix_fmt", "yuv420p",
    ]  # fmt: skip
    sound = ["-c:a", "aac", "-ac", "2"]
    hls = ["-f", "hls", "-hls_time", "1", "-hls_list_size", "0",
           "-hls_segment_options", "mpegts_service_type=1"]  # fmt: skip
    named = ["-metadata", "service_name=\x15x", "-metadata", "service_provider=\x15x"]
    for name, maps in (
        ("av", ["-map", "0:v", "-map", "1:a", *picture, *sound]),
        ("v", ["-map", "0:v", *picture]),
        ("a", ["-map", "1:a", *sound]),
    ):
        subprocess.run(
            [*source, *maps, *named, *hls, "-hls_segment_filename",
             str(folder / f"{name}%d.ts"), str(folder / f"{name}.full")],
            check=True,
        )  # fmt: skip
    return folder


class Source:
    """The live stream: how much of it is published, and how it is told."""

    def __init__(self) -> None:
        self.published, self.apart, self.cut, self.ended = 6, False, None, False
        self.first, self.base = 100, ""
        self.reads = 0

    def playlist(self, name: str) -> str:
        start = max(0, self.published - WINDOW)
        lines = ["#EXTM3U", "#EXT-X-TARGETDURATION:1",
                 f"#EXT-X-MEDIA-SEQUENCE:{self.first + start}"]  # fmt: skip
        for i in range(start, self.published):
            if i == self.cut:
                lines.append("#EXT-X-DISCONTINUITY")
            lines += ["#EXTINF:1.0,", f"{name}{i}.ts"]
        return "\n".join([*lines, *(["#EXT-X-ENDLIST"] if self.ended else [])])

    def master(self) -> str:
        if self.apart:
            return (
                '#EXTM3U\n#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="g",NAME="x",URI="a.m3u8"\n'
                '#EXT-X-STREAM-INF:BANDWIDTH=1,AUDIO="g"\nv.m3u8\n'
            )
        return "#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=1\nav.m3u8\n"


@pytest.fixture()
def source(clips, tmp_path, monkeypatch):
    told = Source()

    class Handler(SimpleHTTPRequestHandler):
        def __init__(self, *args):
            super().__init__(*args, directory=str(clips))

        def do_GET(self):
            if self.path.startswith("/api/stream/live"):  # the app's own route
                query = parse_qs(urlparse(self.path).query)
                live = live_hls.by_id(query["id"][0])
                part = query.get("part", [""])[0]
                return self._send(
                    "\n".join(live.source_playlist(int(query["start"][0]), part))
                )
            name = self.path.split("?")[0].strip("/")
            if not name.endswith(".m3u8"):
                return super().do_GET()
            told.reads += 1
            stem = name.removesuffix(".m3u8")
            self._send(told.master() if stem == "master" else told.playlist(stem))

        def _send(self, body: str) -> None:
            self.send_response(200)
            self.send_header("Content-Type", "application/vnd.apple.mpegurl")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body.encode())

        def log_message(self, *args):
            pass

    server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
    threading.Thread(target=server.serve_forever, args=(0.01,), daemon=True).start()
    told.base = f"http://127.0.0.1:{server.server_port}"
    monkeypatch.setenv("SESTUDIO_CONFIG", str(tmp_path / "config.json"))
    monkeypatch.setattr(hls_encode, "_hls_dir", lambda: tmp_path / "hls")
    monkeypatch.setattr(hls_encode, "h264_encoder", lambda: "libx264")
    monkeypatch.setattr(interpolate, "status", lambda: {"gpu": True})
    monkeypatch.setattr(interpolate, "interpolate", lambda a, b, t: a)
    yield told
    for live in list(live_hls.LIVES.values()):
        live.asked = float("-inf")
        live.close()
    server.shutdown()


def _live(source: Source) -> live_hls.Live:
    url = f"{source.base}/master.m3u8"
    probe = downloaded.StreamProbe(
        duration=0.0, width=640, height=360, video=0, audio=0, hdr=False, hls=True,
        fps=float(FPS), cast=True, plain_sound=True,
    )  # fmt: skip
    return live_hls.follow(url, probe)


def _numbers(lines: list[str]) -> list[int]:
    return [int(x.rsplit("=", 1)[1]) for x in lines if x.startswith("s?")]


def _wait(until, seconds: float = 20) -> None:
    end = time.monotonic() + seconds
    while not until():
        assert time.monotonic() < end, "too long"
        time.sleep(0.05)


def _times(path: Path, stream: str = "0:v:0") -> list[float]:
    return downloaded._packet_times([], str(path), stream)


@pytest.mark.slow
@pytest.mark.parametrize("apart", [False, True])
def test_each_segment_goes_on_from_the_last(source, apart):
    """At half the rate and a lighter size: no frame or sound lost between two,
    all on the source's clock."""
    source.apart = apart
    live = _live(source)
    at = (240, 15)
    lines = live.playlist("me", at, "s?x")
    assert _numbers(lines) == list(range(100, 106))
    assert "#EXT-X-MEDIA-SEQUENCE:100" in lines and "#EXT-X-ENDLIST" not in lines
    paths = [asyncio.run(live.segment("me", at, n)) for n in range(100, 104)]
    pictures = [_times(p) for p in paths]
    assert [len(t) - 1 for t in pictures] == [15] * 4
    for before, after in zip(pictures, pictures[1:], strict=False):
        assert after[0] - before[-2] == pytest.approx(1 / 15, abs=0.002)
    sounds = [_times(p, "0:a:0") for p in paths]
    for before, after in zip(sounds, sounds[1:], strict=False):
        assert after[0] - before[-2] == pytest.approx(1024 / 48000, abs=0.002)
    # Picture and sound on one clock, the source's.
    assert abs(sounds[0][0] - pictures[0][0]) < 0.1
    report = subprocess.run(
        [ffmpeg_binary(), "-i", str(paths[0])], capture_output=True, text=True
    ).stderr
    assert "426x240" in report


@pytest.mark.slow
def test_ai_frames_keep_the_clock_and_leave_time_to_draw(source, monkeypatch):
    # Whatever else this machine is doing.
    monkeypatch.setattr(hls_builds, "draw_speed", lambda media: 9.0)
    live = _live(source)
    at = (0, 60)
    listed = _numbers(live.playlist("me", at, "s?x"))
    assert listed == [100, 101, 102, 103]  # two short of the newest
    key = live._key(at)
    _wait(lambda: hls_builds.DRAWN.ready(key, at, 103))
    path = asyncio.run(live.segment("me", at, 103))
    assert path.name.endswith("-f60-h4.ts")
    assert live_hls.shown(live.url) == (at, True)
    drawn = _times(path)
    raw = _times(asyncio.run(live.segment("other", (0, 0), 103)))
    assert len(drawn) - 1 == 60 and len(raw) - 1 == 30
    assert drawn[0] == pytest.approx(raw[0], abs=0.002)
    assert drawn[-1] == pytest.approx(raw[-1], abs=0.02)
    assert _times(path, "0:a:0")[0] == pytest.approx(
        _times(asyncio.run(live.segment("other", (0, 0), 103)), "0:a:0")[0], abs=0.002
    )


@pytest.mark.slow
def test_the_player_never_waits_for_a_slow_gpu(source, monkeypatch):
    monkeypatch.setattr(
        interpolate, "interpolate", lambda a, b, t: (time.sleep(0.3), a)[1]
    )
    live = _live(source)
    at = (0, 60)
    live.playlist("me", at, "s?x")
    start = time.monotonic()
    for number in range(100, 104):
        path = asyncio.run(live.segment("me", at, number))
        assert path.name.endswith("-f0.ts")
    assert time.monotonic() - start < 8  # each drawn one takes 9 s
    assert live_hls.shown(live.url) == (at, False)


@pytest.mark.slow
def test_an_advert_s_cut_is_passed_on_and_not_drawn_across(source):
    source.cut = 3
    live = _live(source)
    lines = live.playlist("me", (0, 0), "s?x")
    assert lines[lines.index("#EXT-X-DISCONTINUITY") + 2] == "s?x&index=103"
    assert live._after(102) is None and live._after(103) is not None
    # Once it has left the playlist, it is counted.
    source.published = 14
    _wait(lambda: live.oldest == 106)
    lines = live.playlist("me", (0, 0), "s?x")
    assert "#EXT-X-DISCONTINUITY" not in lines
    assert "#EXT-X-DISCONTINUITY-SEQUENCE:1" in lines


@pytest.mark.slow
def test_it_follows_and_lets_go(source, tmp_path, monkeypatch):
    """New segments are made before they are asked for, old ones deleted, and
    nothing is left once nobody watches."""
    monkeypatch.setattr(live_hls, "KEPT_FOR", 3.0)
    monkeypatch.setattr(live_hls, "FOLLOWED_FOR", 2.0)
    live = _live(source)
    live.playlist("me", (0, 15), "s?x")
    asyncio.run(live.segment("me", (0, 15), 105))
    source.published = 9
    made = tmp_path / "hls" / f"live-{live.id}-108-r0-f15.ts"
    _wait(made.is_file)
    source.published = 17
    _wait(
        lambda: not list((tmp_path / "hls").glob("live-*-105-*")) and live.oldest > 105
    )
    _wait(lambda: not live_hls.LIVES)
    _wait(lambda: not list((tmp_path / "hls").glob("*")))
    reads = source.reads
    time.sleep(1.2)
    assert source.reads == reads


@pytest.mark.slow
def test_numbers_never_go_back_when_the_source_starts_again(source):
    """A host that ends its playlist's address gives another, from zero."""
    live = _live(source)
    live.playlist("me", (0, 0), "s?x")
    source.first, source.published = 0, 7
    _wait(lambda: max(live.segments) > 105)
    lines = live.playlist("me", (0, 0), "s?x")
    assert _numbers(lines)[0] >= 105
    assert live._after(105) is None


@pytest.mark.slow
def test_the_routes_serve_a_stream_without_a_length(source, monkeypatch):
    client = TestClient(create_app(live_domain="https://fs03.lol"))
    token = sign(
        client.app.state.proxy_secret, "https://x/m.m3u8", "https://x/", "voe", ttl=60
    )
    monkeypatch.setattr(
        stream, "transcode_source", lambda *_a: (f"{source.base}/master.m3u8", True)
    )
    master = client.get(f"/api/stream/hls?token={token}&fps=60&live=me").text
    assert "RESOLUTION=640x360" in master and "RESOLUTION=426x240" in master
    uri = next(x for x in master.splitlines() if "rung=240" in x)
    answer = client.get(f"/api/stream/{uri}")
    assert answer.headers["cache-control"] == "no-store"
    segment = answer.text.strip().splitlines()[-1]
    assert re.fullmatch(r"segment\?.*&index=103", segment)
    assert len(client.get(f"/api/stream/{segment}").content) > 1000
    assert client.get(f"/api/stream/{segment}00").status_code == 404
    # Changed in place: the playlist's own URLs come out at the new settings.
    client.post("/api/cast/live", json={"id": "me", "quality": 144, "fps": 0})
    client.get(f"/api/stream/{segment}")
    assert live_hls.shown(f"{source.base}/master.m3u8")[0] == (144, 0)


@pytest.fixture
def fake(tmp_path, monkeypatch):
    """AI voices as if installed, the models faked, a live stream held 8 s back."""
    monkeypatch.setattr(engine, "refused", lambda: None)
    monkeypatch.setattr(engine, "installed", lambda: True)
    worker = Path(__file__).parents[1] / "voices_fake.py"
    monkeypatch.setattr(engine, "WORKER", worker)
    monkeypatch.setattr(engine, "_env_python", lambda: Path(sys.executable))
    monkeypatch.setattr(engine, "_llama", lambda: tmp_path / "llama-server")
    monkeypatch.setattr(engine, "ENGINE", engine.Engine())
    monkeypatch.setattr(live_hls, "VOICED_BEHIND", 8.0)
    monkeypatch.setattr(voices, "FIRST_SPAN", 3.0)
    update_config(
        lambda c: [setattr(c, f"ai_{x}", True) for x in ("dubbing", "subtitles")]
    )
    for kept in (voices.TAKES, voices.WANTS, voices.MISSED, voices.SPEED):
        kept.clear()
    yield
    voices.WANTS.clear()
    engine.ENGINE.stop()


def _tone(path: Path) -> float:
    """The loudest pitch of a segment, in Hz."""
    raw = subprocess.run(
        [ffmpeg_binary(), "-v", "error", "-i", str(path), "-map", "0:a", "-ac", "1"]
        + ["-ar", "44100", "-f", "s16le", "-"],
        capture_output=True, check=True,
    ).stdout  # fmt: skip
    y = np.frombuffer(raw, "<i2").astype(float)
    return float(np.argmax(np.abs(np.fft.rfft(y))) * 44100 / len(y))


@pytest.mark.slow
def test_a_live_stream_is_held_back_for_its_dub(source, fake):
    """Played as it comes: each segment dubbed, on the source's own clock."""
    live, ask = _live(source), Ask("fr")
    source.published = 6
    first = _numbers(live.playlist("me", (0, 0), "s?a=1", ask))
    assert first == [100, 101, 102]  # too little behind it yet: how it starts
    listed, sent, dubbed = first, set(), []
    while source.published < COUNT:
        time.sleep(1.5)
        source.published += 1
        _wait(lambda: len(live.segments) and live._length >= source.published - 0.1)
        now = _numbers(live.playlist("me", (0, 0), "s?a=1", ask))
        assert now[0] >= listed[0] and now[-1] >= listed[-1]
        listed = now
        for number in [n for n in listed if n not in sent]:
            sent.add(number)
            plain = asyncio.run(live.segment("me", (0, 0), number))
            made = asyncio.run(playing.live_segment(plain, ask, live, number))
            if made == plain:
                continue
            dubbed.append(number)
            assert _tone(made) == pytest.approx(440, abs=2)
            assert _times(made)[0] == pytest.approx(_times(plain)[0], abs=0.001)
            heard = _times(made, "0:a:0")[0]
            assert heard == pytest.approx(_times(plain)[0], abs=0.05)
    # Never nearer than that to what is live, and dubbed once it runs.
    assert listed[-1] == 100 + COUNT - 8 - 1
    assert dubbed[-1] == listed[-1] and len(dubbed) >= 4


@pytest.mark.slow
def test_a_browser_is_told_how_a_live_dub_goes(source, fake, monkeypatch):
    source.published = 12
    client = TestClient(create_app(live_domain="https://fs03.lol"))
    token = sign(
        client.app.state.proxy_secret, "https://x/m.m3u8", "https://x/", "voe", ttl=60
    )
    for module in (stream, plan, told):
        monkeypatch.setattr(
            module, "transcode_source", lambda *_a: (f"{source.base}/master.m3u8", True)
        )
    url = f"/api/stream/proxy?token={token}"

    def state(at: float) -> dict:
        body = {"url": url, "position": at, "ask": "fr,0,"}
        return client.post("/api/voices/state", json=body).json()

    assert state(0)["live"] and state(0)["until"] is None  # played as it is
    # AI subtitles too need it re-encoded: they come in the picture.
    for ai in ("fr,0,", ",0,fr"):
        body = {"url": url, "screen": "browser", "ai": ai}
        assert client.post("/api/media/plan", json=body).json()["mode"] == "reencoded"
    media = client.get(f"/api/stream/hls?token={token}&rung=0&live=me&ai=fr,0,").text
    segment = media.strip().splitlines()[-1]
    assert segment.endswith("index=106")  # the first three it has
    assert client.get(f"/api/stream/{segment}").status_code == 200
    # On the clock of the player, which starts when it does.
    _wait(lambda: state(50.0)["until"] is not None)
    found = state(50.0)
    assert 50 <= found["until"] <= 58 and not found["swap"] and not found["done"]


@pytest.mark.slow
def test_a_live_stream_s_sound_is_read_from_its_own_segments(source, tmp_path):
    source.cut = 3  # read apart on each side of a cut, and joined
    live = _live(source)
    live.media()
    live.viewers["me"] = ((0, 0), time.monotonic(), None)
    live._sound(1.5, 4.0, tmp_path / "out.wav")
    raw = subprocess.run(
        [ffmpeg_binary(), "-v", "error", "-i", str(tmp_path / "out.wav"), "-ac", "1"]
        + ["-f", "s16le", "-"], capture_output=True, check=True,
    ).stdout  # fmt: skip
    heard = np.abs(np.frombuffer(raw, "<i2").astype(int))
    assert len(heard) == 4 * voices.RATE
    loud = np.flatnonzero(heard > 3000) / voices.RATE
    # Beeps at 2 and 4 s of the stream.
    starts = [loud[0], *loud[1:][np.diff(loud) > 0.5]]
    assert starts == pytest.approx([0.5, 2.5], abs=0.05)


@pytest.mark.slow
def test_what_was_made_of_a_live_stream_goes_with_it(source, fake):
    source.published = 12
    live, ask = _live(source), Ask("fr")
    live.playlist("me", (0, 0), "s?a=1", ask)
    take = voices.take(live.media())
    _wait(lambda: any("fr" in s.said for s in list(take.spans)))
    made = list(take.folder.glob("*-fr.wav"))
    take.let_go(take.spans[-1].b + 1)
    assert made and not any(p.exists() for p in made)
    live.close()
    assert not voices.WANTS and live.media().key not in voices.TAKES


def _marks(path: Path) -> tuple[list[float], list[float]]:
    """When the white pictures and the beeps start, on *path*'s own clock."""

    def decoded(*args: str) -> bytes:
        return subprocess.run(
            [ffmpeg_binary(), "-v", "error", "-i", str(path), *args, "pipe:1"],
            capture_output=True, check=True,
        ).stdout  # fmt: skip

    def starts(times: list[float], on: np.ndarray) -> list[float]:
        return [times[i] for i in range(1, len(on)) if on[i] and not on[i - 1]]

    raw = decoded("-map", "0:v", "-vf", "scale=16:8,format=gray", "-fps_mode",
                  "passthrough", "-f", "rawvideo")  # fmt: skip
    pictures = np.frombuffer(raw, np.uint8).reshape(-1, 128).mean(axis=1) > 230
    # As decoded, one sound frame per packet.
    raw = decoded("-map", "0:a", "-ac", "1", "-f", "s16le")
    heard = np.abs(np.frombuffer(raw, np.int16).astype(int))
    frames = heard[: len(heard) // 1024 * 1024].reshape(-1, 1024).max(axis=1) > 3000
    return (
        starts(_times(path)[:-1], pictures),
        starts(_times(path, "0:a:0")[:-1], frames),
    )


@pytest.mark.slow
@pytest.mark.parametrize("apart", [False, True])
def test_a_tv_s_live_stream_changes_in_place_and_stays_in_step(source, tmp_path, apart):
    """At the source's rate, then with AI frames, then lighter: one stream."""
    source.apart = apart
    live = _live(source)
    settings = [(360, 0, 0, None, "")]
    changes = {5.0: (360, 60, 0, None, ""), 9.0: (240, 60, 0, None, "")}
    run_from = tv.tv_live_from(live, live.probe)

    def publish():
        while source.published < COUNT:
            time.sleep(0.5)  # twice as fast as it plays
            source.published += 1
        source.ended = True

    threading.Thread(target=publish, daemon=True).start()

    async def collect() -> bytes:
        got = b""
        async for chunk in tv._live_piped(0.0, lambda: settings[0], run_from):
            got += chunk
            for at in [a for a in changes if tv.tv_sent[0] > a]:
                settings[0] = changes.pop(at)
        return got

    out = tmp_path / "tv.ts"
    out.write_bytes(asyncio.run(collect()))
    assert not changes and tv.tv_draws[0]
    times = _times(out)
    # From three segments before the newest to the end, no picture missing.
    assert times[-1] - times[0] == pytest.approx(COUNT - 3, abs=0.2)
    assert max(b - a for a, b in zip(times, times[1:], strict=False)) < 0.08
    pictures, beeps = _marks(out)
    assert len(pictures) == len(beeps) >= 7
    for seen, heard in zip(pictures, beeps, strict=True):
        assert abs(seen - heard) < 0.08


@pytest.mark.slow
def test_a_tv_s_live_stream_goes_back_for_its_dub(source, fake, tmp_path, monkeypatch):
    """Asked for as it plays: held back from then on, then dubbed."""
    # Shorter than the stream, longer than what ffmpeg holds.
    monkeypatch.setattr(playing, "_HOLD", 5.0)
    source.published = 10
    live = _live(source)
    settings = [(240, 0, 0, None, "")]
    run_from = tv.tv_live_from(live, live.probe)

    def publish():
        while source.published < COUNT:
            time.sleep(1)
            source.published += 1
        source.ended = True

    threading.Thread(target=publish, daemon=True).start()

    async def collect() -> bytes:
        got = b""
        async for chunk in tv._live_piped(0.0, lambda: settings[0], run_from):
            got += chunk
            if tv.tv_sent[0] > 2:
                settings[0] = (240, 0, 0, None, "fr,0,")
        return got

    out = tmp_path / "tv.ts"
    out.write_bytes(asyncio.run(collect()))
    times = _times(out)
    # Two seconds as it was, then from eight seconds back to the end.
    assert times[-1] - times[0] > COUNT - 8 + 2
    assert max(b - a for a, b in zip(times, times[1:], strict=False)) < 0.08
    heard = _times(out, "0:a:0")
    assert heard[-1] == pytest.approx(times[-1], abs=0.3)
    raw = subprocess.run(
        [ffmpeg_binary(), "-v", "error", "-i", str(out), "-map", "0:a", "-ac", "1"]
        + ["-ar", "8000", "-f", "s16le", "-"], capture_output=True, check=True,
    ).stdout  # fmt: skip
    seconds = np.frombuffer(raw, "<i2")[: len(raw) // 16000 * 8000].reshape(-1, 8000)
    pitches = np.argmax(np.abs(np.fft.rfft(seconds, axis=1)), axis=1)
    assert np.sum(np.abs(pitches - 440) < 3) >= 4


@pytest.mark.slow
def test_a_tv_goes_on_at_the_source_s_rate_when_drawing_is_too_slow(
    source, monkeypatch
):
    monkeypatch.setattr(
        interpolate, "interpolate", lambda a, b, t: (time.sleep(0.15), a)[1]
    )
    live = _live(source)
    source.published, source.ended = COUNT, True
    settings = [(240, 60, 0, None, "")]
    fallen: list[float] = []

    def fall_back():
        fallen.append(tv.tv_sent[0])
        settings[0] = (240, 0, 0, None, "")

    async def collect() -> list[int]:
        run_from = tv.tv_live_from(live, live.probe)
        got = b""
        async for chunk in tv._live_piped(
            0.0, lambda: settings[0], run_from, fall_back
        ):
            got += chunk
        return [pts for _at, pts in tv.frame_starts(got)]

    pts = asyncio.run(collect())
    assert len(fallen) == 1 and not tv.tv_draws[0]
    assert (pts[-1] - pts[0]) / 90_000 == pytest.approx(3, abs=0.2)


def test_waiting_for_a_live_source_is_not_drawing_slowly():
    pace, starved = tv._Pace(), 0.0
    for _ in range(40):  # drawn in a tenth of the time, the rest spent waiting
        starved += 0.9
        assert not pace.slow(made=1.0, worked=1.0, starved=starved)
    pace = tv._Pace()
    assert any(pace.slow(made=0.5, worked=1.0, starved=0.0) for _ in range(6))
    # Slow, but far enough ahead: not yet.
    pace = tv._Pace()
    pace.held = 60.0
    assert not any(pace.slow(made=0.5, worked=1.0, starved=0.0) for _ in range(20))


def test_a_repicked_rate_is_tried_again(monkeypatch):
    app = create_app(live_domain="https://fs03.lol")
    request = type("R", (), {"app": app})()
    app.state.live["dlna"] = {"rung": 720, "fps": 60, "fallen": True}
    now = tv.live_settings(request, "dlna", 0, 0)
    assert now() == (720, 0, 0, None, "")
    app.state.live["dlna"].pop("fallen")
    assert now() == (720, 60, 0, None, "")


def _piece(seq: int, clock: float | None = None) -> live_hls.Piece:
    return live_hls.Piece(seq, 2.0, f"{seq}.ts", (), False, clock)


def test_sound_apart_is_matched_by_number_then_by_time():
    pictures = [_piece(n) for n in (5, 6, 7)]
    match = live_hls.sound_for
    assert match(pictures[1], pictures, [_piece(6), _piece(7)]).seq == 6
    assert match(pictures[2], pictures, [_piece(5), _piece(6)]) is None  # to come
    timed = [_piece(n, 10.0 * n) for n in (5, 6, 7)]
    assert match(timed[1], timed, [_piece(n, 10.0 * n - 30) for n in (8, 9)]).seq == 9
    assert match(pictures[2], pictures, [_piece(91), _piece(92)]).seq == 92


def test_a_segment_is_read_alone_with_its_key_and_header(tmp_path):
    pieces, target, ended = live_hls.parse_media(
        "#EXTM3U\n#EXT-X-TARGETDURATION:4\n#EXT-X-MEDIA-SEQUENCE:9\n"
        '#EXT-X-KEY:METHOD=AES-128,URI="k?t=1"\n#EXT-X-MAP:URI="i.mp4"\n'
        "#EXTINF:4,\n/a.m4s\n#EXTINF:3.5,t\nb.m4s\n",
        "http://h/x/v.m3u8",
    )
    assert (target, ended, [p.seq for p in pieces]) == (4, False, [9, 10])
    text = hls_encode._written([pieces[1]], tmp_path / "v.m3u8").read_text()
    assert 'URI="http://h/x/k?t=1"' in text and 'URI="http://h/x/i.mp4"' in text
    # A key that gives no IV is applied with the segment's number.
    assert "#EXT-X-MEDIA-SEQUENCE:10" in text and "http://h/x/b.m4s" in text
