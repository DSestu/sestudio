from __future__ import annotations

import asyncio
import gzip
import hashlib
import http.cookiejar
import logging
import re
import threading
import time
import urllib.parse
from collections import OrderedDict
from collections.abc import Iterator
from concurrent.futures import ThreadPoolExecutor
from typing import Any

import httpx
from fastapi import APIRouter, HTTPException, Query, Request
from fastapi.responses import FileResponse, Response
from pydantic import BaseModel

from sestudio import downloaded
from sestudio import hls_encode
from sestudio import tv_encode
from sestudio import warp
from sestudio.media import is_hls
from sestudio.models import StreamSource, Subtitle
from sestudio.http_client import (
    BROWSER_UA,
    IMPERSONATE_PROVIDERS,
    Upstream,
    new_client,
)
from sestudio.providers.subtitles import is_srt_url, srt_to_vtt, without_shapes
from sestudio.sites import site_for
from sestudio.web.proxy import (
    PROXY_TOKEN_TTL,
    TokenError,
    best_variant,
    caption_lines,
    lists_itself,
    rewrite_playlist,
    sign,
    stand_ins,
    verify,
)
from sestudio.web import live_hls, voices
from sestudio.web.hls import segment_at, serve_segment, warm
from sestudio.web.routes.downloaded import (
    live_ask,
    LIVE_CACHE,
    _playlist,
    check_fps,
    segment_settings,
    master_playlist,
    media_playlist,
    offered_rung,
)
from sestudio.web.tv import live_settings, tv_live_from, tv_run_from, tv_seek, tv_stream
from sestudio.web.streaming import ClosingStreamingResponse

logger = logging.getLogger(__name__)

router = APIRouter()

# Headers sent to the upstream stream host on the client's behalf.
_UA = BROWSER_UA

# Response headers worth relaying from upstream so seeking and content typing work.
_RELAY_HEADERS = ("content-type", "content-range", "accept-ranges", "content-length")

_HLS_CONTENT_TYPE = "application/vnd.apple.mpegurl"

# The Google Cast Default Media Receiver *requires* CORS headers on media (it
# rejects HLS playlists/segments served without them), and they are harmless for
# every other client, so every proxy response carries them.
_CORS_HEADERS = {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Headers": "*",
    "Access-Control-Expose-Headers": "*",
}

# DLNA renderers decide whether they may byte-seek from these headers. Senpai's
# self-hosted mp4s keep their moov atom at the *end* of the file, so a renderer
# that won't range-request the tail can never find the index and declares the
# media unrecognisable — OP=01 (byte seek allowed) is what licenses that fetch.
_DLNA_MP4_HEADERS = {
    "contentFeatures.dlna.org": (
        "DLNA.ORG_OP=01;DLNA.ORG_CI=0;DLNA.ORG_FLAGS=01700000000000000000000000000000"
    ),
    "transferMode.dlna.org": "Streaming",
}


def _sniffed(content_type: str, head: bytes) -> str:
    """*content_type*, or what *head* (a body's first bytes) shows it to be when
    the host says only octet-stream, as googlevideo does for YouTube's segments.

    A Cast receiver picks its demuxer from the type: told MP4 or nothing, it
    buffered YouTube's MPEG-TS video and packed AAC audio at 0:00 for ever.
    """
    if content_type and "octet-stream" not in content_type:
        return content_type
    if head[:1] == b"G" and head[188:189] in (b"", b"G"):  # TS sync bytes
        return "video/mp2t"
    if head[:3] == b"ID3" or head[:2] in (b"\xff\xf1", b"\xff\xf9"):  # ADTS
        return "audio/aac"
    return content_type


_PNG = b"\x89PNG\r\n\x1a\n"
#: How far into a body a hidden stream is looked for.
_HIDDEN_WITHIN = 64 * 1024


def _hidden_at(head: bytes) -> int:
    """Where the MPEG-TS starts in a segment dressed up as a PNG image (yflix's
    host), 0 when *head* is anything else: hls.js skips the image, ffmpeg and a
    TV read nothing past it."""
    end = head.find(b"IEND") if head.startswith(_PNG) else -1
    if end < 0:
        return 0
    for at in range(end + 8, len(head) - 376):
        if head[at] == head[at + 188] == head[at + 376] == 0x47:  # TS sync bytes
            return at
    return 0


def _total_size(resp: Any) -> int | None:
    """Total resource size from a ranged response (Content-Range), else Content-Length."""
    content_range = resp.headers.get("content-range", "")
    if "/" in content_range:
        total = content_range.rsplit("/", 1)[1]
        if total.isdigit():
            return int(total)
    length = resp.headers.get("content-length")
    # Only trust Content-Length when the server ignored the range (plain 200);
    # on a 206 it is the fragment size, not the file size.
    if resp.status_code == 200 and length and length.isdigit():
        return int(length)
    return None


def _is_playlist(url: str, content_type: str) -> bool:
    parsed = urllib.parse.urlparse(url)
    return (
        parsed.path.lower().endswith((".m3u8", ".txt"))
        or parsed.fragment == ".m3u8"  # how sites/web.py marks a nameless one
        or "mpegurl" in content_type.lower()
    )


def _sent_playlist(upstream: httpx.Response, asked: str = "") -> bool:
    """Whether *upstream* sent a playlist, by its name or that of *asked*.

    A .txt is read to tell: a playlist for some hosts (yflix's master.txt), but
    vidnest names its video segments at random, one in ten of them .txt, and
    rewriting those as text broke every film. Reading it again gives the same bytes.
    """
    content_type = upstream.headers.get("content-type", "")
    names = [str(upstream.url), *([asked] if asked else [])]
    if not any(_is_playlist(name, content_type) for name in names):
        return False
    if "mpegurl" in content_type.lower() or not any(
        urllib.parse.urlparse(name).path.lower().endswith(".txt") for name in names
    ):
        return True
    # shortcut: such a segment is relayed once it is all here; peek at its first
    # bytes instead if a slow host makes players give up on it.
    return upstream.read().lstrip().startswith(b"#EXTM3U")


#: Short stand-ins for proxy tokens, handed to TVs (see `short_token`).
# shortcut: one entry per cast, never pruned; expire them with their token if
# a long-running server ever holds enough to matter.
_SHORT_TOKENS: dict[str, str] = {}


def short_token(token: str) -> str:
    """A short stand-in for *token*, accepted wherever it is.

    LG webOS cuts a media URL at about 1024 characters, and a YouTube token
    alone is longer: the TV then asks for half a token and gets a 403.
    """
    short = hashlib.sha256(token.encode()).hexdigest()[:16]
    _SHORT_TOKENS[short] = token
    return short


def _verify(request: Request, token: str) -> dict[str, Any]:
    try:
        return verify(request.app.state.proxy_secret, _SHORT_TOKENS.get(token, token))
    except TokenError as exc:
        raise HTTPException(status_code=403, detail=str(exc)) from exc


# How the streams of pasted links are fetched, by the id their tokens carry.
# Like the tokens themselves, they don't outlive the process.
_upstreams: OrderedDict[str, Upstream] = OrderedDict()
_UPSTREAMS_KEPT = 500


def keep_upstream(upstream: Upstream | None) -> str:
    """The id a token names *upstream* by, "" for none."""
    if upstream is None:
        return ""
    _upstreams[upstream.id] = upstream
    _upstreams.move_to_end(upstream.id)
    while len(_upstreams) > _UPSTREAMS_KEPT:
        _upstreams.popitem(last=False)
    return upstream.id


def upstream_of(payload: dict[str, Any]) -> Upstream | None:
    """How to fetch a token's target; None for the usual way."""
    if "h" not in payload:
        return None
    try:
        return _upstreams[payload["h"]]
    except KeyError:
        raise HTTPException(status_code=403, detail="Expired proxy token") from None


def _proxy_url(
    secret: bytes, target_url: str, referer: str, provider: str, upstream: str = ""
) -> str:
    token = sign(
        secret, target_url, referer, provider, ttl=PROXY_TOKEN_TTL, upstream=upstream
    )
    return "/api/stream/proxy?" + urllib.parse.urlencode({"token": token})


# The tallest variant of a master the server reads to re-encode, unless a
# height is asked for: flixhq's 2160p is 16 Mbps, too much to decode and encode
# as it plays, and every lighter rung was encoded down from it.
_READ_HEIGHT = 1080


def _own_qualities(site: Any, provider: str) -> bool:
    """Whether *site* plays *provider*'s masters with their own qualities: True
    for all of them, or a tuple of the providers that do."""
    own = getattr(site, "source_qualities", False)
    return own is True or (isinstance(own, tuple) and provider in own)


def source_qualities(request: Request, token: str) -> bool:
    """Whether the stream behind *token* carries its own qualities (YouTube,
    Twitch): a quality is then picked from them, read alone, rather than
    re-encoded down from the best one."""
    provider = _verify(request, token)["p"]
    try:
        site = site_for(request.app.state.sites, provider)
    except KeyError:
        return False
    return _own_qualities(site, provider)


def transcode_source(
    request: Request, token: str, height: int = 0, *, cache: bool = True
) -> tuple[str, bool]:
    """The URL ffmpeg reads a proxied stream from, and whether it is HLS.

    With *height*, a master is read at its best variant that tall at most.
    Without *cache*, nothing is read ahead or kept: for one glance at it.

    The server's own proxy, not the host: it already carries the Referer, the
    browser-like headers and the TLS fingerprint the host checks, and rewrites
    a playlist's segments and keys to come back through it.
    """
    payload = _verify(request, token)
    if not height and not source_qualities(request, token):
        height = _READ_HEIGHT
    # shortcut: loopback, so a server bound to one LAN address only cannot
    # reach itself here; pass the bound host through app state if that happens.
    state = request.app.state
    # Plain HTTP, the loopback listener with --no-http: ffmpeg refuses the self-signed cert.
    port = getattr(state, "local_http_port", None) or state.http_port
    base = (
        f"http://127.0.0.1:{port}"
        if port is not None
        else f"https://127.0.0.1:{state.https_port}"
    )
    # best=1: a master comes back holding its best variant only (best_variant).
    # cache=1: what it reads more than once is fetched once (see `_kept`).
    query = urllib.parse.urlencode(
        {
            "token": token,
            "best": 1,
            **({"cache": 1} if cache else {}),
            **({"height": height} if height else {}),
        }
    )
    return f"{base}/api/stream/proxy?{query}", is_hls(payload["u"])


class ResolveRequest(BaseModel):
    embed_urls: dict[str, str]  # provider -> embed url
    # Optional "mp4"/"hls": keep looking for a provider serving this kind before
    # settling. Device downloads ask for mp4 so they can relay bytes directly
    # instead of paying for an ffmpeg remux.
    prefer_kind: str | None = None
    # Id of the ContentSite that produced the embeds; it owns their resolution.
    source: str = "fstream"


def described(secret: bytes, provider: str, source: StreamSource) -> dict[str, Any]:
    """*source* as the player takes it, its real URLs sealed in proxy tokens."""
    via = keep_upstream(source.upstream)
    proxy_url = _proxy_url(secret, source.url, source.referer, source.provider, via)
    return {
        "url": proxy_url,
        # The same, by the name apps up to 1.26 read it.
        "proxy_url": proxy_url,
        "kind": "hls" if is_hls(source.url) else "mp4",
        "provider": provider,
        **({"loop": True} if source.loop else {}),
        "subtitles": _described_subtitles(
            secret, source.subtitles, source.referer, source.provider, via
        ),
        # Their host is slow: the player asks for them once this one plays.
        **(
            {"subtitles_url": _subtitles_url(secret, source.subtitles_from, source)}
            if source.subtitles_from
            else {}
        ),
    }


def _described_subtitles(
    secret: bytes, subtitles: list[Subtitle], referer: str, provider: str, via: str = ""
) -> list[dict[str, Any]]:
    """Sidecar subtitles go through the same proxy: they are fetched from
    the stream host and need its Referer just as the segments do."""
    return [
        {
            "proxy_url": _proxy_url(secret, sub.url, referer, provider, via),
            "lang": sub.lang,
            "label": sub.label,
            "default": sub.default,
        }
        for sub in subtitles
    ]


def _subtitles_url(secret: bytes, asked: tuple[str, str], source: StreamSource) -> str:
    site_id, path = asked
    token = sign(secret, path, source.referer, site_id)
    return "/api/stream/subtitles?" + urllib.parse.urlencode({"token": token})


@router.get("/stream/subtitles")
def late_subtitles(token: str, request: Request) -> list[dict[str, Any]]:
    """The subtitles of a stream that did not wait for them (``subtitles_url``)."""
    asked = _verify(request, token)
    site = request.app.state.sites.get(asked["p"])
    if site is None:  # a stream's own token, whose "p" is a host
        raise HTTPException(status_code=403, detail="Not a token for subtitles")
    return _described_subtitles(
        request.app.state.proxy_secret, site.subtitles(asked["u"]), asked["r"], site.id
    )


@router.post("/stream/resolve")
async def resolve_stream(body: ResolveRequest, request: Request) -> dict[str, Any]:
    """Resolve an episode's providers to a proxied, playable descriptor.

    The owning site orders and resolves its candidates, so a dead uqload embed
    falls back to vidzy/netu — same behaviour as downloads. Never leaks the raw
    stream URL (it is sealed inside the proxy token). How to play it on a screen
    is ``/api/media/plan``'s to say.
    """
    providers = request.app.state.providers
    secret = request.app.state.proxy_secret
    try:
        site = site_for(request.app.state.sites, body.source)
    except KeyError:
        raise HTTPException(status_code=400, detail=f"Unknown source: {body.source}")
    errors: list[str] = []
    fallback: dict[str, Any] | None = None

    for cand in site.stream_candidates(body.embed_urls):
        try:
            source = await asyncio.to_thread(site.resolve_candidate, cand, providers)
        except Exception as exc:  # noqa: BLE001 — try the next candidate on any failure
            logger.debug("Provider %s failed to resolve: %s", cand.provider, exc)
            errors.append(f"{cand.provider}: {exc}")
            continue
        result = described(secret, cand.provider, source)
        kind = result["kind"]
        # With a preferred kind, remember the first working source but keep
        # looking for one of the requested kind.
        if body.prefer_kind and kind != body.prefer_kind:
            fallback = fallback or result
            continue
        return result

    if fallback is not None:
        return fallback

    detail = (
        "All providers failed — " + "; ".join(errors)
        if errors
        else "No supported provider"
    )
    raise HTTPException(status_code=502, detail=detail)


# The plain upstream client, kept open across requests: a new one per request
# paid a TLS handshake on every segment, nearly doubling its fetch time (0.84 s
# against 0.46 s for a Twitch segment). It keeps no cookies, as a fresh client
# would not. The impersonating one stays per request: curl_cffi sessions are not
# meant to be shared between threads.
# One per way out (`warp.for_sources`), as the setting can change under way.
_shared: dict[str | None, httpx.Client] = {}
_shared_lock = threading.Lock()


def _upstream_client(provider: str, url: str, via: Upstream | None) -> httpx.Client:
    if via is not None:
        return via.client()
    if provider in IMPERSONATE_PROVIDERS:
        return new_client(impersonate=True)
    proxy = warp.for_sources(url)
    with _shared_lock:
        if proxy not in _shared:
            _shared[proxy] = new_client(
                proxy=proxy,
                cookies=http.cookiejar.CookieJar(
                    http.cookiejar.DefaultCookiePolicy(allowed_domains=[])
                ),
            )
        return _shared[proxy]


def _release(client: httpx.Client, via: Upstream | None) -> None:
    if via is not None:
        via.release(client)
    elif client not in _shared.values():
        client.close()


def _rewritten_playlist(
    request: Request,
    upstream: httpx.Response,
    raw: bytes,
    fix: Any,
    payload: dict[str, Any],
    *,
    best: bool,
    height: int,
    cache: bool = False,
) -> bytes:
    """An upstream playlist rewritten so every URI in it comes back through
    this proxy (still with `cache` when it was asked with it)."""
    provider: str = payload["p"]
    if fix is not None and upstream.is_success:
        raw = fix.transform(raw)
    if lists_itself(raw.decode("utf-8", errors="replace"), str(upstream.url)):
        logger.warning("%s sent a playlist that lists itself", provider)
        raise HTTPException(
            status_code=502, detail="The source sent a playlist that loops"
        )
    _remember_qualities(raw.decode("utf-8", errors="replace"), str(upstream.url))
    if cache:
        _remember_pieces(raw.decode("utf-8", errors="replace"), str(upstream.url))
    if best or height:
        raw = best_variant(raw.decode("utf-8", errors="replace"), height).encode()
    secret_bytes = request.app.state.proxy_secret
    suffix = "&cache=1" if cache else ""

    def _mint(absolute_url: str) -> str:
        return (
            _proxy_url(
                secret_bytes,
                absolute_url,
                payload["r"],
                provider,
                payload.get("h", ""),
            )
            + suffix
        )

    return rewrite_playlist(
        raw.decode("utf-8", errors="replace"), str(upstream.url), _mint
    ).encode()


# What the server's own ffmpeg reads, kept a while. Each segment it encodes is
# a new ffmpeg run, which reads the master, its playlists, the key and the first
# segment of every rendition again before it seeks: about fifteen requests. A
# host that answers one request every 2 s (lulustream's) then never got past
# segment 2, re-encoding for AI frames. The player's own reads are not cached:
# it asks for each once.
_CACHE_TTL = 600.0
_CACHE_BYTES = 256 * 1024 * 1024
_CACHE_ITEM = 16 * 1024 * 1024
# url -> (stored at, status, media type, body)
_cache: OrderedDict[str, tuple[float, int, str, bytes]] = OrderedDict()
_cache_size = 0
_cache_lock = threading.Lock()
# One fetch per URL at a time, the others then served what it kept. Striped:
# two URLs on one stripe only wait their turn.
_fetch_locks = [threading.Lock() for _ in range(256)]
_RANGE_RE = re.compile(r"bytes=(\d*)-(\d*)")


def _cache_get(key: str) -> tuple[int, str, bytes] | None:
    with _cache_lock:
        hit = _cache.get(key)
        if hit is None:
            return None
        if time.monotonic() - hit[0] > _CACHE_TTL:
            _cache_drop(key)
            return None
        _cache.move_to_end(key)
        return hit[1], hit[2], hit[3]


def _cache_drop(key: str) -> None:
    global _cache_size
    _cache_size -= len(_cache.pop(key)[3])


def _cache_put(key: str, status: int, media_type: str, body: bytes) -> None:
    global _cache_size
    with _cache_lock:
        if key in _cache:
            _cache_drop(key)
        _cache[key] = (time.monotonic(), status, media_type, body)
        _cache_size += len(body)
        while _cache_size > _CACHE_BYTES:
            _cache_drop(next(iter(_cache)))


def _cached_response(
    request: Request, status: int, media_type: str, body: bytes
) -> Response:
    """*body* as asked: the byte range of a Range header, or whole."""
    headers = {**_CORS_HEADERS, "Accept-Ranges": "bytes"}
    asked = _RANGE_RE.fullmatch(request.headers.get("range", "").strip())
    if status != 200 or asked is None or not (asked[1] or asked[2]):
        return Response(
            body, status_code=status, media_type=media_type, headers=headers
        )
    size = len(body)
    if asked[1]:
        start = int(asked[1])
        end = min(int(asked[2]), size - 1) if asked[2] else size - 1
    else:  # the last N bytes
        start, end = max(0, size - int(asked[2])), size - 1
    if start > end:
        headers["Content-Range"] = f"bytes */{size}"
        return Response(status_code=416, headers=headers)
    headers["Content-Range"] = f"bytes {start}-{end}/{size}"
    return Response(
        body[start : end + 1], status_code=206, media_type=media_type, headers=headers
    )


def _ask(
    client: httpx.Client, req: httpx.Request, again: tuple[int, ...] = (429,)
) -> httpx.Response:
    """*req* sent, its body still to be read; once more if answered one of *again*."""
    try:
        upstream = client.send(req, stream=True)
        if upstream.status_code in again:
            # Relays like ophim's answer 429 in short bursts: one retry rides most out.
            upstream.close()
            time.sleep(1)
            upstream = client.send(req, stream=True)
    except httpx.TransportError as exc:
        logger.info("Stream host unreachable: %s", type(exc).__name__)
        raise HTTPException(502, "The video's host did not answer") from exc
    return upstream


# One quality of a master can be dead while the others play (vidnest's 480p
# hung, its 1080p answered), and players or ffmpeg given that one show nothing.
# quality's playlist URL -> itself and its stand-ins, in the order to ask.
_QUALITY_TIMEOUT = 4.0
_QUALITIES_KEPT = 2000
_qualities: OrderedDict[str, list[str]] = OrderedDict()
_qualities_lock = threading.Lock()


def _remember_qualities(text: str, base_url: str) -> None:
    with _qualities_lock:
        for url, others in stand_ins(text, base_url).items():
            if others:
                _qualities[url] = [url, *others]
                _qualities.move_to_end(url)
        while len(_qualities) > _QUALITIES_KEPT:
            _qualities.popitem(last=False)


def _ask_quality(
    client: httpx.Client, url: str, headers: dict[str, str]
) -> httpx.Response:
    """*url* asked; when it is a quality whose playlist hangs or fails, the
    nearest one that answers instead."""
    order = _qualities.get(url, [])
    for i, candidate in enumerate(order):
        req = client.build_request(
            "GET", candidate, headers=headers, timeout=_QUALITY_TIMEOUT
        )
        try:
            upstream = _ask(client, req)
        except HTTPException:
            continue
        # 429 is the host refusing us, whatever the quality: asking more is worse.
        if upstream.is_success or upstream.status_code == 429:
            if i:
                logger.info("A quality did not answer; playing its nearest instead")
                # Asked first from now on, until the master is read again.
                with _qualities_lock:
                    _qualities[url] = order[i:] + order[:i]
            return upstream
        upstream.close()
    # Nothing to stand in for it: some hosts answer a 504 now and then.
    # A subtitle file holds nothing up, and BFlix's took up to 15 s to come.
    patience = 30 if url.endswith(".vtt") else client.timeout
    req = client.build_request("GET", url, headers=headers, timeout=patience)
    return _ask(client, req, (429, 502, 503, 504))


# Pieces of a playlist fetched ahead of the one ffmpeg asks for. It reads them
# one after another, so a host that takes 2 s to answer each, short as they are,
# gave a segment slower than it plays; side by side they come several times faster.
_PIECES_AHEAD = 8
_ahead_pool = ThreadPoolExecutor(max_workers=6, thread_name_prefix="pieces")
# piece URL -> those after it, nearest first
_after: OrderedDict[str, list[str]] = OrderedDict()
_AFTER_KEPT = 20_000
_coming: set[str] = set()  # being fetched ahead, or in line
_after_lock = threading.Lock()
#: Seconds nothing is fetched ahead once a host answered 429, or sent a piece
#: that cannot be kept.
_AHEAD_REST = 60.0
_resting: dict[str, float] = {}  # provider -> until when


def _remember_pieces(text: str, base_url: str) -> None:
    """Note the order of the pieces of a finished playlist, for `_read_ahead`.
    Not of one cut out of a single file, whose pieces have one URL."""
    if "#EXT-X-ENDLIST" not in text or "#EXT-X-BYTERANGE" in text:
        return
    lines = (line.strip() for line in text.splitlines())
    pieces = [urllib.parse.urljoin(base_url, x) for x in lines if x and x[0] != "#"]
    with _after_lock:
        for i, piece in enumerate(pieces):
            _after[piece] = pieces[i + 1 : i + 1 + _PIECES_AHEAD]
            _after.move_to_end(piece)
        while len(_after) > _AFTER_KEPT:
            _after.popitem(last=False)


def _read_ahead(
    request: Request,
    payload: dict[str, Any],
    headers: dict[str, str],
    via: Upstream | None,
) -> None:
    """Start fetching the pieces after the one *payload* names, to be kept."""
    provider: str = payload["p"]
    if time.monotonic() < _resting.get(provider, 0):
        return
    site = request.app.state.sites.get(provider)

    def fetch(url: str) -> None:
        try:
            fix = site.proxy_fix(url) if site is not None else None
            asked = {**headers, **fix.headers} if fix is not None else headers
            found = _kept(request, {**payload, "u": url}, asked, fix, False, 0, via)
            if found is None or found[0] == 429:
                _resting[provider] = time.monotonic() + _AHEAD_REST
        except Exception as exc:  # noqa: BLE001 - ffmpeg asks for it itself
            logger.debug("A piece was not fetched ahead: %s", type(exc).__name__)
        finally:
            with _after_lock:
                _coming.discard(url)

    with _after_lock:
        for url in _after.get(payload["u"], []):
            if url not in _coming and _cache_get(f"{url}|0|0") is None:
                _coming.add(url)
                _ahead_pool.submit(fetch, url)


def _kept(
    request: Request,
    payload: dict[str, Any],
    upstream_headers: dict[str, str],
    fix: Any,
    best: bool,
    height: int,
    via: Upstream | None,
) -> tuple[int, str, bytes] | None:
    """The status, type and body of what *payload* names, from what is kept, or
    fetched whole once if it is not yet; None for a body too big to keep (a
    film's mp4), which is then streamed as any other."""
    target_url: str = payload["u"]
    key = f"{target_url}|{int(best)}|{height}"
    with _fetch_locks[hash(target_url) % len(_fetch_locks)]:
        hit = _cache_get(key)
        if hit is not None:
            return hit
        client = _upstream_client(payload["p"], target_url, via)
        try:
            upstream = _ask_quality(client, target_url, upstream_headers)
            try:
                content_type = upstream.headers.get("content-type", "")
                playlist = _sent_playlist(upstream, target_url if via else "")
                length = upstream.headers.get("content-length", "")
                if not playlist and not (
                    length.isdigit() and int(length) <= _CACHE_ITEM
                ):
                    return None
                raw = upstream.read()
            finally:
                upstream.close()
        finally:
            _release(client, via)
        if playlist:
            body = _rewritten_playlist(
                request,
                upstream,
                raw,
                fix,
                payload,
                best=best,
                height=height,
                cache=True,
            )
            text = body.decode("utf-8", errors="replace")
            # A live playlist grows: kept, it would end the stream where it was.
            keep = "#EXT-X-ENDLIST" in text or "#EXT-X-STREAM-INF" in text
            media_type = _HLS_CONTENT_TYPE
        else:
            body = (
                fix.transform(raw) if fix is not None and upstream.is_success else raw
            )
            if at := _hidden_at(body[:_HIDDEN_WITHIN]):
                body, content_type = body[at:], "video/mp2t"
            body = without_shapes(body)
            keep = True
            media_type = (
                _sniffed(content_type, body[:189]) or content_type or "video/mp2t"
            )
        if keep and upstream.status_code == 200:
            _cache_put(key, 200, media_type, body)
        return upstream.status_code, media_type, body


@router.api_route("/stream/proxy", methods=["GET", "HEAD"])
def proxy_stream(
    token: str,
    request: Request,
    best: bool = False,
    height: int = Query(0, ge=0),
    cache: bool = False,
) -> Response:
    """Stream an upstream media resource through the server, injecting the provider Referer.

    Only tokens this process signed (and not yet expired) are honoured; verification
    happens before any upstream request is made.

    *cache*: the server's own ffmpeg reading (see `transcode_source`), whose
    small bodies are kept a while (see `_kept`).
    """
    payload = _verify(request, token)

    target_url: str = payload["u"]
    referer: str = payload["r"]
    provider: str = payload["p"]
    via = upstream_of(payload)

    upstream_headers = {
        "User-Agent": _UA,
        "Referer": referer,
        # A browser's: fsvid's CDN answers anything without "br" with a decoy
        # (a master listing itself, playlists for segments), which looped
        # ffmpeg forever. httpx decodes all three (br through brotli).
        "Accept-Encoding": "gzip, deflate, br",
        # Some CDN nodes (e.g. vidzy's u*.vidzy.cc) 403 requests that lack the
        # Sec-Fetch-* headers a real browser sends; without these the master
        # playlist / segments are rejected even with a valid token and referer.
        "Sec-Fetch-Dest": "empty",
        "Sec-Fetch-Mode": "cors",
        "Sec-Fetch-Site": "cross-site",
    }
    if via is not None:
        upstream_headers = via.dress(upstream_headers)

    # DLNA renderers probe with HEAD before playing. Playlists are answered
    # locally, but mp4 HEADs must carry the real Content-Length: without the
    # total size a renderer cannot range-request the tail of the file, and
    # senpai's non-faststart mp4s keep their moov index there. Upstream HEAD
    # itself is no use — presigned URLs are GET-only (R2 answers HEAD with 403)
    # — so the size comes from a one-byte ranged GET.
    if request.method == "HEAD":
        if _is_playlist(target_url, ""):
            return Response(
                status_code=200,
                media_type=_HLS_CONTENT_TYPE,
                headers=dict(_CORS_HEADERS),
            )
        headers = {"Accept-Ranges": "bytes", **_DLNA_MP4_HEADERS, **_CORS_HEADERS}
        try:
            probe = _upstream_client(provider, target_url, via)
            try:
                resp = probe.get(
                    target_url, headers={**upstream_headers, "Range": "bytes=0-188"}
                )
            finally:
                _release(probe, via)
            length = _total_size(resp)
            if length is not None:
                headers["Content-Length"] = str(length)
            media_type = _sniffed(resp.headers.get("content-type", ""), resp.content)
        except Exception as exc:  # noqa: BLE001 — a HEAD without length still helps
            logger.debug("HEAD size probe failed for %s: %s", provider, exc)
            media_type = ""
        if not media_type or "octet-stream" in media_type:
            media_type = "video/mp4"
        return Response(status_code=200, media_type=media_type, headers=headers)

    # A site whose player fetches and rewrites part of its media its own way
    # (an obfuscated HLS key) gets the same treatment here.
    site = request.app.state.sites.get(provider)
    fix = site.proxy_fix(target_url) if site is not None else None
    if cache:
        _read_ahead(request, payload, dict(upstream_headers), via)
    if fix is not None:
        upstream_headers.update(fix.headers)

    if cache and not is_srt_url(target_url):
        kept = _kept(request, payload, upstream_headers, fix, best, height, via)
        if kept is not None:
            return _cached_response(request, *kept)

    range_header = request.headers.get("range")
    if range_header:
        upstream_headers["Range"] = range_header

    client = _upstream_client(provider, target_url, via)
    try:
        upstream = _ask_quality(client, target_url, upstream_headers)
    except HTTPException:
        _release(client, via)
        raise

    # SubRip sidecars are served as WebVTT: that is all a <track> loads.
    if is_srt_url(target_url):
        try:
            raw = upstream.read()
        finally:
            upstream.close()
            _release(client, via)
        return Response(
            content=without_shapes(srt_to_vtt(raw)),
            status_code=upstream.status_code,
            media_type="text/vtt",
            headers=dict(_CORS_HEADERS),
        )

    # HLS playlists are fetched whole and rewritten so the client only ever
    # talks to this proxy; media segments are streamed through byte-for-byte.
    try:
        playlist = _sent_playlist(upstream, target_url if via else "")
    except Exception:
        upstream.close()
        _release(client, via)
        raise
    if playlist:
        try:
            raw = upstream.read()
        finally:
            upstream.close()
            _release(client, via)
        rewritten = _rewritten_playlist(
            request, upstream, raw, fix, payload, best=best, height=height
        )
        headers = dict(_CORS_HEADERS)
        # A long video's playlist lists thousands of segment URLs: 4.2 MB for a
        # 3.5-hour YouTube video, three of them per video, and 307 kB gzipped.
        if "gzip" in request.headers.get("accept-encoding", ""):
            rewritten = gzip.compress(rewritten, compresslevel=1)
            headers.update({"Content-Encoding": "gzip", "Vary": "Accept-Encoding"})
        return Response(
            content=rewritten,
            status_code=upstream.status_code,
            media_type=_HLS_CONTENT_TYPE,
            headers=headers,
        )

    if fix is not None:  # a small body, read whole to be rewritten
        try:
            raw = upstream.read()
        finally:
            upstream.close()
            _release(client, via)
        return Response(
            content=fix.transform(raw) if upstream.is_success else raw,
            status_code=upstream.status_code,
            media_type="application/octet-stream",
            headers=dict(_CORS_HEADERS),
        )

    relay = {h: upstream.headers[h] for h in _RELAY_HEADERS if h in upstream.headers}
    if "content-encoding" in upstream.headers:  # the body is relayed decoded
        relay.pop("content-length", None)
    relay.update(_DLNA_MP4_HEADERS)
    relay.update(_CORS_HEADERS)
    chunks = upstream.iter_bytes()
    try:
        first = next(chunks, b"")
        if upstream.status_code == 200 and b"WEBVTT" in first[:9]:
            first = without_shapes(first + b"".join(chunks))
            for sized in ("content-length", "accept-ranges"):
                relay.pop(sized, None)
        while first.startswith(_PNG) and len(first) < _HIDDEN_WITHIN:
            more = next(chunks, b"")
            if not more:
                break
            first += more
    except Exception:
        upstream.close()
        _release(client, via)
        raise
    if at := _hidden_at(first[:_HIDDEN_WITHIN]):
        first = first[at:]
        for sized in ("content-length", "content-range", "accept-ranges"):
            relay.pop(sized, None)
        relay["content-type"] = "video/mp2t"
    if sniffed := _sniffed(relay.get("content-type", ""), first):
        relay["content-type"] = sniffed

    def body() -> Iterator[bytes]:
        try:
            yield first
            yield from chunks
        finally:
            upstream.close()
            _release(client, via)

    return ClosingStreamingResponse(
        body(), status_code=upstream.status_code, headers=relay
    )


async def _probe(
    request: Request, token: str, height: int = 0
) -> tuple[str, downloaded.StreamProbe]:
    url, hls = transcode_source(request, token, height)
    probe = await asyncio.to_thread(downloaded.probe_stream, url, hls=hls)
    if probe is None:
        raise HTTPException(status_code=502, detail="Could not read that stream")
    return url, probe


def _text_of(url: str) -> str:
    """The body at *url*, one of this server's own (see `transcode_source`)."""
    # The loopback HTTPS front has the server's self-signed cert.
    with httpx.Client(verify=False, timeout=30) as client:
        return client.get(url).text


def _captions_of(url: str) -> list[str]:
    """The captions the master at *url* (see `transcode_source`) lists beside
    its picture, which re-encoding does not carry."""
    try:
        return caption_lines(_text_of(url))
    except httpx.HTTPError as exc:
        logger.warning("Could not read the captions: %s", type(exc).__name__)
        return []


@router.get("/stream/hls")
async def stream_hls(
    token: str,
    request: Request,
    rung: int | None = None,
    fps: int = 0,
    live: str | None = None,
    ai: str = "",
    at: float = 0,
) -> Response:
    """A provider's stream re-encoded as it plays, as ``/downloaded/hls`` is a
    stored file: the master without *rung*, that quality's segments with it.
    *at*: the second the player starts from, whose segments are warmed first."""
    check_fps(fps)
    url, probe = await _probe(request, token)
    durations = hls_encode.segment_durations(probe.duration)
    if durations is None and not probe.hls:
        raise HTTPException(status_code=502, detail="Length of that stream is unknown")
    query = urllib.parse.urlencode({"token": token})
    rate = f"&fps={fps}" if fps else ""
    rate += "&" + urllib.parse.urlencode({"live": live}) if live else ""
    rate += "&" + urllib.parse.urlencode({"ai": ai}) if ai else ""
    variants = hls_encode.ladder(probe.width, probe.height)
    if rung is None:
        start = f"&at={at:g}" if at > 0 else ""
        captions = await asyncio.to_thread(_captions_of, url) if probe.hls else []
        return master_playlist(
            variants, f"hls?{query}{rate}{start}", fps, probe.fps, captions
        )
    rung = offered_rung(variants, rung)
    uri = f"segment?{query}&rung={rung}{rate}"
    if durations is None:
        settings = await segment_settings(request, live, rung, fps, lambda: variants)
        followed = live_hls.follow(url, probe)
        ask = voices.allowed(live_ask(request, live, ai))
        lines = await asyncio.to_thread(
            followed.playlist, live or f"{settings}", settings, uri, ask
        )
        if lines is None:
            raise HTTPException(status_code=502, detail="That live stream sent nothing")
        response = _playlist(lines)
        response.headers["Cache-Control"] = LIVE_CACHE
        return response
    response = media_playlist(durations, uri)
    # Warmed as a stored file's are: the player wants the first one at once.
    rung, fps = await segment_settings(request, live, rung, fps, lambda: variants)
    warm(
        url,
        (rung, fps),
        hls_encode.draws(fps, probe.fps),
        len(durations),
        lambda i: hls_encode.stream_segment(url, i, rung, hls=probe.hls, fps=fps),
        segment_at(durations, at),
    )
    return response


@router.get("/stream/live", include_in_schema=False)
def live_source(
    followed: str = Query(alias="id"), start: int = 0, part: str = ""
) -> Response:
    """A live stream's own segments from one on, for the ffmpeg that encodes it
    for a TV (see `live_hls.Live.reading_from`)."""
    found = live_hls.by_id(followed)
    if found is None:
        raise HTTPException(status_code=404, detail="No such live stream")
    response = _playlist(found.source_playlist(start, part))
    response.headers["Cache-Control"] = LIVE_CACHE
    return response


@router.get("/stream/segment")
async def stream_segment(
    token: str,
    request: Request,
    index: int = Query(..., ge=0),
    rung: int = 0,
    fps: int = 0,
    live: str | None = None,
    ai: str = "",
) -> Response:
    """One segment of the playlist above, transcoded now if it is not cached."""
    check_fps(fps)
    url, hls = transcode_source(request, token)

    def variants() -> list[tuple[int, int, int, int]]:
        probe = downloaded.probe_stream(url, hls=hls)
        return hls_encode.ladder(probe.width, probe.height) if probe else []

    rung, fps = await segment_settings(request, live, rung, fps, variants)
    probe = await asyncio.to_thread(downloaded.probe_stream, url, hls=hls)
    durations = hls_encode.segment_durations(probe.duration if probe else None)
    ask = live_ask(request, live, ai)
    if probe and probe.hls and durations is None:
        followed = live_hls.follow(url, probe)
        segment = await followed.segment(live or f"{(rung, fps)}", (rung, fps), index)
        if segment is not None:
            segment = await voices.live_segment(segment, ask, followed, index)
    else:
        segment = await serve_segment(
            url,
            len(durations or ()),
            index,
            (rung, fps),
            bool(probe and hls_encode.draws(fps, probe.fps)),
            lambda i: hls_encode.stream_segment(url, i, rung, hls=hls, fps=fps),
            lambda i: hls_encode.stream_drawn(url, i, rung, hls=hls, fps=fps),
        )
    if segment is None:
        raise HTTPException(status_code=404, detail="No such segment")
    if ask and durations:
        segment = await voices.segment(
            segment,
            ask,
            lambda: voices.media_once(
                ("stream", url, False),
                lambda: voices.streamed(url, hls, "", []),
            ),
            index,
            durations,
        )
    # Never cached under a live id: the same URL comes at another rate once changed.
    live = live or str(ask or "")
    headers = {**_CORS_HEADERS, **({"Cache-Control": LIVE_CACHE} if live else {})}
    return FileResponse(segment, media_type="video/mp2t", headers=headers)


@router.api_route("/stream/tv", methods=["GET", "HEAD"])
async def stream_tv(
    token: str,
    request: Request,
    rung: int = Query(0, ge=0),
    fps: int = 0,
    live: str | None = None,
    height: int = Query(0, ge=0),
    ai: str = "",
) -> Response:
    """A provider's stream re-encoded for a DLNA TV, as ``/downloaded/tv`` is a
    stored file. For HLS, which few TVs follow, and for a lighter quality or
    another frame rate. *height* reads a master at its variant that tall at
    most (see `source_qualities`)."""
    check_fps(fps)
    url, probe = await _probe(request, token, height)
    start, headers = tv_seek(request, probe.duration)
    if request.method == "HEAD":
        return Response(media_type=tv_encode.TV_MEDIA_TYPE, headers=headers)
    if probe.hls and not probe.duration:
        run_from = tv_live_from(live_hls.follow(url, probe), probe)
    else:
        run_from = tv_run_from(
            url, probe.hdr, probe.fps, stream=probe,
            media_of=lambda _track: voices.streamed(url, probe.hls, "", []),
        )  # fmt: skip
    settings = live_settings(request, live, rung, fps, ai=ai)
    return tv_stream(request, start, settings, run_from, headers, live)
