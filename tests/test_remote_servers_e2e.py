"""Two real sestudio servers, one in front of the other (docs/SPEC-remote-servers.md).

The "remote" holds a video; the "local" registers it by its Tailscale address,
trusts it, switches to it, then casts the remote's video to a fake DLNA TV
(SSDP-discovered, SOAP-controlled, fetching the media like a TV) and to a fake
Chromecast (fetching the URL the page would hand the receiver). Both fetch from
the local server, which streams from the remote.

Needs this machine's network and Tailscale: not for CI.
"""

from __future__ import annotations

import json
import os
import subprocess
import sys
import time
import urllib.parse
from pathlib import Path

import httpx
import pytest

from tests.fake_dlna_tv import _UDN, FakeTv

pytestmark = pytest.mark.exclude_ci

ROOT = Path(__file__).resolve().parent.parent
REMOTE = {"http": 18080, "https": 18443}
LOCAL = {"http": 18081, "https": 18444}


def _ip(prefix: str, interface: str | None = None) -> str | None:
    """A non-loopback IPv4 of this machine starting with *prefix*, on *interface* if given."""
    out = subprocess.run(
        ["ip", "-4", "-o", "addr"], capture_output=True, text=True
    ).stdout
    for line in out.splitlines():
        parts = line.split()
        ip = parts[3].split("/")[0]
        if ip.startswith(prefix) and (interface is None or parts[1] == interface):
            return ip
    return None


# The tailscale0 interface itself: a mirrored Windows address is not routable here.
TAILSCALE_IP = _ip("100.", "tailscale0")
LAN_IP = _ip("192.168.")


def _video(path: Path) -> None:
    import imageio_ffmpeg

    subprocess.run(
        [
            imageio_ffmpeg.get_ffmpeg_exe(),
            "-y",
            "-loglevel",
            "error",
            "-f",
            "lavfi",
            "-i",
            "testsrc=duration=4:size=320x240:rate=25",
            "-f",
            "lavfi",
            "-i",
            "sine=frequency=440:duration=4",
            "-c:v",
            "libx264",
            "-pix_fmt",
            "yuv420p",
            "-c:a",
            "aac",
            "-shortest",
            str(path),
        ],
        check=True,
    )


class Server:
    """A ``sestudio serve`` of this checkout, on its own config and DB."""

    def __init__(self, name: str, ports: dict[str, int], root: Path):
        self.name, self.ports, self.root = name, ports, root
        root.mkdir(parents=True)
        (root / "downloads").mkdir()
        (root / "config.json").write_text(
            json.dumps({"output_root": str(root / "downloads")})
        )
        self.log = open(root / "server.log", "w")
        self.process: subprocess.Popen | None = None

    def start(self) -> None:
        env = os.environ | {
            "PYTHONPATH": "src",
            "SESTUDIO_CONFIG": str(self.root / "config.json"),
            "SESTUDIO_DB": str(self.root / "library.db"),
            "SESTUDIO_WATCHERS": "0",
            "SESTUDIO_MUSIC_ANALYSIS": "0",
            "SESTUDIO_MUSIC_GENRE_MODEL": "0",
        }
        self.process = subprocess.Popen(
            [
                sys.executable,
                "-m",
                "sestudio",
                "serve",
                "--host",
                "0.0.0.0",
                "--http-port",
                str(self.ports["http"]),
                "--https-port",
                str(self.ports["https"]),
                "--no-resolve",
            ],
            cwd=ROOT,
            env=env,
            stdout=self.log,
            stderr=subprocess.STDOUT,
        )
        health = "/api/health?test_sites=false"
        for _ in range(120):
            try:
                if httpx.get(self.http + health, timeout=2).status_code == 200:
                    httpx.get(self.https + health, timeout=2, verify=False)
                    return
            except httpx.HTTPError:
                time.sleep(0.5)
        raise RuntimeError(
            f"{self.name} did not start:\n{(self.root / 'server.log').read_text()[-2000:]}"
        )

    @property
    def http(self) -> str:
        return f"http://127.0.0.1:{self.ports['http']}"

    @property
    def https(self) -> str:
        return f"https://127.0.0.1:{self.ports['https']}"

    def stop(self) -> None:
        if self.process and self.process.poll() is None:
            self.process.terminate()
            try:
                self.process.wait(10)
            except subprocess.TimeoutExpired:
                self.process.kill()
        self.log.close()


# --- the test ----------------------------------------------------------------


@pytest.fixture(scope="module")
def world(tmp_path_factory):
    if not TAILSCALE_IP or not LAN_IP:
        pytest.skip("needs a Tailscale and a LAN address")
    base = tmp_path_factory.mktemp("e2e")
    remote = Server("remote", REMOTE, base / "remote")
    (remote.root / "downloads" / "Test Film (2024)").mkdir()
    _video(remote.root / "downloads" / "Test Film (2024)" / "test.mp4")
    local = Server("local", LOCAL, base / "local")
    remote.start()
    local.start()
    tv = FakeTv(LAN_IP)
    try:
        yield remote, local, tv
    finally:
        tv.close()
        local.stop()
        remote.stop()


def _client(server: Server) -> httpx.Client:
    return httpx.Client(base_url=server.http, timeout=30)


def test_the_remote_lists_its_video(world):
    remote, _, _ = world
    with _client(remote) as c:
        items = c.get("/api/downloaded").json()
    assert any(
        "test.mp4" in json.dumps(i)
        for i in (items if isinstance(items, list) else items.get("items", [items]))
    ), items


def _video_url(server: Server) -> str:
    """The stored file's path as the library knows it, as a play URL."""
    with _client(server) as c:
        text = c.get("/api/downloaded").text
    paths = [p for p in _paths(json.loads(text)) if p.endswith("test.mp4")]
    assert paths, text[:500]
    return f"/api/downloaded/file?path={urllib.parse.quote(paths[0])}"


def _paths(node) -> list[str]:
    if isinstance(node, dict):
        return ([node["path"]] if isinstance(node.get("path"), str) else []) + [
            p for v in node.values() for p in _paths(v)
        ]
    if isinstance(node, list):
        return [p for v in node for p in _paths(v)]
    return []


def test_register_trust_and_switch_over_tailscale(world):
    remote, local, _ = world
    with _client(local) as c:
        row = c.post(
            "/api/servers",
            json={"name": "Remote", "url": f"https://{TAILSCALE_IP}:{REMOTE['https']}"},
        ).json()
        assert row["reachable"] is True, row
        assert row["version"] and row["fingerprint"] and not row["trusted"]
        assert c.put("/api/servers/active", json={"id": row["id"]}).status_code == 409
        assert c.post(f"/api/servers/{row['id']}/trust").json()["trusted"] is True
        assert c.put("/api/servers/active", json={"id": row["id"]}).json() == {
            "active": row["id"]
        }
        # Now the local answers with the remote's library...
        assert "test.mp4" in c.get("/api/downloaded").text
        # ...while the servers page and the LAN check stay its own.
        assert c.get("/api/servers").json()["servers"][0]["in_use"] is True
        assert c.get("/api/server/lan").status_code == 200
        assert c.get("/api/cast/http-port").json()["http_port"] == LOCAL["http"]


def test_the_video_streams_through_the_local_with_ranges(world):
    remote, local, _ = world
    url = _video_url(local)
    whole = (remote.root / "downloads" / "Test Film (2024)" / "test.mp4").read_bytes()
    with _client(local) as c:
        r = c.get(url, headers={"Range": "bytes=0-99"})
        assert r.status_code == 206, r.text
        assert r.content == whole[:100]
        assert r.headers["content-range"].startswith("bytes 0-99/")
        r = c.get(url)
        assert r.content == whole


def test_dlna_cast_of_the_remote_video_reaches_the_tv_through_the_local(world):
    remote, local, tv = world
    url = _video_url(local)
    with _client(local) as c:
        renderers = c.get("/api/cast/dlna/renderers").json()
        assert any(r["udn"] == _UDN for r in renderers), renderers
        r = c.post(
            "/api/cast/dlna/play",
            json={
                "renderer_udn": _UDN,
                "proxy_url": url,
                "kind": "mp4",
                "title": "Test",
            },
        )
        assert r.status_code == 200, r.text
        media_url = r.json()["media_url"]
        # The TV is pointed at this machine, on the local's plain HTTP port.
        assert media_url.startswith(
            f"http://{LAN_IP}:{LOCAL['http']}/api/downloaded/"
        ), media_url
        for _ in range(60):
            if tv.fetched:
                break
            time.sleep(0.5)
        assert "bytes" in tv.fetched, tv.fetched
        whole = (
            remote.root / "downloads" / "Test Film (2024)" / "test.mp4"
        ).read_bytes()
        assert tv.fetched["bytes"] == whole
        assert tv.fetched["type"].startswith("video/")
        assert "SetAVTransportURI" in tv.calls and "Play" in tv.calls
        status = c.get("/api/cast/dlna/status").json()
        assert (
            status["connected"] is True and status["state"].lower() == "playing"
        ), status
        assert c.post("/api/cast/dlna/pause").status_code == 200
        assert tv.state == "PAUSED_PLAYBACK"
        assert c.post("/api/cast/dlna/stop").status_code == 200
        assert tv.state == "STOPPED"


def test_chromecast_fetches_the_remote_video_from_the_local(world):
    remote, local, _ = world
    url = _video_url(local)
    with _client(local) as c:
        port_info = c.get("/api/cast/http-port").json()
    # What the page builds for the receiver (OutputSwitcher / musicCast lanBase):
    # the LAN host on the plain HTTP port, plus the stream's own path.
    base = f"http://{port_info['lan_host']}:{port_info['http_port']}"
    assert port_info["http_port"] == LOCAL["http"]
    whole = (remote.root / "downloads" / "Test Film (2024)" / "test.mp4").read_bytes()
    # A receiver streams in ranges, like Chrome's media stack.
    with httpx.Client(timeout=30) as receiver:
        r = receiver.get(base + url, headers={"Range": "bytes=0-"})
        assert r.status_code in (200, 206), r.text
        assert r.content == whole
        # And the HLS form the page uses for a file a browser cannot play as it is.
        hls = url.replace("/api/downloaded/file?", "/api/downloaded/hls?") + "&audio=0"
        m3u8 = receiver.get(base + hls)
        assert m3u8.status_code == 200, m3u8.text
        assert "#EXTM3U" in m3u8.text
        # A master, then its variant, then the first segment: the hops a
        # receiver makes, each through the local server to the remote.
        playlist, at = m3u8, base + hls
        for _ in range(2):
            first = next(
                line
                for line in playlist.text.splitlines()
                if line and not line.startswith("#")
            )
            at = urllib.parse.urljoin(at, first)
            playlist = receiver.get(at)
            assert playlist.status_code == 200, playlist.text
            if "#EXTM3U" not in playlist.text:
                break
        assert "#EXTM3U" not in playlist.text and len(playlist.content) > 1000


def test_a_remote_gone_is_said_by_name_and_switching_back_works(world):
    remote, local, _ = world
    remote.stop()
    try:
        with _client(local) as c:
            r = c.get("/api/downloaded")
            assert (
                r.status_code == 502 and r.json()["detail"] == "Remote is not answering"
            ), r.text
            row = c.get("/api/servers?check=true").json()["servers"][0]
            assert row["reachable"] is False and row["last_seen"]
            assert c.put("/api/servers/active", json={"id": None}).json() == {
                "active": None
            }
            assert c.get("/api/downloaded").status_code == 200
            assert "test.mp4" not in c.get("/api/downloaded").text
    finally:
        remote.log = open(remote.root / "server.log", "a")
        remote.start()
