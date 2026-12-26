"""AI voices and subtitles made ahead, by the download queue (SPEC-ai-voices D6)."""

import shutil
import time
from types import SimpleNamespace

import pytest

from sestudio import interpolate, storage, transfers
from sestudio.config import update_config
from sestudio.models import StreamSource
from sestudio.voices import engine, sound
from sestudio.web import voices, worker
from tests.web.test_voices_route import client, on  # noqa: F401 - the fixture


@pytest.fixture(autouse=True)
def quiet(client, monkeypatch):  # noqa: F811
    """Nobody watches, the card is free, and the models are ready."""
    monkeypatch.setattr(interpolate, "_live", {"running": 0, "ended": float("-inf")})
    monkeypatch.setattr(engine, "free", lambda: 20.0)
    monkeypatch.setattr(storage, "_state", {})
    monkeypatch.setattr(storage, "_lists", {})
    on("ai_dubbing", "ai_subtitles", "ai_balance")


@pytest.fixture
def root(tmp_path):
    return tmp_path / "library"


def item(*parts, **kw) -> dict:
    return {
        "embed_url": "", "provider": "", "episode_name": "Show.mp4",
        "series_name": "Show", "season": 1, "lang": "vostfr", "all_providers": {},
        "original": "Show.mp4", "prepare": list(parts), **kw,
    }  # fmt: skip


def post(client, *items) -> list[dict]:  # noqa: F811
    r = client.post("/api/downloads", json=list(items))
    assert r.status_code == 200, r.text
    return r.json()


def job(client, job_id: str) -> dict:  # noqa: F811
    return next(j for j in client.get("/api/downloads").json() if j["id"] == job_id)


def until(client, job_id: str, says) -> dict:  # noqa: F811
    end = time.monotonic() + 30
    while not says(found := job(client, job_id)):
        at = {k: found[k] for k in ("status", "phase", "detail", "progress")}
        assert time.monotonic() < end, at
        time.sleep(0.03)
    return found


def done(found: dict) -> bool:
    assert found["status"] != "failed", found
    return found["status"] == "done"


def names(folder) -> list[str]:
    return sorted(f.name for f in folder.iterdir() if f.is_file())


ALL = [
    "Show.ai-background.mka", "Show.ai-fr.mka", "Show.ai-fr.vtt", "Show.ai-ja.vtt",
    "Show.ai-voices.mka", "Show.mp4",
]  # fmt: skip


@pytest.mark.slow
def test_an_episode_is_prepared_once_and_its_files_go_with_it(client, root):  # noqa: F811
    asked = item("fr", "subs_fr")
    assert client.post("/api/downloads/check", json=[asked]).json() == []
    [queued] = post(client, asked)
    assert queued["prepare"] == ["fr", "subs_fr"]
    assert until(client, queued["id"], done)["progress"] == 100
    assert names(root) == ALL
    # It is still one video, whose own subtitles these are not.
    [title] = client.get("/api/downloaded").json()
    assert "ai-" not in str(title)
    tracks = client.get("/api/downloaded/tracks?path=Show.mp4").json()
    assert "ai-" not in str(tracks)
    # It is dubbed from the first second, without the models.
    engine.ENGINE.stop()
    url = "/api/downloaded/file?path=Show.mp4"
    body = {"url": url, "ask": "fr,0,fr", "playing": False}
    state = client.post("/api/voices/state", json=body).json()
    assert state["done"] and state["lines"][0]["text"] == "line 0 (fr)"
    sound.WANTS.clear()
    # Again: it is there. Another language is not.
    assert client.post("/api/downloads/check", json=[asked]).json() == ["Show.mp4"]
    assert client.post("/api/downloads/check", json=[item("en")]).json() == []
    assert post(client, asked)[0]["status"] == "skipped"

    on("allow_file_deletion")
    r = client.delete("/api/downloaded/file?path=Show.mp4")
    assert r.status_code == 200, r.text
    assert names(root) == []


@pytest.mark.slow
def test_a_move_takes_them_along_and_a_copy_leaves_them(client, root, tmp_path):  # noqa: F811
    [queued] = post(client, item("fr", "subs_fr"))
    until(client, queued["id"], done)
    (tmp_path / "nas").mkdir()
    nas = storage.add("folder", ["video"], "NAS", str(tmp_path / "nas"))["id"]
    for mode, left in (("copy", ALL), ("move", [])):
        shutil.rmtree(tmp_path / "nas"), (tmp_path / "nas").mkdir()
        moving = transfers.create(["Show.mp4"], nas, mode)
        end = time.monotonic() + 20
        while moving.status not in ("done", "failed"):
            assert time.monotonic() < end
            time.sleep(0.02)
        assert moving.status == "done"
        assert names(tmp_path / "nas") == ALL and names(root) == left


def test_nothing_is_prepared_that_is_switched_off(client, monkeypatch):  # noqa: F811
    offered = client.get("/api/settings/voices").json()["parts"]
    assert offered == ["fr", "en", "subs_fr", "subs_en", "apart"]
    off = lambda c: setattr(c, "ai_subtitles", False)  # noqa: E731
    update_config(off)
    assert client.get("/api/settings/voices").json()["parts"] == ["fr", "en", "apart"]
    monkeypatch.setattr(engine, "installed", lambda: False)
    [refused] = post(client, item("fr"))
    assert "Settings" in refused["error"]


@pytest.mark.slow
def test_it_waits_for_whoever_watches_and_for_the_card(client, root, monkeypatch):  # noqa: F811
    left = [2.0]
    monkeypatch.setattr(engine, "free", lambda: left[0])
    monkeypatch.setattr(voices.Room, "EVERY", 0)
    [queued] = post(client, item("fr"))
    held = until(client, queued["id"], lambda j: j["phase"] == "paused")
    assert held["detail"] == "Waiting for the graphics card"
    watched = SimpleNamespace(at=time.monotonic() + 60, playing=True)
    sound.WANTS["other"] = watched
    left[0] = 20.0
    until(client, queued["id"], lambda j: j["phase"] == "paused" and not j["detail"])
    sound.WANTS.clear()
    until(client, queued["id"], done)


@pytest.mark.slow
def test_a_cancelled_one_leaves_the_video(client, root):  # noqa: F811
    sound.WANTS["other"] = SimpleNamespace(at=time.monotonic() + 60, playing=True)
    first, second = (post(client, item("fr", x))[0] for x in ("subs_fr", "subs_en"))
    assert second["status"] == "skipped"  # it is being prepared
    until(client, first["id"], lambda j: j["phase"] == "paused")
    client.delete(f"/api/downloads/{first['id']}")
    sound.WANTS.clear()
    until(client, first["id"], lambda j: j["status"] == "cancelled")
    time.sleep(1.2)
    assert names(root) == ["Show.mp4"]


@pytest.mark.slow
def test_one_to_stream_is_fetched_first_and_can_be_watched_meanwhile(
    client, root, monkeypatch  # noqa: F811
):  # fmt: skip
    clip = root / "Show.mp4"

    def resolve(self, cand, providers):
        return StreamSource(url="https://h/v.mp4", referer="", provider=cand.provider)

    monkeypatch.setattr(
        worker, "download", lambda src, path, **kw: bool(shutil.copy(clip, path))
    )
    monkeypatch.setattr(
        "sestudio.sites.base.ContentSite.resolve_candidate", resolve, raising=False
    )
    sound.WANTS["other"] = SimpleNamespace(at=time.monotonic() + 60, playing=True)
    asked = item(
        "fr", original="", embed_url="https://x/e", provider="uqload",
        all_providers={"uqload": "https://x/e"}, episode_name="S01E01 - One.mp4",
    )  # fmt: skip
    [queued] = post(client, asked)
    until(client, queued["id"], lambda j: j["phase"] == "paused")
    [folder] = {f.parent for f in root.rglob("S01E01*")}
    assert names(folder) == ["S01E01 - One.mp4"]
    sound.WANTS.clear()
    until(client, queued["id"], done)
    assert "S01E01 - One.ai-fr.mka" in names(folder)


def test_the_choice_of_a_series_goes_by_the_name_the_page_gives_it():
    # The same two as in aiVoices.test.ts.
    assert voices.preference("Loki : Saison 1!") == "ai_voices:loki-saison-1"
    assert voices.preference("夜空 / ERASED") == "ai_voices:夜空-erased"
