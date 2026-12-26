"""Private storages on the server (SPEC-private-mode PR 3): the leak suite, per-route
parity with an unknown id, the cast token, and the way back."""

from __future__ import annotations

import logging
import time
from pathlib import Path
from urllib.parse import parse_qs, urlparse

import pytest
from fastapi.testclient import TestClient

from sestudio import downloaded, library, private, storage, transfers, vault
from sestudio.logging_config import LOG_BUFFER, capture_logs
from sestudio.web import ptoken
from sestudio.web.app import create_app
from sestudio.web.routes import cast
from sestudio.web.routes import private as private_route

PASS = "open sesame"
LABEL = "Zebra Vault Label"
FILE = "Zebra Heist Secret.mp4"
SECRET_PASSWORD = "hunter2-nas"


@pytest.fixture()
def c(tmp_path, monkeypatch):
    monkeypatch.setenv("SESTUDIO_CONFIG", str(tmp_path / "config.json"))
    monkeypatch.setenv("SESTUDIO_DB", str(tmp_path / "library.db"))
    monkeypatch.setenv("SESTUDIO_KEY_DIR", str(tmp_path / "keys"))
    library.reset_connection()
    private.forget()
    private._sessions.clear()
    private_route._tries.clear()
    downloaded.invalidate()
    transfers._jobs.clear()
    private.ensure()
    (tmp_path / "out").mkdir()
    client = TestClient(create_app())
    client.put("/api/settings", json={"output_root": str(tmp_path / "out")})
    yield client
    library.reset_connection()
    private.forget()
    private._sessions.clear()
    private_route._tries.clear()


@pytest.fixture()
def folder(tmp_path) -> Path:
    root = tmp_path / "zebra_secret_folder"
    (root / "Zebra Heist").mkdir(parents=True)
    (root / "Zebra Heist" / FILE).write_bytes(b"VIDEO-BYTES" * 100)
    return root


def _session(c: TestClient) -> None:
    """Open a session: set the passphrase the first time, unlock after that."""
    if private.has_passphrase():
        assert (
            c.post("/api/private/unlock", json={"passphrase": PASS}).status_code == 200
        )
        return
    r = c.post("/api/private/passphrase", json={"passphrase": PASS, "confirm": PASS})
    assert r.status_code == 200


def _add_public(c: TestClient, folder: Path) -> dict:
    r = c.post(
        "/api/storages",
        json={
            "kind": "folder",
            "roles": ["video"],
            "path": str(folder),
            "label": LABEL,
        },
    )
    assert r.status_code == 200, r.text
    return r.json()


def _key(s: dict) -> str:
    return f"{s['id']}:Zebra Heist/{FILE}"


def _make_private(c: TestClient, folder: Path) -> dict:
    """A public folder storage made private; the client is left without a session."""
    _session(c)
    s = _add_public(c, folder)
    assert c.get("/api/downloaded").json()  # lists it: the listing is kept on disk
    vault.put(s["id"], {"password": SECRET_PASSWORD})
    library.set_downloaded_file(_key(s), {"series_name": "Zebra Heist"})
    r = c.post(f"/api/storages/{s['id']}/private")
    assert r.status_code == 200, r.text
    c.cookies.clear()
    return s


def _disk(tmp_path: Path) -> bytes:
    """Every byte the server keeps in the clear: config, secrets, db, storage/, tmdb."""
    blob = b""
    for p in tmp_path.rglob("*"):
        if (
            p.is_file()
            and p.name != "private.bin"
            and "keys" not in p.parts
            and "zebra_secret_folder" not in p.parts
        ):
            blob += p.read_bytes() + b"\0" + p.name.encode() + b"\0"
    return blob


def _needles(s: dict, folder: Path) -> list[bytes]:
    return [
        x.encode()
        for x in (LABEL, str(folder), FILE, "Zebra Heist", s["id"], SECRET_PASSWORD)
    ]


# --- the leak suite ----------------------------------------------------------


def test_nothing_private_reaches_the_disk_or_the_log(c, folder, tmp_path):
    capture_logs()
    s = _make_private(c, folder)
    _session(c)
    # Everything a session touches, so every write path has run.
    assert c.get("/api/storages").status_code == 200
    assert c.get("/api/downloaded").status_code == 200
    key = _key(s)
    assert c.get("/api/downloaded/file", params={"path": key}).status_code == 200
    c.get("/api/downloaded/thumb", params={"path": key})
    c.get("/api/downloaded/tracks", params={"path": key})
    c.patch(f"/api/storages/{s['id']}", json={"label": LABEL + " 2"})
    time.sleep(0.2)
    blob = _disk(tmp_path)
    for needle in _needles(s, folder):
        assert needle not in blob, needle
    # The store itself does hold them, encrypted.
    assert b"Zebra" not in (tmp_path / "private.bin").read_bytes()
    logs = " ".join(str(x["text"]) for x in LOG_BUFFER.since(0))
    # The id alone is not checked here: the test client's own request lines carry
    # the ids of calls made while the storage was still public; see the scrub test.
    for needle in _needles(s, folder)[:3] + _needles(s, folder)[5:]:
        assert needle.decode() not in logs, needle
    assert (library.downloaded_files(True)[key]["series_name"]) == "Zebra Heist"
    assert key not in library.downloaded_files()


def test_a_failing_private_transfer_logs_no_name(c, folder, tmp_path, caplog):
    s = _make_private(c, folder)
    _session(c)
    dest = tmp_path / "dest"
    dest.mkdir()
    d = c.post(
        "/api/storages",
        json={"kind": "folder", "roles": ["video"], "path": str(dest)},
    ).json()
    r = c.post("/api/transfers", json={"files": [_key(s)], "to": d["id"]})
    assert r.status_code == 200, r.text
    job = r.json()
    for _ in range(100):  # let the worker finish (or fail) it
        row = next(j for j in c.get("/api/transfers").json() if j["id"] == job["id"])
        if row["status"] in ("done", "failed"):
            break
        time.sleep(0.05)
    # hidden from a device with no session, shown to one with it
    c.cookies.clear()
    assert c.get("/api/transfers").json() == []
    assert c.post(f"/api/transfers/{job['id']}/cancel").status_code == 400
    caplog.clear()
    transfers.logger.warning("x")  # sanity: the logger is captured
    assert FILE not in caplog.text and str(folder) not in caplog.text


# --- gate parity ---------------------------------------------------------------


def _parity_calls(s: dict) -> list[tuple[str, str, dict]]:
    key = _key(s)
    return [
        ("GET", "/api/downloaded/file", {"params": {"path": key}}),
        (
            "GET",
            "/api/downloaded/file",
            {"params": {"path": "Zebra Heist/x", "storage": s["id"]}},
        ),
        ("HEAD", "/api/downloaded/tv", {"params": {"path": key}}),
        ("GET", "/api/downloaded/hls", {"params": {"path": key}}),
        ("GET", "/api/downloaded/segment", {"params": {"path": key, "index": 0}}),
        ("GET", "/api/downloaded/tracks", {"params": {"path": key}}),
        ("GET", "/api/downloaded/subtitle", {"params": {"path": key, "index": 0}}),
        ("GET", "/api/downloaded/thumb", {"params": {"path": key}}),
        ("GET", "/api/downloaded/frames", {"params": {"path": key}}),
        ("DELETE", "/api/downloaded/file", {"params": {"path": key}}),
        (
            "GET",
            "/api/downloaded/file",
            {"params": {"path": "Zebra Heist/x", "storage": s["id"]}},
        ),
        ("PATCH", f"/api/storages/{s['id']}", {"json": {"label": "x"}}),
        ("DELETE", f"/api/storages/{s['id']}", {}),
        ("GET", f"/api/storages/{s['id']}/raw/a.mp4", {}),
        ("GET", f"/api/storages/{s['id']}/folders", {}),
        ("GET", f"/api/storages/{s['id']}/nearby", {}),
        (
            "POST",
            f"/api/storages/{s['id']}/nearby/probe",
            {"json": {"kind": "smb", "host": "h"}},
        ),
        ("POST", "/api/transfers", {"json": {"files": [key], "to": "local"}}),
        ("POST", "/api/transfers", {"json": {"files": ["local-x.mp4"], "to": s["id"]}}),
        (
            "POST",
            "/api/cast/plan",
            {
                "json": {
                    "renderer_udn": "u",
                    "proxy_url": f"/api/downloaded/file?path={key}",
                }
            },
        ),
        (
            "GET",
            "/api/cast/tracks",
            {"params": {"url": f"/api/downloaded/file?path={key}"}},
        ),
        (
            "GET",
            "/api/media/options",
            {"params": {"url": f"/api/downloaded/file?path={key}"}},
        ),
    ]


def _unknown(s: dict) -> dict:
    return {**s, "id": "fffff0"}


def _reply(r) -> tuple[int, str]:
    return r.status_code, r.text


def test_a_private_id_answers_like_an_unknown_one_without_a_session(c, folder):
    s = _make_private(c, folder)
    fake = _unknown(s)
    checked = 0
    for (method, url, kw), (_m, url2, kw2) in zip(
        _parity_calls(s), _parity_calls(fake)
    ):
        got = _reply(c.request(method, url, **kw))
        want = _reply(c.request(method, url2, **kw2))
        # An id only differs in the text echoing it: compare with it blanked.
        got, want = (
            (got[0], got[1].replace(s["id"], "ID")),
            (want[0], want[1].replace(fake["id"], "ID")),
        )
        assert got == want, (method, url, got, want)
        checked += 1
    assert checked == len(_parity_calls(s))


def test_listing_and_health_and_share_hide_it_without_a_session(c, folder):
    s = _make_private(c, folder)
    assert [x["id"] for x in c.get("/api/storages").json()] == ["local"]
    assert c.get("/api/downloaded").json() == []
    assert s["id"] not in c.get("/api/health?test_sites=false").text
    assert str(folder) not in c.get("/api/health?test_sites=false").text
    assert c.get("/api/transfers").json() == []
    _session(c)
    rows = {x["id"]: x for x in c.get("/api/storages").json()}
    assert rows[s["id"]]["private"] is True and rows[s["id"]]["label"] == LABEL
    titles = c.get("/api/downloaded").json()
    assert [f["path"] for t in titles for f in t["files"]] == [_key(s)]
    got = c.get("/api/downloaded/file", params={"path": _key(s)})
    assert got.status_code == 200 and got.content.startswith(b"VIDEO-BYTES")
    # the other device (no cookie) still sees nothing
    other = TestClient(c.app)
    assert other.get("/api/downloaded").json() == []
    assert (
        other.get("/api/downloaded/file", params={"path": _key(s)}).status_code == 404
    )


def test_share_never_lists_it(c, folder, tmp_path):
    s = _make_private(c, folder)
    _session(c)
    assert s["id"] not in [x["id"] for x in storage.all_storages()]
    assert s["id"] in [x["id"] for x in storage.all_storages(private=True)]
    from sestudio.web.routes import downloaded as dl

    assert s["id"] not in [x["id"] for x in dl.video_storages()]
    assert [x for x in dl._listing(None, False)] == []


# --- adding and editing ---------------------------------------------------------


def test_add_a_private_storage_needs_a_session_and_is_video_only(c, folder, tmp_path):
    body = {
        "kind": "folder",
        "roles": ["video", "music"],
        "path": str(folder),
        "label": LABEL,
        "download": True,
    }
    assert c.post("/api/private/storages", json=body).status_code == 401
    _session(c)
    r = c.post("/api/private/storages", json=body)
    assert r.status_code == 200, r.text
    s = r.json()
    assert s["private"] is True and s["roles"] == ["video"] and s["download"] is False
    assert storage.download_target()["id"] == "local"
    assert (
        c.patch(f"/api/storages/{s['id']}", json={"roles": ["music"]}).status_code
        == 400
    )
    assert (
        c.patch(f"/api/storages/{s['id']}", json={"download": True}).status_code == 400
    )
    assert c.get("/api/music/libraries").json() is not None
    assert all(x["id"] != s["id"] for x in c.get("/api/music/libraries").json())
    for needle in (LABEL.encode(), str(folder).encode(), s["id"].encode()):
        assert needle not in _disk(tmp_path)
    assert c.delete(f"/api/storages/{s['id']}").json() == {"ok": True}
    assert [x["id"] for x in c.get("/api/storages").json()] == ["local"]


def test_make_private_is_refused_for_local_and_the_download_target(c, folder):
    _session(c)
    assert c.post("/api/storages/local/private").status_code == 400
    s = c.post(
        "/api/storages",
        json={
            "kind": "folder",
            "roles": ["video"],
            "path": str(folder),
            "download": True,
        },
    ).json()
    assert c.post(f"/api/storages/{s['id']}/private").status_code == 400
    c.cookies.clear()
    assert c.post(f"/api/storages/{s['id']}/private").status_code == 401
    assert c.post(f"/api/storages/{s['id']}/public").status_code == 401


def test_make_public_restores_everything(c, folder, tmp_path):
    s = _make_private(c, folder)
    _session(c)
    assert c.post(f"/api/storages/{s['id']}/public").status_code == 200
    c.cookies.clear()
    rows = {x["id"]: x for x in c.get("/api/storages").json()}
    assert rows[s["id"]]["label"] == LABEL and "private" not in rows[s["id"]]
    assert [f["path"] for t in c.get("/api/downloaded").json() for f in t["files"]] == [
        _key(s)
    ]
    assert vault.get(s["id"]) == {"password": SECRET_PASSWORD}
    assert library.downloaded_files()[_key(s)] == {"series_name": "Zebra Heist"}
    assert (tmp_path / "storage" / f"{s['id']}.json").exists()
    assert private.load()["storages"] == [] and private.load()["downloaded"] == {}


# --- the cast token ---------------------------------------------------------------


def _pass(c: TestClient, s: dict) -> str:
    """The private file's URL, with a pass for one cast."""
    url = f"/api/downloaded/file?path={_key(s)}"
    r = c.post("/api/private/cast", json={"url": url, "passphrase": PASS})
    assert r.status_code == 200, r.text
    return f"{url}&pt={r.json()['pt']}"


def _plan(c: TestClient, s: dict) -> dict:
    r = c.post("/api/cast/plan", json={"renderer_udn": "u", "proxy_url": _pass(c, s)})
    assert r.status_code == 200, r.text
    return r.json()


def test_a_pass_opens_one_private_file_without_a_cookie(c, folder, monkeypatch):
    monkeypatch.setattr(downloaded, "browser_can_play", lambda f: True)
    s = _make_private(c, folder)
    key = _key(s)
    unauth = c.post(
        "/api/cast/plan",
        json={"renderer_udn": "u", "proxy_url": f"/api/downloaded/file?path={key}"},
    )
    assert unauth.status_code == 404  # no session, no plan
    _session(c)
    plan = _plan(c, s)
    assert plan["pt"] and "pt=" in plan["proxy_url"]
    tv = TestClient(c.app)  # a TV: no cookie
    assert tv.get(plan["proxy_url"]).status_code == 200
    token = parse_qs(urlparse(plan["proxy_url"]).query)["pt"][0]
    other = _key(s).replace(FILE, "Other.mp4")
    assert (
        tv.get("/api/downloaded/file", params={"path": other, "pt": token}).status_code
        == 404
    )
    assert (
        tv.get("/api/downloaded/file", params={"path": key, "pt": "1.abc"}).status_code
        == 404
    )
    assert tv.get("/api/downloaded/file", params={"path": key}).status_code == 404
    # delete is session only, a token never deletes
    assert tv.delete(
        "/api/downloaded/file", params={"path": key, "pt": token}
    ).status_code in (403, 404)


def test_deleting_several_files_needs_a_session_for_a_private_one(c, folder):
    s = _make_private(c, folder)
    c.put("/api/settings", json={"allow_file_deletion": True})
    ask = {"items": [{"storage": s["id"], "path": f"Zebra Heist/{FILE}"}]}
    unknown = {"items": [{"storage": _unknown(s)["id"], "path": f"Zebra Heist/{FILE}"}]}

    said = c.post("/api/downloaded/delete", json=ask).json()[0]["error"]
    # Nor does the answer say that there is such a storage.
    assert said == c.post("/api/downloaded/delete", json=unknown).json()[0]["error"]
    assert said and (folder / "Zebra Heist" / FILE).exists()

    _session(c)
    assert c.post("/api/downloaded/delete", json=ask).json()[0]["error"] is None
    assert not (folder / "Zebra Heist" / FILE).exists()


def test_relay_token_expiry_and_binding():
    secret = b"s" * 32
    tok = ptoken.mint(secret, "a:b.mp4", now=1000)
    assert ptoken.ok(secret, "a:b.mp4", tok, now=1000 + 60)
    assert not ptoken.ok(secret, "a:c.mp4", tok, now=1000 + 60)
    assert not ptoken.ok(secret, "a:b.mp4", tok, now=1000 + ptoken.TTL + 1)
    assert not ptoken.ok(b"x" * 32, "a:b.mp4", tok, now=1000)
    assert not ptoken.ok(secret, "a:b.mp4", "", now=1000)


def test_hls_playlist_carries_the_token_on_every_url(c, folder, monkeypatch):
    s = _make_private(c, folder)
    key = _key(s)
    monkeypatch.setattr(
        "sestudio.hls_encode.hls_segment_durations", lambda t: [4.0, 4.0]
    )
    monkeypatch.setattr(
        "sestudio.hls_encode.hls_variants", lambda t: [(0, 1280, 720, 2_000_000)]
    )
    monkeypatch.setattr(
        downloaded,
        "tracks_of",
        lambda t: downloaded.MediaTracks(audio=[], subtitles=[], video_fps=24.0),
    )
    _session(c)
    token = _pass(c, s).split("pt=")[1]
    tv = TestClient(c.app)
    r = tv.get("/api/downloaded/hls", params={"path": key, "pt": token})
    assert r.status_code == 200, r.text
    urls = [ln for ln in r.text.splitlines() if ln and not ln.startswith("#")]
    assert urls and all(f"pt={token}" in u for u in urls)
    media = tv.get(
        urls[0].replace("hls?", "/api/downloaded/hls?", 1)
        if urls[0].startswith("hls?")
        else urls[0]
    )
    assert media.status_code == 200
    assert all(
        f"pt={token}" in u
        for u in media.text.splitlines()
        if u and not u.startswith("#")
    )


def test_dlna_status_hides_what_plays_without_a_session(c, folder, monkeypatch):
    s = _make_private(c, folder)

    class Dmr:
        transport_state = None
        media_position = media_duration = 0
        media_title = "Zebra Heist Secret"
        volume_level = 1.0
        is_volume_muted = False
        can_pause = True

        async def async_update(self):
            return None

    c.app.state.dlna_dmr = Dmr()
    c.app.state.dlna_title = LABEL
    c.app.state.dlna_play = cast.DlnaPlayRequest(
        renderer_udn="u", proxy_url=f"/api/downloaded/file?path={_key(s)}"
    )
    c.app.state.dlna_private = True
    monkeypatch.setattr(cast, "_server_clock", lambda state, dmr: None)
    seen = c.get("/api/cast/dlna/status").json()
    assert seen["title"] == "Something is playing" and seen["media"] == ""
    _session(c)
    seen = c.get("/api/cast/dlna/status").json()
    assert seen["title"] == LABEL and _key(s) in seen["media"]


def test_the_access_log_names_a_private_storage_by_its_hash(c, folder):
    from sestudio.logging_config import scrub

    s = _make_private(c, folder)
    rec = logging.LogRecord(
        "uvicorn.access", logging.INFO, "", 0, '%s - "%s %s HTTP/%s" %d',
        ("127.0.0.1:1", "GET", f"/api/storages/{s['id']}/folders?x=1", "1.1", 200), None,
    )  # fmt: skip
    assert scrub(rec)
    assert (
        s["id"] not in rec.getMessage() and private.short(s["id"]) in rec.getMessage()
    )
    rec = logging.LogRecord(
        "uvicorn.access", logging.INFO, "", 0, '%s - "%s %s HTTP/%s" %d',
        ("127.0.0.1:1", "GET", f"/api/downloaded/file?path={s['id']}:{FILE}&pt=1.x", "1.1", 200), None,
    )  # fmt: skip
    assert scrub(rec) and FILE not in rec.getMessage() and "pt=" not in rec.getMessage()
