"""Freeboxes in other homes (docs/SPEC-freebox-vpn.md). A fake process stands in for
``wireproxy``, and no test leaves this machine."""

from __future__ import annotations

import base64

import pytest
from fastapi.testclient import TestClient

from sestudio import boxvpn, errors, remotefs, smbshares, storage, vault, wireproxy
from sestudio.web.app import create_app
from sestudio.web.routes import storages as routes


def key(n: int) -> str:
    return base64.b64encode(bytes([n]) * 32).decode()


def conf_text(n: int = 1, **changed: str) -> str:
    values = {
        "endpoint": "box.example:48908",
        "allowed": "0.0.0.0/0, 192.168.27.64/27, 192.168.1.0/24",
        "extra": "",
    } | changed
    return f"""[Interface]
PrivateKey = {key(n)}
Address = 192.168.27.65/32
DNS = 212.27.38.253
MTU = 1360

[Peer]
PublicKey = {key(100 + n)}
Endpoint = {values["endpoint"]}
AllowedIPs = {values["allowed"]}
{values["extra"]}
"""


class Proc:
    def __init__(self) -> None:
        self.dead = False

    def poll(self):
        return 0 if self.dead else None

    def kill(self) -> None:
        self.dead = True


@pytest.fixture()
def homes(tmp_path, monkeypatch):
    """Tunnels that start at once, to boxes that answer as told."""
    monkeypatch.setenv("SESTUDIO_CONFIG", str(tmp_path / "config.json"))
    monkeypatch.setenv("SESTUDIO_DB", str(tmp_path / "library.db"))
    monkeypatch.setenv("SESTUDIO_KEY_DIR", str(tmp_path / "keys"))
    for known in ("_tunnels", "_failed", "_models"):
        monkeypatch.setattr(boxvpn, known, {})
    storage._state.clear()
    storage._why.clear()
    monkeypatch.setattr(routes, "LOOK_SECONDS", 3600)  # never within a test

    class Homes:
        started: list[str] = []
        name: str | None = "Freebox Ultra"
        login = ("me", "pw")
        shares = [{"name": "Disque 1", "read": True, "write": True}]
        fails: Exception | None = None

    homes = Homes()
    homes.started = []

    def launch(exe, path, *ports):
        homes.started.append(path.read_text("utf-8"))
        return Proc()

    def model(conf, address):
        boxvpn.open_(conf, address)
        if homes.name:
            boxvpn._models[conf.private_key] = homes.name
        return homes.name

    def shares(host, port, user, password, timeout):
        assert host == "127.0.0.1" and port != 445
        if homes.fails:
            raise homes.fails
        if (user, password) != homes.login:
            raise smbshares.Refused
        return homes.shares

    monkeypatch.setattr(wireproxy, "ensure", lambda: tmp_path / "wireproxy")
    monkeypatch.setattr(wireproxy, "launch", launch)
    monkeypatch.setattr(boxvpn, "model", model)
    monkeypatch.setattr(smbshares, "shares", shares)
    return homes


def add(c: TestClient, n: int = 1, **changed):
    body = {
        "kind": "smb", "roles": ["video"], "share": "Disque 1",
        "username": "me", "password": "pw", "vpn_conf": conf_text(n),
    }  # fmt: skip
    return c.post("/api/storages", json=body | changed)


def test_the_file_gives_the_box_and_its_home_network_only():
    conf = boxvpn.read("\ufeff" + conf_text().replace("\n", "\r\n"))
    assert (conf.network, conf.box) == ("192.168.1.0/24", "192.168.1.254")
    assert (conf.address, conf.mtu) == ("192.168.27.65", 1360)
    ours = boxvpn.config(conf, conf.box, 1001, 1002)
    assert "AllowedIPs = 192.168.1.0/24\n" in ours and "0.0.0.0/0" not in ours
    assert "BindAddress = 127.0.0.1:1001\nTarget = 192.168.1.254:445" in ours


def test_what_else_the_file_holds_is_left_out():
    text = conf_text(extra="[Socks5]\nBindAddress = 0.0.0.0:1080\n").replace(
        "MTU", "PostUp = rm -rf /\nMTU"
    )
    ours = boxvpn.config(boxvpn.read(text), "192.168.1.254", 1, 2)
    assert "Socks5" not in ours and "PostUp" not in ours and "0.0.0.0" not in ours


@pytest.mark.parametrize(
    ("text", "says"),
    [
        ("hello", "isn't a WireGuard file"),
        ("", "isn't a WireGuard file"),
        (conf_text().replace(key(1), "short"), "no usable key"),
        (conf_text(endpoint="box.example"), "where the Freebox is"),
        (conf_text(endpoint="a b:1"), "where the Freebox is"),
        (conf_text(allowed="0.0.0.0/0, 192.168.27.64/27"), "names no home network"),
        (conf_text(allowed="8.8.8.0/24"), "names no home network"),
    ],
)
def test_a_bad_file_is_refused_in_plain_words(text, says):
    with pytest.raises(errors.Invalid, match=says):
        boxvpn.read(text)


def test_only_an_address_of_that_home_is_reached():
    conf = boxvpn.read(conf_text())
    assert boxvpn.check_address(conf, "192.168.1.1") == "192.168.1.1"
    for other in ("10.0.0.1", "127.0.0.1", "nas.local", "192.168.1.1:22"):
        with pytest.raises(errors.Invalid, match="isn't in this home's network"):
            boxvpn.check_address(conf, other)


def test_looking_says_what_a_login_gets_and_saves_nothing(homes):
    c = TestClient(create_app())

    def look(**login):
        return c.post(
            "/api/storages/vpn/look", json={"conf": conf_text(), **login}
        ).json()

    assert look()["state"] == "login"
    found = look(username="me", password="pw")
    assert (found["state"], found["model"]) == ("shares", "Freebox Ultra")
    assert [s["name"] for s in found["shares"]] == ["Disque 1"]
    homes.fails = TimeoutError()
    assert look()["state"] == "sharing"
    homes.name = None
    assert look()["state"] == "silent"
    assert len(homes.started) == 1 and len(c.get("/api/storages").json()) == 1


def test_two_homes_on_one_address_each_have_their_tunnel(homes, tmp_path):
    c = TestClient(create_app())
    a, b = add(c, 1).json(), add(c, 2, label="Lyon").json()
    assert a["host"] == b["host"] == "192.168.1.254"
    assert (a["label"], b["label"]) == ("Freebox", "Lyon")
    ports = {remotefs.address(storage.get(s["id"]))[1] for s in (a, b)}
    assert len(ports) == 2 and len(homes.started) == 2
    # A second share of the first box goes through the tunnel it has.
    second = add(c, 1).json()
    remotefs.address(storage.get(second["id"]))
    assert len(homes.started) == 2
    # The key is in the vault, and nowhere else.
    shown = c.get("/api/storages").text + (tmp_path / "config.json").read_text()
    assert key(1) not in shown and "box.example" not in shown
    assert vault.get(a["id"])["vpn"]["private_key"] == key(1)
    assert not list(tmp_path.glob(".tunnel*"))
    # The tunnel ends with the last storage that uses it, and the key goes.
    c.delete(f"/api/storages/{second['id']}")
    assert key(1) in boxvpn._tunnels
    c.delete(f"/api/storages/{a['id']}")
    assert key(1) not in boxvpn._tunnels and key(2) in boxvpn._tunnels
    assert key(1) not in (tmp_path / "secrets.json").read_text()


def test_a_dead_tunnel_starts_again_and_a_broken_one_is_not_hammered(
    homes, monkeypatch
):
    conf = boxvpn.read(conf_text())
    first = boxvpn.open_(conf, conf.box)
    assert boxvpn.open_(conf, conf.box) is first
    first.proc.dead = True
    assert boxvpn.open_(conf, conf.box) is not first and len(homes.started) == 2
    boxvpn.close(key(1))
    tried = []

    def broken(*_args):
        tried.append(1)
        raise RuntimeError("no")

    monkeypatch.setattr(wireproxy, "launch", broken)
    for _ in range(3):
        with pytest.raises(OSError, match="did not start"):
            boxvpn.open_(conf, conf.box)
    assert len(tried) == 1


@pytest.mark.parametrize(
    ("wrong", "why"),
    [
        ({"name": None}, "silent"),
        ({"fails": TimeoutError()}, "sharing"),
        ({"login": ("me", "other")}, "login"),
        ({"shares": []}, "share"),
    ],
)
def test_a_card_says_what_is_wrong(homes, wrong, why):
    c = TestClient(create_app())
    s = add(c).json()
    assert s["state"] == "online" and "why" not in s
    for name, value in wrong.items():
        setattr(homes, name, value)
    storage._state.clear()
    row = next(x for x in c.get("/api/storages").json() if x["id"] == s["id"])
    assert (row["state"], row["why"]) == ("offline", why)


def test_a_new_login_or_file_is_tried_before_it_is_kept(homes):
    c = TestClient(create_app())
    s = add(c).json()
    url = f"/api/storages/{s['id']}"
    homes.login = ("me", "new")
    refused = c.patch(url, json={"password": "bad"})
    assert refused.status_code == 400 and "refuses this login" in refused.text
    assert vault.get(s["id"])["password"] == "pw"
    assert c.patch(url, json={"password": "new"}).json()["state"] == "online"
    # A new file: its tunnel replaces the old one, the login stays.
    assert c.patch(url, json={"vpn_conf": conf_text(3)}).status_code == 200
    assert vault.get(s["id"])["password"] == "new"
    assert set(boxvpn._tunnels) == {key(3)}
    assert c.patch("/api/storages/local", json={"password": "x"}).status_code == 400


def test_only_smb_goes_through_a_home_vpn(homes):
    c = TestClient(create_app())
    assert add(c, kind="ftp").status_code == 400
    assert add(c, host="10.0.0.1").status_code == 400
