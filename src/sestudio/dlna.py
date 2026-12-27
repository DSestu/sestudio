from __future__ import annotations

import asyncio
import dataclasses
import logging
import re
import socket
from typing import Any

from async_upnp_client.aiohttp import AiohttpRequester
from async_upnp_client.client_factory import UpnpFactory
from async_upnp_client.const import HttpRequest, HttpResponse
from async_upnp_client.profiles.dlna import DmrDevice
from async_upnp_client.search import async_search

from sestudio.tv_encode import TV_CONTENT_FEATURES, TV_MEDIA_TYPE

logger = logging.getLogger(__name__)

_MEDIA_RENDERER = "urn:schemas-upnp-org:device:MediaRenderer:1"

# protocolInfo 4th field for progressive mp4: byte-seek allowed (OP=01), no
# conversion, streaming-mode flags. Without it renderers assume the stream is
# unseekable and cannot fetch the moov index from the tail of non-faststart
# files (senpai's self-hosted mp4s), failing with "media not recognizable".
_MP4_DLNA_FEATURES = (
    "DLNA.ORG_OP=01;DLNA.ORG_CI=0;DLNA.ORG_FLAGS=01700000000000000000000000000000"
)


def _local_ipv4s() -> list[str]:
    """Local non-loopback IPv4 addresses, so SSDP can be sent on every interface.

    On a multi-homed host (e.g. LAN + Tailscale/VPN) a single SSDP M-SEARCH goes
    out only one interface and can miss renderers on the others; searching from
    each source address covers them all.
    """
    ips: set[str] = set()
    try:
        for info in socket.getaddrinfo(socket.gethostname(), None, socket.AF_INET):
            ips.add(str(info[4][0]))
    except OSError:
        pass
    # The address on the default route is the most likely LAN interface.
    try:
        s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        s.connect(("8.8.8.8", 80))
        ips.add(s.getsockname()[0])
        s.close()
    except OSError:
        pass
    return sorted(ip for ip in ips if not ip.startswith("127."))


async def discover_renderers(timeout: int = 4) -> list[dict[str, str]]:
    """SSDP-discover DLNA MediaRenderers on the LAN.

    Returns ``[{name, udn, location}]``. Best-effort: a discovery error or an
    unreachable device is skipped rather than raised, so a flaky network yields
    a partial list instead of failing the whole scan; ``OSError`` when no search
    could be sent at all. The search runs from every
    local interface so multi-homed hosts still reach the TV's subnet.
    """
    locations: set[str] = set()

    async def _on_response(headers: Any) -> None:
        location = headers.get("location")
        if location and "MediaRenderer" in headers.get("st", ""):
            locations.add(location)

    sources = _local_ipv4s()
    searches = [
        async_search(
            _on_response, timeout=timeout, search_target=_MEDIA_RENDERER, source=(ip, 0)
        )
        for ip in sources
    ]
    # Also a default (unbound) search, in case interface enumeration misses one.
    searches.append(
        async_search(_on_response, timeout=timeout, search_target=_MEDIA_RENDERER)
    )

    results = await asyncio.gather(*searches, return_exceptions=True)
    for r in results:
        if isinstance(r, Exception):
            logger.debug("SSDP search error: %s", r)
    if not locations and all(isinstance(r, Exception) for r in results):
        raise OSError(f"no search could be sent: {results[0]}")
    logger.info(
        "SSDP discovery: %d location(s) via interfaces %s",
        len(locations),
        sources or ["default"],
    )

    factory = UpnpFactory(AiohttpRequester(timeout=timeout))
    renderers: list[dict[str, str]] = []
    for location in locations:
        try:
            device = await factory.async_create_device(location)
            renderers.append(
                {"name": device.friendly_name, "udn": device.udn, "location": location}
            )
        except Exception as exc:  # noqa: BLE001 — skip unreachable/odd devices
            logger.debug("Skipping renderer at %s: %s", location, exc)
    return renderers


#: How long a TV may take to answer while it loads what it was sent: some (LG
#: webOS) answer Play only once the stream has started, and a TV encode that
#: draws frames takes well over the 5 s every other call is given.
PLAY_TIMEOUT = 60


_BARE_AMP = re.compile(r"&(?!(?:amp|lt|gt|quot|apos|#\d+|#x[0-9a-fA-F]+);)")


class _LenientRequester(AiohttpRequester):
    """Escapes the bare & some renderers (Freebox Player) leave in the URI they
    echo back: GetMediaInfo/GetPositionInfo for a URL with a query string would
    not parse, so every status poll of the cast failed."""

    async def async_http_request(self, http_request: HttpRequest) -> HttpResponse:
        response = await super().async_http_request(http_request)
        if not response.body or "&" not in response.body:
            return response
        return dataclasses.replace(response, body=_BARE_AMP.sub("&amp;", response.body))


async def make_device(location: str, timeout: int = 5) -> DmrDevice:
    """Build a DmrDevice for a renderer's description URL (for control/status)."""
    factory = UpnpFactory(_LenientRequester(timeout=timeout))
    device = await factory.async_create_device(location)
    return DmrDevice(device, event_handler=None)


async def play_on_renderer(
    location: str,
    media_url: str,
    title: str,
    mime_type: str,
    duration: float | None = None,
) -> DmrDevice:
    """Push *media_url* to the renderer's AVTransport and start playback.

    Returns the DmrDevice so the caller can cache it and control the session
    (play/pause/seek/volume/status) afterwards.

    DIDL-Lite metadata (with an explicit mime type) is supplied because strict
    renderers — e.g. LG webOS — reject SetAVTransportURI without it. The mime
    type is overridden so metadata construction does not probe the URL itself.
    """
    dmr = await make_device(location, PLAY_TIMEOUT)
    # Reset the transport first: strict renderers (e.g. LG webOS) reject
    # SetAVTransportURI with UPnP 701 "transition not available" when they are
    # already playing, so stop any current session before loading the new URI.
    try:
        await dmr.async_stop()
    except Exception as exc:  # noqa: BLE001 — expected/harmless when idle
        logger.debug("DLNA pre-stop failed (ok if renderer was idle): %s", exc)
    metadata = await dmr.construct_play_media_metadata(
        media_url,
        title,
        override_mime_type=mime_type,
        override_upnp_class="object.item.audioItem.musicTrack"
        if mime_type.startswith("audio/")
        else "object.item.videoItem",
        override_dlna_features=(
            # Any single file is byte-seekable; an HLS playlist is not, and the
            # re-encoded TV stream seeks by time alone.
            "*"
            if mime_type == "application/vnd.apple.mpegurl"
            else TV_CONTENT_FEATURES
            if mime_type == TV_MEDIA_TYPE
            else _MP4_DLNA_FEATURES
        ),
    )
    if duration:
        # A stream that is being encoded has no length of its own to read, and
        # without one the TV draws no seek bar.
        hours, rest = divmod(duration, 3600)
        metadata = metadata.replace(
            "<res ",
            f'<res duration="{int(hours)}:{int(rest // 60):02d}:{rest % 60:06.3f}" ',
            1,
        )
    await dmr.async_set_transport_uri(media_url, title, meta_data=metadata)
    await dmr.async_play()
    # The session is polled every 2 s: a TV gone must not hold each poll 60 s.
    return await make_device(location)
