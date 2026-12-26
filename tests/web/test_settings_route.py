from __future__ import annotations

import pytest
from fastapi.testclient import TestClient

from sestudio.config import DEFAULT_DOWNLOAD_ORDER, DEFAULT_SITE_ORDER
from sestudio.web.app import create_app


@pytest.fixture()
def client(tmp_path, monkeypatch):
    monkeypatch.setenv("SESTUDIO_CONFIG", str(tmp_path / "config.json"))
    app = create_app()
    return TestClient(app)


def test_get_settings_defaults(client):
    resp = client.get("/api/settings")
    assert resp.status_code == 200
    data = resp.json()
    assert data["lang"] == "vf"
    assert "output_root" in data


def test_lab_flag_is_off_unless_the_env_var_is_set(client, monkeypatch):
    assert client.get("/api/settings").json()["lab"] is False
    monkeypatch.setenv("SESTUDIO_LAB", "1")
    assert client.get("/api/settings").json()["lab"] is True


def test_put_settings_persists(client):
    resp = client.put(
        "/api/settings", json={"lang": "vostfr", "output_root": "/tmp/test"}
    )
    assert resp.status_code == 200
    data = resp.json()
    assert data["lang"] == "vostfr"
    assert data["output_root"] == "/tmp/test"

    resp2 = client.get("/api/settings")
    assert resp2.json()["lang"] == "vostfr"


def test_tmdb_group_defaults_on_and_persists(client):
    assert client.get("/api/settings").json()["tmdb_group"] is True

    resp = client.put("/api/settings", json={"tmdb_group": False})
    assert resp.status_code == 200
    assert resp.json()["tmdb_group"] is False
    assert client.get("/api/settings").json()["tmdb_group"] is False


def test_tmdb_posters_defaults_on_and_persists(client):
    assert client.get("/api/settings").json()["tmdb_posters"] is True

    resp = client.put("/api/settings", json={"tmdb_posters": False})
    assert resp.status_code == 200
    assert resp.json()["tmdb_posters"] is False
    assert client.get("/api/settings").json()["tmdb_posters"] is False


def test_put_settings_leaves_tmdb_flags_alone_when_absent(client):
    client.put("/api/settings", json={"tmdb_group": False, "tmdb_posters": False})
    resp = client.put("/api/settings", json={"lang": "vo"})
    assert resp.json()["tmdb_group"] is False
    assert resp.json()["tmdb_posters"] is False


def test_put_settings_ignores_invalid_lang(client):
    resp = client.put("/api/settings", json={"lang": "spanish"})
    assert resp.status_code == 200
    assert resp.json()["lang"] == "vf"


def test_autoplay_on_open_defaults_on_and_persists(client):
    assert client.get("/api/settings").json()["autoplay_on_open"] is True

    resp = client.put("/api/settings", json={"autoplay_on_open": False})
    assert resp.status_code == 200
    assert resp.json()["autoplay_on_open"] is False
    assert client.get("/api/settings").json()["autoplay_on_open"] is False


def test_collapse_seasons_defaults_on_and_persists(client):
    assert client.get("/api/settings").json()["collapse_seasons"] is True

    resp = client.put("/api/settings", json={"collapse_seasons": False})
    assert resp.status_code == 200
    assert resp.json()["collapse_seasons"] is False
    assert client.get("/api/settings").json()["collapse_seasons"] is False


def test_download_preferences_default_to_the_shipped_order_and_persist(client):
    body = client.get("/api/settings").json()
    assert body["preferred_hosts"] == DEFAULT_DOWNLOAD_ORDER
    assert body["preferred_sites"] == DEFAULT_SITE_ORDER
    # The client needs both to render the ranking: what can be ranked, and
    # what "reset" goes back to.
    assert body["default_hosts"] == DEFAULT_DOWNLOAD_ORDER
    assert body["default_sites"] == DEFAULT_SITE_ORDER
    assert set(DEFAULT_DOWNLOAD_ORDER).issubset(body["known_hosts"])

    resp = client.put(
        "/api/settings", json={"preferred_hosts": ["vidzy", "uqload", "vidzy"]}
    )
    # Order is the content, and a host listed twice would only muddle the
    # fallback chain, so duplicates are dropped and the order kept.
    assert resp.json()["preferred_hosts"] == ["vidzy", "uqload"]
    assert client.get("/api/settings").json()["preferred_hosts"] == ["vidzy", "uqload"]


def test_preferred_sites_ignores_sites_this_build_does_not_have(client):
    resp = client.put(
        "/api/settings", json={"preferred_sites": ["fstream", "not-a-site"]}
    )
    assert resp.json()["preferred_sites"] == ["fstream"]


def test_frame_interpolation_is_opt_in_and_persists(client):
    assert client.get("/api/settings").json()["frame_interpolation"] is False
    assert client.get("/api/settings/ai").json()["enabled"] is False
    client.put("/api/settings", json={"frame_interpolation": True})
    assert client.get("/api/settings").json()["frame_interpolation"] is True
    assert client.get("/api/settings/ai").json()["enabled"] is True


@pytest.mark.parametrize("name", ["ai_dubbing", "ai_subtitles", "ai_balance"])
def test_ai_voices_are_opt_in_and_set_up_by_the_first(client, monkeypatch, name):
    from sestudio.voices import engine

    started = []
    monkeypatch.setattr(engine, "setup", lambda again=False: started.append(again))
    assert client.get("/api/settings").json()[name] is False
    assert client.get("/api/settings/voices").json()["enabled"] is False
    client.put("/api/settings", json={"ai_prepare_new": False, name: False})
    assert started == []
    client.put("/api/settings", json={name: True})
    assert client.get("/api/settings").json()[name] is True
    assert client.get("/api/settings/voices").json()["enabled"] is True
    assert started == [False]
    client.post("/api/settings/voices/setup")
    assert started == [False, True]


def test_ai_voices_are_kept_ready_only_when_told_to(client):
    assert client.get("/api/settings").json()["ai_voices_ready"] is False
    client.put("/api/settings", json={"ai_voices_ready": True})
    assert client.get("/api/settings").json()["ai_voices_ready"] is True


def test_ai_prompts_change_one_by_one_and_go_back_to_the_default(client, monkeypatch):
    from sestudio.config import AI_PROMPTS, load_config
    from sestudio.voices import sound

    remade = []
    monkeypatch.setattr(sound, "reword", remade.append)

    def put(**prompts):
        body = {"ai_prompts": {k.replace("_", "-"): v for k, v in prompts.items()}}
        return client.put("/api/settings", json=body).json()["ai_prompts"]

    assert client.get("/api/settings").json()["ai_prompts"] == AI_PROMPTS
    now = put(voice_fr="  (warm,\n slow)  ", nothing="x")
    assert now == {**AI_PROMPTS, "voice-fr": "warm, slow"}
    assert put(voice_fr="")["voice-fr"] == ""  # told nothing is a choice
    put(into_fr="Belgian French")
    assert put(into_fr=" ") == {**AI_PROMPTS, "voice-fr": ""}
    assert put(voice_fr=AI_PROMPTS["voice-fr"]) == AI_PROMPTS
    assert load_config().ai_prompts == {}
    put(voice_fr=AI_PROMPTS["voice-fr"])
    assert remade == [
        {"voice-fr"},
        {"voice-fr"},
        {"into-fr"},
        {"into-fr"},
        {"voice-fr"},
    ]


@pytest.mark.parametrize(("env", "started"), [("1", 1), ("0", 0)])
def test_ai_frames_are_prepared_at_startup_only_when_asked(
    tmp_path, monkeypatch, env, started
):
    from sestudio import interpolate

    monkeypatch.setenv("SESTUDIO_CONFIG", str(tmp_path / "config.json"))
    monkeypatch.setenv("SESTUDIO_WATCHERS", "0")
    monkeypatch.setenv("SESTUDIO_AI_WARMUP", env)
    asked = []
    monkeypatch.setattr(interpolate, "status", lambda: asked.append(1))
    app = create_app(live_domain="https://fs03.lol")
    app.state.sites = {}

    with TestClient(app):
        pass

    assert len(asked) == started


def test_ai_max_hold_persists_and_drops_segments_drawn_with_the_old_one(
    client, tmp_path
):
    from sestudio.web import hls

    assert client.get("/api/settings").json()["ai_max_hold"] == 4
    drawn = hls.DRAWN
    drawn.built["film.mkv"] = ((0, 0, 60), {3: tmp_path / "seg.ts"}, set())

    resp = client.put("/api/settings", json={"ai_max_hold": 3})

    assert resp.json()["ai_max_hold"] == 3
    assert "film.mkv" not in drawn.built
    assert client.put("/api/settings", json={"ai_max_hold": 9}).status_code == 422


def test_harmony_settings_persist_and_reject_unknown_values(client):
    data = client.get("/api/settings").json()
    assert data["music_theory_level"] == "plain"
    assert data["music_harmony_rule"] == "same"
    assert data["music_mood_words"] is True
    assert data["music_autopilot_arc"] == "warmup"

    body = {
        "music_theory_level": "tap",
        "music_harmony_rule": "close",
        "music_mood_words": False,
        "music_autopilot_arc": "slow-burn",
    }
    assert client.put("/api/settings", json=body).status_code == 200
    saved = client.get("/api/settings").json()
    assert {k: saved[k] for k in body} == body
    bad = {"music_theory_level": "x"}
    assert client.put("/api/settings", json=bad).status_code == 422


def test_station_browser_accepts_only_known_channels(client):
    for ok in ("chrome", "msedge", "chromium", ""):
        assert (
            client.put("/api/settings", json={"station_browser": ok}).status_code == 200
        )
    for bad in ("/usr/bin/evil", "C:\\evil.exe", "firefox"):
        assert (
            client.put("/api/settings", json={"station_browser": bad}).status_code
            == 422
        )


def test_twitch_token_is_write_only_and_unlocks_failed_lookups(client):
    """The token is a password in all but name; saving it retries locked VODs."""
    twitch = client.app.state.sites["twitch"]
    twitch._failed["https://www.twitch.tv/videos/1"] = (0.0, "Subscribers only")
    assert client.get("/api/settings").json()["twitch_configured"] is False

    data = client.put("/api/settings", json={"twitch_auth_token": ' "abc" '}).json()

    assert data["twitch_configured"] is True and "twitch_auth_token" not in data
    assert twitch._failed == {}
    from sestudio.config import load_config

    assert load_config().twitch_auth_token == "abc"
