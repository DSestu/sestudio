"""Pasted links to any site, against real servers on this machine: 127.0.0.1
stands for the public web, 127.0.0.2 for the local network."""

from __future__ import annotations

import base64
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, urlsplit

import httpx
import pytest
from fastapi.testclient import TestClient

from sestudio import guard, warp
from sestudio.sites import web
from sestudio.sites.base import SiteError
from sestudio.web.app import create_app

VIDEO = b"\0\0\0\x18ftypmp42" + bytes(2000)


class _Pages(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def do_GET(self) -> None:
        self.server.asked.append(f"{self.headers['Host']}{self.path}")
        chrome = "Chrome/" in self.headers.get("User-Agent", "") and bool(
            self.headers.get("sec-ch-ua")
        )
        local = f"http://127.0.0.2:{self.server.server_port}"
        status, kind, body, extra = 200, "text/html", b"", {}
        if self.path == "/page":
            body = b'<title>A clip</title><video src="/clip.mp4"></video>'
            extra = {"Set-Cookie": "seen=yes-it-was; Path=/"}
        elif self.path == "/clip.mp4":
            kind, body = "video/mp4", VIDEO
            if "seen=yes-it-was" not in self.headers.get("Cookie", ""):
                status = 403
        elif self.path == "/browsers-only":
            body = b'<title>B</title><video src="/browsers-only.mp4"></video>'
            status = 200 if chrome else 403
        elif self.path == "/browsers-only.mp4":
            kind, body = "video/mp4", VIDEO
            status = 200 if chrome else 403
        elif self.path == "/nobody":
            status = 403
        elif self.path == "/to-local":
            status, extra = 302, {"Location": f"{local}/secret"}
        elif self.path == "/local-video":
            body = f'<title>C</title><video src="{local}/secret.mp4"></video>'.encode()
        elif self.path == "/text":
            body = b"<title>Words</title>Nothing to watch"
        self.send_response(status)
        self.send_header("Content-Type", kind)
        self.send_header("Content-Length", str(len(body)))
        for name, value in extra.items():
            self.send_header(name, value)
        self.end_headers()
        self.wfile.write(body)

    do_HEAD = do_GET

    def log_message(self, *args) -> None:
        pass


@pytest.fixture()
def pages(monkeypatch):
    server = ThreadingHTTPServer(("0.0.0.0", 0), _Pages)
    server.asked = []
    server.base = f"http://127.0.0.1:{server.server_port}"
    threading.Thread(target=server.serve_forever, daemon=True).start()
    monkeypatch.setattr(guard, "is_public", lambda address: address == "127.0.0.1")
    monkeypatch.setattr(warp, "proxy_url", lambda: None)
    yield server
    server.shutdown()
    server.server_close()


@pytest.fixture()
def client(monkeypatch, tmp_path):
    monkeypatch.setenv("SESTUDIO_CONFIG", str(tmp_path / "config.json"))
    return TestClient(create_app(live_domain="https://fs03.lol"))


def _resolve(client: TestClient, url: str) -> str:
    body = {"embed_urls": {"web": url}, "source": "web"}
    answer = client.post("/api/stream/resolve", json=body)
    assert answer.status_code == 200, answer.text
    return answer.json()["proxy_url"]


def _secrets_read(pages) -> list[str]:
    return [a for a in pages.asked if a.startswith("127.0.0.2")]


@pytest.mark.parametrize(
    ("address", "public"),
    [
        ("93.184.216.34", True),
        ("2606:4700::1111", True),
        ("127.0.0.1", False),
        ("192.168.1.1", False),
        ("10.0.0.1", False),
        ("169.254.169.254", False),
        ("100.88.56.95", False),  # Tailscale
        ("0.0.0.0", False),
        ("224.0.0.1", False),
        ("::1", False),
        ("fe80::1%eth0", False),
        ("::ffff:192.168.1.1", False),
        ("64:ff9b::c0a8:101", False),  # 192.168.1.1 through NAT64
    ],
)
def test_public_addresses(address, public):
    assert guard.is_public(address) is public


def test_the_tallest_file_a_browser_plays_is_picked():
    def file(ext: str, height: int, **more) -> dict:
        url = f"https://cdn.example/{height}.{ext}"
        return {"url": url, "protocol": "https", "ext": ext, "height": height, **more}

    files = [file("mp4", 360), file("webm", 720), file("mp4", 720), file("avi", 1080)]
    silent = file("mp4", 2160, acodec="none")
    assert web.pick({"formats": [*files, silent]})[1].endswith("/720.mp4")
    assert web.pick({"formats": [file("avi", 480)]})[1].endswith("/480.avi")
    hls = {"url": "https://cdn.example/a?x=1", "protocol": "m3u8_native"}
    assert web.pick({"formats": [hls, *files]})[1].endswith("#.m3u8")
    with pytest.raises(SiteError):
        web.pick({"formats": [silent]})


def test_a_page_plays_with_its_cookies(client, pages):
    card = client.get("/api/link", params={"url": f"{pages.base}/page"}).json()
    assert (card["source"], card["title"]) == ("web", "A clip")
    assert (card["channel"], card["channel_url"]) == ("127.0.0.1", "")
    assert card["page_url"] == f"{pages.base}/page"

    stream = _resolve(client, f"{pages.base}/page")
    played = client.get(stream, headers={"Range": "bytes=0-"})

    assert played.status_code == 200
    assert played.content == VIDEO
    assert "set-cookie" not in played.headers
    token = parse_qs(urlsplit(stream).query)["token"][0]
    assert b"yes-it-was" not in _unsigned(token)


def _unsigned(token: str) -> bytes:
    body = token.split(".")[0]
    return base64.urlsafe_b64decode(body + "=" * (-len(body) % 4))


def test_a_site_for_browsers_only_is_asked_as_chrome(client, pages):
    stream = _resolve(client, f"{pages.base}/browsers-only")
    assert client.get(stream).content == VIDEO


def test_what_a_link_cannot_give_is_said(client, pages):
    def said(path: str) -> str:
        answer = client.get("/api/link", params={"url": pages.base + path})
        assert answer.status_code == 502
        return answer.json()["detail"]

    assert said("/nobody") == web.REFUSED
    assert said("/text") == web.NO_VIDEO


@pytest.mark.parametrize("no_proxy", ["", "*"])
@pytest.mark.parametrize("chrome", [False, True])
def test_a_redirect_to_the_local_network_is_not_followed(
    pages, monkeypatch, chrome, no_proxy
):
    monkeypatch.setenv("NO_PROXY", no_proxy)
    monkeypatch.setenv("no_proxy", no_proxy)
    monkeypatch.setattr(web, "WAYS", ((chrome, False),))

    with pytest.raises(SiteError, match="local network"):
        web.WebSite().video(f"{pages.base}/to-local")
    assert not _secrets_read(pages)


def test_a_local_address_is_refused_before_it_is_asked(client, pages):
    url = f"http://127.0.0.2:{pages.server_port}/page"
    answer = client.get("/api/link", params={"url": url})
    assert answer.json()["detail"] == web.LOCAL
    assert not pages.asked


def test_a_page_cannot_make_the_player_read_the_local_network(client, pages):
    stream = _resolve(client, f"{pages.base}/local-video")
    assert client.get(stream).status_code == guard.REFUSED
    assert not _secrets_read(pages)


def test_a_catalogue_page_says_to_search(client):
    answer = client.get("/api/link", params={"url": "https://kisskh.do/Drama/x"})
    assert answer.status_code == 400
    assert "search for its title" in answer.json()["detail"]


def test_the_guard_serves_only_http(pages):
    """Another scheme, or a request for the guard itself, gets no answer from it."""
    port = urlsplit(guard.proxy_url()).port
    assert httpx.get(f"http://127.0.0.1:{port}/").status_code >= 400
