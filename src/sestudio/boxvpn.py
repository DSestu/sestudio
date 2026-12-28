"""A Freebox in another home, through its own VPN (docs/SPEC-freebox-vpn.md).

The WireGuard file Freebox OS makes is read, never run: its keys and addresses
go into a ``wireproxy`` config of ours, which opens two ports on this machine
that lead to the Freebox's file sharing and to its web page. One tunnel per key,
so homes that all sit on 192.168.1.x never meet, and two shares of one box share
theirs.
"""

from __future__ import annotations

import base64
import configparser
import dataclasses
import ipaddress
import logging
import os
import re
import secrets
import subprocess
import threading
import time
from dataclasses import dataclass
from typing import Any

import httpx

from sestudio import errors, wireproxy
from sestudio.config import config_dir

logger = logging.getLogger(__name__)

HERE = "127.0.0.1"
#: How long the Freebox has to answer: WireGuard asks again after 5 s.
ANSWER_TIMEOUT = 12.0
#: Between two tries at a tunnel program that does not start.
RETRY_SECONDS = 30
_HOST = re.compile(r"[A-Za-z0-9.-]+|\[[0-9A-Fa-f:]+\]")


@dataclass(frozen=True)
class Conf:
    """What is taken from the file; every field is checked by ``read``."""

    private_key: str
    peer_key: str
    preshared_key: str
    endpoint: str
    #: Our address in the tunnel.
    address: str
    #: That home's network: all that ever goes through the tunnel.
    network: str
    mtu: int

    @property
    def box(self) -> str:
        """Where a Freebox sits on its network: the last address, .254."""
        return str(ipaddress.ip_network(self.network).broadcast_address - 1)


def _key(value: str) -> str:
    try:
        if len(base64.b64decode(value, validate=True)) == 32:
            return value
    except ValueError:
        pass
    raise errors.Invalid("This file has no usable key: save it again in Freebox OS")


def read(text: str) -> Conf:
    """The WireGuard file, checked. Whatever else it holds is left out."""
    parser = configparser.ConfigParser(
        interpolation=None, strict=True, inline_comment_prefixes=("#",)
    )
    try:
        parser.read_string(text.lstrip("\ufeff"))
        mine, peer = parser["Interface"], parser["Peer"]
    except (configparser.Error, KeyError):
        raise errors.Invalid("This isn't a WireGuard file") from None
    private_key = _key(mine.get("PrivateKey", ""))
    peer_key = _key(peer.get("PublicKey", ""))
    shared = peer.get("PresharedKey", "")
    host, _, port = peer.get("Endpoint", "").rpartition(":")
    if not _HOST.fullmatch(host) or not port.isdigit() or not 0 < int(port) < 65536:
        raise errors.Invalid("This file doesn't say where the Freebox is")
    try:
        own = [ipaddress.ip_interface(a.strip()) for a in mine["Address"].split(",")]
        address = next(a.ip for a in own if a.version == 4)
        asked = [
            ipaddress.ip_network(n.strip(), strict=False)
            for n in peer.get("AllowedIPs", "").split(",")
            if n.strip()
        ]
        mtu = int(mine.get("MTU", "1360"))
    except (KeyError, StopIteration, ValueError):
        raise errors.Invalid("This isn't a WireGuard file") from None
    # Not the whole internet, nor the VPN's own addresses: the home's network.
    homes = [
        n
        for n in asked
        if n.version == 4 and n.is_private and 16 <= n.prefixlen <= 30
        and address not in n
    ]  # fmt: skip
    if not homes:
        raise errors.Invalid("This file names no home network")
    return Conf(
        private_key=private_key,
        peer_key=peer_key,
        preshared_key=_key(shared) if shared else "",
        endpoint=f"{host}:{port}",
        address=str(address),
        network=str(homes[0]),
        mtu=min(max(mtu, 1280), 1500),
    )


def check_address(conf: Conf, address: str) -> str:
    """*address*, when it is one of that home's."""
    try:
        if ipaddress.ip_address(address) in ipaddress.ip_network(conf.network):
            return address
    except ValueError:
        pass
    raise errors.Invalid(f"That address isn't in this home's network, {conf.network}")


def config(conf: Conf, address: str, smb: int, web: int) -> str:
    shared = f"PresharedKey = {conf.preshared_key}\n" if conf.preshared_key else ""
    return (
        "[Interface]\n"
        f"PrivateKey = {conf.private_key}\n"
        f"Address = {conf.address}/32\n"
        f"MTU = {conf.mtu}\n\n"
        "[Peer]\n"
        f"PublicKey = {conf.peer_key}\n"
        f"{shared}"
        f"Endpoint = {conf.endpoint}\n"
        f"AllowedIPs = {conf.network}\n\n"
        "[TCPClientTunnel]\n"
        f"BindAddress = {HERE}:{smb}\n"
        f"Target = {address}:445\n\n"
        "[TCPClientTunnel]\n"
        f"BindAddress = {HERE}:{web}\n"
        f"Target = {address}:80\n"
    )


@dataclass
class Tunnel:
    conf: Conf
    address: str
    proc: subprocess.Popen[bytes]
    #: Ports of this machine that lead to the box.
    smb: int
    web: int
    #: The box answered through it, then stopped answering this many times.
    answered: bool = False
    missed: int = 0


_lock = threading.Lock()
_tunnels: dict[str, Tunnel] = {}
_failed: dict[str, float] = {}
#: What each box said it is, by key.
_models: dict[str, str] = {}


def open_(conf: Conf, address: str) -> Tunnel:
    """The tunnel to that box, started if it does not run."""
    key = conf.private_key
    # shortcut: one lock for all, so a box starting holds the others up for its half
    # second (the first download longer); one lock per key if that is ever felt.
    with _lock:
        t = _tunnels.get(key)
        if t and t.proc.poll() is None:
            if t.conf == conf and t.address == address:
                return t
            t.proc.kill()  # one process per key: two would cut each other off
        if time.monotonic() - _failed.get(key, -1e9) < RETRY_SECONDS:
            raise OSError("the VPN program did not start")
        try:
            t = _tunnels[key] = _start(conf, address)
        except Exception as exc:
            _tunnels.pop(key, None)
            _failed[key] = time.monotonic()
            logger.warning("Freebox tunnel unavailable: %s", exc)
            raise OSError("the VPN program did not start") from exc
        _failed.pop(key, None)
        return t


def _start(conf: Conf, address: str) -> Tunnel:
    exe = wireproxy.ensure()
    smb = web = wireproxy.free_port()
    while web == smb:
        web = wireproxy.free_port()
    # On disk for the time it takes to be read: it holds the key, and a private
    # storage's must not stay there in the clear.
    path = config_dir() / f".tunnel-{secrets.token_hex(4)}.conf"
    path.parent.mkdir(parents=True, exist_ok=True)
    fd = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as f:
            f.write(config(conf, address, smb, web))
        proc = wireproxy.launch(exe, path, smb, web)
    finally:
        path.unlink(missing_ok=True)
    return Tunnel(conf, address, proc, smb, web)


def model(conf: Conf, address: str) -> str | None:
    """What the box at the other end says it is; None when nothing answers.

    A tunnel that carried something and no longer answers is ended: what waits
    on it would wait for minutes, and it starts afresh at the next try."""
    from sestudio import nearby

    t = open_(conf, address)
    try:
        r = httpx.get(f"http://{HERE}:{t.web}/api_version", timeout=ANSWER_TIMEOUT)
        name = nearby.freebox_name(r.json()) if r.status_code == 200 else None
    except (httpx.HTTPError, ValueError):
        name = None
    if name:
        t.answered, t.missed = True, 0
        _models[conf.private_key] = name
    elif t.answered:
        t.missed += 1  # once may be a busy line, with a film playing over it
        if t.missed > 1:
            close(conf.private_key)
    return name


def known_model(conf: Conf) -> str:
    return _models.get(conf.private_key, "Freebox")


def close(key: str) -> None:
    with _lock:
        t = _tunnels.pop(key, None)
    if t and t.proc.poll() is None:
        t.proc.kill()


# --- in the vault -----------------------------------------------------------------


def kept(secret: dict[str, Any]) -> Conf:
    """The connection kept with a storage's password."""
    try:
        return Conf(**secret["vpn"])
    except (KeyError, TypeError):
        raise OSError("its VPN file is missing") from None


def to_keep(conf: Conf) -> dict[str, Any]:
    return dataclasses.asdict(conf)
