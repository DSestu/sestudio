"""Forwarding ``/api`` to the server in use (docs/SPEC-remote-servers.md §3).

When ``app.state.upstream`` is set, every ``/api`` request not in LOCAL goes to
that server as it came: method, path, query, headers, body, ``Range``
included; the answer streams back as it arrives, so the music queue's event
feed and a TV's media work. The frontend itself is never forwarded: the
Servers page and "switch back" exist whatever the other side runs.
"""

from __future__ import annotations

import hashlib
import logging
from urllib.parse import urlencode

import httpx
from starlette.requests import Request
from starlette.responses import JSONResponse, Response, StreamingResponse

from sestudio.web.routes import servers

logger = logging.getLogger(__name__)

#: Paths that are about this machine, and stay here while switched.
LOCAL = (
    "/api/servers",
    # What this machine shares with others (a bridge, its videos): never forwarded.
    "/api/share",
    "/api/cast/dlna",
    "/api/cast/http-port",
    "/api/server/lan",
    "/api/health",
    "/api/docs",
    "/api/openapi.json",
)

#: Marks a request another sestudio forwarded. It is answered here, never forwarded
#: again: servers that point at each other, or at themselves, cannot loop.
FORWARDED = "x-sestudio-forwarded"

# Hop-by-hop, or decided by this server rather than copied.
_SKIP_REQUEST = {"host", "connection", "content-length", "accept-encoding"}
_SKIP_RESPONSE = {"connection", "transfer-encoding", "content-encoding", "keep-alive"}

# The read timeout is off: an event feed or a TV's stream stays open for hours.
_TIMEOUT = httpx.Timeout(connect=5.0, read=None, write=30.0, pool=5.0)


def is_local(path: str) -> bool:
    return any(path == p or path.startswith(p + "/") for p in LOCAL)


def _client() -> httpx.AsyncClient:
    # The certificate is pinned by fingerprint on every response instead of
    # verified against a CA: the other sestudio signs its own.
    return httpx.AsyncClient(
        transport=servers.transport, timeout=_TIMEOUT, verify=False
    )


def _presented(response: httpx.Response) -> str | None:
    """The SHA-256 of the certificate behind this response; None when not TLS."""
    try:
        ssl_object = response.extensions["network_stream"].get_extra_info("ssl_object")
        der = ssl_object.getpeercert(True)
    except (KeyError, AttributeError):
        return None
    return hashlib.sha256(der).hexdigest() if der else None


async def forward(request: Request, upstream: dict) -> Response:
    url = upstream["url"] + request.url.path
    if request.url.query:
        url += "?" + request.url.query
    headers = {
        k: v for k, v in request.headers.items() if k.lower() not in _SKIP_REQUEST
    }
    # identity: the lengths and ranges pass through untouched, so the bytes must too.
    headers["accept-encoding"] = "identity"
    headers[FORWARDED] = "1"
    client = _client()
    try:
        r = await client.send(
            client.build_request(
                request.method, url, headers=headers, content=await request.body()
            ),
            stream=True,
        )
    except httpx.HTTPError as exc:
        await client.aclose()
        logger.info("%s is not answering: %s", upstream["name"], exc)
        return JSONResponse(
            {
                "detail": f"{upstream['name']} is not answering",
                "server": upstream["id"],
            },
            status_code=502,
        )
    presented = _presented(r)
    if presented is not None and presented != upstream["fingerprint"]:
        await r.aclose()
        await client.aclose()
        return JSONResponse(
            {
                "detail": f"{upstream['name']}'s certificate changed; trust it again",
                "server": upstream["id"],
            },
            status_code=502,
        )

    async def body():
        try:
            async for chunk in r.aiter_raw():
                yield chunk
        finally:
            await r.aclose()
            await client.aclose()

    out = {k: v for k, v in r.headers.items() if k.lower() not in _SKIP_RESPONSE}
    return StreamingResponse(body(), status_code=r.status_code, headers=out)


def held_here(request: Request) -> bytes | None:
    """The query for a file of a share this machine holds open as a bridge for the
    server in use (SPEC-storage §10, B11): that server calls it ``b…``, this one
    ``tb…``. Served from here, the bytes skip the round trip to that server and back,
    which matters most for the TV next to this machine. None for any other file, and
    for anything made from one (HLS, a TV's re-encoding): the server in use makes
    those, on its GPU, and its playlists name the share as it does."""
    from sestudio import storage

    if request.url.path != "/api/downloaded/file":
        return None
    head, colon, rest = request.query_params.get("path", "").partition(":")
    if not colon or f"t{head}" not in storage.temporary_ids():
        return None
    return urlencode(
        [
            (k, f"t{head}:{rest}" if k == "path" else v)
            for k, v in request.query_params.multi_items()
        ]
    ).encode()


def relayed_here(path: str) -> bool:
    """ffmpeg reading a file of a share this machine holds open as a bridge
    (``held_here``), through its own relay: answered here, the server in use
    does not know that ``t…`` storage."""
    from sestudio import storage

    parts = path.split("/")  # "", "api", "storages", <id>, "raw", ...
    return (
        parts[1:3] == ["api", "storages"]
        and len(parts) > 4
        and parts[4] == "raw"
        and parts[3] in storage.temporary_ids()
    )


async def middleware(request: Request, call_next):
    upstream = getattr(request.app.state, "upstream", None)
    path = request.url.path
    if (
        upstream
        and FORWARDED not in request.headers
        and path.startswith("/api/")
        and not is_local(path)
        and not relayed_here(path)
    ):
        if (query := held_here(request)) is not None:
            request.scope["query_string"] = query
            return await call_next(request)
        return await forward(request, upstream)
    return await call_next(request)


async def request(
    upstream: dict, method: str, path: str, json: object = None
) -> httpx.Response:
    """One call of our own to the server in use (a route that must run where the
    files are, like ``/api/cast/plan``), with the same certificate pin."""
    async with _client() as client:
        r = await client.request(
            method, upstream["url"] + path, json=json, headers={FORWARDED: "1"}
        )
        presented = _presented(r)
        if presented is not None and presented != upstream["fingerprint"]:
            raise httpx.HTTPError(f"{upstream['name']}'s certificate changed")
        return r
