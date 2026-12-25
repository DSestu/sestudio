from __future__ import annotations

import http.cookiejar
import re
import threading
import uuid
from collections.abc import Callable, Iterator
from dataclasses import dataclass, field
from typing import Any
from urllib.parse import urlsplit

import httpx

from sestudio import warp

# The upstream streaming domains routinely serve expired or mismatched TLS
# certificates (e.g. fstream.top presenting a cert for www.fstream.info that
# expired 2026-07-26). This is a best-effort scraper, not a security boundary:
# no credentials or secrets are ever sent to these hosts, so certificate
# verification is disabled to keep the app usable when their certs lapse.
VERIFY_TLS = False

# A common, current Chrome-on-Windows User-Agent. Used for every outbound request
# to the stream hosts (embed fetch, proxy, and download) so the traffic looks like
# an ordinary browser — some CDNs 403 requests with an unusual or missing UA.
BROWSER_UA = (
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
    "(KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36"
)


# Providers whose CDN rejects non-browser TLS fingerprints: vidzy's *.vidzy.cc
# 403s httpx/yt-dlp whatever the headers, yet serves the same URL to Chrome.
IMPERSONATE_PROVIDERS = frozenset({"vidzy"})


class _CurlStream(httpx.SyncByteStream):
    def __init__(self, response: Any) -> None:
        self._response = response

    def __iter__(self) -> Iterator[bytes]:
        yield from self._response.iter_content()

    def close(self) -> None:
        self._response.close()


class _ImpersonatingTransport(httpx.BaseTransport):
    """httpx transport sending requests through curl_cffi with Chrome's TLS handshake."""

    def __init__(self, verify: bool, proxy: str | None = None) -> None:
        from curl_cffi import CurlOpt
        from curl_cffi import requests as curl_requests

        self._session = curl_requests.Session(
            impersonate="chrome",
            verify=verify,
            proxy=proxy,
            # Else a NO_PROXY in the environment goes round the proxy asked for.
            curl_options={CurlOpt.NOPROXY: ""} if proxy else None,
        )

    def handle_request(self, request: httpx.Request) -> httpx.Response:
        timeout = request.extensions.get("timeout", {})
        resp = self._session.request(
            request.method,
            str(request.url),
            headers={
                k: v
                for k, v in request.headers.items()
                # httpx's own User-Agent would give Chrome's handshake away.
                if k.lower() != "host" and not v.startswith("python-httpx/")
            },
            data=request.read() or None,
            stream=True,
            allow_redirects=False,  # httpx follows redirects itself
            timeout=timeout.get("read") or 15,
        )
        # curl already decoded any compressed body, so drop the encoding header
        # or httpx would try to decode it a second time.
        headers = [
            (k, v) for k, v in resp.headers.items() if k.lower() != "content-encoding"
        ]
        return httpx.Response(
            resp.status_code, headers=headers, stream=_CurlStream(resp), request=request
        )

    def close(self) -> None:
        self._session.close()


def new_client(*, impersonate: bool = False, **kwargs: Any) -> httpx.Client:
    """Create an httpx.Client with scraper-friendly defaults (TLS verify off).

    *impersonate* routes requests through curl_cffi so the TLS handshake looks
    like Chrome's, for CDNs that fingerprint it (see IMPERSONATE_PROVIDERS).
    Without a *proxy*, it goes through WARP when the settings ask for that.
    """
    if "proxy" not in kwargs:
        kwargs["proxy"] = warp.for_sources()
    kwargs.setdefault("timeout", 15)
    kwargs.setdefault("follow_redirects", True)
    kwargs.setdefault("verify", VERIFY_TLS)
    if impersonate:
        # httpx would route around the transport if it were given the proxy itself.
        kwargs["transport"] = _ImpersonatingTransport(
            verify=kwargs["verify"], proxy=kwargs.pop("proxy", None)
        )
    return httpx.Client(**kwargs)


@dataclass(eq=False)
class Upstream:
    """How the media behind a pasted link is fetched: what got its page past the
    site has to be used for its stream too (docs/SPEC-open-links.md §3.3)."""

    headers: dict[str, str]
    cookies: http.cookiejar.CookieJar
    impersonate: bool = False
    warp: bool = False
    lan: bool = False  # the link is to a machine at home, see guard.on_lan
    # What the server makes itself, by the address it is asked for at: a playlist,
    # or the MP4 of a GIF, made when it is read.
    made: dict[str, str | Callable[[], bytes]] = field(default_factory=dict)
    # What the stream proxy's tokens name it by.
    id: str = field(default_factory=lambda: uuid.uuid4().hex[:12])
    _client: httpx.Client | None = field(default=None, repr=False)
    _lock: threading.Lock = field(default_factory=threading.Lock, repr=False)

    def client(self) -> httpx.Client:
        """A client for one request; give it back to `release`."""
        from sestudio import guard

        options: dict[str, Any] = {
            "proxy": guard.proxy_url(self.warp, self.lan),
            "cookies": self.cookies,
        }
        if self.made:
            host = urlsplit(next(iter(self.made))).hostname
            options["mounts"] = {f"all://{host}": httpx.MockTransport(self._serve)}
        # curl_cffi sessions are not meant to be shared between threads.
        if self.impersonate:
            return new_client(impersonate=True, **options)
        with self._lock:
            if self._client is None:
                self._client = new_client(**options)
            return self._client

    def _serve(self, request: httpx.Request) -> httpx.Response:
        made = self.made.get(str(request.url))
        if made is None:
            return httpx.Response(404)
        if isinstance(made, str):
            kind = {"Content-Type": "application/vnd.apple.mpegurl"}
            return httpx.Response(200, text=made, headers=kind)
        data = made()
        headers = {"Content-Type": "video/mp4", "Accept-Ranges": "bytes"}
        asked = re.fullmatch(r"bytes=(\d+)-(\d*)", request.headers.get("Range", ""))
        if not asked:
            return httpx.Response(200, content=data, headers=headers)
        first = int(asked[1])
        last = min(int(asked[2] or len(data)), len(data) - 1)
        if first > last:
            headers["Content-Range"] = f"bytes */{len(data)}"
            return httpx.Response(416, headers=headers)
        headers["Content-Range"] = f"bytes {first}-{last}/{len(data)}"
        return httpx.Response(206, content=data[first : last + 1], headers=headers)

    def release(self, client: httpx.Client) -> None:
        if client is not self._client:
            client.close()

    def dress(self, headers: dict[str, str]) -> dict[str, str]:
        """*headers* as this stream's site expects them."""
        out = {**headers, **self.headers}
        if self.impersonate and "User-Agent" not in self.headers:
            out.pop("User-Agent", None)  # Chrome's own, matching its handshake
        return out
