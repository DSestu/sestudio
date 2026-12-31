"""Watching, Home and downloading privately (SPEC-private-mode PR 4)."""

# ruff: noqa: F401, F811 - the fixtures come from test_private_storages

from __future__ import annotations

import sqlite3
import time
from pathlib import Path

import pytest
from pytest_httpx import HTTPXMock

from sestudio import lengths, library, private, tmdb, tv_encode
from sestudio.web.routes import home

from tests.conftest import make_clip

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
    # Unlocked too: every followed name is asked of TMDB (SPEC-media §8).
    assert not any("zebra" in name.lower() for name in home._followed())

    c.cookies.clear()
    assert KEY not in c.get("/api/library").json()["watch"]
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


def _private_storage_open(c, folder) -> dict:
    """A private storage that is listed, not only browsed, in an open session."""
    _session(c)
    r = c.post(
        "/api/private/storages",
        json={
            "kind": "folder",
            "roles": ["video"],
            "path": str(folder),
            "browse_only": False,
        },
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

    still = tv_encode._still_path(secret, 1.0, 1)
    assert still != tv_encode._still_path("z", 1.0, 1)
    assert still.suffix == ".bin"  # sealed: see the test below


@pytest.mark.parametrize("picture", ["thumb", "frames"])
def test_a_private_still_is_sealed_and_never_kept_by_the_browser(
    c, folder, tmp_path, picture
):
    clip = folder / "Zebra Heist" / "clip.mp4"
    clip.parent.mkdir(parents=True, exist_ok=True)
    make_clip(clip)
    s = _private_storage_open(c, folder)
    ask = {"path": f"{s['id']}:Zebra Heist/clip.mp4"}
    for _ in range(200):
        r = c.get(f"/api/downloaded/{picture}", params=ask)
        if r.status_code == 200:
            break
        time.sleep(0.05)
    assert r.content[:3] == b"\xff\xd8\xff"
    assert r.headers["cache-control"] == "no-store"
    kept = list((tmp_path / "thumbs").iterdir())
    assert len(kept) == 1
    assert b"JFIF" not in kept[0].read_bytes()
    assert not kept[0].read_bytes().startswith(b"\xff\xd8\xff")
    # Its length was read for it, and is kept without its name.
    assert lengths.known() and b"Zebra" not in _db_bytes(tmp_path)
    # Locked, the picture is nobody's; and the browser drops what it kept, on the
    # request the page does not wait for.
    assert "clear-site-data" not in c.post("/api/private/lock").headers
    r = c.post("/api/private/lock?wipe=true")
    assert r.headers["clear-site-data"] == '"cache"'
    c.cookies.clear()
    assert c.get(f"/api/downloaded/{picture}", params=ask).status_code == 404


def test_the_listing_marks_what_only_a_private_storage_holds(c, folder, tmp_path):
    (folder / "Zebra Heist (2001).mp4").write_bytes(b"x")
    _private_storage_open(c, folder)
    titles = c.get("/api/downloaded").json()
    assert [t.get("private") for t in titles if "Zebra" in t["series"]] == [True, True]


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
