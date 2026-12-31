from __future__ import annotations

import re
import time
import urllib.parse

import httpx
import pytest
from fastapi.testclient import TestClient
from pytest_httpx import HTTPXMock

from sestudio.models import StreamSource, Subtitle
from sestudio.providers.base import ProviderError
from sestudio.web.app import create_app
from sestudio.web.proxy import TokenError, rewrite_playlist, sign, stand_ins, verify
from sestudio.web.routes import stream as stream_route
from sestudio.web.routes.stream import short_token

SECRET = b"0123456789abcdef0123456789abcdef"


# --------------------------------------------------------------------------- #
# T1 — token sign/verify
# --------------------------------------------------------------------------- #


def test_token_round_trip():
    token = sign(SECRET, "https://cdn/v.mp4", "https://uqload.is/", "uqload")
    payload = verify(SECRET, token)
    assert payload["u"] == "https://cdn/v.mp4"
    assert payload["r"] == "https://uqload.is/"
    assert payload["p"] == "uqload"


def test_token_tampered_signature_rejected():
    token = sign(SECRET, "https://cdn/v.mp4", "https://uqload.is/", "uqload")
    payload_b64, _sig = token.split(".", 1)
    tampered = payload_b64 + ".AAAA"
    with pytest.raises(TokenError):
        verify(SECRET, tampered)


def test_token_wrong_secret_rejected():
    token = sign(SECRET, "https://cdn/v.mp4", "https://uqload.is/", "uqload")
    with pytest.raises(TokenError):
        verify(b"a different secret, 32 bytes long!!", token)


def test_token_expired_rejected():
    past = time.time() - 10
    token = sign(
        SECRET, "https://cdn/v.mp4", "https://uqload.is/", "uqload", ttl=-1, now=past
    )
    with pytest.raises(TokenError):
        verify(SECRET, token)


def test_token_malformed_rejected():
    with pytest.raises(TokenError):
        verify(SECRET, "not-a-token")


# --------------------------------------------------------------------------- #
# T2 — resolve + MP4 proxy
# --------------------------------------------------------------------------- #


class _FakeProvider:
    def __init__(
        self, source: StreamSource | None = None, exc: Exception | None = None
    ):
        self._source = source
        self._exc = exc

    def get_stream_url(self, embed_url: str) -> StreamSource:
        if self._exc:
            raise self._exc
        assert self._source is not None
        return self._source


def _client(providers=None) -> TestClient:
    app = create_app(live_domain="https://fs03.lol")
    if providers is not None:
        app.state.providers = providers
    return TestClient(app)


def _resolve(client, embed_urls):
    return client.post("/api/stream/resolve", json={"embed_urls": embed_urls})


def test_resolve_mp4_kind():
    src = StreamSource(
        url="https://cdn.example/v.mp4", referer="https://uqload.is/", provider="uqload"
    )
    client = _client({"uqload": _FakeProvider(source=src)})
    resp = _resolve(client, {"uqload": "https://e/x"})
    assert resp.status_code == 200
    body = resp.json()
    assert body["kind"] == "mp4"
    assert body["provider"] == "uqload"
    assert body["proxy_url"].startswith("/api/stream/proxy?token=")


def test_resolve_hls_kind():
    src = StreamSource(
        url="https://cdn.example/master.m3u8",
        referer="https://vidzy.org/",
        provider="vidzy",
    )
    client = _client({"vidzy": _FakeProvider(source=src)})
    resp = _resolve(client, {"vidzy": "https://e/x"})
    assert resp.json()["kind"] == "hls"


def test_resolve_falls_back_to_next_provider():
    # uqload fails to resolve; vidzy succeeds — resolve should return vidzy.
    vidzy_src = StreamSource(
        url="https://cdn.example/master.m3u8",
        referer="https://vidzy.org/",
        provider="vidzy",
    )
    client = _client(
        {
            "uqload": _FakeProvider(exc=ProviderError("No mp4 URL found")),
            "vidzy": _FakeProvider(source=vidzy_src),
        }
    )
    resp = _resolve(client, {"uqload": "https://e/u", "vidzy": "https://e/v"})
    assert resp.status_code == 200
    assert resp.json()["provider"] == "vidzy"


def test_resolve_all_providers_fail_502():
    client = _client(
        {
            "uqload": _FakeProvider(exc=ProviderError("no mp4 found")),
            "vidzy": _FakeProvider(exc=ProviderError("no m3u8 found")),
        }
    )
    resp = _resolve(client, {"uqload": "https://e/u", "vidzy": "https://e/v"})
    assert resp.status_code == 502
    assert "no mp4 found" in resp.json()["detail"]
    assert "no m3u8 found" in resp.json()["detail"]


def test_resolve_no_supported_provider_502():
    client = _client({})
    resp = _resolve(client, {"nope": "https://e/x"})
    assert resp.status_code == 502


def test_proxy_forwards_range_and_relays_206(httpx_mock: HTTPXMock):
    client = _client()
    secret = client.app.state.proxy_secret
    token = sign(secret, "https://cdn.example/v.mp4", "https://uqload.is/", "uqload")

    httpx_mock.add_response(
        url="https://cdn.example/v.mp4",
        status_code=206,
        headers={
            "Content-Range": "bytes 0-1023/5000000",
            "Accept-Ranges": "bytes",
            "Content-Type": "video/mp4",
        },
        content=b"x" * 1024,
    )

    resp = client.get(
        "/api/stream/proxy", params={"token": token}, headers={"Range": "bytes=0-1023"}
    )
    assert resp.status_code == 206
    assert resp.headers["content-range"] == "bytes 0-1023/5000000"
    assert resp.headers["accept-ranges"] == "bytes"

    sent = httpx_mock.get_requests()[0]
    assert sent.headers["Range"] == "bytes=0-1023"
    assert sent.headers["Referer"] == "https://uqload.is/"
    # fsvid's CDN serves a decoy to any request that doesn't accept br.
    assert "br" in sent.headers["Accept-Encoding"]


def test_proxy_retries_a_rate_limited_segment_once(
    httpx_mock: HTTPXMock, monkeypatch: pytest.MonkeyPatch
):
    monkeypatch.setattr(stream_route.time, "sleep", lambda _s: None)
    client = _client()
    token = sign(client.app.state.proxy_secret, "https://cdn.example/s.ts", "", "ophim")
    httpx_mock.add_response(url="https://cdn.example/s.ts", status_code=429)
    httpx_mock.add_response(
        url="https://cdn.example/s.ts",
        content=b"G" * 188,
        headers={"Content-Type": "video/mp2t"},
    )
    resp = client.get("/api/stream/proxy", params={"token": token})
    assert (resp.status_code, len(httpx_mock.get_requests())) == (200, 2)


@pytest.mark.parametrize(
    ("own", "provider", "expected"),
    [
        (True, "anything", True),
        (False, "flixhq", False),
        (("flixhq", "yflix"), "flixhq", True),
        (("flixhq", "yflix"), "ophim", False),
    ],
)
def test_a_site_picks_its_own_qualities_for_all_or_some_providers(
    own, provider, expected
):
    class Site:
        source_qualities = own

    assert stream_route._own_qualities(Site(), provider) is expected


def test_proxy_head_mp4_reports_real_size_and_dlna_features(httpx_mock: HTTPXMock):
    # DLNA renderers probe with HEAD; the total size (from a short ranged GET —
    # presigned hosts 403 upstream HEADs) and byte-seek DLNA features are what
    # let them fetch the moov index from the tail of non-faststart mp4s.
    client = _client()
    secret = client.app.state.proxy_secret
    mp4 = sign(secret, "https://cdn.example/v.mp4", "https://uqload.is/", "uqload")

    httpx_mock.add_response(
        url="https://cdn.example/v.mp4",
        status_code=206,
        headers={"Content-Range": "bytes 0-0/5000000", "Content-Type": "video/mp4"},
        content=b"x",
    )

    resp = client.head("/api/stream/proxy", params={"token": mp4})
    assert resp.status_code == 200
    assert resp.headers["content-type"].startswith("video/mp4")
    assert resp.headers["accept-ranges"] == "bytes"
    assert resp.headers["content-length"] == "5000000"
    assert "DLNA.ORG_OP=01" in resp.headers["contentfeatures.dlna.org"]
    assert resp.headers["transfermode.dlna.org"] == "Streaming"

    sent = httpx_mock.get_requests()[0]
    assert sent.headers["Range"] == "bytes=0-188"


@pytest.mark.parametrize(
    ("served", "head", "kind"),
    [
        ("application/octet-stream", b"G" + bytes(187) + b"G", "video/mp2t"),
        ("application/octet-stream", b"ID3\x04", "audio/aac"),
        ("video/MP2T", b"G", "video/MP2T"),  # Twitch says it itself
    ],
)
def test_proxy_tells_a_segment_for_what_it_is(httpx_mock, served, head, kind):
    # googlevideo serves YouTube's TS video and AAC audio as octet-stream, and
    # HEAD used to say MP4 of anything: a Cast receiver then buffered YouTube
    # and Twitch at 0:00 for ever.
    client = _client()
    token = sign(
        client.app.state.proxy_secret, "https://g.example/seg", "https://y/", "youtube"
    )
    body = head + b"rest"
    httpx_mock.add_response(
        url="https://g.example/seg",
        headers={"Content-Type": served},
        content=body,
        is_reusable=True,
    )

    assert (
        client.head("/api/stream/proxy", params={"token": token})
        .headers["content-type"]
        .startswith(kind)
    )
    resp = client.get("/api/stream/proxy", params={"token": token})
    assert resp.headers["content-type"].startswith(kind)
    assert resp.content == body


@pytest.mark.parametrize("cache", [False, True])
def test_proxy_leaves_shapes_out_of_subtitles(httpx_mock: HTTPXMock, cache):
    client = _client()
    token = sign(client.app.state.proxy_secret, "https://s.example/fr", "", "kisskh")
    words = "WEBVTT\n\n00:01.000 --> 00:02.000\nBonjour\n\n"
    httpx_mock.add_response(
        url="https://s.example/fr",
        headers={"Content-Type": "text/vtt"},
        text=words + "00:03.000 --> 00:04.000\nm 0 0 l 100 0 100 50\n",
    )
    resp = client.get("/api/stream/proxy", params={"token": token, "cache": cache})
    assert resp.status_code == 200
    assert resp.headers["content-type"].startswith("text/vtt")
    assert resp.text.strip() == words.strip()


def test_proxy_head_mp4_survives_probe_failure(httpx_mock: HTTPXMock):
    # An unreachable upstream must not fail the HEAD — just omit the length.
    client = _client()
    secret = client.app.state.proxy_secret
    mp4 = sign(secret, "https://cdn.example/v.mp4", "https://uqload.is/", "uqload")
    httpx_mock.add_exception(Exception("upstream down"))

    resp = client.head("/api/stream/proxy", params={"token": mp4})
    assert resp.status_code == 200
    assert resp.headers["content-type"].startswith("video/mp4")
    assert resp.headers["accept-ranges"] == "bytes"


def test_proxy_head_hls_answers_without_upstream_call(httpx_mock: HTTPXMock):
    client = _client()
    secret = client.app.state.proxy_secret
    hls = sign(secret, "https://cdn.example/master.m3u8", "https://vidzy.org/", "vidzy")

    resp = client.head("/api/stream/proxy", params={"token": hls})
    assert resp.status_code == 200
    assert "mpegurl" in resp.headers["content-type"]
    assert httpx_mock.get_requests() == []


def test_proxy_head_bad_token_403(httpx_mock: HTTPXMock):
    client = _client()
    resp = client.head("/api/stream/proxy", params={"token": "forged.AAAA"})
    assert resp.status_code == 403
    assert httpx_mock.get_requests() == []


def test_proxy_sets_cors_headers(httpx_mock: HTTPXMock):
    # Google Cast's default receiver requires CORS on media responses.
    client = _client()
    secret = client.app.state.proxy_secret
    token = sign(secret, "https://cdn.example/v.mp4", "https://uqload.is/", "uqload")
    # Two upstream hits: the GET relay, then the HEAD's 1-byte size probe.
    httpx_mock.add_response(
        url="https://cdn.example/v.mp4",
        content=b"x" * 16,
        headers={"Content-Type": "video/mp4"},
        is_reusable=True,
    )

    resp = client.get("/api/stream/proxy", params={"token": token})
    assert resp.headers["access-control-allow-origin"] == "*"

    head = client.head("/api/stream/proxy", params={"token": token})
    assert head.headers["access-control-allow-origin"] == "*"


def test_proxy_takes_a_tokens_short_stand_in(httpx_mock: HTTPXMock):
    # LG webOS cuts a media URL at ~1024 characters: TVs get the short one.
    client = _client()
    token = sign(
        client.app.state.proxy_secret, "https://cdn.example/v.mp4", "https://r/", "voe"
    )
    httpx_mock.add_response(url="https://cdn.example/v.mp4", content=b"x" * 16)

    resp = client.get("/api/stream/proxy", params={"token": short_token(token)})
    assert resp.status_code == 200
    assert resp.content == b"x" * 16


def test_proxy_rejects_bad_token_without_upstream_call(httpx_mock: HTTPXMock):
    client = _client()
    resp = client.get("/api/stream/proxy", params={"token": "forged.AAAA"})
    assert resp.status_code == 403
    # No upstream request must have been issued for a rejected token.
    assert httpx_mock.get_requests() == []


def test_proxy_rejects_expired_token_without_upstream_call(httpx_mock: HTTPXMock):
    client = _client()
    secret = client.app.state.proxy_secret
    token = sign(
        secret,
        "https://cdn.example/v.mp4",
        "https://uqload.is/",
        "uqload",
        ttl=-1,
        now=time.time() - 10,
    )
    resp = client.get("/api/stream/proxy", params={"token": token})
    assert resp.status_code == 403
    assert httpx_mock.get_requests() == []


# --------------------------------------------------------------------------- #
# T3 — HLS playlist rewriting
# --------------------------------------------------------------------------- #


def _collect_proxied(
    text: str, base_url: str = "https://cdn.example/hls/master.m3u8"
) -> str:
    """Rewrite a playlist, tagging each minted URL with the absolute target it wraps."""
    return rewrite_playlist(text, base_url, mint_token=lambda url: f"PROXY[{url}]")


def test_rewrite_relative_segments():
    playlist = "#EXTM3U\n#EXTINF:4.0,\nseg0.ts\n#EXTINF:4.0,\nseg1.ts\n"
    out = _collect_proxied(playlist, base_url="https://cdn.example/hls/media.m3u8")
    assert "PROXY[https://cdn.example/hls/seg0.ts]" in out
    assert "PROXY[https://cdn.example/hls/seg1.ts]" in out
    # Non-URI tag lines are untouched.
    assert "#EXTINF:4.0," in out


def test_rewrite_absolute_segments():
    playlist = "#EXTM3U\n#EXTINF:4.0,\nhttps://other.cdn/abs/seg0.ts\n"
    out = _collect_proxied(playlist)
    assert "PROXY[https://other.cdn/abs/seg0.ts]" in out


def test_rewrite_master_variants():
    playlist = (
        "#EXTM3U\n"
        "#EXT-X-STREAM-INF:BANDWIDTH=800000,RESOLUTION=640x360\n"
        "480/index.m3u8\n"
        "#EXT-X-STREAM-INF:BANDWIDTH=2000000,RESOLUTION=1280x720\n"
        "https://other.cdn/720/index.m3u8\n"
    )
    out = _collect_proxied(playlist)
    assert "PROXY[https://cdn.example/hls/480/index.m3u8]" in out
    assert "PROXY[https://other.cdn/720/index.m3u8]" in out


def test_rewrite_aes_key_uri():
    playlist = (
        "#EXTM3U\n"
        '#EXT-X-KEY:METHOD=AES-128,URI="key.bin",IV=0x1234\n'
        "#EXTINF:4.0,\nseg0.ts\n"
    )
    out = _collect_proxied(playlist, base_url="https://cdn.example/hls/media.m3u8")
    assert 'URI="PROXY[https://cdn.example/hls/key.bin]"' in out
    # The rest of the KEY line (METHOD, IV) is preserved.
    assert "METHOD=AES-128" in out
    assert "IV=0x1234" in out


def test_rewrite_map_uri():
    playlist = '#EXTM3U\n#EXT-X-MAP:URI="init.mp4"\n#EXTINF:4.0,\nseg0.m4s\n'
    out = _collect_proxied(playlist, base_url="https://cdn.example/hls/media.m3u8")
    assert 'URI="PROXY[https://cdn.example/hls/init.mp4]"' in out
    assert "PROXY[https://cdn.example/hls/seg0.m4s]" in out


def test_orphan_subtitle_group_is_adopted_onto_variants():
    """Subtitle renditions no variant references would otherwise be ignored.

    vidzy/premium masters ship the renditions but omit `SUBTITLES="..."` on the
    STREAM-INF line; the site patches this in JS before playing, so we do too.
    """
    playlist = (
        "#EXTM3U\n"
        '#EXT-X-MEDIA:TYPE=SUBTITLES,GROUP-ID="subs",NAME="French",'
        'LANGUAGE="fre",URI="subs/fre.m3u8"\n'
        "#EXT-X-STREAM-INF:BANDWIDTH=800000,RESOLUTION=640x360\n"
        "index.m3u8\n"
    )
    out = _collect_proxied(playlist, base_url="https://cdn.example/hls/master.m3u8")
    assert 'SUBTITLES="subs"' in out
    # The rendition's own URI is still proxied, and the variant still resolves.
    assert 'URI="PROXY[https://cdn.example/hls/subs/fre.m3u8]"' in out
    assert "PROXY[https://cdn.example/hls/index.m3u8]" in out


def test_already_associated_master_is_left_alone():
    playlist = (
        "#EXTM3U\n"
        '#EXT-X-MEDIA:TYPE=SUBTITLES,GROUP-ID="subs",NAME="French",'
        'LANGUAGE="fre",URI="subs/fre.m3u8"\n'
        '#EXT-X-STREAM-INF:BANDWIDTH=800000,SUBTITLES="subs"\n'
        "index.m3u8\n"
    )
    out = _collect_proxied(playlist, base_url="https://cdn.example/hls/master.m3u8")
    assert out.count('SUBTITLES="subs"') == 1


def test_master_without_subtitles_is_unchanged():
    playlist = "#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=800000\nindex.m3u8\n"
    out = _collect_proxied(playlist, base_url="https://cdn.example/hls/master.m3u8")
    assert "SUBTITLES=" not in out


def test_rewrite_preserves_byterange_and_blanks():
    playlist = "#EXTM3U\n\n#EXT-X-BYTERANGE:75232@0\nseg0.ts\n"
    out = _collect_proxied(playlist, base_url="https://cdn.example/hls/media.m3u8")
    assert "#EXT-X-BYTERANGE:75232@0" in out
    assert "PROXY[https://cdn.example/hls/seg0.ts]" in out


def test_proxy_impersonates_chrome_for_vidzy(monkeypatch):
    """vidzy's CDN 403s non-browser TLS, so its upstream fetch must impersonate."""
    from sestudio.web.routes import stream

    calls: list[bool] = []

    def fake_new_client(**kwargs):
        calls.append(kwargs.get("impersonate", False))
        raise RuntimeError("stop before any network")

    monkeypatch.setattr(stream, "new_client", fake_new_client)
    monkeypatch.setattr(stream, "_shared", {})
    client = TestClient(
        create_app(live_domain="https://fs03.lol"), raise_server_exceptions=False
    )
    secret = client.app.state.proxy_secret
    for provider in ("vidzy", "uqload"):
        token = sign(secret, "https://cdn.example/v.m3u8", "https://r/", provider)
        client.get("/api/stream/proxy", params={"token": token})

    assert calls == [True, False]


def test_proxy_serves_rewritten_playlist_end_to_end(httpx_mock: HTTPXMock, monkeypatch):
    from sestudio.web.routes import stream

    # Keep vidzy on the plain httpx transport so httpx_mock can answer.
    monkeypatch.setattr(stream, "IMPERSONATE_PROVIDERS", frozenset())
    client = _client()
    secret = client.app.state.proxy_secret
    token = sign(
        secret, "https://cdn.example/hls/master.m3u8", "https://vidzy.org/", "vidzy"
    )

    httpx_mock.add_response(
        url="https://cdn.example/hls/master.m3u8",
        headers={"Content-Type": "application/vnd.apple.mpegurl"},
        text="#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=800000\n480/index.m3u8\n",
    )

    resp = client.get("/api/stream/proxy", params={"token": token})
    assert resp.status_code == 200
    assert "mpegurl" in resp.headers["content-type"]
    # The variant URI is now a proxy link carrying a signed token, not the raw CDN URL.
    assert "480/index.m3u8" not in resp.text
    assert "/api/stream/proxy?token=" in resp.text

    # And that minted token resolves back to the correct absolute segment URL.
    minted = resp.text.strip().splitlines()[-1]
    inner_token = minted.split("token=", 1)[1]
    payload = verify(secret, urllib.parse.unquote(inner_token))
    assert payload["u"] == "https://cdn.example/hls/480/index.m3u8"
    assert payload["r"] == "https://vidzy.org/"

    # Gzipped for a client that accepts it (a long video's playlist is MBs),
    # plain for one that does not.
    assert resp.headers.get("content-encoding") == "gzip"
    httpx_mock.add_response(
        url="https://cdn.example/hls/master.m3u8",
        headers={"Content-Type": "application/vnd.apple.mpegurl"},
        text="#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=800000\n480/index.m3u8\n",
    )
    plain = client.get(
        "/api/stream/proxy",
        params={"token": token},
        headers={"Accept-Encoding": "identity"},
    )
    assert "content-encoding" not in plain.headers
    # The same playlist; only the minted tokens' expiry differs.
    assert plain.text.splitlines()[:-1] == resp.text.splitlines()[:-1]


# --------------------------------------------------------------------------- #
# Re-encoded at every quality from the source down
# --------------------------------------------------------------------------- #


def test_resolve_gives_the_stream_and_leaves_how_to_play_it_to_the_plan():
    src = StreamSource(
        url="https://cdn.example/v.mp4", referer="https://uqload.is/", provider="uqload"
    )
    client = _client({"uqload": _FakeProvider(source=src)})
    body = _resolve(client, {"uqload": "https://e/x"}).json()

    assert set(body) == {"url", "proxy_url", "kind", "provider", "subtitles"}
    assert body["url"] == body["proxy_url"]


def test_the_stream_master_is_built_from_what_ffmpeg_reads_through_the_proxy(
    monkeypatch,
):
    from sestudio import downloaded
    from sestudio import hls_encode

    client = _client()
    token = sign(
        client.app.state.proxy_secret,
        "https://cdn.example/master.m3u8",
        "https://vidzy.org/",
        "vidzy",
    )
    read: list[tuple[str, bool]] = []

    def fake_probe(url: str, hls: bool):
        read.append((url, hls))
        return downloaded.StreamProbe(30.0, 1280, 720, 1, 1, False, hls)

    monkeypatch.setattr(downloaded, "probe_stream", fake_probe)
    monkeypatch.setattr(hls_encode, "stream_segment", lambda *a, **k: None)
    quoted = urllib.parse.urlencode({"token": token})

    master = client.get(f"/api/stream/hls?{quoted}")
    media = client.get(f"/api/stream/hls?{quoted}&rung=360")

    assert master.status_code == 200
    # ffmpeg reads the server's own proxy, which carries the host's headers,
    # asking for a master's best variant only, at most 1080p: a 2160p source
    # is too heavy to decode and re-encode as it plays.
    assert read[0] == (
        f"http://127.0.0.1:8080/api/stream/proxy?{quoted}&best=1&cache=1&height=1080",
        True,
    )
    uris = [line for line in master.text.splitlines() if not line.startswith("#")]
    assert uris == [f"hls?{quoted}&rung={r}" for r in (0, 480, 360, 240, 144)]
    assert media.text.splitlines()[-2] == f"segment?{quoted}&rung=360&index=4"


@pytest.mark.parametrize("named", [True, False])
def test_the_re_encoded_master_keeps_the_sources_captions(monkeypatch, named):
    """Without them the player has no caption menu once AI frames or a lower
    quality are on. Some masters never name the captions on their pictures."""
    from sestudio import downloaded
    from sestudio.web.proxy import best_variant, rewrite_playlist
    from sestudio.web.routes import stream

    used = ',SUBTITLES="subs0"' if named else ""
    master = "\n".join(
        [
            "#EXTM3U",
            '#EXT-X-MEDIA:TYPE=SUBTITLES,GROUP-ID="subs0",NAME="Français",'
            'LANGUAGE="fr",DEFAULT=YES,URI="fre/index.m3u8"',
            f"#EXT-X-STREAM-INF:BANDWIDTH=763945,RESOLUTION=1280x720{used}",
            "v.m3u8",
        ]
    )
    read = rewrite_playlist(
        best_variant(master, 1080), "https://cdn.example/m.m3u8", lambda u: f"/p?{u}"
    )
    monkeypatch.setattr(stream, "_text_of", lambda url: read)
    monkeypatch.setattr(
        downloaded,
        "probe_stream",
        lambda url, hls: downloaded.StreamProbe(30.0, 1280, 720, 1, 1, False, hls),
    )
    client = _client()
    token = sign(
        client.app.state.proxy_secret,
        "https://cdn.example/m.m3u8",
        "https://luluvid.com/",
        "luluvid",
    )

    lines = client.get(f"/api/stream/hls?token={token}&fps=60").text.splitlines()

    assert 'URI="/p?https://cdn.example/fre/index.m3u8"' in lines[1]
    pictures = [x for x in lines if x.startswith("#EXT-X-STREAM-INF")]
    assert len(pictures) == 5
    assert all(x.endswith(',SUBTITLES="subs0"') for x in pictures)


def test_a_forged_token_reads_nothing(monkeypatch):
    from sestudio import downloaded

    monkeypatch.setattr(
        downloaded, "probe_stream", lambda *a, **k: pytest.fail("probed")
    )
    client = _client()
    for route in ("hls", "segment?index=0&", "tv"):
        sep = "" if route.endswith("&") else "?"
        assert client.get(f"/api/stream/{route}{sep}token=abc").status_code == 403


def test_proxy_applies_the_sites_fix(httpx_mock: HTTPXMock):
    from sestudio.sites.base import ProxyFix

    app = create_app(live_domain="https://fs03.lol")
    site = app.state.sites["uniquestream"]
    site.proxy_fix = lambda url: (
        ProxyFix({"x-am-media-id": "m"}, lambda body: body.upper())
        if url.endswith("key.bin")
        else None
    )
    httpx_mock.add_response(
        url="https://cdn/keys/key.bin",
        match_headers={"x-am-media-id": "m"},
        content=b"secret",
    )
    httpx_mock.add_response(url="https://cdn/seg.ts", content=b"segment")
    client = TestClient(app)

    def fetch(url: str) -> bytes:
        token = sign(
            app.state.proxy_secret,
            url,
            "https://anime.uniquestream.net/",
            "uniquestream",
        )
        return client.get("/api/stream/proxy", params={"token": token}).content

    assert fetch("https://cdn/keys/key.bin") == b"SECRET"
    assert fetch("https://cdn/seg.ts") == b"segment"


def test_best_variant_keeps_the_best_picture_and_its_audio_only():
    """The server's own ffmpeg reads every variant of a master before starting."""
    from sestudio.web.proxy import best_variant, master_variants

    master = "\n".join(
        [
            "#EXTM3U",
            '#EXT-X-MEDIA:URI="a-low.m3u8",TYPE=AUDIO,GROUP-ID="233"',
            '#EXT-X-MEDIA:URI="a-high.m3u8",TYPE=AUDIO,GROUP-ID="234"',
            '#EXT-X-STREAM-INF:BANDWIDTH=310801,RESOLUTION=426x240,AUDIO="233"',
            "v240.m3u8",
            '#EXT-X-STREAM-INF:BANDWIDTH=7417746,RESOLUTION=1920x1080,AUDIO="234"',
            "v1080.m3u8",
            '#EXT-X-STREAM-INF:BANDWIDTH=4553846,RESOLUTION=1280x720,AUDIO="234"',
            "v720.m3u8",
        ]
    )

    out = best_variant(master)

    assert "v1080.m3u8" in out and "a-high.m3u8" in out
    assert not any(x in out for x in ("v240", "v720", "a-low"))
    media = "#EXTM3U\n#EXTINF:6,\nseg0.ts"
    assert best_variant(media) == media
    # A quality picked from the master's own: the best at most that tall,
    # else the shortest.
    assert "v720.m3u8" in best_variant(master, 720)
    assert not any(x in best_variant(master, 720) for x in ("v1080", "v240"))
    assert "v240.m3u8" in best_variant(master, 100)
    assert [h for _w, h, _b in master_variants(master)] == [1080, 720, 240]


def test_resolve_lets_youtube_be_played_at_its_own_qualities():
    """No re-encode on offer: the player picks one of the master's variants."""
    client = _client()
    site = client.app.state.sites["youtube"]
    site.resolve_candidate = lambda cand, providers: StreamSource(
        url="https://manifest.googlevideo.com/api/manifest/hls_variant/x/file/index.m3u8",
        referer="https://www.youtube.com/watch?v=x",
        provider="youtube",
    )
    body = client.post(
        "/api/stream/resolve",
        json={"embed_urls": {"youtube": "https://youtu.be/x"}, "source": "youtube"},
    ).json()

    assert body["kind"] == "hls"
    plan = client.post(
        "/api/media/plan", json={"url": body["url"], "screen": "browser"}
    ).json()
    assert plan["mode"] == "untouched" and plan["url"] == body["url"]


def test_late_subtitles_are_asked_for_after_the_stream():
    client = _client()
    site = client.app.state.sites["bflix"]
    site.resolve_candidate = lambda cand, providers: StreamSource(
        url="https://cdn.example/m.m3u8",
        referer="https://vidnest.fun/",
        provider="primesrc",
        subtitles_from=("bflix", cand.embed_url),
    )
    asked = []

    def subtitles(path):
        asked.append(path)
        return [Subtitle("https://cache.example/fr.vtt", "fr", "Français", True)]

    site.subtitles = subtitles
    body = client.post(
        "/api/stream/resolve",
        json={"embed_urls": {"primesrc": "movie/550"}, "source": "bflix"},
    ).json()
    assert (body["subtitles"], asked) == ([], [])

    (late,) = client.get(body["subtitles_url"]).json()
    assert asked == ["movie/550"]
    assert (late["lang"], late["label"], late["default"]) == ("fr", "Français", True)
    token = urllib.parse.parse_qs(urllib.parse.urlsplit(late["proxy_url"]).query)[
        "token"
    ][0]
    assert verify(client.app.state.proxy_secret, token)["u"].endswith("/fr.vtt")

    # The stream's own token is not one for subtitles, nor is a forged one.
    stream = body["url"].split("?")[1]
    assert client.get(f"/api/stream/subtitles?{stream}").status_code == 403
    assert client.get("/api/stream/subtitles?token=x.y").status_code == 403


def test_proxy_relays_a_compressed_body_decoded_without_its_length(
    httpx_mock: HTTPXMock,
):
    import gzip

    from pytest_httpx import IteratorStream

    client = _client()
    secret = client.app.state.proxy_secret
    token = sign(secret, "https://cdn.example/v.mp4", "https://uqload.is/", "uqload")
    body = b"x" * 1024
    packed = gzip.compress(body)
    httpx_mock.add_response(
        url="https://cdn.example/v.mp4",
        headers={
            "Content-Type": "video/mp4",
            "Content-Encoding": "gzip",
            "Content-Length": str(len(packed)),
        },
        stream=IteratorStream([packed]),
    )

    resp = client.get("/api/stream/proxy", params={"token": token})
    assert resp.content == body
    assert resp.headers.get("content-length") != str(len(packed))


def test_proxy_refuses_a_playlist_that_lists_itself(httpx_mock: HTTPXMock):
    # fsvid's decoy: a master whose only variant is its own URL looped ffmpeg.
    client = _client()
    secret = client.app.state.proxy_secret
    url = "https://cdn.example/hls/index.m3u8"
    token = sign(secret, url, "https://fsvid.lol/", "premium")
    httpx_mock.add_response(
        url=url,
        headers={"Content-Type": "application/vnd.apple.mpegurl"},
        text="#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=1400000\nindex.m3u8\n",
    )

    resp = client.get("/api/stream/proxy", params={"token": token})
    assert resp.status_code == 502


# --------------------------------------------------------------------------- #
# cache=1 — what the server's own ffmpeg reads is fetched once
# --------------------------------------------------------------------------- #


@pytest.fixture
def empty_cache():
    stream_route._cache.clear()
    stream_route._after.clear()
    stream_route._cache_size = 0
    yield
    stream_route._cache.clear()
    stream_route._cache_size = 0


def _cached_get(client, url, headers=None, provider="luluvid"):
    token = sign(client.app.state.proxy_secret, url, "https://r/", provider)
    return client.get(
        "/api/stream/proxy", params={"token": token, "cache": 1}, headers=headers
    )


def test_cache_fetches_a_segment_once_and_serves_ranges(
    httpx_mock: HTTPXMock, empty_cache
):
    client = _client()
    body = bytes(range(256)) * 4
    httpx_mock.add_response(
        url="https://cdn.example/seg-1.ts",
        content=body,
        headers={"content-type": "video/mp2t", "content-length": str(len(body))},
    )
    whole = _cached_get(client, "https://cdn.example/seg-1.ts")
    part = _cached_get(
        client, "https://cdn.example/seg-1.ts", headers={"Range": "bytes=10-19"}
    )
    tail = _cached_get(
        client, "https://cdn.example/seg-1.ts", headers={"Range": "bytes=1000-"}
    )
    assert whole.status_code == 200 and whole.content == body
    assert part.status_code == 206 and part.content == body[10:20]
    assert part.headers["content-range"] == f"bytes 10-19/{len(body)}"
    assert tail.content == body[1000:]
    assert len(httpx_mock.get_requests()) == 1
    # The upstream is asked whole: the range is cut from what is kept.
    assert "range" not in httpx_mock.get_requests()[0].headers


def test_cache_rewrites_playlists_with_cache_kept(httpx_mock: HTTPXMock, empty_cache):
    client = _client()
    httpx_mock.add_response(
        url="https://cdn.example/index.m3u8",
        text='#EXTM3U\n#EXT-X-KEY:METHOD=AES-128,URI="key"\n#EXTINF:6,\nseg-1.ts\n#EXT-X-ENDLIST\n',
    )
    first = _cached_get(client, "https://cdn.example/index.m3u8")
    again = _cached_get(client, "https://cdn.example/index.m3u8")
    uris = [line for line in first.text.splitlines() if "/api/stream/proxy" in line]
    assert len(uris) == 2 and all("&cache=1" in uri for uri in uris)
    assert again.text == first.text
    assert len(httpx_mock.get_requests()) == 1


def test_cache_never_keeps_a_live_playlist(httpx_mock: HTTPXMock, empty_cache):
    client = _client()
    live = "#EXTM3U\n#EXTINF:6,\nseg-1.ts\n"
    httpx_mock.add_response(url="https://cdn.example/live.m3u8", text=live)
    httpx_mock.add_response(url="https://cdn.example/live.m3u8", text=live)
    _cached_get(client, "https://cdn.example/live.m3u8")
    _cached_get(client, "https://cdn.example/live.m3u8")
    assert len(httpx_mock.get_requests()) == 2


def test_cache_streams_a_big_body_as_usual(httpx_mock: HTTPXMock, empty_cache):
    client = _client()
    big = str(stream_route._CACHE_ITEM + 1)
    httpx_mock.add_response(
        url="https://cdn.example/film.mp4",
        content=b"x" * 8,
        headers={"content-type": "video/mp4", "content-length": big},
    )
    httpx_mock.add_response(
        url="https://cdn.example/film.mp4",
        status_code=206,
        content=b"x" * 8,
        headers={"content-type": "video/mp4", "content-range": f"bytes 0-7/{big}"},
    )
    resp = _cached_get(
        client, "https://cdn.example/film.mp4", headers={"Range": "bytes=0-7"}
    )
    assert resp.status_code == 206
    assert not stream_route._cache
    assert httpx_mock.get_requests()[1].headers["range"] == "bytes=0-7"


def _all_come() -> None:
    until = time.monotonic() + 5
    while stream_route._coming and time.monotonic() < until:
        time.sleep(0.01)


def test_the_pieces_after_the_one_asked_are_fetched_ahead(
    httpx_mock: HTTPXMock, empty_cache
):
    client = _client()
    names = [f"seg-{i}.ts" for i in range(12)]
    listed = "".join(f"#EXTINF:4,\n{n}\n" for n in names)
    httpx_mock.add_response(
        url="https://cdn.example/index.m3u8",
        text=f"#EXTM3U\n{listed}#EXT-X-ENDLIST\n",
    )
    for name in names[2:]:
        httpx_mock.add_response(
            url=f"https://cdn.example/{name}",
            content=name.encode(),
            headers={"content-type": "video/mp2t", "content-length": str(len(name))},
        )
    _cached_get(client, "https://cdn.example/index.m3u8")
    assert _cached_get(client, "https://cdn.example/seg-2.ts").content == b"seg-2.ts"
    _all_come()
    # Each once, and none twice: the playlist, the one asked, those after it.
    assert len(httpx_mock.get_requests()) == 2 + stream_route._PIECES_AHEAD
    assert _cached_get(client, "https://cdn.example/seg-3.ts").content == b"seg-3.ts"
    _all_come()
    assert len(httpx_mock.get_requests()) == 3 + stream_route._PIECES_AHEAD


def test_a_host_that_times_out_once_is_asked_again(
    httpx_mock: HTTPXMock, empty_cache, monkeypatch
):
    monkeypatch.setattr(stream_route.time, "sleep", lambda _s: None)
    client = _client()
    httpx_mock.add_response(url="https://cdn.example/a.ts", status_code=504)
    httpx_mock.add_response(
        url="https://cdn.example/a.ts", content=b"ok", headers={"content-length": "2"}
    )
    assert _cached_get(client, "https://cdn.example/a.ts").content == b"ok"


def test_cache_keeps_no_error(httpx_mock: HTTPXMock, empty_cache):
    client = _client()
    httpx_mock.add_response(
        url="https://cdn.example/seg-2.ts",
        status_code=404,
        content=b"no",
        headers={"content-length": "2"},
    )
    assert _cached_get(client, "https://cdn.example/seg-2.ts").status_code == 404
    assert not stream_route._cache


def test_transcode_source_reads_through_the_cache():
    client = _client()
    token = sign(
        client.app.state.proxy_secret, "https://cdn.example/m.m3u8", "", "luluvid"
    )

    class _Req:
        app = client.app

    url, hls = stream_route.transcode_source(_Req(), token, height=720)
    assert "cache=1" in url and hls


def test_segment_at_finds_the_segment_playing():
    from sestudio.web.hls import segment_at

    assert segment_at([6.0, 6.0, 6.0], 0) == 0
    assert segment_at([6.0, 6.0, 6.0], 6.0) == 1
    assert segment_at([6.0, 6.0, 6.0], 17.9) == 2
    assert segment_at([6.0, 6.0, 6.0], 99) == 2
    assert segment_at([], 5) == 0


@pytest.mark.parametrize("cache", [0, 1])
@pytest.mark.parametrize("hidden", [True, False])
def test_proxy_uncovers_a_stream_hidden_behind_an_image(httpx_mock, hidden, cache):
    image = b"\x89PNG\r\n\x1a\n" + bytes(40) + b"IEND\xaeB`\x82"
    ts = (b"G" + bytes(187)) * 5
    client = _client()
    url = f"https://y.example/seg-{hidden}"  # what is cached is kept between tests
    token = sign(client.app.state.proxy_secret, url, "https://y/", "yflix")
    httpx_mock.add_response(
        url=url,
        headers={"Content-Type": "image/png"},
        content=image + ts if hidden else image,
    )
    resp = client.get("/api/stream/proxy", params={"token": token, "cache": cache})
    assert resp.content == (ts if hidden else image)
    kind = "video/mp2t" if hidden else "image/png"
    assert resp.headers["content-type"].startswith(kind)


@pytest.mark.parametrize("cache", [0, 1])
def test_a_txt_is_a_playlist_only_when_it_holds_one(httpx_mock, cache):
    """vidnest gives its video segments made-up extensions, .txt among them."""
    client = _client()
    segment = b"\x00\x00\x00 stypiso6\n//[\xff\n" + bytes(range(256))
    sent = {
        f"https://v.example/{cache}/seg.txt": segment,
        f"https://v.example/{cache}/master.txt": b"#EXTM3U\n#EXTINF:6,\nseg.txt\n",
    }
    got = []
    for url, content in sent.items():
        httpx_mock.add_response(
            url=url, headers={"Content-Type": "text/plain"}, content=content
        )
        token = sign(client.app.state.proxy_secret, url, "https://v/", "flixhq")
        got.append(
            client.get("/api/stream/proxy", params={"token": token, "cache": cache})
        )
    assert got[0].content == segment
    assert "/api/stream/proxy?token=" in got[1].text


# --------------------------------------------------------------------------- #
# A dead quality never stops the video
# --------------------------------------------------------------------------- #

_LADDER = (
    "#EXTM3U\n"
    '#EXT-X-STREAM-INF:BANDWIDTH=1,RESOLUTION=854x480,CODECS="avc1.a,mp4a.b"\n480.m3u8\n'
    '#EXT-X-STREAM-INF:BANDWIDTH=2,RESOLUTION=1280x720,CODECS="avc1.c,mp4a.b"\n720.m3u8\n'
    '#EXT-X-STREAM-INF:BANDWIDTH=3,RESOLUTION=1920x1080,CODECS="mp4a.b,avc1.d"\n1080.m3u8\n'
    '#EXT-X-STREAM-INF:BANDWIDTH=3,RESOLUTION=854x480,CODECS="hvc1.d,mp4a.b"\nhevc.m3u8\n'
)
_MEDIA = "#EXTM3U\n#EXTINF:6,\nseg-1.ts\n#EXT-X-ENDLIST\n"


def _read(client, name: str, **params):
    token = sign(
        client.app.state.proxy_secret,
        f"https://cdn.test/{name}",
        "https://r/",
        "flixhq",
    )
    return client.get("/api/stream/proxy", params={"token": token, **params})


def test_stand_ins_are_the_nearest_of_the_same_codecs():
    base = "https://cdn.test/"
    found = stand_ins(_LADDER, f"{base}m.m3u8")
    assert found[f"{base}480.m3u8"] == [f"{base}720.m3u8", f"{base}1080.m3u8"]
    assert found[f"{base}hevc.m3u8"] == []
    assert stand_ins(_MEDIA, base) == {}


@pytest.mark.parametrize("params", [{}, {"cache": 1}])
def test_a_quality_that_hangs_or_fails_plays_the_nearest_that_answers(
    httpx_mock: HTTPXMock, empty_cache, params
):
    client = _client()
    httpx_mock.add_response(url="https://cdn.test/m.m3u8", text=_LADDER)
    httpx_mock.add_exception(httpx.ReadTimeout("hung"), url="https://cdn.test/480.m3u8")
    httpx_mock.add_response(url="https://cdn.test/720.m3u8", status_code=502)
    httpx_mock.add_response(
        url="https://cdn.test/1080.m3u8", text=_MEDIA, is_reusable=True
    )
    _read(client, "m.m3u8", **params)
    first = _read(client, "480.m3u8", **params)
    assert first.status_code == 200 and "/api/stream/proxy" in first.text
    # Remembered: the dead ones are not waited for again (each mock answers once).
    assert _read(client, "480.m3u8", **params).status_code == 200


def test_when_no_quality_answers_the_failure_is_told(
    httpx_mock: HTTPXMock, empty_cache
):
    client = _client()
    httpx_mock.add_response(url="https://cdn.test/m.m3u8", text=_LADDER)
    httpx_mock.add_response(
        url=re.compile(r"https://cdn\.test/\d+\.m3u8"),
        status_code=404,
        is_reusable=True,
    )
    _read(client, "m.m3u8")
    assert _read(client, "480.m3u8").status_code == 404
