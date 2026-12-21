# ruff: noqa: F811  (imported fixtures are used as arguments)
"""Folder seasons (SPEC-browse-only PR 2): any folder plays as one season."""

from __future__ import annotations

from .test_private_storages import (  # noqa: F401  (fixtures)
    _add_public,
    _make_private,
    _session,
    c,
    folder,
)


def _season(c, s, path=""):
    return c.get(
        "/api/downloaded/folder-season", params={"storage": s["id"], "path": path}
    )


def _browse_only(c, tmp_path, names):
    root = tmp_path / "shows"
    root.mkdir()
    for n in names:
        (root / n).write_bytes(b"BYTES-" + n.encode())
    s = _add_public(c, root)
    c.patch(f"/api/storages/{s['id']}", json={"browse_only": True})
    return s


def test_natural_order_shape_and_subfolders_ignored(c, tmp_path):
    s = _browse_only(c, tmp_path, ["ep 10.mkv", "ep 2.mkv", "ep 1.mp4", "notes.txt"])
    (tmp_path / "shows" / "sub").mkdir()
    (tmp_path / "shows" / "sub" / "deep.mkv").write_bytes(b"x")
    body = _season(c, s).json()
    assert {k: v for k, v in body.items() if k != "episodes"} == {
        "season": 1,
        "is_film": False,
        "available_langs": [],
        "source": "downloaded",
        "provider_order": [],
    }
    eps = body["episodes"]
    assert [(e["number"], e["title"], e["filename"]) for e in eps] == [
        (1, "ep 1", "ep 1.mp4"),
        (2, "ep 2", "ep 2.mkv"),
        (3, "ep 10", "ep 10.mkv"),
    ]
    assert eps[0] == {
        "number": 1,
        "title": "ep 1",
        "filename": "ep 1.mp4",
        "providers": [],
        "embed_urls": {},
        "langs": [],
        "path": "ep 1.mp4",
        "storage": s["id"],
    }


def test_ia_and_plain_copies_are_both_episodes(c, tmp_path):
    s = _browse_only(c, tmp_path, ["a.mkv", "a.ia.mkv"])
    names = [e["filename"] for e in _season(c, s).json()["episodes"]]
    assert names == ["a.ia.mkv", "a.mkv"]


def test_inner_folder_and_empty_folder(c, tmp_path):
    s = _browse_only(c, tmp_path, [])
    (tmp_path / "shows" / "S1").mkdir()
    (tmp_path / "shows" / "S1" / "e1.mkv").write_bytes(b"x")
    r = _season(c, s)
    assert r.status_code == 404 and r.json()["detail"] == "No videos in that folder"
    assert _season(c, s, "S1").json()["episodes"][0]["path"] == "S1/e1.mkv"


def test_300_files(c, tmp_path):
    s = _browse_only(c, tmp_path, [f"e{i}.mkv" for i in range(300)])
    eps = _season(c, s).json()["episodes"]
    assert len(eps) == 300 and eps[-1]["title"] == "e299" and eps[-1]["number"] == 300


def test_private_without_session_is_an_unknown_id_and_opens_with_one(c, folder):
    s = _make_private(c, folder)
    gone = c.get("/api/downloaded/folder-season", params={"storage": s["id"][::-1]})
    hidden = _season(c, s, "Zebra Heist")
    assert hidden.status_code == gone.status_code
    assert hidden.text.replace(s["id"], "X") == gone.text.replace(s["id"][::-1], "X")
    _session(c)
    assert _season(c, s, "Zebra Heist").status_code == 200


def test_a_browse_only_file_streams(c, tmp_path):
    s = _browse_only(c, tmp_path, ["a.mkv"])
    r = c.get("/api/downloaded/file", params={"path": "a.mkv", "storage": s["id"]})
    assert r.status_code == 200 and r.content == b"BYTES-a.mkv"
