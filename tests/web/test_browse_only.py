# ruff: noqa: F811  (imported fixtures are used as arguments)
"""Browse-only storages (SPEC-browse-only PR 1): never scanned, listed one folder at a
time."""

from __future__ import annotations

from pathlib import Path

from fastapi.testclient import TestClient

from sestudio import private, storage, transfers

from .test_private_storages import (  # noqa: F401  (fixtures)
    FILE,
    LABEL,
    _add_public,
    _session,
    c,
    folder,
)


def _kept(s: dict) -> Path:
    return storage._list_file(s["id"])


def _titled(c: TestClient) -> list[str]:
    return [f["path"] for t in c.get("/api/downloaded").json() for f in t["files"]]


def test_patch_toggles_and_the_list_shows_it(c, folder):
    s = _add_public(c, folder)
    assert s["browse_only"] is False
    r = c.patch(f"/api/storages/{s['id']}", json={"browse_only": True})
    assert r.status_code == 200 and r.json()["browse_only"] is True
    rows = {x["id"]: x for x in c.get("/api/storages").json()}
    assert rows[s["id"]]["browse_only"] is True
    c.patch(f"/api/storages/{s['id']}", json={"browse_only": False})
    assert c.get("/api/storages").json()[-1]["browse_only"] is False


def test_turning_it_on_deletes_the_kept_listing_and_nothing_recreates_it(c, folder):
    s = _add_public(c, folder)
    assert _titled(c)
    assert _kept(s).exists()
    c.patch(f"/api/storages/{s['id']}", json={"browse_only": True})
    assert not _kept(s).exists()
    assert c.get("/api/downloaded").status_code == 200
    assert not _kept(s).exists()


def test_a_browse_only_storage_holds_no_title_and_unticking_brings_them_back(c, folder):
    s = _add_public(c, folder)
    assert _titled(c)
    c.patch(f"/api/storages/{s['id']}", json={"browse_only": True})
    assert _titled(c) == []
    assert storage.files_of(storage.get(s["id"])) == []
    c.patch(f"/api/storages/{s['id']}", json={"browse_only": False})
    assert _titled(c) == [f"{s['id']}:Zebra Heist/{FILE}"]


def test_browse_lists_one_level_in_natural_order(c, tmp_path):
    root = tmp_path / "films"
    (root / "Season 10").mkdir(parents=True)
    (root / "Season 2" / "deep").mkdir(parents=True)
    (root / "Season 2" / "deep" / "x.mkv").write_bytes(b"x")
    (root / ".hidden").mkdir()
    for name, size in (
        ("e10.mkv", 3),
        ("E2.mp4", 5),
        ("e3.MP3", 4),
        ("notes.txt", 1),
        (".h.mp4", 1),
    ):
        (root / name).write_bytes(b"." * size)
    s = _add_public(c, root)
    body = c.get(f"/api/storages/{s['id']}/browse").json()
    assert body["folders"] == ["Season 2", "Season 10"]
    assert [(f["name"], f["size"], f["path"]) for f in body["files"]] == [
        ("E2.mp4", 5, "E2.mp4"),
        ("e3.MP3", 4, "e3.MP3"),
        ("e10.mkv", 3, "e10.mkv"),
    ]
    assert body["files"][0]["mtime"] > 0
    assert [f.get("kind") for f in body["files"]] == [None, "audio", None]
    season = c.get(
        "/api/downloaded/folder-season", params={"storage": s["id"], "path": ""}
    ).json()
    assert [e["path"] for e in season["episodes"]] == ["E2.mp4", "e10.mkv"]
    inner = c.get(f"/api/storages/{s['id']}/browse", params={"path": "Season 2/deep"})
    assert inner.json()["files"][0]["path"] == "Season 2/deep/x.mkv"


def test_browse_refuses_dotdot_and_unknown_and_offline(c, folder, tmp_path):
    s = _add_public(c, folder)
    r = c.get(f"/api/storages/{s['id']}/browse", params={"path": "../x"})
    assert r.status_code == 400
    assert c.get("/api/storages/nope/browse").status_code == 400
    import shutil

    shutil.rmtree(folder)
    storage._state.clear()
    r = c.get(f"/api/storages/{s['id']}/browse")
    assert r.status_code == 409 and r.json()["detail"] == "offline"


def test_private_browse_only_needs_a_session_and_is_the_default(c, folder):
    _session(c)
    r = c.post(
        "/api/private/storages",
        json={
            "kind": "folder",
            "roles": ["video"],
            "path": str(folder),
            "label": LABEL,
        },
    )
    assert r.status_code == 200, r.text
    s = r.json()
    assert s["browse_only"] is True
    assert c.get(f"/api/storages/{s['id']}/browse").status_code == 200
    assert "Zebra Heist" in c.get(f"/api/storages/{s['id']}/browse").json()["folders"]
    assert _titled(c) == []
    off = c.post(
        "/api/private/storages",
        json={
            "kind": "folder",
            "roles": ["video"],
            "path": str(folder),
            "browse_only": False,
        },
    )
    assert off.json()["browse_only"] is False
    c.cookies.clear()
    unknown = c.get("/api/storages/nope/browse")
    gone = c.get(f"/api/storages/{s['id']}/browse")
    assert gone.status_code == unknown.status_code
    assert gone.json()["detail"].replace(s["id"], "nope") == unknown.json()["detail"]


def test_private_toggle_drops_its_kept_listing(c, folder):
    _session(c)
    s = c.post(
        "/api/private/storages",
        json={
            "kind": "folder",
            "roles": ["video"],
            "path": str(folder),
            "browse_only": False,
        },
    ).json()
    assert _titled(c)
    assert s["id"] in private.load()["listings"]
    assert (
        c.patch(f"/api/storages/{s['id']}", json={"browse_only": True}).status_code
        == 200
    )
    assert _titled(c) == []
    assert s["id"] not in private.load()["listings"]


def test_an_unsupported_kind_refuses_it(c):
    r = c.post(
        "/api/storages",
        json={
            "kind": storage.REMOTE,
            "roles": ["video"],
            "url": "http://x.test",
            "token": "t",
            "browse_only": True,
        },
    )
    assert r.status_code == 400
    assert transfers.Offline.__mro__[1] is transfers.Invalid
    s = storage.add(storage.REMOTE, ["video"], url="http://x.test", token="t")
    r = c.patch(f"/api/storages/{s['id']}", json={"browse_only": True})
    assert r.status_code == 400
