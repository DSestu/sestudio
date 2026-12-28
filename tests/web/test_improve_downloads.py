"""Improved downloads through the API (SPEC-improved-downloads D3 to D5)."""

from __future__ import annotations

import json
import shutil
import threading
import time
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from sestudio import downloaded, improve, interpolate, library
from sestudio.models import StreamSource
from sestudio.web import download_service, worker
from sestudio.web.app import create_app
from tests.test_improve import clip, machine  # noqa: F401 - an autouse fixture


@pytest.fixture(scope="module")
def short(tmp_path_factory) -> Path:
    return clip(tmp_path_factory.mktemp("clips") / "short.mp4", seconds=1)


@pytest.fixture()
def root(tmp_path, monkeypatch) -> Path:
    root = tmp_path / "videos"
    root.mkdir()
    (tmp_path / "config.json").write_text(json.dumps({"output_root": str(root)}))
    monkeypatch.setenv("SESTUDIO_CONFIG", str(tmp_path / "config.json"))
    monkeypatch.setenv("SESTUDIO_DB", str(tmp_path / "library.db"))
    monkeypatch.setattr(interpolate, "_live", {"running": 0, "ended": float("-inf")})
    monkeypatch.setattr(download_service.tempfile, "tempdir", str(tmp_path))
    downloaded.invalidate()
    return root


@pytest.fixture()
def client(root) -> TestClient:
    return TestClient(create_app())


@pytest.fixture()
def fetched(monkeypatch, short):
    """A site whose every episode is the short clip."""

    def resolve(self, cand, providers):
        return StreamSource(url="https://h/v.mp4", referer="", provider=cand.provider)

    def download(source, path, **kw):
        shutil.copy(short, path)
        return True

    monkeypatch.setattr(worker, "download", download)
    monkeypatch.setattr(
        "sestudio.sites.base.ContentSite.resolve_candidate", resolve, raising=False
    )


def item(name="S01E01 - One.mp4", fps=60, height=0, **kw) -> dict:
    return {
        "embed_url": "https://x/e", "provider": "uqload", "episode_name": name,
        "series_name": "Show", "season": 1, "lang": "vf",
        "all_providers": {"uqload": "https://x/e"},
        "improve": {"fps": fps, "height": height}, **kw,
    }  # fmt: skip


def job(client, job_id: str) -> dict:
    return next(j for j in client.get("/api/downloads").json() if j["id"] == job_id)


def until(client, job_id: str, *, status="done", phase=None, within=30) -> dict:
    end = time.time() + within
    while time.time() < end:
        found = job(client, job_id)
        if found["status"] == status and phase in (None, found["phase"]):
            return found
        assert found["status"] != "failed" or status == "failed", found
        time.sleep(0.03)
    raise AssertionError(found)


def files(folder: Path) -> list[str]:
    return sorted(p.name for p in folder.rglob("*") if p.is_file())


def test_an_episode_on_disk_gets_an_improved_one_beside_it(client, root, short):
    folder = root / "Show" / "Season 01" / "VF"
    folder.mkdir(parents=True)
    original = Path(shutil.copy(short, folder / "S01E01 - One.mp4"))
    before = original.read_bytes()
    key = "Show/Season 01/VF/S01E01 - One.mp4"
    library.set_downloaded_file(key, {"series_name": "Show!", "poster_url": "p"})

    asked = item(original=key)
    [queued] = client.post("/api/downloads", json=[asked]).json()
    assert queued["episode_name"] == "S01E01 - One (60 fps AI).mp4"
    assert queued["improve"] == {"fps": 60, "height": 0, "speed": 1}
    done = until(client, queued["id"])
    assert done["progress"] == 100

    assert files(root) == ["S01E01 - One (60 fps AI).mp4", "S01E01 - One.mp4"]
    assert original.read_bytes() == before
    kept = library.downloaded_files()
    assert kept["Show/Season 01/VF/S01E01 - One (60 fps AI).mp4"]["poster_url"] == "p"
    # Again: it exists, and says so; another rate does not.
    assert client.post("/api/downloads/check", json=[asked]).json() == [
        "S01E01 - One.mp4"
    ]
    assert client.post("/api/downloads", json=[asked]).json()[0]["status"] == "skipped"
    assert client.post("/api/downloads/check", json=[item(fps=120)]).json() == []


def test_one_not_on_disk_is_fetched_apart_and_only_the_new_one_stays(
    client, root, fetched, tmp_path
):
    [queued] = client.post("/api/downloads", json=[item(height=144)]).json()
    until(client, queued["id"])
    folder = root / "Show" / "Season 01" / "VF"
    assert files(root) == ["S01E01 - One (60 fps AI, 144p).mp4"]
    assert downloaded.tracks_of(folder / files(root)[0]).ai_fps == 60
    assert not list(tmp_path.glob("sestudio-improve-*"))


def test_for_this_device_nothing_reaches_the_library(client, root, fetched):
    [queued] = client.post("/api/downloads", json=[item(to_device=True)]).json()
    until(client, queued["id"])
    got = client.get(f"/api/downloads/{queued['id']}/file")
    assert (
        "S01E01%20-%20One%20%2860%20fps%20AI%29.mp4"
        in got.headers["content-disposition"]
    )
    assert got.headers["content-type"] == "video/mp4" and len(got.content) > 1000
    assert files(root) == []


def test_nothing_to_change_saves_the_original_and_says_so(client, root, fetched):
    [queued] = client.post("/api/downloads", json=[item(fps=0, height=720)]).json()
    done = until(client, queued["id"])
    assert "original" in done["detail"]
    assert files(root) == ["S01E01 - One.mp4"]


def test_they_run_one_at_a_time_and_a_waiting_one_can_be_cancelled(
    client, root, fetched, monkeypatch, tmp_path
):
    at_work, let_go, peak = [], threading.Event(), []

    def make(file, out, work, step):
        at_work.append(out.name)
        peak.append(len(at_work))
        while not let_go.wait(0.02):
            if not step(0.5):
                at_work.pop()
                return None
        out.write_bytes(b"x" * 10)
        at_work.pop()
        return []

    monkeypatch.setattr(improve, "make", make)
    jobs = client.post(
        "/api/downloads", json=[item(f"S01E0{n} - E.mp4") for n in (1, 2, 3)]
    ).json()
    ids = [j["id"] for j in jobs]
    end = time.time() + 10
    while time.time() < end:
        phases = sorted(job(client, i)["phase"] for i in ids)
        if phases == ["improving", "waiting", "waiting"]:
            break
        time.sleep(0.02)
    assert phases == ["improving", "waiting", "waiting"]
    waiting = next(i for i in ids if job(client, i)["phase"] == "waiting")
    running = next(i for i in ids if job(client, i)["phase"] == "improving")
    assert len(list(tmp_path.glob("sestudio-improve-*"))) == 3

    client.delete(f"/api/downloads/{waiting}")
    assert len(list(tmp_path.glob("sestudio-improve-*"))) == 2  # at once
    client.delete(f"/api/downloads/{running}")
    last = next(i for i in ids if i not in (waiting, running))
    until(client, last, status="downloading", phase="improving")
    let_go.set()
    until(client, last)
    assert [job(client, i)["status"] for i in (waiting, running)] == ["cancelled"] * 2
    assert len(files(root)) == 1 and max(peak) == 1
    assert not list(tmp_path.glob("sestudio-improve-*"))


@pytest.mark.slow
def test_it_waits_while_someone_is_watching(client, root, fetched, monkeypatch):
    monkeypatch.setattr(interpolate, "_LIVE_GRACE", 0.2)
    with interpolate.live():
        [queued] = client.post("/api/downloads", json=[item()]).json()
        until(client, queued["id"], status="downloading", phase="paused")
        time.sleep(0.3)
        assert job(client, queued["id"])["phase"] == "paused"
    until(client, queued["id"])

    with interpolate.live():  # and is cancelled from there
        [queued] = client.post("/api/downloads", json=[item("S01E02 - B.mp4")]).json()
        until(client, queued["id"], status="downloading", phase="paused")
        client.delete(f"/api/downloads/{queued['id']}")
        time.sleep(0.6)
    assert files(root) == ["S01E01 - One (60 fps AI).mp4"]


def test_what_cannot_be_asked(client, root, monkeypatch):
    post = lambda x: client.post("/api/downloads", json=[x])  # noqa: E731
    assert post(item(fps=61)).status_code == 422
    assert post(item(fps=0)).status_code == 422
    assert "error" in post(item(original="No/such.mp4")).json()[0]
    assert "error" in post(item(original="../../etc/passwd")).json()[0]


def test_a_full_disk_fails_with_the_reason(client, root, fetched, monkeypatch):
    # Room to start with, none left once the original is here.
    monkeypatch.setattr(download_service, "MIN_FREE_BYTES", 10**18)
    monkeypatch.setattr(download_service, "download_root", _downloads)
    [queued] = client.post("/api/downloads", json=[item()]).json()
    failed = until(client, queued["id"], status="failed")
    assert "room" in failed["error"] and files(root) == []


def _downloads(cfg, storage_id=None) -> dict:
    return next(s for s in download_service.config_storages(cfg) if s["download"])


def test_an_mkv_stays_one_on_the_server_only():
    name = download_service.improved_name
    assert name("Film.mkv", (60, 720), keep_mkv=True) == "Film (60 fps AI, 720p).mkv"
    assert name("Film.mkv", (60, 720)) == "Film (60 fps AI, 720p).mp4"
    assert name("Mr. Film (60 fps AI).mp4", (0, 480)) == "Mr. Film (480p).mp4"
    assert name("E1. A title", (120, 0)) == "E1. A title (120 fps AI).mp4"


def test_options_say_how_long_a_file_takes_at_rates_too_slow_to_watch(
    client, root, monkeypatch
):
    clip(root / "Film.mp4", seconds=3)
    monkeypatch.setattr(interpolate, "costs", lambda: (1.0, 1.0))  # a slow GPU
    got = client.get(
        "/api/media/options", params={"url": "/api/downloaded/file?path=Film.mp4"}
    ).json()
    assert got["frame_rates"] == []
    assert got["drawable_rates"][:2] == [30, 60]
    assert len(got["file_speeds"]) == len(got["drawable_rates"])
    assert 0 < got["file_speeds"][1][0] < 2
    assert abs(got["length"] - 3) < 0.1


def test_a_server_without_a_gpu_never_measures_its_speed(
    client, root, short, monkeypatch
):
    """Measuring runs the model: minutes on a CPU, for an answer it has no use for."""
    shutil.copy(short, root / "Film.mp4")
    monkeypatch.setattr(interpolate, "status", lambda: {"gpu": False})
    measured: list[int] = []
    monkeypatch.setattr(interpolate, "costs", lambda: measured.append(1))
    got = client.get(
        "/api/media/options", params={"url": "/api/downloaded/file?path=Film.mp4"}
    ).json()
    assert got["file_speeds"] == [] and got["drawable_rates"] and not measured


def test_a_title_only_on_disk_can_be_checked_and_improved(client, root, short):
    """Opened from the library, it comes with no site and no host."""
    shutil.copy(short, root / "Film.mp4")
    asked = item("Film.mp4", original="Film.mp4", source="downloaded", season=0) | {
        "embed_url": "", "provider": "", "all_providers": {},
    }  # fmt: skip
    plain = {**asked, "improve": None}
    assert client.post("/api/downloads/check", json=[plain]).json() == ["Film.mp4"]
    assert client.post("/api/downloads/check", json=[asked]).json() == []
    [queued] = client.post("/api/downloads", json=[asked]).json()
    until(client, queued["id"])
    assert files(root) == ["Film (60 fps AI).mp4", "Film.mp4"]
    assert client.post("/api/downloads/check", json=[asked]).json() == ["Film.mp4"]


def test_a_slowed_file_is_named_for_its_speed_and_needs_a_known_one(
    client, root, short
):
    """docs/SPEC-slow-motion.md: a speed alone is a change worth a file."""
    shutil.copy(short, root / "Film.mp4")
    asked = item("Film.mp4", original="Film.mp4", source="downloaded", season=0)
    slowed = {**asked, "improve": {"fps": 0, "height": 0, "speed": 0.5}}
    for wrong in ({"speed": 0.3}, {"speed": 0}, {"speed": 1}):
        bad = {**asked, "improve": {"fps": 0, "height": 0, **wrong}}
        assert client.post("/api/downloads", json=[bad]).status_code == 422
    [queued] = client.post("/api/downloads", json=[slowed]).json()
    until(client, queued["id"])
    assert files(root) == ["Film (0.5x).mp4", "Film.mp4"]
    had = downloaded.duration_of(root / "Film.mp4")
    assert downloaded.duration_of(root / "Film (0.5x).mp4") == pytest.approx(
        2 * had, abs=0.2
    )


def test_a_season_is_improved_in_order(client, root, short, monkeypatch):
    monkeypatch.setattr(interpolate, "watched", lambda: True)  # none finishes
    names = [f"S01E{n:02} - x.mp4" for n in range(1, 9)]
    for name in names:
        shutil.copy(short, root / name)
    asked = [item(n, original=n) for n in names]
    queued = client.post("/api/downloads", json=asked).json()
    waiting = list(client.app.state.job_store._improving)
    assert waiting == [j["id"] for j in queued]
    for j in queued:
        client.delete(f"/api/downloads/{j['id']}")


@pytest.mark.slow
def test_it_waits_for_the_ai_to_set_itself_up(client, root, short, monkeypatch):
    shutil.copy(short, root / "Film.mp4")
    now: dict = {"preparing": True}
    monkeypatch.setattr(interpolate, "status", lambda: dict(now))

    def ask():
        [queued] = client.post(
            "/api/downloads", json=[item(original="Film.mp4")]
        ).json()
        return queued["id"]

    first = ask()
    time.sleep(0.3)
    assert job(client, first)["phase"] == "waiting"
    client.delete(f"/api/downloads/{first}")
    until(client, first, status="cancelled", within=3)
    second = ask()
    now.clear()
    now["disabled"] = True
    assert "Settings" in until(client, second, status="failed")["error"]
    now.clear()
    now["gpu"] = True
    until(client, ask())
