from __future__ import annotations

import hashlib
import io
import tarfile
from types import SimpleNamespace

import httpx
import psutil
import pytest
from pytest_httpx import HTTPXMock

from sestudio import downloader, http_client, warp
from sestudio.models import StreamSource
from sestudio.sites import SiteError, creators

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


PROXY = "socks5://127.0.0.1:40123"


@pytest.fixture()
def through_warp(tmp_path, monkeypatch):
    """The setting on, and a tunnel that is up."""
    config = tmp_path / "config.json"
    config.write_text('{"sources_through_warp": true}', encoding="utf-8")
    monkeypatch.setenv("SESTUDIO_CONFIG", str(config))
    monkeypatch.setattr(warp, "proxy_url", lambda: PROXY)
    monkeypatch.setattr(warp, "_youtube_direct", False)
    return config


def test_sources_go_through_warp_only_when_asked(through_warp):
    assert warp.for_sources() == PROXY
    through_warp.write_text("{}", encoding="utf-8")
    assert warp.for_sources() is None


@pytest.mark.parametrize("asked", [{}, {"proxy": None}, {"proxy": "http://own:1"}])
def test_a_client_takes_warp_unless_told_its_way(through_warp, monkeypatch, asked):
    made = {}
    monkeypatch.setattr(httpx, "Client", lambda **kwargs: made.update(kwargs))
    http_client.new_client(**asked)
    assert made["proxy"] == asked.get("proxy", None if asked else PROXY)


@pytest.mark.parametrize(
    ("url", "tunnelled"),
    [("https://host.example/a.m3u8", True), ("http://127.0.0.1:8080/api/x", False)],
)
def test_downloads_take_warp_but_not_to_this_server(
    through_warp, monkeypatch, tmp_path, url, tunnelled
):
    ran = []

    def popen(cmd, **_kwargs):
        ran.extend(cmd)
        raise OSError("not run")

    monkeypatch.setattr(downloader, "check_yt_dlp", lambda: "yt-dlp")
    monkeypatch.setattr(downloader, "ffmpeg_location", lambda: None)
    monkeypatch.setattr(downloader.subprocess, "Popen", popen)
    source = StreamSource(url=url, referer="https://host.example/", provider="voe")
    with pytest.raises(OSError, match="not run"):
        downloader.download(source, tmp_path / "a.mp4")
    assert (PROXY in ran) is tunnelled


VIDEO = "https://www.youtube.com/watch?v=MXGuGVA_PcM"
MEDIA = "https://rr1---sn-25ge7nzr.googlevideo.com/videoplayback"


def _youtube_refusing(monkeypatch, refused):
    """yt-dlp, answered by YouTube's bot check on the *refused* ways out."""
    asked = []

    class Ydl:
        sanitize_info = staticmethod(lambda info: info)

        def __init__(self, opts):
            self.proxy = opts["proxy"]

        def __enter__(self):
            return self

        def __exit__(self, *exc):
            return False

        def extract_info(self, url, download):
            asked.append(self.proxy)
            if self.proxy in refused:
                raise creators.yt_dlp.utils.DownloadError(
                    "ERROR: [youtube] x: Sign in to confirm you’re not a bot. Use --cookies"
                )
            return {"id": "x"}

    monkeypatch.setattr(creators.yt_dlp, "YoutubeDL", Ydl)
    return asked


def test_youtube_goes_the_way_that_passes_its_bot_check(through_warp, monkeypatch):
    refused = {PROXY}
    asked = _youtube_refusing(monkeypatch, refused)
    assert creators._extract({}, VIDEO) == {"id": "x"}
    creators._extract({}, VIDEO)
    assert asked == [PROXY, None, None]  # refused once, then not asked again
    # The streams follow, and nothing else does.
    assert warp.for_sources(MEDIA) is None
    assert warp.for_sources("https://notyoutube.com/a") == PROXY
    # The direct address refused in its turn: back to WARP.
    refused.clear()
    refused.add(None)
    creators._extract({}, VIDEO)
    assert warp.for_sources(MEDIA) == PROXY


def test_youtube_refusing_every_way_says_so_plainly(through_warp, monkeypatch):
    asked = _youtube_refusing(monkeypatch, {PROXY, None})
    with pytest.raises(SiteError, match="not a bot. Try again later$"):
        creators._extract({}, VIDEO)
    assert asked == [PROXY, None] and warp.for_sources(VIDEO) == PROXY
    # Without the setting, WARP is offered rather than used.
    through_warp.write_text("{}", encoding="utf-8")
    with pytest.raises(SiteError, match="turn on “Reach sources through WARP”"):
        creators._extract({}, VIDEO)
    assert asked == [PROXY, None, None]


def test_a_download_refused_by_the_bot_check_goes_direct(
    through_warp, monkeypatch, tmp_path
):
    ran = []

    class Proc:
        returncode = 1

        def __init__(self, cmd, **_kwargs):
            ran.append(PROXY in cmd)
            self.stdout = io.StringIO()
            self.stderr = io.StringIO("ERROR: Sign in to confirm you’re not a bot\n")

        def wait(self):
            return self.returncode

    monkeypatch.setattr(downloader, "check_yt_dlp", lambda: "yt-dlp")
    monkeypatch.setattr(downloader, "ffmpeg_location", lambda: None)
    monkeypatch.setattr(downloader.subprocess, "Popen", Proc)
    source = StreamSource(
        url=MEDIA, referer=VIDEO, provider="youtube", extract_url=VIDEO
    )
    assert downloader.download(source, tmp_path / "a.mp4") is False
    assert ran == [True, False]


def test_a_tunnel_nothing_gets_through_is_refused(httpx_mock: HTTPXMock):
    httpx_mock.add_response(url=warp.TRACE_URL, text="ip=1.2.3.4\nwarp=on\n")
    warp._check_through(40123)
    httpx_mock.add_exception(httpx.ConnectTimeout("dropped"))
    with pytest.raises(httpx.ConnectTimeout):
        warp._check_through(40123)


def test_only_the_tunnels_of_dead_servers_are_swept(monkeypatch, tmp_path):
    """Each killed server left one running: 42 had piled up on one machine."""
    ours = tmp_path / "wireproxy.exe"
    killed = []

    class Proc:
        def __init__(self, pid, parent, path=ours):
            self.pid, self._parent, self._path = pid, parent, path
            self.info = {"name": path.name}

        def exe(self):
            return str(self._path)

        def parent(self):
            return self._parent and SimpleNamespace(pid=self._parent)

        def kill(self):
            if self.pid == 10:
                raise psutil.NoSuchProcess(self.pid)
            killed.append(self.pid)

    running = [
        Proc(10, None),  # gone by the time it is ended
        Proc(11, None),  # an orphan on Windows
        Proc(12, 1),  # and on Linux
        Proc(13, 500),  # another server's, in use
        Proc(14, None, tmp_path / "other" / "wireproxy.exe"),
        Proc(15, None, tmp_path / "python.exe"),
    ]
    monkeypatch.setattr(warp.psutil, "process_iter", lambda attrs: running)
    warp._sweep(ours)
    assert killed == [11, 12]
