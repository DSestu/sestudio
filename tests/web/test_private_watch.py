"""Watching, Home and downloading privately (SPEC-private-mode PR 4)."""

# ruff: noqa: F401, F811 - the fixtures come from test_private_storages

from __future__ import annotations

import hashlib
import sqlite3
import time
from pathlib import Path

from pytest_httpx import HTTPXMock

from sestudio import library, private, tmdb, tv_encode
from sestudio.web.routes import home

from .conftest import FakeSite
from .test_private_storages import _session, c, folder
from .test_tmdb import DETAIL, SEARCH, _detail_payload

KEY = "Zebra Heist|S0|E1"
ENTRY = {
    "series": "Zebra Heist",
    "season": 1,
    "number": 1,
    "title": "Zebra Pilot",
    "position": 300,
    "duration": 1000,
    "watched": False,
    "updatedAt": 2000,
    "private": True,
}


def _put(c, key=KEY, **over):
    return c.put(f"/api/private/watch/{key}", json={**ENTRY, **over})


def _db_bytes(tmp_path: Path) -> bytes:
    db = tmp_path / "library.db"
    conn = sqlite3.connect(db)
    conn.execute("PRAGMA wal_checkpoint(TRUNCATE)")
    conn.execute("VACUUM")
    conn.close()
    return db.read_bytes()


# --- watch progress ---------------------------------------------------------


def test_private_watch_needs_a_session(c):
    r = _put(c)
    assert r.status_code == 401 and r.json() == {"detail": "no"}
    assert c.delete(f"/api/private/watch/{KEY}").status_code == 401


def test_private_watch_shows_only_with_a_session(c, tmp_path):
    _session(c)
    assert _put(c).status_code == 200
    assert KEY in c.get("/api/library").json()["watch"]
    followed = home._followed(True)
    assert any("zebra heist" in name.lower() for name in followed)

    c.cookies.clear()
    assert KEY not in c.get("/api/library").json()["watch"]
    assert not any("zebra" in name.lower() for name in home._followed(False))
    assert c.get("/api/home/upcoming").json() == {"episodes": []}
    assert c.get("/api/home/foryou").status_code == 200

    blob = _db_bytes(tmp_path)
    assert b"Zebra" not in blob and KEY.encode() not in blob


def test_private_watch_is_last_write_wins_and_deletable(c):
    _session(c)
    _put(c, position=500, updatedAt=3000)
    _put(c, position=10, updatedAt=1000)  # stale: ignored
    assert c.get("/api/library").json()["watch"][KEY]["position"] == 500
    _put(c, position=600, updatedAt=3000)  # same stamp: the later write wins
    assert c.get("/api/library").json()["watch"][KEY]["position"] == 600
    assert c.delete(f"/api/private/watch/{KEY}").status_code == 200
    assert KEY not in c.get("/api/library").json()["watch"]


# --- downloads into a private storage -----------------------------------------


def _private_storage(c, folder) -> dict:
    r = c.post(
        "/api/private/storages",
        json={"kind": "folder", "roles": ["video"], "path": str(folder)},
    )
    assert r.status_code == 200, r.text
    return r.json()


def _item(storage_id: str | None) -> dict:
    return {
        "embed_url": "https://fake.example/e1",
        "provider": "direct",
        "episode_name": "Zebra Episode One",
        "series_name": "Zebra Series",
        "season": 1,
        "lang": "vf",
        "source": "fake",
        "storage": storage_id,
    }


def test_download_to_a_private_storage(c, folder, tmp_path, monkeypatch):
    def fake_download(source, output_path, **kwargs):
        output_path.write_bytes(b"video")
        return True

    monkeypatch.setattr("sestudio.web.worker.download", fake_download)
    c.app.state.sites["fake"] = FakeSite()
    _session(c)
    sid = _private_storage(c, folder)["id"]

    # No session: a private id is an unknown id. A public id is refused too.
    c.cookies.clear()
    assert c.post("/api/downloads", json=[_item(sid)]).status_code == 400
    assert c.post("/api/downloads", json=[_item("local")]).status_code == 400

    _session(c)
    r = c.post("/api/downloads", json=[_item(sid)])
    assert r.status_code == 200, r.text
    job_id = r.json()[0]["id"]
    for _ in range(100):
        row = next(j for j in c.get("/api/downloads").json() if j["id"] == job_id)
        if row["status"] == "done":
            break
        time.sleep(0.05)
    assert row["status"] == "done"
    assert any(folder.rglob("*Zebra Episode One*"))

    # Its row is hidden from a client with no session, and cannot be touched.
    c.cookies.clear()
    assert c.get("/api/downloads").json() == []
    assert c.delete(f"/api/downloads/{job_id}").status_code == 404
    assert c.get(f"/api/downloads/{job_id}/file").status_code == 404

    # Its record is in the store, not in library.db.
    assert any(k.startswith(f"{sid}:") for k in private.downloaded())
    assert not any(k.startswith(f"{sid}:") for k in library.downloaded_files())
    assert b"Zebra" not in _db_bytes(tmp_path)


# --- cache names -------------------------------------------------------------


def test_cache_key_hides_a_private_path_and_keeps_a_public_one(c, folder, tmp_path):
    _session(c)
    sid = _private_storage(c, folder)["id"]
    public = "Show/Season 01/x.mp4"
    secret = f"{sid}:Zebra Heist/x.mp4"
    assert private.cache_key(public) == public
    assert private.cache_key(secret) != secret
    assert private.cache_key(secret) == private.cache_key(secret)
    assert "Zebra" not in private.cache_key(secret)

    f = tmp_path / "x.mp4"
    f.write_bytes(b"v")
    stat = f.stat()
    old = hashlib.sha1(
        f"{public}|{int(stat.st_mtime)}|{stat.st_size}".encode()
    ).hexdigest()
    assert tv_encode._thumb_path(f, public).stem == old  # existing caches stay valid
    assert tv_encode._thumb_path(f, secret).stem != tv_encode._thumb_path(f, "z").stem


# --- TMDB --------------------------------------------------------------------


def test_tmdb_is_not_persisted_while_a_session_is_live(
    c,
    tmp_path,
    monkeypatch,
    httpx_mock: HTTPXMock,
):
    monkeypatch.setenv("TMDB_API_KEY", "test-key")
    tmdb.clear_cache()
    cache = tmp_path / "tmdb_cache.json"
    httpx_mock.add_response(
        url=SEARCH, json={"results": [{"id": 42}]}, is_reusable=True
    )
    httpx_mock.add_response(url=DETAIL, json=_detail_payload(), is_reusable=True)

    _session(c)
    assert (
        c.get("/api/tmdb/enrich", params={"title": "Zebra Secret"}).status_code == 200
    )
    # Served from memory the second time, still without a request.
    n = len(httpx_mock.get_requests())
    c.get("/api/tmdb/enrich", params={"title": "Zebra Secret"})
    assert len(httpx_mock.get_requests()) == n
    tmdb.flush_cache()
    assert not cache.exists() or b"zebra secret" not in cache.read_bytes().lower()

    # Without a session it is kept as before, and the private one never joins it.
    c.cookies.clear()
    private._sessions.clear()
    c.get("/api/tmdb/enrich", params={"title": "Plain Title"})
    tmdb.flush_cache()
    blob = cache.read_bytes().lower()
    assert b"plain title" in blob and b"zebra secret" not in blob
