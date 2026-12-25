from __future__ import annotations

import json
import re
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from sestudio.web.app import create_app


@pytest.fixture()
def client(tmp_path, monkeypatch):
    monkeypatch.setenv("SESTUDIO_CONFIG", str(tmp_path / "config.json"))
    monkeypatch.delenv("SESTUDIO_ALLOWED_HOSTS", raising=False)
    return TestClient(create_app())


def test_a_rebinding_host_is_refused(client):
    r = client.get("/api/settings", headers={"Host": "evil.example.com:8080"})
    assert r.status_code == 400


@pytest.mark.parametrize(
    "host",
    [
        "192.168.1.20:8443",
        "127.0.0.1",
        "[::1]:8443",
        "localhost:8080",
        "box.tail1234.ts.net",
        "nas.local",
        "testserver",
    ],
)
def test_ip_and_local_names_pass(client, host):
    assert client.get("/api/settings", headers={"Host": host}).status_code == 200


def test_env_hosts_are_allowed(client, monkeypatch):
    monkeypatch.setenv("SESTUDIO_ALLOWED_HOSTS", "media.home, other.lan")
    assert (
        client.get("/api/settings", headers={"Host": "Media.Home"}).status_code == 200
    )


def test_the_colab_tunnel_sends_a_host_that_passes(client):
    notebook = Path(__file__).parents[2] / "colab" / "sestudio.ipynb"
    cells = json.loads(notebook.read_text(encoding="utf-8"))["cells"]
    code = "".join("".join(c["source"]) for c in cells)
    host = re.search(r'"--http-host-header", "([^"]+)"', code)
    assert host, "cloudflared would pass on its trycloudflare.com name"
    assert client.get("/api/settings", headers={"Host": host[1]}).status_code == 200


def test_a_cross_site_post_is_refused(client):
    r = client.put(
        "/api/settings", json={"lang": "vf"}, headers={"Sec-Fetch-Site": "cross-site"}
    )
    assert r.status_code == 403


def test_a_same_origin_post_passes(client):
    r = client.put(
        "/api/settings", json={"lang": "vf"}, headers={"Sec-Fetch-Site": "same-origin"}
    )
    assert r.status_code == 200
    assert client.put("/api/settings", json={"lang": "vf"}).status_code == 200


def test_a_cross_site_get_still_passes(client):
    r = client.get("/api/settings", headers={"Sec-Fetch-Site": "cross-site"})
    assert r.status_code == 200
