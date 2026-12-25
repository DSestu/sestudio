"""Any other link: a page or a file yt-dlp can read (docs/SPEC-open-links.md).

A site that turns the server away is asked again as Chrome, then as Chrome
through the WARP tunnel; the stream is fetched the way its page was.
"""

from __future__ import annotations

import logging
import re
from typing import Any
from urllib.parse import unquote, urlsplit

import httpx
import yt_dlp
import yt_dlp.networking._urllib
from yt_dlp.utils.networking import std_headers

from sestudio import guard, warp
from sestudio.catalogs import TtlCache
from sestudio.downloader import js_runtime_args
from sestudio.http_client import BROWSER_UA, Upstream
from sestudio.media import is_hls
from sestudio.models import StreamSource
from sestudio.providers.base import StreamProvider
from sestudio.sites import split
from sestudio.sites.base import SiteError, StreamCandidate
from sestudio.sites.creators import YTDLP_ARGS, _YtDlpSite, video_card

# How a page is asked for, in order: (as Chrome, through WARP).
WAYS = ((False, False), (True, False), (True, True))
# A signed stream address can end sooner than YouTube's: read the page again.
_INFO_TTL = 30 * 60

# An AVI, FLV or OGV is taken only when it is all there is.
_PLAYED = ("mp4", "m4v", "webm", "mov")

_REFUSALS = (403, 429, 451)
_REFUSED = re.compile(r"HTTP Error (403|429|451)|Cloudflare|impersonat", re.I)
_LOCAL = re.compile(rf"\b{guard.REFUSED}\b")
LOCAL = "That address is on the local network: add it as a storage instead"
REFUSED = "The site refused this server, even asked as a browser"
NO_VIDEO = "No video found on this page. Paste the address of the video itself."
# What yt-dlp says is raised too: printed, it would put the link in the log.
_quiet = logging.getLogger(f"{__name__}.yt_dlp")
_quiet.disabled = True
# yt-dlp's reasons, in the app's words.
_REASONS = (
    (re.compile(r"\bDRM\b"), "This video is copy-protected (DRM) and can't play here"),
    (
        re.compile(r"logged.?in|log ?in|sign in|--cookies|credentials", re.I),
        "This site needs a login, which sestudio can't do",
    ),
    (
        re.compile(r"Unsupported URL|No video formats|no video|no media", re.I),
        NO_VIDEO,
    ),
)


class UrllibRH(yt_dlp.networking._urllib.UrllibRH):
    """yt-dlp's plain handler, whose every request goes to the guard. Its own
    lets NO_PROXY, and Windows' list of local addresses, go round a proxy."""

    def _create_instance(self, proxies, cookiejar, legacy_ssl_support=None):
        opener = super()._create_instance({}, cookiejar, legacy_ssl_support)
        address = urlsplit(proxies["all"]).netloc

        def to_guard(request):
            request.set_proxy(address, "http")

        for handler in opener.handlers:
            if isinstance(handler, yt_dlp.networking._urllib.ProxyHandler):
                handler.http_open = handler.https_open = to_guard
        return opener


class _GuardedYoutubeDL(yt_dlp.YoutubeDL):
    @property
    def proxies(self) -> dict[str, str]:
        # "no": or curl would take the environment's NO_PROXY.
        return {"all": self.params["proxy"], "no": ""}

    def build_request_director(self, handlers, preferences=None):
        # The others (websockets) connect by themselves.
        guarded = [UrllibRH, *(h for h in handlers if h.RH_KEY == "CurlCFFI")]
        return super().build_request_director(guarded, preferences)


def _extract(url: str, chrome: bool, through_warp: bool) -> dict[str, Any]:
    """What yt-dlp reads at *url*, with how to fetch its streams the same way
    under ``_upstream``."""
    argv = [
        *YTDLP_ARGS,
        *js_runtime_args(),  # for a page that embeds a YouTube video
        "--proxy",
        guard.proxy_url(through_warp),
        *(["--impersonate", "chrome"] if chrome else []),
        "--no-playlist",
        # shortcut: a page of several videos gives its first, until PR 3.
        "--playlist-items",
        "1",
        url,
    ]
    try:
        options = {**yt_dlp.parse_options(argv).ydl_opts, "logger": _quiet}
        with _GuardedYoutubeDL(options) as ydl:
            info = ydl.sanitize_info(ydl.extract_info(url, download=False)) or {}
            cookies = ydl.cookiejar
    except yt_dlp.utils.YoutubeDLError as exc:
        raise SiteError(str(exc).removeprefix("ERROR: ")) from exc
    if "entries" in info:
        info = next((e for e in info["entries"] if e), {})
    if not info.get("formats"):
        raise SiteError(NO_VIDEO)
    if info.get("extractor_key") in ("HTML5MediaEmbed", "Generic"):
        # The page's title, numbered even when the video is alone on it.
        info["title"] = (info.get("title") or "").removesuffix(" (1)")
    info["_cookies"] = cookies
    return info


def _reason(message: str) -> str:
    for pattern, said in _REASONS:
        if pattern.search(message):
            return said
    # "[generic] some-id: what went wrong"
    return re.sub(r"^\[[^\]]+\] (?:\S+: )?", "", message)


def pick(info: dict[str, Any]) -> tuple[dict[str, Any], str] | None:
    """The format that plays, and its address: the HLS master when there is one,
    with its qualities, else the tallest file holding picture and sound, of those
    browsers play; None when picture and sound only come apart."""
    formats = [f for f in info["formats"] if f.get("url")]
    for f in reversed(formats):
        if str(f.get("protocol", "")).startswith("m3u8"):
            url = f.get("manifest_url") or f["url"]
            # What tells the rest of the app it is HLS; never sent to the host.
            return f, url if ".m3u8" in url else f"{url}#.m3u8"
    files = [
        f
        for f in formats
        if f.get("protocol") in ("http", "https")
        and f.get("vcodec") != "none"
        and f.get("acodec") != "none"
    ]
    if not files:
        return None
    best = max(
        files,
        key=lambda f: (
            f.get("ext") in _PLAYED,
            f.get("height") or 0,
            f.get("ext") == "mp4",  # Safari and TVs play no WebM
        ),
    )
    return best, best["url"]


def host_of(url: str) -> str:
    return (urlsplit(url).hostname or "").removeprefix("www.")


def title_of(info: dict[str, Any], url: str) -> str:
    """The video's title. A bare file has only its name, often "index" or
    "video": progress is kept by title, so its host tells two of them apart."""
    title = info.get("title") or host_of(url)
    name = unquote(urlsplit(url).path.rsplit("/", 1)[-1])
    stem = name.rsplit(".", 1)[0]
    return f"{title} · {host_of(url)}" if title in (name, stem) else title


def _choose(info: dict[str, Any], cookies, chrome: bool, through_warp: bool) -> None:
    """Settle what of *info* plays: its address under ``_stream``, how it is
    fetched under ``_upstream``, a real address to try under ``_first``."""

    def upstream(f: dict[str, Any]) -> Upstream:
        return Upstream(
            # Chrome's own are sent with its handshake: yt-dlp's would clash.
            headers={
                k: v
                for k, v in (f.get("http_headers") or {}).items()
                if not (chrome and std_headers.get(k) == v)
            },
            cookies=cookies,
            impersonate=chrome,
            warp=through_warp,
        )

    whole = pick(info)
    pictures, _sound = split.split_formats(info)
    # A site's combined file is often its small one: the parts go up to its best.
    if pictures and (
        whole is None
        or not is_hls(whole[1])
        and pictures[0]["height"] > (whole[0].get("height") or 0)
    ):
        reader = upstream(pictures[0])
        referer = info.get("webpage_url") or ""
        made = split.written(info, lambda url, most: _head(reader, url, referer, most))
        if made:
            via = upstream(pictures[0])
            via.playlists = made.playlists
            info.update(_stream=made.master, _upstream=via, _first=made.first)
            info["duration"] = info.get("duration") or made.seconds
            return
    if whole is None:
        raise SiteError("Nothing on this page is in a format that plays here")
    info.update(_stream=whole[1], _upstream=upstream(whole[0]), _first=whole[1])


class WebSite(_YtDlpSite):
    id = "web"
    display_name = "Web link"
    films_dirname = "Web"
    # Any file or stream at all: a lower quality is made from it, as for a host's.
    source_qualities = False

    def __init__(self) -> None:
        super().__init__()
        self._info = TtlCache(_INFO_TTL)
        # The first of WAYS worth trying, for links whose stream refused one
        # their page had accepted.
        self._from: dict[str, int] = {}

    def owns_url(self, url: str) -> bool:
        # Never claimed: a link saved without its source must still reach the
        # site it was for. The link route hands over what no other site owns.
        return False

    def _read(self, url: str) -> dict[str, Any]:
        if urlsplit(url).scheme not in ("http", "https"):
            raise SiteError("Not a web address")
        try:
            guard.check(url)
        except guard.LocalAddress as exc:
            raise SiteError(LOCAL) from exc
        for n, (chrome, through_warp) in enumerate(WAYS):
            if n < self._from.get(url, 0):
                continue
            if not through_warp and warp.for_sources():
                continue
            if through_warp and warp.proxy_url() is None:
                break
            try:
                info = _extract(url, chrome, through_warp)
            except SiteError as exc:
                if _LOCAL.search(str(exc)):
                    raise SiteError(LOCAL) from exc
                if _REFUSED.search(str(exc)):
                    continue
                raise SiteError(_reason(str(exc))) from exc
            info["_way"] = n
            info["title"] = title_of(info, url)
            _choose(info, info.pop("_cookies"), chrome, through_warp)
            return info
        raise SiteError(REFUSED)

    def video(self, url: str) -> dict[str, Any]:
        info = self.info(url)
        # Its own address, not the site's canonical one: what is read is kept by it.
        return {
            **video_card(info, self.id, url),
            "page_url": url,
            "channel": info.get("channel") or info.get("uploader") or host_of(url),
            "channel_url": "",
        }

    def resolve_candidate(
        self,
        candidate: StreamCandidate,
        host_resolvers: dict[str, StreamProvider],
    ) -> StreamSource:
        url = candidate.embed_url
        while True:
            info = self.info(url)
            if info.get("is_live"):
                self._info.drop(url)  # good only while the stream runs
            source = StreamSource(
                url=info["_stream"],
                referer=info.get("webpage_url") or url,
                provider=self.id,
                user_agent=BROWSER_UA,
                # Downloads too go through the app's proxy, which has the
                # headers, the cookies and the route.
                via_proxy=True,
                upstream=info["_upstream"],
            )
            if not _refused(source, info["_first"]):
                return source
            # The page let this server in but the stream didn't: next way.
            self._from[url] = info["_way"] + 1
            self._info.drop(url)


def _refused(source: StreamSource, url: str) -> bool:
    """Whether the stream's host turns away what its page accepted."""
    assert source.upstream is not None
    try:
        _head(source.upstream, url, source.referer, 1)
    except httpx.HTTPStatusError as exc:
        return exc.response.status_code in _REFUSALS
    except httpx.HTTPError:
        pass  # the player will say what is wrong with it
    return False


def _head(via: Upstream, url: str, referer: str, most: int) -> bytes:
    """The first *most* bytes at *url*, or more, asked for the way *via* says."""
    client = via.client()
    headers = via.dress({"User-Agent": BROWSER_UA, "Referer": referer})
    headers["Range"] = f"bytes=0-{most - 1}"
    try:
        with client.stream("GET", url, headers=headers) as response:
            response.raise_for_status()
            data = b""
            for part in response.iter_bytes():
                data += part
                if len(data) >= most:  # one that ignores the range sends it all
                    break
            return data
    finally:
        via.release(client)
