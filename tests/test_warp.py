from __future__ import annotations

import hashlib
import io
import tarfile

import httpx
import pytest
from pytest_httpx import HTTPXMock

from sestudio import warp

REG_ANSWER = {
    "config": {
        "peers": [
            {
                "public_key": "PEERKEY=",
                "endpoint": {"host": "engage.cloudflareclient.com:2408"},
            }
        ],
        "interface": {"addresses": {"v4": "172.16.0.2", "v6": "2606:4700::1"}},
    }
}


def test_register_keeps_keys_peer_and_addresses(httpx_mock: HTTPXMock):
    httpx_mock.add_response(url=warp.API_URL, json=REG_ANSWER)
    with httpx.Client() as client:
        account = warp.register(client)
    assert account["peer_public_key"] == "PEERKEY="
    assert account["endpoint"] == "engage.cloudflareclient.com:2408"
    assert (account["v4"], account["v6"]) == ("172.16.0.2", "2606:4700::1")
    sent = httpx_mock.get_requests()[0]
    assert sent.headers["CF-Client-Version"] == warp.API_HEADERS["CF-Client-Version"]
    # 32-byte X25519 keys, base64.
    assert len(account["private_key"]) == 44


def test_wireproxy_config_binds_loopback():
    account = {
        "private_key": "PRIV=",
        "peer_public_key": "PEER=",
        "endpoint": "engage.cloudflareclient.com:2408",
        "v4": "172.16.0.2",
        "v6": "2606:4700::1",
    }
    conf = warp.wireproxy_config(account, 40123)
    assert "PrivateKey = PRIV=" in conf and "PublicKey = PEER=" in conf
    assert "Address = 172.16.0.2/32, 2606:4700::1/128" in conf
    assert conf.rstrip().endswith("BindAddress = 127.0.0.1:40123")


def _tarball(name: str, data: bytes) -> bytes:
    buf = io.BytesIO()
    with tarfile.open(fileobj=buf, mode="w:gz") as tar:
        info = tarfile.TarInfo(name)
        info.size = len(data)
        tar.addfile(info, io.BytesIO(data))
    return buf.getvalue()


def test_install_wireproxy_checks_the_pinned_sum(httpx_mock: HTTPXMock, tmp_path):
    blob = _tarball("wireproxy.exe", b"binary")
    httpx_mock.add_response(
        url=warp.WIREPROXY_URL.format("windows_amd64"), content=blob
    )
    target = tmp_path / "wireproxy.exe"
    with httpx.Client() as client:
        warp.install_wireproxy(
            client, target, "windows_amd64", hashlib.sha256(blob).hexdigest()
        )
    assert target.read_bytes() == b"binary"


def test_install_wireproxy_refuses_a_wrong_sum(httpx_mock: HTTPXMock, tmp_path):
    httpx_mock.add_response(
        url=warp.WIREPROXY_URL.format("linux_arm64"),
        content=_tarball("wireproxy", b"x"),
    )
    with httpx.Client() as client, pytest.raises(RuntimeError, match="checksum"):
        warp.install_wireproxy(client, tmp_path / "wireproxy", "linux_arm64", "0" * 64)
    assert not (tmp_path / "wireproxy").exists()
