"""Any other link: a page or a file yt-dlp can read (docs/SPEC-open-links.md).

A site that turns the server away is asked again as Chrome, then as Chrome
through the WARP tunnel; the stream is fetched the way its page was.
"""

from __future__ import annotations

import logging
import re
import threading
import uuid
from collections import Counter
from collections.abc import Callable
from concurrent.futures import ThreadPoolExecutor, wait
from functools import cache, partial
from http.cookiejar import CookieJar
from typing import Any
from urllib.parse import quote, unquote, urlsplit

import httpx
import yt_dlp
import yt_dlp.networking._urllib
from yt_dlp.utils.networking import std_headers

from sestudio import guard, warp
from sestudio.catalogs import TtlCache
from sestudio.downloaded import glance_stream
from sestudio.downloader import js_runtime_args
from sestudio.http_client import BROWSER_UA, Upstream
from sestudio.media import is_hls
from sestudio.models import Episode, StreamSource
from sestudio.providers.base import StreamProvider
from sestudio.sites import gif, split
from sestudio.sites.base import PageResult, SiteError, StreamCandidate
from sestudio.sites.creators import LANG, YTDLP_ARGS, _YtDlpSite, video_card

# How a page is asked for, in order: (as Chrome, through WARP).
WAYS = ((False, False), (True, False), (True, True))
# A signed stream address can end sooner than YouTube's: read the page again.
_INFO_TTL = 30 * 60

_MOST_VIDEOS = 50
_MEASURE_SECONDS = 10
# A video listed by address only, as against one read with the page.
_ELSEWHERE = ("url", "url_transparent")
_GONE = re.compile(r"\[(private|deleted) video\]", re.I)
# What names one of a page's videos, after the page's own address.
_IN_PAGE = "#video="
# Where a file's name ends, before what a host adds for its version.
_FILE_END = re.compile(r"\.(?:mp4|m4v|webm|mov|mkv|avi|ogv|gif|m3u8|mpd)\b.*", re.I)
# Sites of nothing but GIFs, which serve them as MP4s.
_GIF_HOSTS = re.compile(r"(^|\.)(giphy|tenor)\.com$")
# File names that say nothing of the video.
_NO_NAMES = ("", "index", "master", "manifest", "playlist", "video", "videoplayback")

# An AVI, FLV or OGV is taken only when it is all there is.
_PLAYED = ("mp4", "m4v", "webm", "mov")

_REFUSALS = (403, 429, 451)
_REFUSED = re.compile(r"HTTP Error (403|429|451)|Cloudflare|impersonat", re.I)
_LOCAL = re.compile(rf"\b{guard.REFUSED}\b")
LOCAL = "This link leads to this server itself, or from the web to the local network"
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


def _extract(url: str, chrome: bool, through_warp: bool, lan: bool) -> dict[str, Any]:
    """What yt-dlp reads at *url*, with how to fetch its streams the same way
    under ``_upstream``."""
    argv = [
        *YTDLP_ARGS,
        *js_runtime_args(),  # for a page that embeds a YouTube video
        "--proxy",
        guard.proxy_url(through_warp, lan),
        *(["--impersonate", "chrome"] if chrome else []),
        # Machines at home sign their own certificates.
        *(["--no-check-certificates"] if lan else []),
        "--no-playlist",
        # The videos of a list with pages of their own are read as they are played.
        "--flat-playlist",
        "--playlist-end",
        str(_MOST_VIDEOS),
        url,
    ]
    try:
        options = {**yt_dlp.parse_options(argv).ydl_opts, "logger": _quiet}
        with _GuardedYoutubeDL(options) as ydl:
            info = ydl.sanitize_info(ydl.extract_info(url, download=False)) or {}
            cookies = ydl.cookiejar
    except yt_dlp.utils.YoutubeDLError as exc:
        raise SiteError(str(exc).removeprefix("ERROR: ")) from exc
    if "entries" not in info and not info.get("formats"):
        raise SiteError(NO_VIDEO)
    info["_cookies"] = cookies
    return info


def _reason(message: str) -> str:
    for pattern, said in _REASONS:
        if pattern.search(message):
            return said
    # "[generic] some-id: what went wrong"
    return re.sub(r"^\[[^\]]+\] (?:\S+: )?", "", message)


def _height(f: dict[str, Any]) -> int:
    """A format's height, else the one its file name gives ("clip.480p.webm")."""
    named = re.search(r"(?<!\d)(\d{3,4})p(?![a-z\d])", f["url"].rsplit("/", 1)[-1])
    return f.get("height") or (int(named[1]) if named else 0)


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
            _height(f),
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


def _giphy(url: str) -> dict[str, Any] | None:
    """The GIF a Giphy *url* names, which yt-dlp can't read: Giphy's own MP4 of
    it, at the same address for all."""
    parts = urlsplit(url)
    if not re.search(r"(^|\.)giphy\.com$", parts.hostname or ""):
        return None
    path = [p for p in parts.path.split("/") if p]
    if len(path) > 2 and path[0] == "media":
        name = path[-2]  # /media/<id>/giphy.gif, or with a token before the id
    elif len(path) > 1 and path[0] in ("gifs", "stickers", "embed"):
        name = path[1]
    else:
        return None
    words, _, key = name.rpartition("-")
    title = f"{words.replace('-', ' ').capitalize() or 'GIF'} · Giphy {key}"
    media = f"https://i.giphy.com/media/{key}"
    return _file(f"{media}/giphy.mp4", "mp4", title, url, f"{media}/giphy_s.gif")


def _bare_gif(
    url: str, chrome: bool, through_warp: bool, lan: bool
) -> dict[str, Any] | None:
    """*url* itself when it is a GIF, which yt-dlp takes for a picture."""
    via = Upstream({}, CookieJar(), impersonate=chrome, warp=through_warp, lan=lan)
    try:
        if not _head(via, url, "", 6).startswith(gif.SIGNATURES):
            return None
    except httpx.HTTPError:
        return None
    name = unquote(urlsplit(url).path.rsplit("/", 1)[-1]).rsplit(".", 1)[0]
    return _file(url, "gif", name or "GIF", url, url)


def _file(url: str, ext: str, title: str, page: str, picture: str) -> dict[str, Any]:
    """One file, the way yt-dlp describes a video."""
    return {
        "title": title,
        "webpage_url": page,
        "thumbnail": picture,
        "formats": [{"url": url, "ext": ext, "protocol": "https"}],
        "_cookies": CookieJar(),
    }


def _choose(
    info: dict[str, Any], cookies, chrome: bool, through_warp: bool, lan: bool
) -> None:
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
            lan=lan,
        )

    whole = pick(info)
    pictures, _sound = split.split_formats(info)
    # A site's combined file is often its small one: the parts go up to its best.
    if pictures and (
        whole is None
        or not is_hls(whole[1])
        and pictures[0]["height"] > _height(whole[0])
    ):
        reader = upstream(pictures[0])
        referer = info.get("webpage_url") or ""
        made = split.written(info, lambda url, most: _head(reader, url, referer, most))
        if made:
            via = upstream(pictures[0])
            via.made = dict(made.playlists)
            info.update(_stream=made.master, _upstream=via, _first=made.first)
            info["duration"] = info.get("duration") or made.seconds
            return
    if whole is None:
        raise SiteError("Nothing on this page is in a format that plays here")
    page = info.get("webpage_url") or ""
    info["_loop"] = any(f.get("ext") == "gif" for f in info["formats"]) or bool(
        _GIF_HOSTS.search(urlsplit(page).hostname or "")
    )
    if whole[0].get("ext") == "gif":
        via = upstream(whole[0])
        address = f"http://{uuid.uuid4().hex}.invalid/gif.mp4"
        reader = upstream(whole[0])
        read = partial(_head, reader, whole[1], page, gif.MOST_BYTES + 1)
        via.made = {address: partial(gif.as_mp4, read)}
        info.update(_stream=address, _upstream=via, _first=whole[1])
        return
    info.update(_stream=whole[1], _upstream=upstream(whole[0]), _first=whole[1])


def _private(url: str) -> bool:
    """Whether *url* leads to this machine or its network."""
    try:
        return guard.on_lan(url)
    except guard.LocalAddress:
        return True


def _name(videos: list[dict[str, Any]], title: str, url: str) -> None:
    """Name each of a page's *videos*, and give those with no page of their own
    an address: the page's, with the video's file name."""
    numbered = re.compile(rf"{re.escape(title)}(?: \(\d+\))?")
    files: Counter[str] = Counter()
    for v in videos:
        name = v.get("title") or ""
        if "_stream" in v:
            file = unquote(urlsplit(v["_first"]).path.rsplit("/", 1)[-1])
            files[file] += 1
            again = f"-{files[file]}" if files[file] > 1 else ""
            v["_embed"] = f"{url}{_IN_PAGE}{quote(file, safe='')}{again}"
            if numbered.fullmatch(name):  # the page's title says nothing of it
                name = _FILE_END.sub("", file).replace("_", " ")
                name = "" if name.lower() in _NO_NAMES else f"{name}{again}"
        v["title"] = name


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
        # What was measured, by video: a page read again isn't measured again.
        self._lengths: dict[str, float] = {}
        # This server's own address for a stream, set by the app: ffmpeg measures
        # through it, with the link's headers and route.
        self.local_url: Callable[[StreamSource], str | None] | None = None

    def owns_url(self, url: str) -> bool:
        # Never claimed: a link saved without its source must still reach the
        # site it was for. The link route hands over what no other site owns.
        return False

    def _read(self, url: str) -> dict[str, Any]:
        if urlsplit(url).scheme not in ("http", "https"):
            raise SiteError("Not a web address")
        try:
            lan = guard.on_lan(url)
        except guard.LocalAddress as exc:
            raise SiteError(LOCAL) from exc
        for n, (chrome, through_warp) in enumerate(WAYS):
            if n < self._from.get(url, 0):
                continue
            if not through_warp and not lan and warp.for_sources():
                continue
            if through_warp and (lan or warp.proxy_url() is None):
                break
            try:
                info = _giphy(url) or _extract(url, chrome, through_warp, lan)
            except SiteError as exc:
                if _LOCAL.search(str(exc)):
                    raise SiteError(LOCAL) from exc
                if _REFUSED.search(str(exc)):
                    continue
                reason = _reason(str(exc))
                found = reason == NO_VIDEO and _bare_gif(url, chrome, through_warp, lan)
                if not found:
                    raise SiteError(reason) from exc
                info = found
            info["_way"] = n
            cookies = info.pop("_cookies")
            if "entries" in info:
                return self._several(info, url, cookies, chrome, through_warp, lan)
            if info.get("extractor_key") in ("HTML5MediaEmbed", "Generic"):
                # The page's title, numbered even when the video is alone on it.
                info["title"] = (info.get("title") or "").removesuffix(" (1)")
            info["title"] = title_of(info, url)
            _choose(info, cookies, chrome, through_warp, lan)
            return info
        raise SiteError(REFUSED)

    def _several(
        self,
        info: dict[str, Any],
        url: str,
        cookies,
        chrome: bool,
        through_warp: bool,
        lan: bool,
    ) -> dict[str, Any]:
        """What a page with a list of videos comes to: the videos under
        ``_videos``, or where the only one is under ``_at``."""
        title = info.get("title") or host_of(url)
        entries = [e for e in info["entries"] if e]
        # A list made by its site, or a feed, keeps its order; videos found loose
        # in a page have none, so the longest goes first.
        loose = info.get("extractor_key") in (None, "Generic") and not all(
            e.get("_type") in _ELSEWHERE and e.get("title") for e in entries
        )
        # Each is read as a link of its own later, which could then be on_lan.
        private = cache(_private)
        found: dict[str, dict[str, Any]] = {}  # by address: listed twice is one
        for e in entries:
            if e.get("_type") in _ELSEWHERE:
                address = str(e.get("url"))
                if not lan and private("/".join(address.split("/")[:3])):
                    continue
                if address.startswith("http") and not _GONE.match(e.get("title") or ""):
                    found.setdefault(address, {**e, "_embed": address})
            elif e.get("formats"):
                try:
                    _choose(e, cookies, chrome, through_warp, lan)
                except SiteError:
                    continue
                found.setdefault(e["_first"], e)
        videos = list(found.values())
        _name(videos, title, url)
        if loose and len(videos) > 1:
            videos = self._measured(videos)
        if not videos:
            raise SiteError(NO_VIDEO)
        if len(videos) == 1:
            [only] = videos
            if "_stream" not in only:
                return {"_at": only["_embed"]}
            return {
                **only,
                "title": title_of({"title": title}, url),
                "_way": info["_way"],
            }
        for n, v in enumerate(videos, 1):
            v["title"] = v["title"] or f"Video {n}"
        listed = info.get("playlist_count") or 0
        return {
            "title": title,
            "_way": info["_way"],
            "_videos": videos,
            "_loose": loose,
            "_listed": listed if listed > _MOST_VIDEOS else len(videos),
        }

    def _measured(self, videos: list[dict[str, Any]]) -> list[dict[str, Any]]:
        """*videos* longest first, then the biggest of those whose length can't
        be read, then as listed; without those that can't be opened."""
        stop = threading.Event()

        def measure(v: dict[str, Any]) -> None:
            if "_stream" not in v:
                inside = self._follow(v["_embed"])[1]
                for key in ("title", "duration", "thumbnail"):
                    v[key] = inside.get(key) or v.get(key)
                return
            source = self._source(v, v.get("webpage_url") or "")
            if not v.get("duration"):
                known = self._lengths.get(v["_embed"])
                v["duration"] = known or self._length(source, stop)
                self._lengths[v["_embed"]] = v["duration"]
            if not v.get("duration"):
                v["filesize"] = v.get("filesize") or _size(source, v["_first"])

        pool = ThreadPoolExecutor(8, "measure")
        runs = [pool.submit(measure, v) for v in videos]
        done, _late = wait(runs, timeout=_MEASURE_SECONDS)
        stop.set()
        pool.shutdown(wait=False, cancel_futures=True)
        # A copy: one still being read changes nothing once they are in order.
        kept = [
            dict(v)
            for v, run in zip(videos, runs, strict=True)
            if not (run in done and isinstance(run.exception(), SiteError))
        ]
        return sorted(
            kept, key=lambda v: (-(v.get("duration") or 0), -(v.get("filesize") or 0))
        )

    def _length(self, source: StreamSource, stop: threading.Event) -> float:
        url = self.local_url(source) if self.local_url else None
        if url is None:
            return 0
        seen = glance_stream(url, hls=is_hls(source.url), stop=stop)
        return seen.duration if seen else 0

    def _follow(self, url: str) -> tuple[str, dict[str, Any]]:
        """What *url* holds and where: a page's only video may be another's."""
        for _ in range(3):
            info = self.info(url)
            if "_at" not in info:
                return url, info
            url = info["_at"]
        raise SiteError(NO_VIDEO)

    def fetch_page(self, url: str, lang: str = LANG) -> PageResult:
        try:
            url, info = self._follow(url)
        except SiteError:
            info = {}  # said by the player, as for any video
        if not (videos := info.get("_videos")):
            return super().fetch_page(url, lang)
        episodes = [
            Episode(
                number=n,
                title=v["title"],
                season=1,
                embed_urls={self.id: v["_embed"]},
                langs=[LANG],
                duration=v.get("duration") or 0,
                size=v.get("filesize") or 0,
            )
            for n, v in enumerate(videos, 1)
        ]
        return PageResult(
            season=1, episodes=episodes, is_film=False, available_langs=[LANG]
        )

    def video(self, url: str) -> dict[str, Any]:
        info = self._follow(url)[1]
        if videos := info.get("_videos"):
            lengths = [v.get("duration") or 0 for v in videos]
            info = {
                "title": info["title"],
                "thumbnail": next(
                    filter(None, (v.get("thumbnail") for v in videos)), ""
                ),
                "duration": sum(lengths) if all(lengths) else 0,
                "count": len(videos),
                "listed": info["_listed"],
                "longest_first": info["_loose"],
            }
        # Its own address, not the site's canonical one: what is read is kept by it.
        return {
            **video_card(info, self.id, url),
            **{k: info[k] for k in ("count", "listed", "longest_first") if k in info},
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
        for _ in range(10):  # pages that only point at each other end too
            page, _, _name = url.partition(_IN_PAGE)
            page, info = self._follow(page)
            video = info
            if videos := info.get("_videos"):
                video = next((v for v in videos if v["_embed"] == url), videos[0])
                if "_stream" not in video:
                    if video["_embed"] == url:
                        raise SiteError(NO_VIDEO)
                    url = video["_embed"]
                    continue
            if video.get("is_live"):
                self._info.drop(page)  # good only while the stream runs
            source = self._source(video, page)
            if not _refused(source, video["_first"]):
                return source
            # The page let this server in but the stream didn't: next way.
            self._from[page] = info["_way"] + 1
            self._info.drop(page)
        raise SiteError(NO_VIDEO)

    def _source(self, video: dict[str, Any], page: str) -> StreamSource:
        return StreamSource(
            url=video["_stream"],
            referer=video.get("webpage_url") or page,
            provider=self.id,
            user_agent=BROWSER_UA,
            # Downloads too go through the app's proxy, which has the headers,
            # the cookies and the route.
            via_proxy=True,
            upstream=video["_upstream"],
            loop=video.get("_loop", False),
        )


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


def _size(source: StreamSource, url: str) -> int:
    """How many bytes a file has, from a one-byte read; 0 when not said."""
    via = source.upstream
    assert via is not None
    client = via.client()
    headers = via.dress({"User-Agent": BROWSER_UA, "Referer": source.referer})
    try:
        with client.stream(
            "GET", url, headers={**headers, "Range": "bytes=0-0"}
        ) as response:
            total = response.headers.get("content-range", "").rpartition("/")[2]
            return int(total) if response.is_success and total.isdigit() else 0
    except httpx.HTTPError:
        return 0
    finally:
        via.release(client)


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
