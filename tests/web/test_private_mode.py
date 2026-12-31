"""Private mode's unlock API, search short-circuit and log hygiene (SPEC-private-mode PR 2)."""

from __future__ import annotations

import logging

import pytest
from fastapi.testclient import TestClient

from sestudio import library, private
from sestudio.logging_config import LOG_BUFFER, capture_logs, scrub
from sestudio.web.app import create_app
from sestudio.web.routes import private as private_route
from tests.web.conftest import FakeSite

PASS = "open sesame"


@pytest.fixture()
def c(tmp_path, monkeypatch):
    monkeypatch.setenv("SESTUDIO_CONFIG", str(tmp_path / "config.json"))
    monkeypatch.setenv("SESTUDIO_DB", str(tmp_path / "library.db"))
    monkeypatch.setenv("SESTUDIO_KEY_DIR", str(tmp_path / "keys"))
    library.reset_connection()
    private.forget()
    private._sessions.clear()
    private_route._tries.clear()
    private.ensure()
    yield TestClient(create_app())
    library.reset_connection()
    private.forget()
    private._sessions.clear()
    private_route._tries.clear()


OPEN = {
    "set": True,
    "open": True,
    "left": pytest.approx(private.AWAY, abs=5),
    "cast_protection": True,
    "storages": [],
}


def _set(c: TestClient):
    return c.post("/api/private/passphrase", json={"passphrase": PASS, "confirm": PASS})


def _unlock(c: TestClient, phrase: str = PASS):
    return c.post("/api/private/unlock", json={"passphrase": phrase})


def test_first_set_opens_a_session(c):
    assert c.get("/api/private/state").json() == {"set": False, "open": False}
    r = _set(c)
    assert r.json() == {"ok": True} and private.COOKIE in r.cookies
    assert "httponly" in r.headers["set-cookie"].lower()
    assert "samesite=strict" in r.headers["set-cookie"].lower()
    assert "max-age" not in r.headers["set-cookie"].lower()
    assert c.get("/api/private/state").json() == OPEN


def test_unlock_right_and_wrong(c):
    _set(c)
    c.cookies.clear()
    assert c.get("/api/private/state").json() == {"set": True, "open": False}
    assert _unlock(c, "nope").status_code == 401
    assert c.get("/api/private/state").json()["open"] is False
    r = _unlock(c)
    assert r.status_code == 200 and r.json() == {"open": True}
    assert c.get("/api/private/state").json() == OPEN


def test_unset_and_wrong_answer_identically(c):
    unset = _unlock(c)
    _set(c)
    c.cookies.clear()
    wrong = _unlock(c, "nope")
    assert unset.status_code == wrong.status_code == 401
    assert unset.content == wrong.content


def test_rate_limit_blocks_even_the_right_phrase(c):
    _set(c)
    c.cookies.clear()
    for _ in range(private_route.ATTEMPTS):
        assert _unlock(c, "nope").status_code == 401
    assert _unlock(c).status_code == 401
    assert c.get("/api/private/state").json()["open"] is False


def test_lock_closes_the_session(c):
    _set(c)
    assert c.post("/api/private/lock").json() == {"open": False}
    assert c.get("/api/private/state").json()["open"] is False


def test_leaving_ends_the_session_unless_the_page_comes_back(c, monkeypatch):
    now = [1000.0]
    monkeypatch.setattr(private.time, "monotonic", lambda: now[0])
    _set(c)

    def leave():
        r = c.post("/api/private/lock?wipe=true&leaving=true")
        assert r.headers["clear-site-data"] == '"cache"'

    def is_open():
        return c.get("/api/private/state").json()["open"]

    leave()
    now[0] += private.LEFT - 1
    assert is_open()  # a refresh
    now[0] += private.AWAY - 1
    assert is_open()  # and it lasts as before
    leave()
    now[0] += private.LEFT + 1
    assert not is_open()  # closed


def test_leaving_never_makes_a_session_last_longer(c, monkeypatch):
    now = [1000.0]
    monkeypatch.setattr(private.time, "monotonic", lambda: now[0])
    sid = private.open_session()
    now[0] += private.AWAY - 1
    private.leave_session(sid)
    now[0] += 2
    assert not private.session_ok(sid)


def test_bump_epoch_drops_sessions(c):
    _set(c)
    private.bump_epoch()
    assert c.get("/api/private/state").json()["open"] is False


def test_only_a_page_in_use_keeps_the_session(c, monkeypatch):
    now = [1000.0]
    monkeypatch.setattr(private.time, "monotonic", lambda: now[0])
    _set(c)

    def ask(away=False):
        return c.get("/api/private/state", params={"away": away}).json()

    now[0] += private.AWAY - 1
    assert ask()["left"] == private.AWAY
    now[0] += private.AWAY - 1
    assert ask(away=True)["left"] == 1
    c.get("/api/downloads")  # what a page in the background still asks for
    c.get("/api/library")
    now[0] += 2
    assert not private.live()
    assert ask(away=True) == {"set": True, "open": False}
    assert not private._sessions


def test_changing_the_passphrase_needs_a_session(c):
    _set(c)
    body = {"passphrase": "new one", "confirm": "new one"}
    c.cookies.clear()
    assert c.post("/api/private/passphrase", json=body).status_code == 401
    assert _unlock(c).status_code == 200
    assert c.post("/api/private/passphrase", json=body).json() == {"ok": True}
    assert private.verify("new one") and not private.verify(PASS)


def test_set_rejects_mismatch_and_empty(c):
    for body in (
        {"passphrase": "a", "confirm": "b"},
        {"passphrase": " ", "confirm": " "},
    ):
        assert c.post("/api/private/passphrase", json=body).status_code == 400
    assert not private.has_passphrase()


# --- search -----------------------------------------------------------------


def test_passphrase_search_calls_no_site_and_looks_empty(c):
    class Counting(FakeSite):
        calls: list[str] = []

        def search(self, query):
            self.calls.append(query)
            return super().search(query)

    c.app.state.sites.clear()
    c.app.state.sites["fake"] = Counting()
    _set(c)
    hit = c.get("/api/search", params={"q": f" {PASS} "})
    assert hit.status_code == 200
    assert hit.json() == {"cards": [], "sources": []}
    streamed = c.get("/api/search/stream", params={"q": f" {PASS} "})
    assert streamed.json() == {"sources": []}  # a single line, no site asked
    assert Counting.calls == []
    assert c.get("/api/search?q=stargate").json()["cards"]
    assert Counting.calls == ["stargate"]  # a normal q still hits the site


def test_other_search_routes_short_circuit(c):
    _set(c)
    assert c.get("/api/videos/search", params={"q": PASS}).json() == []
    assert c.get("/api/channels/search", params={"q": PASS}).json() == []
    assert c.get("/api/tmdb/people", params={"q": PASS}).json() == []
    assert c.get("/api/tmdb/suggest", params={"q": PASS}).json() is None


def test_unreadable_store_never_breaks_search(monkeypatch):
    def boom(_q):
        raise private.Unreadable("x")

    monkeypatch.setattr(private, "matches_search", boom)
    assert private.is_passphrase_search("x") is False


# --- logs -------------------------------------------------------------------


def _line(path: str) -> logging.LogRecord:
    return logging.LogRecord(
        "uvicorn.access",
        logging.INFO,
        "",
        0,
        '%s - "%s %s HTTP/%s" %d',
        ("127.0.0.1:1", "GET", path, "1.1", 200),
        None,
    )


def test_scrub_filter():
    rec = _line("/api/search?q=secret")
    assert scrub(rec) and rec.getMessage().endswith('"GET /api/search HTTP/1.1" 200')
    rec = _line("/api/search/stream?q=secret")
    assert scrub(rec) and "secret" not in rec.getMessage()
    rec = _line("/api/tmdb/suggest?q=secret")
    assert scrub(rec) and "secret" not in rec.getMessage()
    rec = _line("/api/music/search?q=secret&x=1")
    assert scrub(rec) and "secret" not in rec.getMessage()
    assert not scrub(_line("/api/private/unlock"))
    keep = _line("/api/watchers?x=1")
    assert scrub(keep) and "x=1" in keep.getMessage()


def test_log_buffer_holds_no_passphrase(c):
    capture_logs()
    access = logging.getLogger("uvicorn.access")
    level = access.level
    access.setLevel(logging.INFO)
    try:
        for path in ("/api/search?q=secret", "/api/private/unlock"):
            access.handle(_line(path))
    finally:
        access.setLevel(level)
    text = " ".join(str(x["text"]) for x in LOG_BUFFER.since(0))
    assert "secret" not in text and "/api/private" not in text
    assert "GET /api/search HTTP" in text
