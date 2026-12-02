"""Heavier scans (audit P5): counted by the expensive call, not by the clock."""

from __future__ import annotations

import json
import os
import subprocess
import threading
import time

import numpy as np
import pytest

from sestudio import downloaded, library, storage
from sestudio.config import load_config, save_config
from sestudio.music import store
from sestudio.music.analysis import RawAnalysis

REPORT = (
    b"  Metadata:\n    artist          : Emperor\n    title           : Sunder\n"
    b"    album           : Anthems\n    genre           : Metal\n"
    b"  Duration: 00:03:00.00, start: 0.0, bitrate: 128 kb/s\n"
)


def restart() -> None:
    """What a new process starts without: every in-memory cache."""
    with downloaded._lock:
        downloaded._cache.clear()
        downloaded._seeded.clear()
    downloaded._audio_infos.clear()
    downloaded._audio_genres.clear()
    downloaded._reports.clear()
    storage._lists.clear()


@pytest.fixture()
def music(tmp_path, monkeypatch):
    monkeypatch.setenv("SESTUDIO_CONFIG", str(tmp_path / "config.json"))
    out = tmp_path / "out"
    out.mkdir()
    cfg = load_config()
    cfg.output_root = str(out)
    save_config(cfg)
    for name in ("a.m4a", "b.m4a", "c.m4a"):
        (out / name).write_bytes(b"x" * 10)
    runs: list[list[str]] = []

    def fake_run(cmd, **kw):
        runs.append(cmd)
        return subprocess.CompletedProcess(cmd, 1, b"", REPORT)

    monkeypatch.setattr(downloaded.subprocess, "run", fake_run)
    restart()
    yield out, runs
    restart()


def local():
    return storage.get(storage.LOCAL)


def test_a_restart_does_not_probe_unchanged_tracks_again(music):
    _, runs = music
    first = storage.files_of(local())
    assert len(runs) == 3
    assert {f.genre for f in first} == {"Metal"}

    restart()
    second = storage.files_of(local())
    assert len(runs) == 3  # before the change: 6
    assert second == first


def test_a_changed_track_is_probed_again_and_the_rest_are_not(music):
    out, runs = music
    storage.files_of(local())
    restart()
    (out / "b.m4a").write_bytes(b"y" * 11)  # size changed
    storage.files_of(local())
    assert len(runs) == 4
    assert runs[-1][-1].replace("\\", "/").endswith("/b.m4a")


def test_a_changed_mtime_alone_is_probed_again(music):
    out, runs = music
    storage.files_of(local())
    restart()
    st = (out / "a.m4a").stat()
    os.utime(out / "a.m4a", (st.st_atime, st.st_mtime + 5))
    storage.files_of(local())
    assert len(runs) == 4


def test_a_listing_kept_without_genre_still_loads_and_is_read_again(music):
    _, runs = music
    storage.files_of(local())
    path = storage._list_file(storage.LOCAL)
    rows = json.loads(path.read_text("utf-8"))
    for r in rows:
        r.pop("genre")
    path.write_text(json.dumps(rows))
    assert [f.genre for f in storage._kept(storage.LOCAL)] == [None] * 3

    restart()
    files = storage.files_of(local())
    assert len(runs) == 6  # genre was never kept for these: read once more
    assert {f.genre for f in files} == {"Metal"}


def test_two_concurrent_first_scans_walk_once_and_neither_sees_nothing(
    music, monkeypatch
):
    out, _ = music
    walks = []
    real = downloaded._walk

    def slow_walk(root):
        walks.append(root)
        time.sleep(0.3)
        return real(root)

    monkeypatch.setattr(downloaded, "_walk", slow_walk)
    got: list[int] = []
    barrier = threading.Barrier(2)

    def call():
        barrier.wait()
        got.append(len(downloaded.scan(out)))

    threads = [threading.Thread(target=call) for _ in range(2)]
    for t in threads:
        t.start()
    for t in threads:
        t.join()
    assert len(walks) == 1  # before the change: 2
    assert got == [3, 3]


def test_a_scan_in_flight_hands_later_callers_the_previous_listing(music, monkeypatch):
    out, _ = music
    old = downloaded.scan(out)
    with downloaded._lock:  # expire it
        downloaded._cache[str(out)] = (time.monotonic() - 60, old)
    gate = threading.Event()
    real = downloaded._walk
    walks = []

    def walk(root):
        walks.append(1)
        gate.wait(5)
        return real(root)

    monkeypatch.setattr(downloaded, "_walk", walk)
    leader = threading.Thread(target=downloaded.scan, args=(out,))
    leader.start()
    while not walks:
        time.sleep(0.01)
    assert downloaded.scan(out) is old  # not blocked, and no second walk
    gate.set()
    leader.join()
    assert len(walks) == 1


def test_online_many_runs_the_probes_side_by_side(monkeypatch):
    storages = [{"id": f"s{i}", "kind": "folder", "path": "/x"} for i in range(6)]

    def slow(s):
        time.sleep(0.3)
        return {"state": "offline" if s["id"] == "s2" else "online", "since": None}

    monkeypatch.setattr(storage, "state", slow)
    t0 = time.monotonic()
    up = storage.online_many(storages)
    took = time.monotonic() - t0
    assert up == [True, True, False, True, True, True]  # order kept
    assert took < 0.9  # one after the other: 6 x 0.3 s = 1.8 s


def test_online_many_is_bounded(monkeypatch):
    live = peak = 0
    lock = threading.Lock()

    def probe(s):
        nonlocal live, peak
        with lock:
            live += 1
            peak = max(peak, live)
        time.sleep(0.05)
        with lock:
            live -= 1
        return {"state": "online", "since": None}

    monkeypatch.setattr(storage, "state", probe)
    storage.state_many([{"id": str(i)} for i in range(30)])
    assert peak <= storage.MAX_CHECKS


@pytest.fixture()
def analysed(tmp_path, monkeypatch):
    monkeypatch.setenv("SESTUDIO_CONFIG", str(tmp_path / "config.json"))
    monkeypatch.setattr(library, "_conn", None)
    raw = RawAnalysis(
        10.0, np.ones((8, 5), dtype=np.float32), np.ones(5, dtype=np.float32),
        0.1, 120.0, 0.0, 0.0, 0.5,
        extra={"genre": "Synth Pop"},
    )  # fmt: skip
    for i in range(3):
        store.save(f"t{i}", 1.0, 1, raw)
    yield raw
    monkeypatch.setattr(library, "_conn", None)


def _scans(monkeypatch) -> list[int]:
    """Counts the full-table genre scans `_spellings` makes."""
    n = [0]
    real = store._spellings

    def counting():
        before = store._spellings_cache
        out = real()
        if store._spellings_cache is not before:
            n[0] += 1
        return out

    monkeypatch.setattr(store, "_spellings", counting)
    return n


def test_spellings_scan_once_until_a_write(analysed, monkeypatch):
    n = _scans(monkeypatch)
    store.get(["t0"])
    store.get(["t1"])
    store.get(["t2"])
    assert n[0] == 1  # before the change: 3, a table scan per call


@pytest.mark.parametrize(
    "write",
    [
        lambda raw: store.set_genre("t0", "Synthpop"),
        lambda raw: store.set_mode("t0", "C", "major"),
        lambda raw: store.merge_extra("t0", {"genre": "Rock"}),
        lambda raw: store.set_extra("t0", {"genre": "Pop"}),
        lambda raw: store.save("t9", 1.0, 1, raw),
        lambda raw: store.forget(["t0"]),
    ],
    ids=["set_genre", "set_mode", "merge_extra", "set_extra", "save", "forget"],
)
def test_every_write_path_drops_the_cached_spellings(analysed, monkeypatch, write):
    n = _scans(monkeypatch)
    store.get(["t0"])
    assert n[0] == 1
    write(analysed)
    store.get(["t0"])
    assert n[0] == 2
