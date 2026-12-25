"""A local HTTP proxy that keeps links off this home's network (docs/SPEC-open-links.md §4.1).

A pasted link makes the server fetch whatever address it names, and the server
has no login: without this, any page on the web could send it to the router's
admin page. Everything such a link leads to goes through here, so redirects are
checked too, and the address checked is the one connected to. Only a link that
itself names a host of the local network (*lan*) may reach that network.
"""

from __future__ import annotations

import asyncio
import ipaddress
import logging
import socket
import threading
from urllib.parse import urlsplit

from sestudio import warp

logger = logging.getLogger(__name__)

# The status the proxy answers for an address it refuses: one no real server
# sends, so whoever reads the error can tell it from the site's own refusal.
REFUSED = 470
_CONNECT_SECONDS = 15
_NAT64 = ipaddress.ip_network("64:ff9b::/96")


class LocalAddress(Exception):
    """A host on this machine, or on its network when the link isn't."""


def _ip(address: str) -> ipaddress.IPv4Address | ipaddress.IPv6Address:
    ip = ipaddress.ip_address(address.split("%")[0])
    if isinstance(ip, ipaddress.IPv6Address):
        # An IPv4 address in IPv6 clothing is judged as the IPv4 one it reaches.
        if ip in _NAT64:
            ip = ipaddress.ip_address(int(ip) & 0xFFFFFFFF)
        else:
            ip = ip.ipv4_mapped or ip.sixtofour or ip
    return ip


def is_public(address: str) -> bool:
    ip = _ip(address)
    return ip.is_global and not ip.is_multicast


def is_lan(address: str) -> bool:
    """Whether *address* is another machine's at home, or this one's as the others
    see it. Not loopback, nor link-local, where clouds keep their credentials."""
    ip = _ip(address)
    return not (
        ip.is_global
        or ip.is_loopback
        or ip.is_link_local
        or ip.is_unspecified
        or ip.is_multicast
        or ip.is_reserved
    )


def _allowed(host: str, found: list, lan: bool) -> list[str]:
    addresses = list(dict.fromkeys(info[4][0] for info in found))
    if not all(is_public(a) for a in addresses):
        # A machine at home often has a link-local address beside its real one.
        addresses = [a for a in addresses if lan and (is_public(a) or is_lan(a))]
        if not addresses:
            raise LocalAddress(host)
    # IPv4 first: a home whose IPv6 is broken would wait on every connection.
    return sorted(addresses, key=lambda a: ":" in a)


def on_lan(url: str) -> bool:
    """Whether *url* names a host of the local network; LocalAddress when it names
    this machine alone. One that doesn't resolve is not: whoever connects to it
    gets the plainer error."""
    host = urlsplit(url).hostname or ""
    try:
        found = socket.getaddrinfo(host, None, type=socket.SOCK_STREAM)
    except (OSError, UnicodeError):
        return False
    return not all(is_public(a) for a in _allowed(host, found, lan=True))


async def _through_warp(host: str, port: int):
    """A connection to *host* through the WARP tunnel's SOCKS5 port."""
    proxy = await asyncio.to_thread(warp.proxy_url)
    if proxy is None:
        raise OSError("WARP is unavailable")
    name = host.encode("idna")
    reader, writer = await asyncio.open_connection("127.0.0.1", urlsplit(proxy).port)
    try:
        writer.write(b"\x05\x01\x00")
        if await reader.readexactly(2) != b"\x05\x00":
            raise OSError("WARP refused the connection")
        writer.write(
            b"\x05\x01\x00\x03" + bytes([len(name)]) + name + port.to_bytes(2, "big")
        )
        _ver, status, _rsv, kind = await reader.readexactly(4)
        if status:
            raise OSError(f"WARP could not reach {host}")
        size = {1: 4, 4: 16}.get(kind) or (await reader.readexactly(1))[0]
        await reader.readexactly(size + 2)  # the bound address and port
    except BaseException:
        writer.close()
        raise
    return reader, writer


async def _connect(host: str, port: int, through_warp: bool, lan: bool):
    loop = asyncio.get_running_loop()
    try:
        found = await loop.getaddrinfo(host, port, type=socket.SOCK_STREAM)
    except (OSError, UnicodeError):
        if not through_warp:
            raise
        found = []  # a name only this network's DNS blocks: the tunnel has its own
    addresses = _allowed(host, found, lan)
    if through_warp:
        return await asyncio.wait_for(_through_warp(host, port), _CONNECT_SECONDS)
    error: Exception = OSError(f"{host} has no address")
    for address in addresses:
        try:
            return await asyncio.wait_for(
                asyncio.open_connection(address, port), _CONNECT_SECONDS
            )
        except (OSError, TimeoutError) as exc:
            error = exc
    raise error


async def _pipe(reader: asyncio.StreamReader, writer: asyncio.StreamWriter) -> None:
    while data := await reader.read(65536):
        writer.write(data)
        await writer.drain()


async def _answer(reader: asyncio.StreamReader, writer: asyncio.StreamWriter) -> None:
    """A plain answer, saying the connection ends with it: a client that kept it
    could ask again just as it closes."""
    try:
        head = await reader.readuntil(b"\r\n\r\n")
    except asyncio.IncompleteReadError as exc:
        writer.write(exc.partial)
        return
    except asyncio.LimitOverrunError:  # headers over 64 KB: passed on as they are
        return await _pipe(reader, writer)
    status, *headers = head[:-4].split(b"\r\n")
    kept = [h for h in headers if not h.lower().startswith(b"connection:")]
    writer.write(b"\r\n".join([status, *kept, b"Connection: close", b"", b""]))
    await _pipe(reader, writer)


async def _handle(
    reader: asyncio.StreamReader,
    writer: asyncio.StreamWriter,
    through_warp: bool,
    lan: bool,
) -> None:
    upstream = None
    try:
        head = (await reader.readuntil(b"\r\n\r\n")).decode("latin-1")
        request, *headers = head[:-4].split("\r\n")
        method, target, version = request.split(" ")
        tunnel = method == "CONNECT"
        url = urlsplit(f"//{target}" if tunnel else target)
        port = url.port or 80
        try:
            up_reader, upstream = await _connect(
                url.hostname or "", port, through_warp, lan
            )
        except LocalAddress:
            writer.write(f"HTTP/1.1 {REFUSED} Local address\r\n".encode())
            writer.write(b"Content-Length: 0\r\nConnection: close\r\n\r\n")
            return
        except (OSError, TimeoutError, UnicodeError, asyncio.IncompleteReadError):
            writer.write(b"HTTP/1.1 502 Bad Gateway\r\n")
            writer.write(b"Content-Length: 0\r\nConnection: close\r\n\r\n")
            return
        if tunnel:
            writer.write(b"HTTP/1.1 200 Connection established\r\n\r\n")
        else:
            # One request per connection: the next one may be for another host.
            path = (url.path or "/") + (f"?{url.query}" if url.query else "")
            kept = [
                h
                for h in headers
                if h.split(":")[0].lower()
                not in ("connection", "proxy-connection", "proxy-authorization")
            ]
            lines = [f"{method} {path} {version}", *kept, "Connection: close"]
            upstream.write("\r\n".join([*lines, "", ""]).encode("latin-1"))
        pipes = [
            asyncio.ensure_future(_pipe(reader, upstream)),
            asyncio.ensure_future((_pipe if tunnel else _answer)(up_reader, writer)),
        ]
        await asyncio.wait(pipes, return_when=asyncio.FIRST_COMPLETED)
        for pipe in pipes:
            pipe.cancel()
        await asyncio.gather(*pipes, return_exceptions=True)
    except (
        OSError,
        ValueError,
        asyncio.IncompleteReadError,
        asyncio.LimitOverrunError,
    ):
        pass  # the client left, or never spoke HTTP
    finally:
        for end in (upstream, writer):
            if end is not None:
                end.close()


_lock = threading.Lock()
_ports: dict[tuple[bool, bool], int] = {}


def _serve(through_warp: bool, lan: bool, ready: threading.Event) -> None:
    async def run() -> None:
        server = await asyncio.start_server(
            lambda r, w: _handle(r, w, through_warp, lan), "127.0.0.1", 0
        )
        _ports[through_warp, lan] = server.sockets[0].getsockname()[1]
        ready.set()
        await server.serve_forever()

    try:
        asyncio.run(run())
    finally:
        ready.set()


def proxy_url(through_warp: bool = False, lan: bool = False) -> str:
    """The guard's address, started on first use. *lan* is for a link `on_lan`."""
    with _lock:
        if (through_warp, lan) not in _ports:
            ready = threading.Event()
            threading.Thread(
                target=_serve,
                args=(through_warp, lan, ready),
                name="guard",
                daemon=True,
            ).start()
            ready.wait(10)
        return f"http://127.0.0.1:{_ports[through_warp, lan]}"
