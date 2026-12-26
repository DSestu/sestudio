"""Pasted links to any site, against real servers on this machine: 127.0.0.1
stands for the public web, 127.0.0.2 for the local network, 127.0.0.3 for the
server itself."""

from __future__ import annotations

import base64
import re
import subprocess
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, urlsplit

import httpx
import pytest
from fastapi.testclient import TestClient

from sestudio import guard, warp
from sestudio.media import ffmpeg_binary
from sestudio.sites import split, web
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
        elif self.path.startswith("/dash/"):
            body = (self.server.files / self.path[6:]).read_bytes()
            kind = "application/dash+xml" if self.path.endswith("mpd") else "video/mp4"
            if asked := re.match(r"bytes=(\d+)-(\d*)", self.headers["Range"] or ""):
                first, last = int(asked[1]), int(asked[2] or len(body) - 1)
                extra = {"Content-Range": f"bytes {first}-{last}/{len(body)}"}
                status, body = 206, body[first : last + 1]
        elif self.path == "/several":
            names = ("short", "big", "long", "short", "small")
            tags = "".join(f'<video src="/v/{n}.mp4"></video>' for n in names)
            body = f"<title>Clips</title>{tags}".encode()
        elif self.path == "/twice":
            body = b"<title>Same</title>" + 2 * b'<video src="/v/one.mp4"></video>'
        elif self.path.startswith("/v/"):
            kind, body = "video/mp4", self.path.encode() * 9
            if self.headers["Range"]:
                status, body = 206, body[:1]
                size = 900 if "big" in self.path else 90
                extra = {"Content-Range": f"bytes 0-0/{size}"}
        elif self.path == "/moving.gif":
            kind, body = "image/gif", (self.server.files / "moving.gif").read_bytes()
        elif self.path == "/named.gif":  # a page, whatever its name
            body = b"<title>About a GIF</title>Nothing to watch"
        elif self.path == "/feed":
            kind = "application/rss+xml"
            items = "".join(
                f"<item><title>Part {n}</title><link>{self.server.base}/v/{n}.mp4"
                "</link></item>"
                for n in range(1, 53)
            )
            body = (
                '<?xml version="1.0"?><rss version="2.0"><channel><title>Show</title>'
                f"{items}</channel></rss>"
            ).encode()
        elif self.path == "/lists-local":
            kind = "application/rss+xml"
            items = "".join(
                f"<item><title>{n}</title><link>{base}/v/{n}.mp4</link></item>"
                for n, base in enumerate((self.server.base, local, self.server.base))
            )
            body = f'<rss version="2.0"><channel>{items}</channel></rss>'.encode()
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
    threading.Thread(target=server.serve_forever, args=(0.01,), daemon=True).start()
    monkeypatch.setattr(guard, "is_public", lambda address: address == "127.0.0.1")
    monkeypatch.setattr(guard, "is_lan", lambda address: address == "127.0.0.2")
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


@pytest.mark.parametrize(
    ("address", "lan"),
    [
        ("192.168.1.1", True),
        ("10.0.0.1", True),
        ("100.88.56.95", True),  # Tailscale
        ("fd00::1", True),
        ("::ffff:192.168.1.1", True),
        ("93.184.216.34", False),
        ("127.0.0.1", False),
        ("::ffff:127.0.0.1", False),
        ("::1", False),
        ("0.0.0.0", False),
        ("169.254.169.254", False),
        ("fe80::1%eth0", False),
        ("224.0.0.1", False),
    ],
)
def test_lan_addresses(address, lan):
    assert guard.is_lan(address) is lan


def test_a_machine_at_home_is_reached_at_its_usable_addresses():
    """A Windows PC's own name gives link-local addresses beside the real one."""
    found = [(0, 0, 0, "", (a, 0)) for a in ("fe80::1%8", "192.168.0.22")]
    assert guard._allowed("pc", found, lan=True) == ["192.168.0.22"]
    with pytest.raises(guard.LocalAddress):
        guard._allowed("pc", found, lan=False)


def test_the_tallest_file_a_browser_plays_is_picked():
    def file(ext: str, height: int, **more) -> dict:
        url = f"https://cdn.example/{height}.{ext}"
        return {"url": url, "protocol": "https", "ext": ext, "height": height, **more}

    files = [file("mp4", 360), file("webm", 720), file("mp4", 720), file("avi", 1080)]
    silent = file("mp4", 2160, acodec="none")
    assert web.pick({"formats": [*files, silent]})[1].endswith("/720.mp4")
    assert web.pick({"formats": [file("avi", 480)]})[1].endswith("/480.avi")
    named = [
        {**file("webm", 0), "url": f"https://cdn.example/{n}"}
        for n in ("a.240p.vp9.webm", "a.480p.vp9.webm")
    ]
    assert web.pick({"formats": named})[1].endswith("/a.480p.vp9.webm")
    hls = {"url": "https://cdn.example/a?x=1", "protocol": "m3u8_native"}
    assert web.pick({"formats": [hls, *files]})[1].endswith("#.m3u8")
    assert web.pick({"formats": [silent]}) is None


@pytest.mark.slow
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


_ONE_FILE_EACH = """<MPD xmlns="urn:mpeg:dash:schema:mpd:2011" type="static"><Period>
<AdaptationSet mimeType="video/mp4"><Representation id="v" codecs="avc1.42c00d"
 bandwidth="90000" width="320" height="180"><BaseURL>v.mp4</BaseURL><SegmentBase/>
</Representation></AdaptationSet><AdaptationSet mimeType="audio/mp4">
<Representation id="a" codecs="mp4a.40.2" bandwidth="69000"><BaseURL>a.m4a</BaseURL>
<SegmentBase/></Representation></AdaptationSet></Period></MPD>"""


@pytest.mark.parametrize("pieces", [True, False], ids=["many files", "one file"])
def test_picture_and_sound_apart_play_together(client, pages, tmp_path, pieces):
    pages.files = tmp_path
    source = ["-f", "lavfi", "-i", "testsrc=size=320x180:rate=25:duration=4"]
    source += ["-f", "lavfi", "-i", "sine=duration=4"]
    codecs = ["-c:v", "libx264", "-g", "25", "-preset", "ultrafast", "-c:a", "aac"]
    if pieces:
        out = [*codecs, "-f", "dash", "-seg_duration", "1", str(tmp_path / "a.mpd")]
    else:
        (tmp_path / "a.mpd").write_text(_ONE_FILE_EACH)
        flags = "frag_keyframe+empty_moov+default_base_moof+global_sidx"
        indexed = [*codecs, "-movflags", flags, "-frag_duration", "1000000"]
        out = ["-map", "0:v", *indexed, str(tmp_path / "v.mp4")]
        out += ["-map", "1:a", *indexed, str(tmp_path / "a.m4a")]
    subprocess.run([ffmpeg_binary(), "-loglevel", "error", *source, *out], check=True)
    url = f"{pages.base}/dash/a.mpd"
    assert client.get("/api/link", params={"url": url}).json()["duration"] == (
        pytest.approx(4, abs=0.2)
    )

    master = client.get(_resolve(client, url)).text
    assert "RESOLUTION=320x180" in master
    sound = re.search(r'TYPE=AUDIO.*URI="([^"]+)"', master)[1]
    picture = next(x for x in master.splitlines() if x.startswith("/api/"))

    for playlist, codec in ((picture, "h264"), (sound, "aac")):
        whole = tmp_path / f"{codec}.mp4"
        whole.write_bytes(_all_pieces(client, client.get(playlist).text))
        report = subprocess.run(
            [ffmpeg_binary(), "-i", str(whole)], capture_output=True, text=True
        ).stderr
        assert codec in report
        assert re.search(r"Duration: 00:00:0[34]\.", report), report


def _all_pieces(client: TestClient, playlist: str) -> bytes:
    """What a player downloads of *playlist*, header first, joined."""
    head = re.search(r'EXT-X-MAP:URI="([^"]+)"(?:,BYTERANGE="(\d+)@(\d+)")?', playlist)
    ranges = [head.groups()[1:]]
    ranges += re.findall(r"EXT-X-BYTERANGE:(\d+)@(\d+)", playlist)
    urls = [head[1], *(x for x in playlist.splitlines() if x.startswith("/api/"))]
    data = b""
    for n, url in enumerate(urls):
        size, at = ranges[n] if n < len(ranges) else (None, None)
        asked = {"Range": f"bytes={at}-{int(at) + int(size) - 1}"} if size else {}
        answer = client.get(url, headers=asked)
        assert answer.is_success, (n, answer.status_code, answer.text[:300], playlist)
        data += answer.content
    return data


def test_two_links_never_share_a_written_playlist():
    piece = {"fragments": [{"url": "u0"}, {"url": "u1", "duration": 2}]}
    dash = {"protocol": "http_dash_segments", **piece}
    picture = {"ext": "mp4", "vcodec": "avc1", "acodec": "none", "height": 720}
    sound = {"ext": "m4a", "vcodec": "none", "acodec": "mp4a"}
    info = {"formats": [{**dash, **sound}, {**dash, **picture}]}
    made = [split.written(info, lambda url, most: b"") for _ in range(2)]
    # The stream proxy keeps what it reads by address.
    assert not set(made[0].playlists) & set(made[1].playlists)


@pytest.mark.parametrize("data", [b"", b"\0" * 64, b"\0\0\0\x10moofxxxxxxxx", VIDEO])
def test_a_file_without_an_index_has_none(data):
    assert split.indexed(data) is None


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


@pytest.mark.parametrize("sources_through_warp", [False, True])
def test_a_link_to_the_local_network_plays(
    client, pages, monkeypatch, sources_through_warp
):
    if sources_through_warp:  # the tunnel's far end can't see this network
        monkeypatch.setattr(warp, "for_sources", lambda: "socks5h://127.0.0.1:1")
    url = f"http://127.0.0.2:{pages.server_port}/page"
    card = client.get("/api/link", params={"url": url})
    assert card.json()["title"] == "A clip"
    assert client.get(_resolve(client, url)).content == VIDEO


def test_a_public_page_cannot_list_the_local_network(pages):
    """Each video of a list is opened as a link of its own."""
    page = web.WebSite().fetch_page(f"{pages.base}/lists-local")
    assert [e.title for e in page.episodes] == ["0", "2"]
    assert not _secrets_read(pages)


def test_the_server_itself_is_refused_before_it_is_asked(client, pages):
    url = f"http://127.0.0.3:{pages.server_port}/page"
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


@pytest.fixture()
def lengths(monkeypatch):
    """How long each video is, by file name; the others can't be measured."""
    known = {"short": 60, "long": 3600}

    def length(self, source, stop):
        return known.get(source.url.rsplit("/", 1)[-1].removesuffix(".mp4"), 0)

    monkeypatch.setattr(web.WebSite, "_length", length)


def _season(client: TestClient, url: str) -> dict:
    return client.get("/api/season", params={"url": url, "source": "web"}).json()


def test_several_videos_on_a_page_are_a_season_longest_first(client, pages, lengths):
    url = f"{pages.base}/several"
    card = client.get("/api/link", params={"url": url}).json()
    assert (card["title"], card["count"], card["listed"]) == ("Clips", 4, 4)
    assert card["longest_first"] is True
    assert card["duration"] == 0  # not all are known

    season = _season(client, url)
    assert (season["season"], season["is_film"]) == (1, False)
    rows = [(e["title"], e["duration"], e["size"]) for e in season["episodes"]]
    assert rows == [("long", 3600, 0), ("short", 60, 0), ("big", 0, 900)] + [
        ("small", 0, 90)
    ]
    assert season["episodes"][0]["filename"] == "S01E01 - long.mp4"

    # Each has its own address, which plays that video and no other.
    for episode in season["episodes"]:
        stream = _resolve(client, episode["embed_urls"]["web"])
        assert client.get(stream).content.startswith(f"/v/{episode['title']}".encode())


def test_a_video_listed_twice_is_one_video(client, pages, lengths):
    url = f"{pages.base}/twice"
    card = client.get("/api/link", params={"url": url}).json()
    assert card["title"] == "Same"
    assert "count" not in card
    season = _season(client, url)
    assert season["is_film"] is True
    assert [e["embed_urls"] for e in season["episodes"]] == [{"web": url}]


def test_a_feed_keeps_its_order_and_its_first_fifty(client, pages, lengths):
    url = f"{pages.base}/feed"
    card = client.get("/api/link", params={"url": url}).json()
    assert (card["title"], card["count"], card["listed"]) == ("Show", 50, 52)
    assert card["longest_first"] is False
    episodes = _season(client, url)["episodes"]
    assert [e["title"] for e in episodes] == [f"Part {n}" for n in range(1, 51)]
    assert not any("/v/" in asked for asked in pages.asked)  # read when played

    stream = _resolve(client, episodes[1]["embed_urls"]["web"])
    assert client.get(stream).content.startswith(b"/v/2")


def test_a_gif_plays_over_and_over_as_a_video(client, pages, tmp_path):
    pages.files = tmp_path
    source = ["-f", "lavfi", "-i", "testsrc=size=101x75:rate=10:duration=2"]
    make = [ffmpeg_binary(), "-loglevel", "error", *source, tmp_path / "moving.gif"]
    subprocess.run(make, check=True)
    url = f"{pages.base}/moving.gif"
    card = client.get("/api/link", params={"url": url}).json()
    assert card["title"] == "moving · 127.0.0.1"

    body = {"embed_urls": {"web": url}, "source": "web"}
    found = client.post("/api/stream/resolve", json=body).json()
    assert (found["loop"], found["kind"]) == (True, "mp4")

    whole = client.get(found["url"])
    assert whole.headers["content-type"] == "video/mp4"
    part = client.get(found["url"], headers={"Range": "bytes=4-7"})
    assert (part.status_code, part.content) == (206, b"ftyp")
    end = client.get(found["url"], headers={"Range": "bytes=99999999-"})
    assert end.status_code == 416
    assert (
        pages.asked.count(f"{urlsplit(url).netloc}/moving.gif") <= 5
    )  # converted once

    (tmp_path / "made.mp4").write_bytes(whole.content)
    report = subprocess.run(
        [ffmpeg_binary(), "-i", tmp_path / "made.mp4"], capture_output=True, text=True
    ).stderr
    assert "h264" in report and "102x76" in report
    assert re.search(r"Duration: 00:00:0(1\.9|2\.)", report), report


def test_a_page_named_like_a_gif_is_still_a_page(client, pages):
    answer = client.get("/api/link", params={"url": f"{pages.base}/named.gif"})
    assert answer.json()["detail"] == web.NO_VIDEO


@pytest.mark.parametrize(
    "url",
    [
        "https://giphy.com/gifs/happy-cat-JIX9t2j0ZTN9S",
        "https://giphy.com/embed/JIX9t2j0ZTN9S",
        "https://media.giphy.com/media/JIX9t2j0ZTN9S/giphy.gif",
        "https://media3.giphy.com/media/v1.Y2lk/JIX9t2j0ZTN9S/200w.gif?ep=v1",
    ],
)
def test_a_giphy_link_names_its_own_video(url):
    info = web._giphy(url)
    assert info["formats"][0]["url"].endswith("/media/JIX9t2j0ZTN9S/giphy.mp4")
    assert info["title"].endswith("Giphy JIX9t2j0ZTN9S")
    assert web._giphy("https://giphy.com/explore/cats") is None
    assert web._giphy("https://notgiphy.com/gifs/a-b") is None


def test_the_guard_says_it_closes_a_plain_connection(pages):
    """Unsaid, the next request could go out on it just as it closed."""
    with httpx.Client(proxy=guard.proxy_url(False)) as client:
        answer = client.get(f"{pages.base}/text")
    assert answer.headers["connection"] == "close"
