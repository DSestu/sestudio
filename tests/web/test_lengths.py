"""Lengths of videos: read in the background, kept, and private ones nameless
(docs/SPEC-media.md §5)."""

from __future__ import annotations

import time

import pytest
from fastapi.testclient import TestClient

from sestudio import downloaded, lengths, library
from sestudio.config import load_config, save_config
from sestudio.web.app import create_app
from tests.conftest import make_clip


@pytest.fixture()
def out(tmp_path, monkeypatch):
    monkeypatch.setenv("SESTUDIO_CONFIG", str(tmp_path / "config.json"))
    monkeypatch.setenv("SESTUDIO_DB", str(tmp_path / "library.db"))
    library.reset_connection()
    folder = tmp_path / "out"
    (folder / "Show").mkdir(parents=True)
    cfg = load_config()
    cfg.output_root = str(folder)
    save_config(cfg)
    make_clip(folder / "Show" / "a.mp4", 9)
    (folder / "Show" / "broken.mp4").write_bytes(b"not a video")
    make_clip(folder / "loose.mp4", 3)
    downloaded.invalidate()
    monkeypatch.setattr(lengths, "_start", REAL_START)
    monkeypatch.setattr(lengths, "_PAUSE", 0.02)
    monkeypatch.setattr(lengths, "_played", float("-inf"))
    monkeypatch.setattr(lengths, "_failed", set())
    yield folder
    lengths._rest.clear()
    lengths._asked.clear()
    library.reset_connection()


REAL_START = lengths._start


@pytest.fixture()
def c(out):
    return TestClient(create_app())


def listed(c) -> dict[str, float | None]:
    return {
        f["path"]: f.get("duration")
        for t in c.get("/api/downloaded").json()
        for f in t["files"]
    }


def until(ask, done, tries=300):
    for _ in range(tries):
        got = ask()
        if done(got):
            return got
        time.sleep(0.02)
    raise AssertionError(got)


def test_the_library_is_read_once_when_nothing_plays(c, monkeypatch):
    lengths.playing()
    listed(c)
    time.sleep(0.3)
    assert listed(c) == {"Show/a.mp4": None, "Show/broken.mp4": None, "loose.mp4": None}

    monkeypatch.setattr(lengths, "_played", float("-inf"))
    got = until(lambda: listed(c), lambda d: None not in d.values())
    assert got["Show/a.mp4"] == pytest.approx(9, abs=0.3)
    assert got["Show/broken.mp4"] == 0  # does not say: not asked again

    downloaded._reports.clear()
    monkeypatch.setattr(downloaded, "duration_of", lambda f: 1 / 0)
    assert listed(c) == got  # kept, not read again


def test_an_open_folder_is_read_even_while_something_plays(c):
    lengths.playing()

    def ask():
        return c.get(
            "/api/downloaded/lengths", params={"storage": "local", "path": "Show"}
        ).json()

    listed(c)
    got = until(ask, lambda r: len(r["lengths"]) == r["total"])
    assert got["total"] == 2
    assert got["lengths"]["Show/a.mp4"] == pytest.approx(9, abs=0.3)
    assert listed(c)["loose.mp4"] is None  # the rest still waits


def test_an_unknown_storage_has_none(c):
    r = c.get("/api/downloaded/lengths", params={"storage": "nope"})
    assert r.status_code == 404
