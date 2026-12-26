"""Cast protection (docs/SPEC-private-cast.md): a private file reaches a TV only with
a pass, and each pass costs the passphrase."""

from __future__ import annotations

import time

import pytest
from async_upnp_client.profiles.dlna import TransportState
from fastapi.testclient import TestClient

from sestudio import downloaded, private
from sestudio.web.routes import cast
from tests.web.test_private_storages import (
    PASS,
    _key,
    _make_private,
    _session,
    c,  # noqa: F401
    folder,  # noqa: F401
)


@pytest.fixture()
def film(c, folder, monkeypatch):  # noqa: F811
    """A private film, private mode open, and a TV that takes what it is sent."""
    private._passes.clear()
    monkeypatch.setattr(downloaded, "browser_can_play", lambda f: True)
    monkeypatch.setattr(downloaded, "chromecast_can_play", lambda f: True)
    monkeypatch.setattr(cast, "_local_ip_for", lambda host: "192.168.1.20")
    c.app.state.dlna_renderers = {"tv": "http://192.168.1.5/d.xml", "tv2": "http://x/"}
    c.sent = []

    class Dmr:
        transport_state = TransportState.PLAYING
        media_position = media_duration = 0
        media_title = av_transport_uri = ""
        volume_level = 1.0
        is_volume_muted = False
        can_pause = True

        async def async_update(self): ...
        async def async_stop(self): ...

    async def play(location, url, *_rest):
        c.sent.append(url)
        return Dmr()

    monkeypatch.setattr(cast.dlna, "play_on_renderer", play)
    s = _make_private(c, folder)
    _session(c)
    yield f"/api/downloaded/file?path={_key(s)}"
    private._passes.clear()


def _ask(c, url, passphrase=PASS):  # noqa: F811
    return c.post("/api/private/cast", json={"url": url, "passphrase": passphrase})


def _allowed(c, url) -> str:  # noqa: F811
    r = _ask(c, url)
    assert r.status_code == 200, r.text
    return f"{url}&pt={r.json()['pt']}"


def _play(c, url, tv="tv", **params):  # noqa: F811
    return c.post(
        "/api/cast/dlna/play",
        json={"renderer_udn": tv, "proxy_url": url},
        params=params,
    )


def _reads(c, url) -> bool:  # noqa: F811
    """Whether a TV, which has no cookie, can read *url*."""
    return TestClient(c.app).get(url).status_code == 200


def test_a_session_alone_casts_nothing(c, film):  # noqa: F811
    for screen in ("chromecast", "dlna"):
        r = c.post("/api/media/plan", json={"url": film, "screen": screen})
        assert r.status_code == 403
    body = {"renderer_udn": "tv", "proxy_url": film}
    assert c.post("/api/cast/plan", json=body).status_code == 403
    assert _play(c, film).status_code == 403
    assert _play(c, film + "&pt=made-up").status_code == 403
    assert c.sent == []
    # This browser still plays it, and its URL opens nothing elsewhere.
    ask = {"url": film, "screen": "browser"}
    found = c.post("/api/media/plan", json=ask).json()
    assert found["pt"] == "" and "pt=" not in found["url"]
    assert not _reads(c, found["url"])


def test_no_parameter_opens_a_private_file(c, film):  # noqa: F811
    """`private` was once read from the query string by accident."""
    c.cookies.clear()
    assert _play(c, film, private="true").status_code == 404
    assert c.sent == []


def test_a_pass_costs_the_passphrase_and_a_session(c, film):  # noqa: F811
    for wrong in ("nope", ""):
        assert _ask(c, film, wrong).status_code == 401
    public = "/api/downloaded/file?path=Public/a.mp4"
    assert _ask(c, public).status_code == 404
    c.cookies.clear()
    assert _ask(c, film).status_code == 401
    assert private._passes == {}


def test_wrong_passphrases_run_out(c, film):  # noqa: F811
    for _ in range(35):
        _ask(c, film, "nope")
    assert _ask(c, film).status_code == 401


def test_a_pass_is_for_one_cast(c, film):  # noqa: F811
    url = _allowed(c, film)
    assert _play(c, url).status_code == 200
    assert _reads(c, c.sent[0].split(":8080")[1])
    # The same video again, on that TV or another, asks again.
    assert _play(c, url).status_code == 403
    assert _play(c, url, tv="tv2").status_code == 403
    assert _play(c, film).status_code == 403
    # A new pass ends the cast before it.
    assert _play(c, _allowed(c, film)).status_code == 200
    assert not _reads(c, url)


def test_a_failed_send_can_be_tried_again(c, film, monkeypatch):  # noqa: F811
    works = cast.dlna.play_on_renderer

    async def off(*_a):
        raise OSError("the TV is off")

    url = _allowed(c, film)
    monkeypatch.setattr(cast.dlna, "play_on_renderer", off)
    assert _play(c, url).status_code == 502
    monkeypatch.setattr(cast.dlna, "play_on_renderer", works)
    assert _play(c, url).status_code == 200


def test_the_quality_changes_without_asking(c, film):  # noqa: F811
    _play(c, _allowed(c, film))
    r = c.post("/api/cast/live", json={"id": "dlna", "quality": 0, "fps": 0})
    assert r.status_code == 200 and r.json()["restarted"]
    assert _reads(c, c.sent[1].split(":8080")[1])
    # A Chromecast's own URL carries its pass.
    url = _allowed(c, film)
    ask = {"url": url, "screen": "chromecast"}
    assert c.post("/api/media/plan", json=ask).json()["url"].endswith(url[-20:])


def test_the_pass_ends_with_the_cast(c, film, monkeypatch):  # noqa: F811
    url = _allowed(c, film)
    _play(c, url)
    assert _reads(c, url)
    c.post("/api/cast/dlna/stop")
    assert not _reads(c, url)

    # Ended at the TV: stopped for a minute, not for the moment a change takes.
    url = _allowed(c, film)
    _play(c, url)
    c.app.state.dlna_dmr.transport_state = TransportState.STOPPED
    c.get("/api/cast/dlna/status")
    assert _reads(c, url)
    now = time.monotonic()
    monkeypatch.setattr(cast.time, "monotonic", lambda: now + 61)
    c.get("/api/cast/dlna/status")
    assert not _reads(c, url)

    # A Chromecast's end is told by the page.
    url = _allowed(c, film)
    c.post("/api/private/cast/end", json={"pt": url.split("pt=")[1]})
    assert not _reads(c, url)


def test_a_public_cast_ends_a_private_one(c, film, folder):  # noqa: F811
    url = _allowed(c, film)
    _play(c, url)
    out = folder.parent / "out" / "Pub"
    out.mkdir()
    (out / "a.mp4").write_bytes(b"x")
    assert _play(c, "/api/downloaded/file?path=Pub/a.mp4").status_code == 200
    assert not _reads(c, url) and not c.app.state.dlna_private


def test_locking(c, film):  # noqa: F811
    """What a TV already plays goes on; a pass not used yet does not."""
    playing, waiting = _allowed(c, film), _allowed(c, film)
    assert _reads(c, playing)
    c.post("/api/private/lock")
    assert _reads(c, playing) and not _reads(c, waiting)


def test_passes_run_out(c, film, monkeypatch):  # noqa: F811
    unused, used = _allowed(c, film), _allowed(c, film)
    assert _reads(c, used)
    now = time.monotonic()
    monkeypatch.setattr(
        private.time, "monotonic", lambda: now + private.PASS_UNUSED + 1
    )
    assert not _reads(c, unused) and _reads(c, used)
    later = now + private.PASS_UNUSED + private.PASS_IDLE + 60
    monkeypatch.setattr(private.time, "monotonic", lambda: later)
    assert not _reads(c, used)


def test_a_reset_ends_every_pass(c, film):  # noqa: F811
    url = _allowed(c, film)
    assert _reads(c, url)
    private.bump_epoch()
    assert not _reads(c, url)


def test_protection_is_on_until_the_passphrase_turns_it_off(c, film):  # noqa: F811
    def put(**body):
        return c.put("/api/private/cast-protection", json=body).status_code

    def on():
        return c.get("/api/private/state").json()["cast_protection"]

    assert on() is True
    assert put(on=False) == 401 and put(on=False, passphrase="nope") == 401
    assert on() is True
    assert put(on=False, passphrase=PASS) == 200 and on() is False
    # A cast then asks for nothing, but still goes through a pass of its own.
    assert _ask(c, film, "").status_code == 200
    assert _play(c, film).status_code == 403
    # Kept across a restart, and turned back on without the passphrase.
    private.forget()
    assert on() is False
    assert put(on=True) == 200 and on() is True
    assert _ask(c, film, "").status_code == 401
    c.cookies.clear()
    assert put(on=False, passphrase=PASS) == 401
    # Someone out of private mode learns nothing of it.
    assert c.get("/api/private/state").json() == {"set": True, "open": False}
