"""AI voices in playback: what may be asked, how far it is, and a stored file's
segments with the sound asked for."""

import subprocess
import sys
import time
from pathlib import Path

import numpy as np
import pytest
from fastapi.testclient import TestClient

from sestudio.config import update_config
from sestudio.downloaded import ffmpeg_binary
from sestudio.voices import engine, sound
from sestudio.web import voices
from sestudio.web.app import create_app
from tests.conftest import encode


@pytest.fixture
def client(tmp_path, monkeypatch):
    monkeypatch.setenv("SESTUDIO_CONFIG", str(tmp_path / "config.json"))
    monkeypatch.setenv("SESTUDIO_DB", str(tmp_path / "library.db"))
    monkeypatch.setattr(engine, "refused", lambda: None)
    monkeypatch.setattr(engine, "installed", lambda: True)
    fake = Path(__file__).parents[1] / "voices_fake.py"
    monkeypatch.setattr(engine, "WORKER", fake)
    monkeypatch.setattr(engine, "_env_python", lambda: Path(sys.executable))
    monkeypatch.setattr(engine, "_llama", lambda: tmp_path / "llama-server")
    monkeypatch.setattr(engine, "ENGINE", engine.Engine())
    for kept in (
        sound.TAKES,
        sound.WANTS,
        sound.MISSED,
        sound.SPEED,
        voices._known,
        sound.MISSED_SECONDS,
    ):
        kept.clear()
    root = tmp_path / "library"
    root.mkdir()
    encode(
        root / "Show.mp4", "-f", "lavfi", "-i", "color=black:s=320x180:r=24",
        "-f", "lavfi", "-i", "sine=300:r=44100", "-t", "20", "-c:v", "libx264",
        "-preset", "ultrafast", "-pix_fmt", "yuv420p", "-c:a", "aac",
    )  # fmt: skip
    update_config(lambda c: setattr(c, "output_root", str(root)))
    yield TestClient(create_app())
    sound.WANTS.clear()
    engine.ENGINE.stop()


def on(*names):
    def change(cfg):
        for name in names:
            setattr(cfg, name, True)

    update_config(change)


URL = "/api/downloaded/file?path=Show.mp4"


def state(client, **body):
    r = client.post("/api/voices/state", json={"url": URL, "playing": False, **body})
    assert r.status_code == 200, r.text
    return r.json()


def test_nothing_is_offered_until_switched_on(client, monkeypatch):
    assert state(client, ask="fr,0,") == {
        "dub": False, "subtitles": False, "balance": False, "setup": None,
    }  # fmt: skip
    on("ai_subtitles")
    found = state(client, ask="fr,0,")
    assert found["subtitles"] and not found["dub"] and "starts" not in found
    monkeypatch.setattr(engine, "installed", lambda: False)
    assert state(client)["setup"]["step"] == "idle"
    monkeypatch.setattr(engine, "refused", lambda: "no card")
    assert not state(client)["subtitles"]


def test_an_open_video_has_only_what_it_needs_loaded(client, monkeypatch):
    woken = []
    monkeypatch.setattr(engine.ENGINE, "wake", woken.append)

    def wake(ask):
        assert client.post("/api/voices/wake", json={"ask": ask}).status_code == 204

    wake("fr,0,")
    assert woken == []  # not switched on
    on("ai_dubbing")
    on("ai_subtitles")
    wake("fr,0,")
    wake(",0,src")
    wake("nonsense")
    assert woken == [engine.PARTS, ["separate", "listen"]]


def test_a_dub_is_planned_as_segments_and_subtitles_alone_are_not(client):
    def mode(ai):
        body = {"url": URL, "screen": "browser", "ai": ai}
        return client.post("/api/media/plan", json=body).json()["mode"]

    assert mode("fr,0,") == "untouched"  # switched off
    on("ai_dubbing", "ai_subtitles")
    assert mode("fr,0,") == "reencoded"
    assert mode(",0,fr") == "untouched"
    assert mode(",0,fr,b") == "reencoded"


@pytest.mark.slow
def test_a_stored_file_plays_with_the_dub_once_it_is_made(client):
    on("ai_dubbing", "ai_subtitles")
    client.post("/api/cast/live", json={"id": "p1", "ai": "fr,0,fr"})
    segment = "/api/downloaded/segment?path=Show.mp4&index=0&live=p1"
    before = client.get(segment)
    assert before.status_code == 200 and before.headers["cache-control"] == "no-store"
    until = time.monotonic() + 30
    while not (found := state(client, ask="fr,0,fr"))["done"]:
        assert found["error"] is None and time.monotonic() < until
        time.sleep(0.2)
    assert found["swap"] is False  # it holds none of those to come yet
    assert client.get(segment).content != before.content
    assert [x["text"] for x in found["lines"]][:2] == ["line 0 (fr)", "line 1 (fr)"]
    first = found["speech"][0]
    assert first["dub"] and first["sub"] and first["a"] < first["b"]
    assert first["late"]  # its segment was sent before the dub was there
    assert not any(x["dub"] for x in state(client, ask=",0,fr")["speech"])
    assert not state(client, ask="fr,0,fr", position=1000)["speech"]
    again = state(client, ask="fr,0,fr", have=found["lines_at"])
    assert "lines" not in again
    # The same address without a dub is the video's own.
    client.post("/api/cast/live", json={"id": "p1", "ai": ""})
    assert client.get(segment).content == before.content


def test_the_most_complete_subtitles_in_a_dubbed_language_are_its_lines():
    def track(lang, name, n):
        text = "WEBVTT\n\n" + "".join(
            f"00:{i:02}.000 --> 00:{i:02}.500\n{lang}\n\n" for i in range(n)
        )
        return lang, name, lambda: text

    tracks = [
        track("jpn", "", 40), track("fre", "Signs & Songs", 40),
        track("fre", "Forcés", 40), track("eng", "", 1), track("fra", "", 40),
    ]  # fmt: skip
    cues, lang = voices._best(tracks, 600)
    assert lang == "fr" and len(cues) == 40
    assert voices._best(tracks[1:4], 600) is None


def test_a_cast_s_voices_are_said_and_change_in_place(client):
    on("ai_dubbing", "ai_subtitles")
    url = URL + "&live=cc-1&ai=fr,0,,b"
    assert state(client, url=url, ask=None, live="cc-1")["asked"] == "fr,0,,b"
    client.post("/api/cast/live", json={"id": "cc-1", "ai": "en,0,,b"})
    assert state(client, url=url, ask=None, live="cc-1")["asked"] == "en,0,,b"
    client.post("/api/cast/live", json={"id": "cc-1", "ai": ""})
    found = state(client, url=url, ask=None, live="cc-1")
    assert found["asked"] == "" and "starts" not in found


@pytest.mark.slow
def test_a_tv_is_sent_the_dub_and_the_subtitles_in_its_stream(client, tmp_path):
    on("ai_dubbing", "ai_subtitles")
    body = {"url": URL, "screen": "dlna", "ai": "fr,0,en"}
    plan = client.post("/api/media/plan", json=body).json()
    assert plan["mode"] == "reencoded" and "ai=fr%2C0%2Cen" in plan["url"]
    until = time.monotonic() + 30
    while not state(client, ask="fr,0,en")["done"]:
        assert time.monotonic() < until
        time.sleep(0.2)
    plain, dubbed = (
        client.get(url).content for url in (plan["url"].split("&ai=")[0], plan["url"])
    )
    assert _loudest(tmp_path, plain) == pytest.approx(300, abs=2)
    assert _loudest(tmp_path, dubbed) == pytest.approx(440, abs=2)


def _loudest(tmp_path, ts: bytes) -> float:
    file = tmp_path / "tv.ts"
    file.write_bytes(ts)
    pcm = subprocess.run(
        [ffmpeg_binary(), "-v", "error", "-ss", "4", "-i", str(file), "-t", "6"]
        + ["-vn", "-ac", "1", "-ar", "8000", "-f", "s16le", "-"],
        check=True, capture_output=True,
    ).stdout  # fmt: skip
    y = np.frombuffer(pcm, "<i2").astype(float)
    return float(np.argmax(np.abs(np.fft.rfft(y))) * 8000 / len(y))
