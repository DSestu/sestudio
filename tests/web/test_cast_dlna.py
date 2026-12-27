from __future__ import annotations

import asyncio
import time
from pathlib import Path

import pytest
from async_upnp_client.exceptions import UpnpActionError
from fastapi.testclient import TestClient

from sestudio import downloaded
from sestudio.web import tv
from sestudio.web.app import create_app
from sestudio.web.proxy import sign
from sestudio.web.routes import cast, plan
from sestudio.web.routes.stream import short_token
from tests.fake_dlna_tv import FakeTv


@pytest.fixture()
def client():
    return TestClient(create_app(live_domain="https://fs03.lol"))


def test_list_renderers_caches_locations(client, monkeypatch):
    async def fake_discover(timeout: int = 4):
        return [
            {
                "name": "Living Room TV",
                "udn": "uuid:tv-1",
                "location": "http://192.168.1.5:8200/desc.xml",
            },
            {
                "name": "Bedroom",
                "udn": "uuid:tv-2",
                "location": "http://192.168.1.9:8200/desc.xml",
            },
        ]

    monkeypatch.setattr(cast.dlna, "discover_renderers", fake_discover)
    resp = client.get("/api/cast/dlna/renderers")
    assert resp.status_code == 200
    assert resp.json() == [
        {"name": "Living Room TV", "udn": "uuid:tv-1"},
        {"name": "Bedroom", "udn": "uuid:tv-2"},
    ]
    # Control locations are cached (not exposed to the client) for the play call.
    assert (
        client.app.state.dlna_renderers["uuid:tv-1"]
        == "http://192.168.1.5:8200/desc.xml"
    )


def _proxied(client, url: str = "https://cdn.example/ep1.mp4") -> str:
    """A proxy path for *url* as `/stream/resolve` mints them: the cast route
    checks the token before deciding how the TV gets the stream."""
    token = sign(
        client.app.state.proxy_secret, url, "https://ref.example/", "voe", ttl=60
    )
    return f"/api/stream/proxy?token={token}"


def _short(proxied: str) -> str:
    """*proxied* as a TV is handed it: under its token's short stand-in."""
    token = proxied.split("token=", 1)[1]
    return proxied.replace(token, short_token(token))


def test_play_pushes_lan_absolute_url_to_known_renderer(client, monkeypatch):
    client.app.state.dlna_renderers = {"uuid:tv-1": "http://192.168.1.5:8200/desc.xml"}
    calls = {}

    async def fake_play(
        location: str, media_url: str, title: str, mime_type: str, duration=None
    ):
        calls.update(
            location=location, media_url=media_url, title=title, mime_type=mime_type
        )

    # Pin the LAN IP so the assertion is deterministic (no real routing lookup).
    monkeypatch.setattr(cast, "_local_ip_for", lambda host: "192.168.1.20")
    monkeypatch.setattr(cast.dlna, "play_on_renderer", fake_play)
    resp = client.post(
        "/api/cast/dlna/play",
        json={
            "renderer_udn": "uuid:tv-1",
            "proxy_url": (proxied := _proxied(client)),
            "kind": "mp4",
            "title": "Ep 1",
        },
    )
    assert resp.status_code == 200
    assert resp.json()["status"] == "playing"
    assert calls["location"] == "http://192.168.1.5:8200/desc.xml"
    # The renderer gets our LAN IP (not localhost) so it can actually fetch the stream.
    assert calls["media_url"] == f"http://192.168.1.20:8080{_short(proxied)}"
    assert calls["mime_type"] == "video/mp4"
    assert calls["title"] == "Ep 1"


def test_play_falls_back_to_https_when_no_http_server(client, monkeypatch):
    """HTTPS-only (`serve --no-http`): there is no plain-HTTP port to hand out.

    The media URL must move to the HTTPS port, not stay `http://` on it — that
    is plaintext against a TLS socket, which no renderer or cast device reads.
    """
    client.app.state.http_port = None
    client.app.state.https_port = 8443
    client.app.state.dlna_renderers = {"uuid:tv-1": "http://192.168.1.5:8200/desc.xml"}
    calls = {}

    async def fake_play(
        location: str, media_url: str, title: str, mime_type: str, duration=None
    ):
        calls["media_url"] = media_url

    monkeypatch.setattr(cast, "_local_ip_for", lambda host: "192.168.1.20")
    monkeypatch.setattr(cast.dlna, "play_on_renderer", fake_play)
    resp = client.post(
        "/api/cast/dlna/play",
        json={"renderer_udn": "uuid:tv-1", "proxy_url": (proxied := _proxied(client))},
    )
    assert resp.status_code == 200
    assert calls["media_url"] == f"https://192.168.1.20:8443{_short(proxied)}"


def test_http_port_endpoint_reports_the_real_port(client):
    assert client.get("/api/cast/http-port").json() == {
        "http_port": 8080,
        "lan_host": None,
    }


def test_http_port_is_null_without_an_http_server(client):
    """The browser needs to know there is no HTTP port so it keeps cast media on
    the page's own (publicly trusted) HTTPS origin."""
    client.app.state.http_port = None
    assert client.get("/api/cast/http-port").json() == {
        "http_port": None,
        "lan_host": None,
    }


def test_play_provider_hls_goes_to_the_tv_re_encoded(client, monkeypatch):
    """Few TVs follow HLS, so a provider's playlist is sent as one continuous
    re-encoded stream, with its length so the TV can draw a seek bar."""
    client.app.state.dlna_renderers = {"uuid:tv-1": "http://192.168.1.5:8200/desc.xml"}
    calls = {}

    async def fake_play(location, media_url, title, mime_type, duration=None):
        calls.update(media_url=media_url, mime_type=mime_type, duration=duration)

    monkeypatch.setattr(cast, "_local_ip_for", lambda host: "192.168.1.20")
    monkeypatch.setattr(cast.dlna, "play_on_renderer", fake_play)
    probe = downloaded.StreamProbe(1320.0, 1920, 1080, 0, 0, False, True)
    monkeypatch.setattr(downloaded, "probe_stream", lambda url, hls: probe)
    proxied = _proxied(client, "https://cdn.example/master.m3u8")
    resp = client.post(
        "/api/cast/dlna/play",
        json={"renderer_udn": "uuid:tv-1", "proxy_url": proxied, "kind": "hls"},
    )
    assert resp.status_code == 200
    token = proxied.split("token=", 1)[1]
    assert calls["media_url"] == (
        f"http://192.168.1.20:8080/api/stream/tv?token={short_token(token)}&live=dlna"
    )
    assert calls["mime_type"] == "video/mpeg"
    assert calls["duration"] == 1320.0


def test_play_youtube_at_a_quality_reads_only_that_variant(client, monkeypatch):
    """A master holding its own qualities is read at the one picked, not
    encoded down from the best."""
    client.app.state.dlna_renderers = {"uuid:tv-1": "http://192.168.1.5:8200/desc.xml"}
    calls, read = {}, []

    async def fake_play(location, media_url, title, mime_type, duration=None):
        calls["media_url"] = media_url

    def fake_probe(url, hls):
        read.append(url)
        return downloaded.StreamProbe(212.0, 854, 480, 0, 0, False, True)

    monkeypatch.setattr(cast, "_local_ip_for", lambda host: "192.168.1.20")
    monkeypatch.setattr(cast.dlna, "play_on_renderer", fake_play)
    monkeypatch.setattr(downloaded, "probe_stream", fake_probe)
    token = sign(
        client.app.state.proxy_secret,
        "https://manifest.googlevideo.com/index.m3u8",
        "https://www.youtube.com/watch?v=x",
        "youtube",
        ttl=60,
    )
    resp = client.post(
        "/api/cast/dlna/play",
        json={
            "renderer_udn": "uuid:tv-1",
            "proxy_url": f"/api/stream/proxy?token={token}",
            "kind": "hls",
            "quality": 480,
        },
    )
    assert resp.status_code == 200
    assert read[0].endswith("&best=1&cache=1&height=480")
    assert calls["media_url"] == (
        f"http://192.168.1.20:8080/api/stream/tv?token={short_token(token)}"
        "&height=480&live=dlna"
    )


def test_play_provider_mp4_at_a_lighter_quality_is_re_encoded(client, monkeypatch):
    client.app.state.dlna_renderers = {"uuid:tv-1": "http://192.168.1.5:8200/desc.xml"}
    calls = {}

    async def fake_play(location, media_url, title, mime_type, duration=None):
        calls["media_url"] = media_url

    monkeypatch.setattr(cast, "_local_ip_for", lambda host: "192.168.1.20")
    monkeypatch.setattr(cast.dlna, "play_on_renderer", fake_play)
    probe = downloaded.StreamProbe(1320.0, 1920, 1080, 0, 0, False, False)
    monkeypatch.setattr(downloaded, "probe_stream", lambda url, hls: probe)
    resp = client.post(
        "/api/cast/dlna/play",
        json={
            "renderer_udn": "uuid:tv-1",
            "proxy_url": _proxied(client),
            "quality": 360,
        },
    )
    assert resp.status_code == 200
    assert "/api/stream/tv?token=" in calls["media_url"]
    assert "&rung=360" in calls["media_url"]


def test_play_with_a_forged_token_is_refused(client):
    client.app.state.dlna_renderers = {"uuid:tv-1": "http://192.168.1.5:8200/desc.xml"}
    resp = client.post(
        "/api/cast/dlna/play",
        json={"renderer_udn": "uuid:tv-1", "proxy_url": "/api/stream/proxy?token=abc"},
    )
    assert resp.status_code == 403


STORED = "/api/downloaded/file?path=Matrix%2FThe%20Matrix.mkv&audio=2"


def _cast_stored(
    client, monkeypatch, *, playable, subtitle=None, lang=None, quality=0, url=STORED
):
    """Cast a stored file, with what the probes say about it faked."""
    client.app.state.dlna_renderers = {"uuid:tv-1": "http://192.168.1.5:8200/desc.xml"}
    calls = {}

    async def fake_play(location, media_url, title, mime_type, duration=None):
        calls.update(media_url=media_url, mime_type=mime_type, duration=duration)
        return object()  # the renderer, kept as the session

    monkeypatch.setattr(cast, "_local_ip_for", lambda host: "192.168.1.20")
    monkeypatch.setattr(cast.dlna, "play_on_renderer", fake_play)
    monkeypatch.setattr(
        plan,
        "_resolved",
        lambda path, storage="local", _private=False: (
            calls.update(storage=storage) or Path("/films") / path
        ),
    )
    monkeypatch.setattr(downloaded, "browser_can_play", lambda f: playable)
    monkeypatch.setattr(cast.tv_encode, "tv_subtitle", lambda f, lang: subtitle)
    monkeypatch.setattr(downloaded, "duration_of", lambda f: 8160.0)
    # A 4K film: lighter steps exist both above and below 1080p.
    monkeypatch.setattr(
        downloaded,
        "tracks_of",
        lambda f: downloaded.MediaTracks(
            audio=[], subtitles=[], video_width=3840, video_height=2160
        ),
    )
    resp = client.post(
        "/api/cast/dlna/play",
        json={
            "renderer_udn": "uuid:tv-1",
            "proxy_url": url,
            "kind": "mp4",
            "subtitle_lang": lang,
            "quality": quality,
        },
    )
    assert resp.status_code == 200
    return calls


def test_play_stored_file_declares_its_own_mime(client, monkeypatch):
    calls = _cast_stored(client, monkeypatch, playable=True)
    assert calls["mime_type"] == "video/x-matroska"
    assert "/api/downloaded/file?" in calls["media_url"]


def test_play_stored_file_a_browser_cannot_play_is_re_encoded(client, monkeypatch):
    calls = _cast_stored(client, monkeypatch, playable=False)
    assert calls["media_url"] == (
        "http://192.168.1.20:8080/api/downloaded/tv?path=Matrix/The%20Matrix.mkv&audio=2"
        "&live=dlna"
    )
    assert calls["mime_type"] == "video/mpeg"
    # Handed over so the TV can draw a seek bar for a stream with no length.
    assert calls["duration"] == 8160.0


def test_a_file_on_another_storage_is_re_encoded_from_there(client, monkeypatch):
    calls = _cast_stored(
        client, monkeypatch, playable=False, url=STORED + "&storage=f1"
    )
    assert calls["storage"] == "f1"
    assert (
        "/api/downloaded/tv?path=Matrix/The%20Matrix.mkv&storage=f1&audio=2"
        in (calls["media_url"])
    )


def test_play_stored_file_with_captions_burns_them_in(client, monkeypatch):
    calls = _cast_stored(
        client, monkeypatch, playable=True, subtitle=Path("x.fr.vtt"), lang="fr"
    )
    assert "/api/downloaded/tv?" in calls["media_url"]
    assert "&lang=fr" in calls["media_url"]


def test_play_stored_file_at_a_lighter_quality_is_re_encoded_down(client, monkeypatch):
    """The file as stored is the best quality there is, so a lighter one is an
    encode even when the TV would have taken the file."""
    calls = _cast_stored(client, monkeypatch, playable=True, quality=480)
    assert "/api/downloaded/tv?" in calls["media_url"]
    assert "&rung=480" in calls["media_url"]


def test_play_stored_file_at_best_quality_goes_as_it_is(client, monkeypatch):
    """Its own size, or more, is the file itself: nothing to re-encode."""
    for quality in (2160, 4320):
        calls = _cast_stored(client, monkeypatch, playable=True, quality=quality)
        assert "/api/downloaded/file?" in calls["media_url"]


def test_play_stored_file_above_1080p_keeps_that_size(client, monkeypatch):
    calls = _cast_stored(client, monkeypatch, playable=True, quality=1440)
    assert "&rung=1440" in calls["media_url"]


def test_the_qualities_offered_are_the_source_and_every_step_below(client, monkeypatch):
    _cast_stored(client, monkeypatch, playable=True)

    # The video last sent to the TV, for a page opened after the cast began.
    resp = client.get("/api/media/options")
    assert resp.json()["heights"] == [2160, 1440, 1080, 720, 480, 360, 240, 144]
    # One each, priced as the master lists them: the 720p rung's 2500k and audio.
    assert resp.json()["bandwidths"][3] == 2_660_000
    # Or any media URL the server handed out.
    resp = client.get(
        "/api/media/options",
        params={"url": "http://192.168.1.20:8080/api/downloaded/hls?path=x.mkv"},
    )
    assert resp.json()["heights"][0] == 2160


def test_no_qualities_are_offered_before_anything_is_cast(client):
    assert client.get("/api/media/options").json() == {
        "heights": [],
        "bandwidths": [],
        "fps": 0,
        "frame_rates": [],
    }


def test_options_say_when_ai_is_still_being_fetched(client, monkeypatch):
    tracks = downloaded.MediaTracks(
        audio=[], subtitles=[], video_width=1920, video_height=1080, video_fps=24.0
    )
    monkeypatch.setattr(downloaded, "tracks_of", lambda f: tracks)
    monkeypatch.setattr(downloaded, "duration_of", lambda f: 8160.0)
    monkeypatch.setattr(
        plan,
        "_resolved",
        lambda path, _storage="local", _private=False: Path("/films") / path,
    )
    monkeypatch.setattr(
        cast.interpolate, "status", lambda: {"available": False, "preparing": True}
    )

    body = client.get(
        "/api/media/options", params={"url": "/api/downloaded/hls?path=x.mkv"}
    ).json()

    assert body["frame_rates"] == [] and body["preparing"] is True
    # The rates it may draw once ready, shown meanwhile as getting ready.
    assert body["ai"] == "preparing"
    assert body["drawable_rates"] == [30, 60, 70, 90, 120, 144]


def test_options_say_how_fast_each_drawn_setting_draws(client, monkeypatch):
    tracks = downloaded.MediaTracks(
        audio=[], subtitles=[], video_width=1920, video_height=1080, video_fps=24.0
    )
    monkeypatch.setattr(downloaded, "tracks_of", lambda f: tracks)
    monkeypatch.setattr(downloaded, "duration_of", lambda f: 8160.0)
    monkeypatch.setattr(
        plan,
        "_resolved",
        lambda path, _storage="local", _private=False: Path("/films") / path,
    )
    monkeypatch.setattr(cast.interpolate, "status", lambda: {"gpu": True})
    # 100 in-betweens a second at 1080p, encoding free.
    monkeypatch.setattr(cast.interpolate, "costs", lambda: (0.0, 0.01))

    body = client.get(
        "/api/media/options", params={"url": "/api/downloaded/hls?path=x.mkv"}
    ).json()

    assert body["ai"] == "ready"
    assert len(body["ai_speeds"]) == len(body["frame_rates"])
    # 1080p up to 30: 6 drawn a second of the 100 it can, ~16.7x real time;
    # smaller pictures draw faster.
    at_30 = body["ai_speeds"][body["frame_rates"].index(30)]
    assert at_30[0] == pytest.approx(100 / 6)
    assert all(lower > at_30[0] for lower in at_30[1:])


@pytest.mark.parametrize(
    ("status", "state"),
    [({"gpu": False, "available": True}, "no_gpu"), ({"disabled": True}, "disabled")],
)
def test_options_say_why_no_rate_is_drawn(client, monkeypatch, status, state):
    tracks = downloaded.MediaTracks(
        audio=[], subtitles=[], video_width=1920, video_height=1080, video_fps=24.0
    )
    monkeypatch.setattr(downloaded, "tracks_of", lambda f: tracks)
    monkeypatch.setattr(downloaded, "duration_of", lambda f: 8160.0)
    monkeypatch.setattr(
        plan,
        "_resolved",
        lambda path, _storage="local", _private=False: Path("/films") / path,
    )
    monkeypatch.setattr(cast.interpolate, "status", lambda: status)

    body = client.get(
        "/api/media/options", params={"url": "/api/downloaded/hls?path=x.mkv"}
    ).json()

    assert body["frame_rates"] == [] and body["ai"] == state


@pytest.mark.parametrize(
    ("source_fps", "gpu", "speed", "offered"),
    [
        # A film: every rate is above it, drawn by AI — only with a GPU.
        (23.976, True, 1000.0, [30, 60, 70, 90, 120, 144]),
        (23.976, False, 1000.0, []),
        # Judged at the film's own 1080p: a GPU drawing 100 frames a second
        # there has 75 to spend, so 90 (66 drawn a second) holds and 120 (96)
        # would fall behind. 20 a second (15 to spend) holds only 30 (6).
        (23.976, True, 100.0, [30, 60, 70, 90]),
        (23.976, True, 20.0, [30]),
        # 60 fps: 30 is a drop and needs nothing; 60 is the source itself.
        (60.0, False, 1000.0, [30]),
        (60.0, True, 1000.0, [30, 70, 90, 120, 144]),
        # Unknown rate: nothing can be worked out from it.
        (0.0, True, 1000.0, []),
    ],
)
def test_frame_rates_offered_depend_on_the_source_and_the_gpu(
    client, monkeypatch, source_fps, gpu, speed, offered
):
    tracks = downloaded.MediaTracks(
        audio=[],
        subtitles=[],
        video_width=1920,
        video_height=1080,
        video_fps=source_fps,
    )
    monkeypatch.setattr(downloaded, "tracks_of", lambda f: tracks)
    monkeypatch.setattr(downloaded, "duration_of", lambda f: 8160.0)
    monkeypatch.setattr(
        plan,
        "_resolved",
        lambda path, _storage="local", _private=False: Path("/films") / path,
    )
    monkeypatch.setattr(cast.interpolate, "status", lambda: {"gpu": gpu})
    # Drawing alone, at 1080p: *speed* in-betweens a second.
    monkeypatch.setattr(cast.interpolate, "costs", lambda: (0.0, 1 / speed))

    body = client.get(
        "/api/media/options", params={"url": "/api/downloaded/hls?path=x.mkv"}
    ).json()

    assert body["fps"] == source_fps
    assert body["frame_rates"] == offered


def test_play_stored_file_with_no_track_in_that_language_goes_as_it_is(
    client, monkeypatch
):
    calls = _cast_stored(client, monkeypatch, playable=True, lang="fr")
    assert "/api/downloaded/file?" in calls["media_url"]


def test_play_unknown_renderer_404(client):
    resp = client.post(
        "/api/cast/dlna/play",
        json={
            "renderer_udn": "uuid:missing",
            "proxy_url": "/api/stream/proxy?token=abc",
        },
    )
    assert resp.status_code == 404


def test_mute_forwards_to_active_renderer(client):
    calls = {}

    class FakeDmr:
        async def async_mute_volume(self, muted: bool):
            calls["muted"] = muted

    client.app.state.dlna_dmr = FakeDmr()
    resp = client.post("/api/cast/dlna/mute", json={"muted": True})
    assert resp.status_code == 200
    assert calls["muted"] is True

    resp = client.post("/api/cast/dlna/mute", json={"muted": False})
    assert resp.status_code == 200
    assert calls["muted"] is False


def test_mute_without_session_409(client):
    resp = client.post("/api/cast/dlna/mute", json={"muted": True})
    assert resp.status_code == 409


@pytest.mark.parametrize(
    ("error", "said"),
    [
        (RuntimeError("renderer refused"), "did not answer"),
        (UpnpActionError(error_code=716), "refused the video"),
    ],
)
def test_play_failure_is_said_in_plain_words(client, monkeypatch, error, said):
    client.app.state.dlna_renderers = {"uuid:tv-1": "http://192.168.1.5:8200/desc.xml"}

    async def boom(
        location: str, media_url: str, title: str, mime_type: str, duration=None
    ):
        raise error

    monkeypatch.setattr(cast, "_local_ip_for", lambda host: "192.168.1.20")
    monkeypatch.setattr(cast.dlna, "play_on_renderer", boom)
    resp = client.post(
        "/api/cast/dlna/play",
        json={"renderer_udn": "uuid:tv-1", "proxy_url": _proxied(client)},
    )
    assert resp.status_code == 502
    assert said in resp.json()["detail"]


def test_a_tv_playing_the_file_moves_to_the_re_encoded_stream_once(client, monkeypatch):
    """The file itself has one quality and one rate; changing either moves the
    TV to the re-encoded stream, which restarts it — the only time it does."""
    calls = _cast_stored(client, monkeypatch, playable=True)
    assert "/api/downloaded/file?" in calls["media_url"]

    resp = client.post("/api/cast/live", json={"id": "dlna", "quality": 360})

    assert resp.json()["restarted"] is True
    assert "/api/downloaded/tv?" in calls["media_url"]
    assert "&rung=360" in calls["media_url"]


def test_a_tv_on_the_re_encoded_stream_changes_in_place(client, monkeypatch):
    """No new play: the stream already open follows the new settings."""
    calls = _cast_stored(client, monkeypatch, playable=False)
    sent = calls["media_url"]

    resp = client.post("/api/cast/live", json={"id": "dlna", "quality": 720, "fps": 60})

    assert resp.json() == {"restarted": False}
    assert calls["media_url"] == sent
    assert client.app.state.live["dlna"] == {"rung": 720, "ai": "", "fps": 60}
    # And a page opened later offers from what the TV is now sent.
    assert client.app.state.dlna_play.quality == 720


def test_a_tv_can_be_sent_any_offered_rate(client, monkeypatch):
    """No ceiling for TVs: a set that decodes 144 gets 144."""
    _cast_stored(client, monkeypatch, playable=False)

    client.post("/api/cast/live", json={"id": "dlna", "fps": 144})

    assert client.app.state.live["dlna"]["fps"] == 144


def test_a_chromecast_keeps_its_settings_under_its_own_id(client):
    resp = client.post("/api/cast/live", json={"id": "cc-1", "quality": 480, "fps": 30})

    assert resp.json() == {"restarted": False}
    assert client.app.state.live["cc-1"] == {"rung": 480, "fps": 30}
    # Best leaves the rung to the receiver's own choice from the master.
    client.post("/api/cast/live", json={"id": "cc-1"})
    assert client.app.state.live["cc-1"] == {"rung": None, "fps": 0}


def test_live_changes_need_a_cast_and_a_well_formed_id(client):
    assert client.post("/api/cast/live", json={"id": "dlna"}).status_code == 409
    assert client.post("/api/cast/live", json={"id": "../x"}).status_code == 422
    assert (
        client.post("/api/cast/live", json={"id": "cc", "fps": 50}).status_code == 422
    )


def test_media_metrics_report_load_and_what_is_ready_ahead(client, monkeypatch):
    import subprocess

    from sestudio import interpolate
    from sestudio.web import hls, tv

    monkeypatch.setattr(interpolate, "nvidia_smi", lambda: "nvidia-smi")
    monkeypatch.setattr(
        subprocess,
        "run",
        lambda *a, **k: subprocess.CompletedProcess(a, 0, stdout="87, 2048, 24576\n"),
    )
    # Segments 1, 2 and 4 of a film built: from 7 s in, 1 and 2 hold. Drawn by
    # AI, 1 alone, and sent so: of the 15 s the player holds, 5 are AI.
    seg = Path("seg.ts")
    built = ((0, 0, 60), {1: seg, 2: seg, 4: seg}, set())
    monkeypatch.setitem(hls.RAW.built, "Film.avi", built)
    monkeypatch.setitem(hls.DRAWN.built, "Film.avi", ((0, 0, 60), {1: seg}, {1}))
    # Its player asked for 2 last, which is ready: sent up to 18 s.
    monkeypatch.setitem(hls.ASKED, "Film.avi", 2)
    body = client.get(
        "/api/media/metrics",
        params={
            "url": "/api/downloaded/hls?path=Film.avi&fps=60",
            "position": 7,
            "buffered": 15,
        },
    ).json()
    assert body["gpu"] == {"load": 87.0, "used": 2048 * 2**20, "total": 24576 * 2**20}
    assert 0 <= body["cpu"] <= 100 and body["memory"]["total"] > 0
    assert body["ahead"] == 11.0
    assert body["sent"] == 11.0
    assert hls.sent_ahead("Film.avi", 20) == 0.0
    monkeypatch.setitem(hls.ASKED, "Film.avi", 3)  # still being made
    assert hls.sent_ahead("Film.avi", 7) == 11.0
    assert body["ai_ahead"] == 5.0
    assert body["client_ai"] == 5.0
    piece = {"start": 6.0, "end": 12.0, "sent": True, "drawing": None}
    assert body["ai_pieces"] == [piece]
    assert body["ai_speed"] is None  # nothing drawn lately
    assert body["working"] is False  # no player waits on it

    from concurrent.futures import Future
    from threading import Event

    asked = {"url": "/api/downloaded/hls?path=Film.avi&fps=60", "position": 60}
    monkeypatch.setitem(
        hls.RAW.pending, ("Film.avi", (0, 0, 60), 10), (Future(), Event())
    )
    assert client.get("/api/media/metrics", params=asked).json()["working"] is True

    # The next one being drawn for 2 s; a segment long played is left out.
    import time

    monkeypatch.setitem(hls.DRAWING, "Film.avi", (2, time.monotonic() - 2))
    pieces = hls.ai_pieces("Film.avi", 7)
    assert pieces[0] == piece and len(pieces) == 2
    assert pieces[1]["start"] == 12.0 and not pieces[1]["sent"]
    assert 2 <= pieces[1]["drawing"] < 3
    assert [p["start"] for p in hls.ai_pieces("Film.avi", 20)] == [12.0]
    assert hls.ai_pieces("Other.avi", 7) == []

    # Its last segment drawn in a third of its length: 3x real time.

    monkeypatch.setitem(hls.DRAW_SPEED, "Film.avi", (3.0, time.monotonic(), (0, 0, 60)))
    assert (
        client.get(
            "/api/media/metrics",
            params={"url": "/api/downloaded/hls?path=Film.avi&fps=60", "position": 7},
        ).json()["ai_speed"]
        == 3.0
    )
    # Drawn at other settings than those it plays at now: not this one's.
    monkeypatch.setitem(
        hls.DRAW_SPEED, "Film.avi", (3.0, time.monotonic(), (0, 0, 120))
    )
    assert (
        client.get(
            "/api/media/metrics",
            params={"url": "/api/downloaded/hls?path=Film.avi&fps=60", "position": 7},
        ).json()["ai_speed"]
        is None
    )

    # A DLNA TV: what it has been sent past where it plays.
    monkeypatch.setattr(tv, "tv_sent", [130.0])
    assert (
        client.get("/api/media/metrics", params={"position": 100}).json()["ahead"]
        == 30.0
    )


def test_metrics_leave_out_the_cpu_where_the_system_will_not_say(monkeypatch):
    """Android keeps /proc/stat from apps: the rest is still reported, not a 500."""
    from sestudio import metrics

    def refused(_interval):
        raise PermissionError(13, "Permission denied", "/proc/stat")

    monkeypatch.setattr(metrics.psutil, "cpu_percent", refused)
    monkeypatch.setattr(metrics, "gpu", lambda: None)
    load = metrics.system()
    assert load["cpu"] is None
    assert load["memory"]["total"] > 0


def test_a_chromecast_is_said_to_show_ai_frames_where_they_were_sent(
    client, monkeypatch
):
    from sestudio.web import hls

    seg = Path("seg.ts")
    monkeypatch.setitem(hls.DRAWN.built, "Film.avi", ((0, 0, 60), {2: seg}, {2}))
    url = "/api/downloaded/hls?path=Film.avi&fps=60"

    def shown(position: float) -> bool:
        params = {"url": url, "position": position}
        return client.get("/api/media/ai-shown", params=params).json()["shown"]

    assert shown(13.0) is True  # segment 2, sent drawn
    assert shown(19.0) is False  # segment 3: the source's rate


def test_a_cast_s_voice_and_captions_change_in_place(client, monkeypatch):
    """Listed from the file being cast, with those playing; changed as its
    quality is, the next segments or the next part of the TV's stream coming
    with them, and kept when the quality changes after."""
    from sestudio.web.routes import downloaded as route

    async def tracks(path, *_):
        assert path == "Film.mkv"
        return {"audio": [{"index": 0}, {"index": 1}], "subtitles": [{"lang": "fr"}]}

    monkeypatch.setattr(route, "get_downloaded_tracks", tracks)
    url = "/api/downloaded/hls?path=Film.mkv&audio=1&live=cc-7"

    found = client.get("/api/cast/tracks", params={"url": url}).json()
    assert len(found["audio"]) == 2
    assert (found["audio_now"], found["lang_now"]) == (1, None)

    assert client.post("/api/cast/tracks", json={"id": "cc-7", "audio": 0}).json() == {
        "restarted": False
    }
    client.post("/api/cast/live", json={"id": "cc-7", "quality": 480, "fps": 0})
    assert client.app.state.live["cc-7"] == {"audio": 0, "rung": 480, "fps": 0}
    assert client.get("/api/cast/tracks", params={"url": url}).json()["audio_now"] == 0

    # A TV's stream: its voice and the captions burnt in, "" for none.
    client.app.state.dlna_live = True
    client.post("/api/cast/tracks", json={"id": "dlna", "audio": 1, "lang": "fr"})
    request = type("R", (), {"app": client.app})()
    now = tv.live_settings(request, "dlna", 0, 0)
    assert now() == (0, 0, 1, "fr", "")
    client.post("/api/cast/tracks", json={"id": "dlna", "lang": ""})
    assert now() == (0, 0, 1, None, "")
    client.app.state.live.clear()


@pytest.mark.slow
def test_a_tv_slow_to_answer_play_is_still_cast_and_known(client, monkeypatch):
    """A TV answers Play only once the stream it was sent has started, and an
    encode that draws frames takes longer than 5 s to start: the cast must
    still succeed and be remembered, or the page never learns the TV plays."""
    tv = FakeTv("127.0.0.1", port=0, ssdp=False, delays={"Play": 6})
    try:
        client.app.state.dlna_renderers = {"uuid:tv-1": tv.location}
        monkeypatch.setattr(cast, "_local_ip_for", lambda host: "127.0.0.1")
        resp = client.post(
            "/api/cast/dlna/play",
            json={"renderer_udn": "uuid:tv-1", "proxy_url": _proxied(client)},
        )
        assert resp.status_code == 200, resp.text
        assert client.get("/api/cast/dlna/status").json()["connected"] is True
    finally:
        tv.close()


def _playing_tv(uri: str, state: str = "PLAYING") -> FakeTv:
    tv = FakeTv("127.0.0.1", port=0, ssdp=False)
    tv.uri, tv.state, tv.started = uri, state, time.time()
    return tv


def test_a_cast_this_server_lost_is_taken_back(client, monkeypatch):
    """A TV still playing this server's stream, with no session held (a Play
    that timed out, a restart), becomes the session again."""
    tv = _playing_tv("http://127.0.0.1:8080/api/stream/tv?token=abc&live=dlna")
    try:
        client.app.state.dlna_renderers = {"uuid:tv-1": tv.location}
        monkeypatch.setattr(cast, "_local_ip_for", lambda host: "127.0.0.1")
        asyncio.run(cast.adopt_lost_cast(client.app))
        assert client.get("/api/cast/dlna/status").json()["connected"] is True
    finally:
        tv.close()


@pytest.mark.parametrize(
    ("uri", "state"),
    [
        ("http://127.0.0.1:9999/api/stream/tv?token=abc", "PLAYING"),  # another server
        ("http://192.168.1.77:8080/api/stream/tv?token=abc", "PLAYING"),  # another host
        ("http://127.0.0.1:8080/api/stream/tv?token=abc", "STOPPED"),  # stopped
    ],
)
def test_a_tv_playing_something_else_is_left_alone(client, monkeypatch, uri, state):
    tv = _playing_tv(uri, state)
    try:
        client.app.state.dlna_renderers = {"uuid:tv-1": tv.location}
        monkeypatch.setattr(cast, "_local_ip_for", lambda host: "127.0.0.1")
        asyncio.run(cast.adopt_lost_cast(client.app))
        assert client.app.state.dlna_dmr is None
    finally:
        tv.close()


def test_status_without_a_session_looks_for_one_without_waiting(client, monkeypatch):
    """The look runs in the background, at most once per 30 s."""
    started = []

    def fake_adopt(app):
        started.append(app)
        return asyncio.sleep(0)

    monkeypatch.setattr(cast, "adopt_lost_cast", fake_adopt)
    assert client.get("/api/cast/dlna/status").json() == {"connected": False}
    assert client.get("/api/cast/dlna/status").json() == {"connected": False}
    assert len(started) == 1


def test_a_tv_that_stops_answering_keeps_its_cast(client, monkeypatch):
    """One that says nothing may well be playing on: the remote stays, with the
    last it said, until it has been silent for long."""
    tv = _playing_tv("http://127.0.0.1:8080/api/stream/tv?token=abc&live=dlna")
    try:
        client.app.state.dlna_renderers = {"uuid:tv-1": tv.location}
        monkeypatch.setattr(cast, "_local_ip_for", lambda host: "127.0.0.1")
        asyncio.run(cast.adopt_lost_cast(client.app))
        client.app.state.dlna_play = cast.DlnaPlayRequest(
            renderer_udn="uuid:tv-1", proxy_url="/x", quality=720, fps=48
        )
        client.app.state.live["dlna"] = {"fallen": True}
        said = client.get("/api/cast/dlna/status").json()
    finally:
        tv.close()
    assert said["answering"] is True and said["device"]
    assert (said["quality"], said["fps"], said["fallen"]) == (720, 48, True)

    monkeypatch.setattr(cast, "_ANSWER_WITHIN", 0.2)
    client.app.state.dlna_title = "Ep 1"
    lost = client.get("/api/cast/dlna/status").json()
    assert (lost["connected"], lost["answering"]) == (True, False)
    assert (lost["title"], lost["state"]) == ("Ep 1", said["state"])

    # What it said is another's once another TV, or cast, has taken over.
    dmr, plays, at = client.app.state.dlna_said
    client.app.state.dlna_said = (dmr, plays, at - cast._SILENT_FOR - 1)
    assert client.get("/api/cast/dlna/status").json() == {"connected": False}
    assert client.app.state.dlna_dmr is None


def test_a_tv_slow_to_say_how_it_plays_is_not_waited_for(client, monkeypatch):
    class Slow:
        media_title = "Ep 1"

        async def async_update(self):
            await asyncio.sleep(60)

    monkeypatch.setattr(cast, "_ANSWER_WITHIN", 0.05)
    client.app.state.dlna_dmr = Slow()
    said = client.get("/api/cast/dlna/status").json()
    assert (said["connected"], said["answering"], said["title"]) == (
        True, False, "Ep 1",
    )  # fmt: skip


def test_a_command_the_tv_refuses_is_said_without_its_code(client):
    class Refuses:
        async def async_pause(self):
            raise RuntimeError("UPnP error 701: Transition not available")

    client.app.state.dlna_dmr = Refuses()
    resp = client.post("/api/cast/dlna/pause")
    assert resp.status_code == 502
    assert resp.json()["detail"] == "The TV did not take it"


def test_a_search_that_could_not_be_sent_is_not_an_empty_network(client, monkeypatch):
    async def no_network(*_args, **_kw):
        raise OSError("Network is unreachable")

    monkeypatch.setattr(cast.dlna, "async_search", no_network)
    assert client.get("/api/cast/dlna/renderers").status_code == 502


class _NoProcess:
    def __init__(self):
        self.stdout = self.stdin = self
        self.write = lambda _data: None

    def close(self): ...


@pytest.mark.parametrize(
    ("draw", "source", "expected"),
    [(0.002, 0.0, "fast"), (0.05, 0.0, "slow"), (0.002, 0.03, "fast")],
)
def test_how_fast_a_tvs_frames_are_drawn(monkeypatch, draw, source, expected):
    """At 25 frames a second there are 40 ms for each. A slow source is not
    drawing's doing."""
    import numpy as np

    from sestudio import interpolate

    def read(_stdout, *_size):
        for _ in range(35):
            time.sleep(source)
            yield np.zeros(1)

    def drawn(frames, *_args):
        for frame in frames:
            time.sleep(draw)
            yield frame

    monkeypatch.setattr(interpolate, "read_frames", read)
    monkeypatch.setattr(interpolate, "frames_at", drawn)
    run = tv._TvRun.__new__(tv._TvRun)
    run._fps, run._hold, run._starved, run._waited = 25, 0, 0.0, 0.0
    run.speed = None
    run._dec = run._enc = _NoProcess()
    run._feed((1, 1), 25.0)
    assert run.speed is not None
    assert (run.speed > 1.2) if expected == "fast" else (run.speed < 1)
