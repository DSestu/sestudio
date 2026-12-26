"""The library shows at once, whatever the disk does (docs/SPEC-media.md §3)."""

from __future__ import annotations

import threading
import time

import pytest
from fastapi.testclient import TestClient

from sestudio import downloaded, storage
from sestudio.config import load_config, save_config
from sestudio.web.app import create_app


@pytest.fixture()
def out(tmp_path, monkeypatch):
    monkeypatch.setenv("SESTUDIO_CONFIG", str(tmp_path / "config.json"))
    monkeypatch.setenv("SESTUDIO_DB", str(tmp_path / "library.db"))
    folder = tmp_path / "out"
    folder.mkdir()
    cfg = load_config()
    cfg.output_root = str(folder)
    cfg.allow_file_deletion = True
    save_config(cfg)
    (folder / "One (2001).mp4").write_bytes(b"x")
    (folder / "Two (2002).mp4").write_bytes(b"x")
    restart()
    yield folder
    restart()


def restart() -> None:
    downloaded.invalidate()
    storage._lists.clear()
    storage._state.clear()


@pytest.fixture()
def c(out):
    return TestClient(create_app())


@pytest.fixture()
def asleep(monkeypatch):
    """A disk that takes until `.set()` to be read, as one that spins up does."""
    awake = threading.Event()
    real = downloaded._walk

    def walk(root, depth=0):
        if not depth:  # one folder read after a change is not a walk
            awake.wait(10)
        yield from real(root, depth)

    monkeypatch.setattr(downloaded, "_walk", walk)
    monkeypatch.setattr(storage, "GRACE", 0.05)
    yield awake
    awake.set()


def names(r) -> set[str]:
    return {f["path"] for t in r.json() for f in t["files"]}


def fresh(c):
    for _ in range(200):
        r = c.get("/api/downloaded")
        if r.headers["X-Listing"] == "fresh":
            return r
        time.sleep(0.02)
    raise AssertionError("never fresh")


def test_a_sleeping_disk_is_answered_from_the_last_listing(c, out, asleep):
    asleep.set()
    known = names(fresh(c))
    assert len(known) == 2
    asleep.clear()
    restart()
    (out / "Three (2003).mp4").write_bytes(b"x")

    r = c.get("/api/downloaded")
    assert r.headers["X-Listing"] == "checking"
    assert names(r) == known  # kept over the restart, without the disk
    asleep.set()
    assert len(names(fresh(c))) == 3


def test_the_first_run_says_it_is_still_reading(c, asleep):
    r = c.get("/api/downloaded")
    assert (r.json(), r.headers["X-Listing"]) == ([], "checking")
    asleep.set()
    assert len(names(fresh(c))) == 2


def test_a_deleted_file_never_comes_back_while_the_disk_is_read(c, out, asleep):
    asleep.set()
    fresh(c)
    asleep.clear()
    downloaded.invalidate()
    assert c.get("/api/downloaded").headers["X-Listing"] == "checking"
    # The walk now running began before the delete.
    assert c.delete("/api/downloaded/file?path=One (2001).mp4").status_code == 200
    assert names(c.get("/api/downloaded")) == {"Two (2002).mp4"}
    asleep.set()
    assert names(fresh(c)) == {"Two (2002).mp4"}


def test_a_finished_download_is_listed_before_the_disk_is_read(c, out, asleep):
    asleep.set()
    fresh(c)
    asleep.clear()
    new = out / "Show" / "Season 01" / "VF" / "S01E01 - Pilot.mp4"
    new.parent.mkdir(parents=True)
    new.write_bytes(b"x")
    storage.wrote(new)
    r = c.get("/api/downloaded")
    assert r.headers["X-Listing"] == "checking"
    assert "Show/Season 01/VF/S01E01 - Pilot.mp4" in names(r)
    storage.wrote(out.parent / "elsewhere.mp4")  # a device download: not ours to list


def test_a_storage_away_keeps_its_last_listing(c, out, monkeypatch):
    known = names(fresh(c))
    storage.invalidate()
    monkeypatch.setattr(storage, "online", lambda s: False)
    r = c.get("/api/downloaded")
    assert (names(r), r.headers["X-Listing"]) == (known, "fresh")
