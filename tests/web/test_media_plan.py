"""The one rule for how a video is played (docs/SPEC-stream-fixes.md F10):
every source family, on every screen, for everything that can be picked."""

from __future__ import annotations

from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from sestudio import downloaded, interpolate, tv_encode
from sestudio.downloaded import MediaTracks, StreamProbe, Track
from sestudio.web.app import create_app
from sestudio.web.proxy import sign
from sestudio.web.routes import plan

HLS, MP4 = "https://cdn.example/m.m3u8", "https://cdn.example/v.mp4"
SCREENS = ("browser", "chromecast", "dlna")


def _master(*heights: int) -> str:
    return "#EXTM3U\n" + "".join(
        f"#EXT-X-STREAM-INF:BANDWIDTH={h}000,RESOLUTION={h * 16 // 9}x{h}\n{h}.m3u8\n"
        for h in heights
    )


@pytest.fixture()
def client(monkeypatch):
    """A server whose GPU draws anything, every video 60 fps and 1080p."""
    monkeypatch.setattr(interpolate, "status", lambda: {"gpu": True})
    monkeypatch.setattr(interpolate, "costs", lambda: (0.0, 1e-6))
    monkeypatch.setattr(plan, "_text_of", lambda url: _master(1080, 720))
    return TestClient(create_app(live_domain="https://fs03.lol"))


def _stream(client, monkeypatch, url=HLS, provider="voe", **probe) -> str:
    found = StreamProbe(
        **{
            "duration": 1320.0, "width": 1920, "height": 1080, "video": 0, "audio": 0,
            "hdr": False, "hls": url == HLS, "fps": 60.0, "cast": True, **probe,
        }
    )  # fmt: skip
    monkeypatch.setattr(downloaded, "probe_stream", lambda url, hls: found)
    secret = client.app.state.proxy_secret
    token = sign(secret, url, "https://ref.example/", provider, ttl=60)
    return f"/api/stream/proxy?token={token}"


def _file(client, monkeypatch, name="x.mp4", video="h264", audio=("aac",)) -> str:
    tracks = MediaTracks(
        audio=[Track(i, c, "", "", i == 0, True) for i, c in enumerate(audio)],
        subtitles=[], video=video, video_width=1920, video_height=1080, video_fps=60.0,
    )  # fmt: skip
    monkeypatch.setattr(plan, "_resolved", lambda p, on, private: Path("/films") / p)
    monkeypatch.setattr(downloaded, "tracks_of", lambda f: tracks)
    monkeypatch.setattr(downloaded, "duration_of", lambda f: 8160.0)
    return f"/api/downloaded/file?path={name}"


FAMILIES = {
    "own": lambda c, m: _stream(c, m, provider="youtube"),
    "host mp4": lambda c, m: _stream(c, m, MP4),
    "host hls": _stream,
    "host hevc": lambda c, m: _stream(c, m, cast=False),
    "file": _file,
    "mkv": lambda c, m: _file(c, m, "x.mkv"),
    "hevc file": lambda c, m: _file(c, m, "x.mkv", "hevc"),
}
U, R, AI = "untouched", "reencoded", "ai"
PICKS = {
    "nothing": {},
    "above it": {"quality": 2160},
    "its own rate": {"fps": 60},
    "own height": {"quality": 720},
    "lighter height": {"quality": 480},
    "lower rate": {"fps": 30},
    "ai": {"fps": 120},
    "ai, lighter": {"fps": 120, "quality": 480},
}
#: What each family gets when nothing it lacks is asked, per screen.
PLAIN = {
    "own": (U, U, R),
    "host mp4": (U, U, U),
    "host hls": (U, U, R),
    "host hevc": (U, R, R),
    "file": (U, U, U),
    "mkv": (U, R, U),
    "hevc file": (R, R, R),
}


@pytest.mark.parametrize("family", FAMILIES)
@pytest.mark.parametrize("pick", PICKS)
def test_every_source_on_every_screen(client, monkeypatch, family, pick):
    url = FAMILIES[family](client, monkeypatch)
    for screen, plain in zip(SCREENS, PLAIN[family], strict=True):
        found = client.post(
            "/api/media/plan", json={"url": url, "screen": screen, **PICKS[pick]}
        ).json()
        want = plain
        if pick in ("lower rate", "lighter height") or (
            pick == "own height" and family != "own"
        ):
            want = R
        elif pick.startswith("ai"):
            want = AI
        assert found["mode"] == want, screen
        path = found["url"].split("?")[0].rsplit("/", 1)[1]
        kinds = (
            ("proxy", "file") if want == U else ("tv" if screen == "dlna" else "hls",)
        )
        assert path in kinds
        if screen != "dlna" and want != U:
            # Quality and rate go to /cast/live, so they can change in place.
            assert "rung=" not in found["url"] and "fps=" not in found["url"]
            # And what to fall back on, when the screen can play it.
            assert (found["untouched"] is not None) == (plain == U)


def test_any_form_of_a_url_gives_the_same_plan(client, monkeypatch):
    for url, forms in (
        (_stream(client, monkeypatch), ("stream/hls?", "stream/tv?live=dlna&height=720&")),
        (_file(client, monkeypatch), ("downloaded/hls?live=x&", "downloaded/tv?rung=480&")),
    ):  # fmt: skip
        query = url.split("?", 1)[1]
        ask = {"screen": "chromecast", "quality": 480}
        want = client.post("/api/media/plan", json={"url": url, **ask}).json()
        for form in forms:
            other = f"http://192.168.1.2:8080/api/{form}{query}"
            got = client.post("/api/media/plan", json={"url": other, **ask}).json()
            assert got == want


def test_a_rate_not_offered_counts_as_the_source_s_own(client, monkeypatch):
    """A rate saved for another video neither re-encodes nor stalls this one."""
    url = _stream(client, monkeypatch, provider="youtube", fps=24.0)
    monkeypatch.setattr(interpolate, "status", lambda: {"gpu": False})
    ask = {"url": url, "screen": "chromecast", "fps": 60}
    assert client.post("/api/media/plan", json=ask).json()["mode"] == U
    monkeypatch.setattr(interpolate, "status", lambda: {"gpu": True})
    found = client.post("/api/media/plan", json=ask).json()
    assert (found["mode"], found["fps"]) == (AI, 60)


def test_slowed_down_the_frames_are_drawn_for_the_speed_it_plays_at(
    client, monkeypatch
):
    """docs/SPEC-slow-motion.md: 60 on screen at a quarter is 240 of film."""
    url = _stream(client, monkeypatch, fps=24.0)

    def planned(speed: float, fps: int = 60, screen: str = "browser") -> tuple:
        ask = {"url": url, "screen": screen, "fps": fps, "speed": speed}
        found = client.post("/api/media/plan", json=ask).json()
        return found["mode"], found["fps"]

    assert planned(0.25) == (AI, 240)
    assert planned(0.1, 144) == (AI, 1440)
    # Its own frames alone: nothing for the server to do.
    assert planned(0.25, 0)[0] == U
    # A screen the browser is not plays at its own speed.
    assert planned(0.25, screen="chromecast") == (AI, 60)
    bad = {"url": url, "screen": "browser", "speed": 0.3}
    assert client.post("/api/media/plan", json=bad).status_code == 422


def test_slowed_down_options_are_what_is_seen_on_screen(client, monkeypatch):
    url = _file(client, monkeypatch)  # 60 fps
    asked = {"url": url}
    whole = client.get("/api/media/options", params=asked).json()
    slow = client.get("/api/media/options", params={**asked, "speed": 0.5}).json()
    assert (whole["fps"], slow["fps"]) == (60, 30)
    assert 60 not in whole["drawable_rates"] and 60 in slow["drawable_rates"]
    assert slow["bandwidths"][0] == pytest.approx(whole["bandwidths"][0] / 2, rel=0.01)


def test_a_chromecast_is_never_sent_a_whole_master(client, monkeypatch):
    """Left to pick from it, it starts and stays at a low bitrate."""
    url = _stream(client, monkeypatch, provider="youtube")
    ask = {"url": url, "screen": "chromecast"}
    assert client.post("/api/media/plan", json=ask).json()["url"].endswith("&best=1")
    found = client.post("/api/media/plan", json={**ask, "quality": 720}).json()
    assert found["url"].endswith("&height=720")
    browser = client.post("/api/media/plan", json={"url": url, "screen": "browser"})
    assert browser.json()["url"] == url


def test_auto_re_encodes_only_what_has_no_qualities_of_its_own(client, monkeypatch):
    for family, want in (("own", U), ("host mp4", R), ("file", R)):
        url = FAMILIES[family](client, monkeypatch)
        ask = {"url": url, "screen": "browser", "auto": True}
        assert client.post("/api/media/plan", json=ask).json()["mode"] == want


def test_nothing_asked_waits_for_no_probe(client, monkeypatch):
    url = _stream(client, monkeypatch)
    monkeypatch.setattr(downloaded, "probe_stream", None)  # calling it would fail
    ask = {"url": url, "screen": "browser"}
    assert client.post("/api/media/plan", json=ask).json()["mode"] == U


def test_a_stream_of_unknown_length_plays_as_it_is(client, monkeypatch):
    """There is no playlist of segments to make of it; a TV's stream needs none."""
    url = _stream(client, monkeypatch, MP4, duration=0.0)
    for screen, want in (("browser", U), ("chromecast", U), ("dlna", AI)):
        ask = {"url": url, "screen": screen, "fps": 120}
        assert client.post("/api/media/plan", json=ask).json()["mode"] == want
    options = client.get("/api/media/options", params={"url": url}).json()
    assert options["frame_rates"] == [] and options["drawable_rates"] == []
    assert options["heights"] == []


def test_a_live_stream_gets_every_choice(client, monkeypatch):
    url = _stream(client, monkeypatch, provider="twitch", duration=0.0)
    for screen in SCREENS:
        ask = {"url": url, "screen": screen}
        plain = client.post("/api/media/plan", json=ask).json()
        assert plain["mode"] == (R if screen == "dlna" else U)
        assert (
            client.post("/api/media/plan", json={**ask, "fps": 120}).json()["mode"]
            == AI
        )
        found = client.post("/api/media/plan", json={**ask, "quality": 480}).json()
        assert found["mode"] == R and found["duration"] is None
    options = client.get("/api/media/options", params={"url": url}).json()
    assert options["own_heights"] == [1080, 720] and 480 in options["heights"]
    assert 120 in options["frame_rates"]


def test_another_voice_or_captions_are_an_encode(client, monkeypatch):
    url = _file(client, monkeypatch, audio=("aac", "aac"))
    for screen in SCREENS:
        ask = {"url": url, "screen": screen, "audio": 1}
        found = client.post("/api/media/plan", json=ask).json()
        assert found["mode"] == R and "&audio=1" in found["url"]
        assert found["untouched"] is None  # it would speak the other language
    monkeypatch.setattr(tv_encode, "tv_subtitle", lambda f, lang: Path("x.fr.vtt"))
    ask = {"url": url, "screen": "dlna", "lang": "fr"}
    assert "&lang=fr" in client.post("/api/media/plan", json=ask).json()["url"]


def test_a_tv_is_judged_at_the_frame_it_is_sent(client, monkeypatch):
    """A 720p video is drawn at 1080p for a TV: 2.25 times what its own size
    costs. A GPU that draws 60 at one and not at the other must not be asked."""
    tracks = MediaTracks(
        audio=[], subtitles=[], video="h264",
        video_width=1280, video_height=720, video_fps=24.0,
    )  # fmt: skip
    url = _file(client, monkeypatch)
    monkeypatch.setattr(downloaded, "tracks_of", lambda f: tracks)
    # 60 in-betweens a second at 1080p, 135 at 720p; 36 are needed, with room.
    monkeypatch.setattr(interpolate, "costs", lambda: (0.0, 1 / 40))
    here = client.get("/api/media/options", params={"url": url}).json()
    assert 60 in here["frame_rates"]
    client.app.state.dlna_play = plan_body = _tv_body(url)
    there = client.get("/api/media/options").json()
    assert 60 not in there["frame_rates"]
    ask = {"url": url, "screen": "dlna", "fps": 60}
    assert client.post("/api/media/plan", json=ask).json()["mode"] == U
    # At a lighter frame it holds; a heavier one picked meanwhile drops it.
    client.app.state.dlna_play = plan_body.model_copy(update={"quality": 480})
    assert 60 in client.get("/api/media/options").json()["frame_rates"]
    assert tv_encode.tv_fps(60, 24.0, 480) == (60, True)
    assert tv_encode.tv_fps(60, 24.0) == (0, False)
    # Dropping frames needs no GPU.
    monkeypatch.setattr(interpolate, "status", lambda: {"gpu": False})
    assert tv_encode.tv_fps(30, 60.0) == (30, False)


def _tv_body(url: str):
    from sestudio.web.routes.cast import DlnaPlayRequest

    return DlnaPlayRequest(renderer_udn="u", proxy_url=url)


def test_a_master_offers_the_steps_it_lacks(client, monkeypatch):
    url = _stream(client, monkeypatch, provider="youtube")

    def options(**ask):
        return client.get("/api/media/options", params={"url": url, **ask}).json()

    assert options()["heights"] == [1080, 720, 480, 360, 240, 144]
    assert options()["own_heights"] == [1080, 720]
    monkeypatch.setattr(plan, "_text_of", lambda url: _master(1080))
    assert options()["heights"] == [1080, 720, 480, 360, 240, 144]
    assert len(options()["bandwidths"]) == 6
    # A wide film's own 804, 536 and 358 lines: 358 is its 360p.
    monkeypatch.setattr(plan, "_text_of", lambda url: _master(804, 536, 358))
    assert options()["heights"] == [804, 720, 536, 480, 358, 240, 144]
    for quality, want in ((536, U), (480, R), (360, U), (2160, U)):
        for screen in ("browser", "chromecast"):
            ask = {"url": url, "screen": screen, "quality": quality}
            assert client.post("/api/media/plan", json=ask).json()["mode"] == want
    # A TV reads the one held alone, and the rest encoded down from the best.
    ask = {"url": url, "screen": "dlna"}
    held = client.post("/api/media/plan", json={**ask, "quality": 536}).json()["url"]
    assert "&height=536" in held and "rung=" not in held
    lacked = client.post("/api/media/plan", json={**ask, "quality": 480}).json()["url"]
    assert "&rung=480" in lacked and "height=" not in lacked


def test_rates_are_judged_at_the_quality_picked(client, monkeypatch):
    """A GPU that draws 60 at 1080p and not at 4K offers it at 1080p."""
    url = _file(client, monkeypatch)
    tracks = MediaTracks(
        audio=[], subtitles=[], video="h264",
        video_width=3840, video_height=2160, video_fps=24.0,
    )  # fmt: skip
    monkeypatch.setattr(downloaded, "tracks_of", lambda f: tracks)
    monkeypatch.setattr(interpolate, "costs", lambda: (0.0, 1 / 60))
    for quality, offered in ((0, False), (1080, True), (720, True)):
        ask = {"url": url, "quality": quality}
        options = client.get("/api/media/options", params=ask).json()
        assert (60 in options["frame_rates"]) is offered
        for screen in ("browser", "chromecast"):
            body = {**ask, "screen": screen, "fps": 60}
            found = client.post("/api/media/plan", json=body).json()
            assert (found["mode"] == AI) is offered


def test_a_forged_token_is_refused(client):
    ask = {"url": "/api/stream/proxy?token=abc", "screen": "browser"}
    assert client.post("/api/media/plan", json=ask).status_code == 403
