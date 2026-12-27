"""Other sestudio servers this one can stand in front of (docs/SPEC-remote-servers.md).

The registry lives in the config; each server is checked against its
``/api/health`` and its certificate pinned by SHA-256 fingerprint the first
time the user accepts it. ``app.state.upstream`` is the server in use, which
the forwarding layer reads on every request.
"""

from __future__ import annotations

import asyncio
import hashlib
import importlib.metadata
import ipaddress
import logging
import secrets
import socket
import time
from typing import Any

import httpx
from cryptography import x509
from cryptography.hazmat.primitives import hashes
from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel

from sestudio import dlna, tls
from sestudio.config import load_config, update_config

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/servers")

#: Tests put a ``httpx.MockTransport`` here; None means the network.
transport: httpx.BaseTransport | None = None
TIMEOUT = 3.0

#: This process, told in ``/api/health``: a check that reads it back asked itself.
#: Not the certificate, which a phone makes afresh with each new address.
INSTANCE = secrets.token_hex(8)
SELF = "That address is this sestudio itself. Use the address of the other one."


class ServerBody(BaseModel):
    name: str
    url: str


class ActiveBody(BaseModel):
    id: str | None = None


def version() -> str:
    try:
        return importlib.metadata.version("sestudio")
    except importlib.metadata.PackageNotFoundError:
        return "dev"


def _fingerprint(response: httpx.Response) -> str:
    """SHA-256 of the certificate the server presented, "" over http or in tests."""
    try:
        ssl_object = response.extensions["network_stream"].get_extra_info("ssl_object")
        der = ssl_object.getpeercert(True)
    except (KeyError, AttributeError):
        return ""
    return hashlib.sha256(der).hexdigest() if der else ""


def check(server: dict[str, Any]) -> dict[str, Any]:
    """One probe of the server's ``/api/health``: reachable, version, round trip,
    and the fingerprint it presented. The certificate is not verified here: the
    pin (the fingerprint the user accepted) is what makes it trusted."""
    url = server["url"].rstrip("/")
    started = time.monotonic()
    try:
        with httpx.Client(transport=transport, timeout=TIMEOUT, verify=False) as client:
            # Streamed: the TLS socket, and so the certificate, is only there
            # until the body has been read.
            with client.stream("GET", f"{url}/api/health?test_sites=false") as r:
                fingerprint = _fingerprint(r)
                r.read()
        r.raise_for_status()
        health = r.json()
        itself = health.get("instance") == INSTANCE
        return {
            "reachable": True,
            "version": str(health.get("version") or ""),
            "rtt_ms": round((time.monotonic() - started) * 1000),
            "fingerprint": fingerprint,
            "last_seen": time.time(),
            "self": itself,
            "error": SELF if itself else "",
        }
    except (httpx.HTTPError, ValueError, OSError) as exc:
        return {"reachable": False, "error": str(exc) or type(exc).__name__}


def _state(request: Request) -> dict[str, dict[str, Any]]:
    """Last check result per server id, kept on the app."""
    if not hasattr(request.app.state, "servers_checked"):
        request.app.state.servers_checked = {}
    return request.app.state.servers_checked


def _row(
    server: dict[str, Any], checked: dict[str, Any] | None, active: str
) -> dict[str, Any]:
    checked = checked or {}
    seen = checked.get("fingerprint")
    pinned = server.get("fingerprint", "")
    # http needs no pin; https is trusted once the pin matches what it presents.
    trusted = not server["url"].startswith("https://") or (
        bool(pinned) and pinned == seen
    )
    return {
        "id": server["id"],
        "name": server["name"],
        "url": server["url"],
        "in_use": server["id"] == active,
        "reachable": checked.get("reachable"),
        "version": checked.get("version", ""),
        "rtt_ms": checked.get("rtt_ms"),
        "last_seen": checked.get("last_seen") or server.get("last_seen"),
        "fingerprint": seen if seen is not None else pinned,
        "trusted": trusted,
        "self": checked.get("self", False),
        "error": checked.get("error", ""),
        "bridge": server.get("bridge", {}).get("storage_id"),
    }


def _find(cfg, server_id: str) -> dict[str, Any]:
    for server in cfg.servers:
        if server["id"] == server_id:
            return server
    raise HTTPException(404, "No such server")


def _remember_last_seen(checked: list[dict[str, Any]]) -> None:
    """Save the "last seen" the checks found, on the registry as it is now."""
    seen = {s["id"]: s["last_seen"] for s in checked if "last_seen" in s}

    def apply(cfg) -> None:
        for s in cfg.servers:
            if s["id"] in seen:
                s["last_seen"] = seen[s["id"]]

    update_config(apply)


async def _check_into(request: Request, server: dict[str, Any]) -> dict[str, Any]:
    result = await asyncio.to_thread(check, server)
    if result["reachable"]:
        # Remembered across restarts, for the "last seen" of a server now down.
        server["last_seen"] = result["last_seen"]
    _state(request)[server["id"]] = result
    if result.get("self"):
        _leave(request.app, server["id"])
    return result


def _leave(app, server_id: str) -> None:
    """Back to this machine if *server_id*, found to be itself, is the one in use."""

    def leave(cfg) -> None:
        if cfg.active_server == server_id:
            cfg.active_server = ""
            app.state.upstream = None

    update_config(leave)


def own_fingerprint() -> str:
    """The SHA-256 of this server's certificate, for the other side to compare."""
    try:
        cert_path, _ = tls.ensure_cert()
        cert = x509.load_pem_x509_certificate(cert_path.read_bytes())
        return cert.fingerprint(hashes.SHA256()).hex()
    except Exception:  # no cert yet, or no permission to write one
        return ""


def _self(request: Request) -> dict[str, Any]:
    """What another sestudio needs to add this one: its addresses and fingerprint."""
    https = request.app.state.https_port
    http = request.app.state.http_port
    scheme, port = ("https", https) if https else ("http", http)
    return {
        "addresses": [f"{scheme}://{ip}:{port}" for ip in dlna._local_ipv4s()]
        if port
        else [],
        "fingerprint": own_fingerprint() if https else "",
        "version": version(),
    }


@router.get("")
async def list_servers(request: Request, check: bool = False) -> dict[str, Any]:
    """The registry with each server's last check; ``check=true`` probes them all first."""
    cfg = load_config()
    if check:
        await asyncio.gather(*(_check_into(request, s) for s in cfg.servers))
        _remember_last_seen(cfg.servers)
        cfg = load_config()
    state = _state(request)
    return {
        "active": cfg.active_server or None,
        "servers": [
            _row(s, state.get(s["id"]), cfg.active_server) for s in cfg.servers
        ],
        "self": _self(request),
    }


@router.post("")
async def add_server(body: ServerBody, request: Request) -> dict[str, Any]:
    url = body.url.strip().rstrip("/")
    if not url.startswith(("http://", "https://")):
        raise HTTPException(400, "The address must start with http:// or https://")
    name = body.name.strip() or url
    if any(s["url"] == url for s in load_config().servers):
        raise HTTPException(409, "That server is already in the list")
    server = {"id": secrets.token_hex(4), "name": name, "url": url, "fingerprint": ""}
    result = await _check_into(request, server)
    if result.get("self"):
        _state(request).pop(server["id"], None)
        raise HTTPException(400, SELF)

    def add(cfg) -> None:
        if any(s["url"] == url for s in cfg.servers):
            raise HTTPException(409, "That server is already in the list")
        cfg.servers.append(server)

    cfg = update_config(add)
    return _row(server, result, cfg.active_server)


@router.delete("/{server_id}")
async def remove_server(server_id: str, request: Request) -> dict[str, Any]:
    def remove(cfg) -> None:
        cfg.servers.remove(_find(cfg, server_id))
        if cfg.active_server == server_id:
            cfg.active_server = ""
            request.app.state.upstream = None

    update_config(remove)
    _state(request).pop(server_id, None)
    return {"removed": server_id}


@router.post("/{server_id}/check")
async def check_server(server_id: str, request: Request) -> dict[str, Any]:
    server = dict(_find(load_config(), server_id))
    result = await _check_into(request, server)
    _remember_last_seen([server])
    return _row(server, result, load_config().active_server)


@router.post("/{server_id}/trust")
async def trust_server(server_id: str, request: Request) -> dict[str, Any]:
    """Pin the fingerprint the last check saw."""
    seen = _state(request).get(server_id, {}).get("fingerprint")
    if not seen:
        raise HTTPException(409, "Check the server first")

    def pin(cfg) -> None:
        _find(cfg, server_id)["fingerprint"] = seen

    cfg = update_config(pin)
    server = _find(cfg, server_id)
    upstream = getattr(request.app.state, "upstream", None)
    if upstream and upstream["id"] == server_id:
        upstream["fingerprint"] = seen
    return _row(server, _state(request).get(server_id), cfg.active_server)


@router.put("/active")
async def set_active(body: ActiveBody, request: Request) -> dict[str, Any]:
    """Switch to a server, or back to this machine with ``{"id": null}``."""

    def switch(cfg) -> None:
        if body.id:
            server = _find(cfg, body.id)
            row = _row(server, _state(request).get(body.id), cfg.active_server)
            if not row["trusted"]:
                raise HTTPException(409, "Trust that server first")
            if row["self"]:
                raise HTTPException(409, SELF)
            cfg.active_server = body.id
            request.app.state.upstream = {
                "id": body.id,
                "name": server["name"],
                "url": server["url"],
                "fingerprint": server["fingerprint"],
            }
        else:
            cfg.active_server = ""
            request.app.state.upstream = None

    cfg = update_config(switch)
    return {"active": cfg.active_server or None}


def restore(app) -> None:
    """At startup: the server picked last time is in use again."""
    cfg = load_config()
    app.state.upstream = None
    if cfg.active_server:
        for server in cfg.servers:
            if server["id"] == cfg.active_server:
                app.state.upstream = {
                    "id": server["id"],
                    "name": server["name"],
                    "url": server["url"],
                    "fingerprint": server["fingerprint"],
                }


# --- this machine as a bridge for a server (SPEC-storage §10, B1′, B1″, B2′) -------


def _route_from(host: str) -> str:
    """This machine's address on the route to *host*. Nothing is sent (UDP connect)."""
    with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as s:
        s.connect((host, 9))
        return s.getsockname()[0]


def _address_toward(url: str, name: str) -> str:
    """Where the server at *url* reaches this machine back: its LAN address when
    that server is on the same network, else its Tailscale 100.x one. A server
    behind a Funnel or a public address is routed out the Wi-Fi, whose address
    it cannot reach."""
    from sestudio.nearby import _TAILSCALE

    server = ipaddress.ip_address(socket.gethostbyname(httpx.URL(url).host))
    if server.is_private and server not in _TAILSCALE:
        return _route_from(str(server))
    try:
        mine = _route_from("100.100.100.100")  # Tailscale's own address
    except OSError:
        mine = ""
    if mine and ipaddress.ip_address(mine) in _TAILSCALE:
        return mine
    raise OSError(f"turn on Tailscale here so {name} can reach this machine")


def _upstream(server: dict[str, Any], checked: dict[str, Any] | None) -> dict[str, Any]:
    if not _row(server, checked, "")["trusted"]:
        raise HTTPException(409, "Trust that server first")
    return {k: server[k] for k in ("id", "name", "url", "fingerprint")}


@router.post("/{server_id}/bridge")
async def start_bridge(server_id: str, request: Request) -> dict[str, Any]:
    """Let *server* reach this machine to look around its network and open shares
    here: this machine's sharing is turned on for it and it is added there as a
    bridge, with nothing done on the other side."""
    from sestudio import bridge
    from sestudio.music import libraries
    from sestudio.web import forward

    cfg = load_config()
    server = _find(cfg, server_id)
    if server.get("bridge"):
        return _row(server, _state(request).get(server_id), cfg.active_server)
    upstream = _upstream(server, _state(request).get(server_id))
    # http: Tailscale already encrypts, and the other side would refuse our own certificate.
    state = request.app.state
    scheme, port = (
        ("http", state.http_port) if state.http_port else ("https", state.https_port)
    )
    try:
        here = await asyncio.to_thread(_address_toward, server["url"], server["name"])
    except OSError as exc:
        raise HTTPException(
            502, f"{server['name']} cannot reach this machine: {exc}"
        ) from None
    record, secret = libraries.issue_token(f"Bridge for {server['name']}")
    body = {"kind": "remote_sestudio", "roles": ["video"], "url": f"{scheme}://{here}:{port}",
            "token": secret, "label": bridge.device_name(), "bridge": True}  # fmt: skip
    try:
        r = await forward.request(upstream, "POST", "/api/storages", json=body)
        r.raise_for_status()
        storage_id = r.json()["id"]
    except (httpx.HTTPError, ValueError, KeyError) as exc:
        libraries.revoke_token(record["id"])
        raise HTTPException(
            502, f"{server['name']} did not add this machine: {exc}"
        ) from None

    def mark(cfg) -> None:
        _find(cfg, server_id)["bridge"] = {
            "storage_id": storage_id,
            "token_id": record["id"],
        }

    cfg = update_config(mark)
    server = _find(cfg, server_id)
    return _row(server, _state(request).get(server_id), cfg.active_server)


@router.delete("/{server_id}/bridge")
async def stop_bridge(server_id: str, request: Request) -> dict[str, Any]:
    """Undo it: removed from that server (what was opened through it closes there),
    and this machine's sharing for it turned off, even when the server is away."""
    from sestudio.music import libraries
    from sestudio.web import forward

    popped: list[Any] = []

    def unmark(cfg) -> None:
        popped.append(_find(cfg, server_id).pop("bridge", None))

    cfg = update_config(unmark)
    server, held = _find(cfg, server_id), popped[0]
    if held:
        try:
            await forward.request(
                _upstream(server, _state(request).get(server_id)),
                "DELETE", f"/api/storages/{held['storage_id']}",
            )  # fmt: skip
        except (httpx.HTTPError, HTTPException) as exc:
            logger.info("%s kept this bridge: %s", server["name"], exc)
        try:
            libraries.revoke_token(held["token_id"])
        except Exception:  # noqa: BLE001 - already revoked by hand
            pass
    return _row(server, _state(request).get(server_id), cfg.active_server)
