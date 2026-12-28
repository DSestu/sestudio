"""A free Cloudflare WARP tunnel, as a local SOCKS5 proxy (docs/SPEC-flemmix-warp.md).

Some sites (Flemmix) give ordinary home connections decoy links and VPN exits
the real ones. WARP is a free exit that needs no account from the user: the
server registers an anonymous device itself and runs ``wireproxy`` (userspace
WireGuard, no root, no Android VPN permission) on a loopback port.
"""

from __future__ import annotations

import base64
import datetime
import json
import logging
import re
import subprocess
import threading
import time
from pathlib import Path
from urllib.parse import urlsplit

import httpx
from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric.x25519 import X25519PrivateKey

from sestudio import wireproxy
from sestudio.config import config_dir, load_config

logger = logging.getLogger(__name__)

API_URL = "https://api.cloudflareclient.com/v0a5641/reg"
# The 1.1.1.1 Android app's own headers, as wgcf sends them.
API_HEADERS = {
    "User-Agent": "1.1.1.1/6.38.9-5641 (Android 16.0.0)",
    "CF-Client-Version": "a-6.38.9-5641",
}

# Answers "warp=on" to whoever comes through the tunnel.
TRACE_URL = "https://www.cloudflare.com/cdn-cgi/trace"

_lock = threading.Lock()
_proc: subprocess.Popen[bytes] | None = None
_port = 0
_failed_at = -1e9
# After a failed start, direct requests for this long before trying again.
RETRY_SECONDS = 600


def warp_dir() -> Path:
    return config_dir() / "warp"


# --- Account --------------------------------------------------------------------


def register(client: httpx.Client) -> dict[str, str]:
    """A new anonymous WARP device: our keys, the peer and our tunnel addresses."""
    key = X25519PrivateKey.generate()
    raw = serialization.Encoding.Raw
    public = key.public_key().public_bytes(raw, serialization.PublicFormat.Raw)
    private = key.private_bytes(
        raw, serialization.PrivateFormat.Raw, serialization.NoEncryption()
    )
    tos = datetime.datetime.now(datetime.UTC).isoformat(timespec="milliseconds")
    resp = client.post(
        API_URL,
        headers=API_HEADERS,
        json={
            "fcm_token": "",
            "install_id": "",
            "key": base64.b64encode(public).decode(),
            "locale": "en_US",
            "model": "PC",
            "tos": tos.replace("+00:00", "Z"),
            "serial_number": "",
            "os_version": "16.0.0",
            "key_type": "curve25519",
            "tunnel_type": "wireguard",
        },
    )
    resp.raise_for_status()
    config = resp.json()["config"]
    peer = config["peers"][0]
    addresses = config["interface"]["addresses"]
    return {
        "private_key": base64.b64encode(private).decode(),
        "peer_public_key": peer["public_key"],
        "endpoint": peer["endpoint"]["host"],
        "v4": addresses["v4"],
        "v6": addresses["v6"],
    }


def wireproxy_config(account: dict[str, str], port: int) -> str:
    return (
        "[Interface]\n"
        f"PrivateKey = {account['private_key']}\n"
        f"Address = {account['v4']}/32, {account['v6']}/128\n"
        "DNS = 1.1.1.1, 1.0.0.1\n"
        "MTU = 1280\n\n"
        "[Peer]\n"
        f"PublicKey = {account['peer_public_key']}\n"
        "AllowedIPs = 0.0.0.0/0, ::/0\n"
        f"Endpoint = {account['endpoint']}\n\n"
        "[Socks5]\n"
        f"BindAddress = 127.0.0.1:{port}\n"
    )


# --- Process --------------------------------------------------------------------


def _check_through(port: int) -> None:
    """Raise unless the tunnel carries traffic: wireproxy listens even where the
    network drops WARP's UDP, and every request would then hang."""
    with httpx.Client(proxy=f"socks5://127.0.0.1:{port}", timeout=10) as client:
        if "warp=on" not in client.get(TRACE_URL).text:
            raise RuntimeError("traffic does not go through the tunnel")


def _start() -> None:
    global _proc, _port
    exe = wireproxy.ensure()
    folder = warp_dir()
    account_file = folder / "account.json"
    if not account_file.is_file():
        with httpx.Client(timeout=60, follow_redirects=True) as client:
            account_file.write_text(json.dumps(register(client)), encoding="utf-8")
    account = json.loads(account_file.read_text(encoding="utf-8"))
    port = wireproxy.free_port()
    conf = folder / "wireproxy.conf"
    conf.write_text(wireproxy_config(account, port), encoding="utf-8")
    proc = wireproxy.launch(exe, conf, port)
    try:
        _check_through(port)
    except Exception:
        proc.kill()
        raise
    _proc, _port = proc, port
    logger.info("WARP tunnel up on 127.0.0.1:%d", port)


def proxy_url() -> str | None:
    """The local WARP SOCKS5 proxy, started on first use; None when unavailable."""
    global _failed_at
    with _lock:
        if _proc is None or _proc.poll() is not None:
            if time.monotonic() - _failed_at < RETRY_SECONDS:
                return None
            try:
                _start()
            except Exception as exc:  # noqa: BLE001 - callers fall back to a direct request
                _failed_at = time.monotonic()
                logger.warning("WARP tunnel unavailable: %s", exc)
                return None
        return f"socks5://127.0.0.1:{_port}"


#: What YouTube says to an address it takes for a bot's. WARP's are shared, so
#: theirs get it often, whatever the video.
BOT_CHECK = "not a bot"
_YOUTUBE = re.compile(r"(^|\.)(youtube\.com|youtu\.be|googlevideo\.com)$")
_youtube_direct = False


def set_youtube_direct(direct: bool) -> None:
    """Remember the way YouTube let through, for its lookups and its streams."""
    global _youtube_direct
    if direct != _youtube_direct:
        logger.info("YouTube is now reached %s", "directly" if direct else "by WARP")
    _youtube_direct = direct


def for_sources(url: str = "") -> str | None:
    """The proxy to reach video sites and hosts by: WARP's when the settings ask
    for it, else None (also when WARP is unavailable: direct beats nothing).

    With the *url* to reach, None too for YouTube while it refuses WARP."""
    if not load_config().sources_through_warp:
        return None
    if _youtube_direct and (
        url.startswith("ytsearch") or _YOUTUBE.search(urlsplit(url).hostname or "")
    ):
        return None
    return proxy_url()
