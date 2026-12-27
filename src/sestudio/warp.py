"""A free Cloudflare WARP tunnel, as a local SOCKS5 proxy (docs/SPEC-flemmix-warp.md).

Some sites (Flemmix) give ordinary home connections decoy links and VPN exits
the real ones. WARP is a free exit that needs no account from the user: the
server registers an anonymous device itself and runs ``wireproxy`` (userspace
WireGuard, no root, no Android VPN permission) on a loopback port.
"""

from __future__ import annotations

import atexit
import base64
import datetime
import hashlib
import io
import json
import logging
import platform
import re
import socket
import subprocess
import tarfile
import threading
import time
from pathlib import Path
from urllib.parse import urlsplit

import httpx
import psutil
from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric.x25519 import X25519PrivateKey

from sestudio.config import config_dir, load_config

logger = logging.getLogger(__name__)

API_URL = "https://api.cloudflareclient.com/v0a5641/reg"
# The 1.1.1.1 Android app's own headers, as wgcf sends them.
API_HEADERS = {
    "User-Agent": "1.1.1.1/6.38.9-5641 (Android 16.0.0)",
    "CF-Client-Version": "a-6.38.9-5641",
}

WIREPROXY_URL = (
    "https://github.com/pufferffish/wireproxy/releases/download/v1.1.3/"
    "wireproxy_{}.tar.gz"
)
# (system, machine) -> (release asset, SHA-256 of its tarball)
WIREPROXY_BUILDS = {
    ("windows", "amd64"): (
        "windows_amd64",
        "bce041ea9fe0f8a3351301dcbe29cdf6a523bb25cf9c62f17ebb5699a8051d0f",
    ),
    ("linux", "amd64"): (
        "linux_amd64",
        "e88c1d090740373fc606c1bafd81d9a5eadc642cce5667616e20e9d7a444f51c",
    ),
    ("linux", "arm64"): (
        "linux_arm64",
        "370e00bd2167960d1ecd1c3c1439715bbaa94a0a110a2040468670c9af6021b6",
    ),
}
_MACHINES = {"x86_64": "amd64", "amd64": "amd64", "aarch64": "arm64", "arm64": "arm64"}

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


def _build() -> tuple[str, str] | None:
    machine = _MACHINES.get(platform.machine().lower(), "")
    return WIREPROXY_BUILDS.get((platform.system().lower(), machine))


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


# --- Binary ---------------------------------------------------------------------


def install_wireproxy(client: httpx.Client, target: Path, asset: str, sha: str) -> None:
    """Download the pinned build into *target*, refusing a wrong checksum."""
    resp = client.get(WIREPROXY_URL.format(asset))
    resp.raise_for_status()
    if hashlib.sha256(resp.content).hexdigest() != sha:
        raise RuntimeError(f"wireproxy {asset}: checksum mismatch")
    with tarfile.open(fileobj=io.BytesIO(resp.content)) as tar:
        member = next(m for m in tar.getmembers() if Path(m.name).stem == "wireproxy")
        data = tar.extractfile(member)
        assert data is not None
        target.parent.mkdir(parents=True, exist_ok=True)
        part = target.with_name(target.name + ".part")
        part.write_bytes(data.read())
    part.chmod(0o755)
    part.replace(target)


# --- Process --------------------------------------------------------------------


def _free_port() -> int:
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return int(s.getsockname()[1])


def _wait_listening(port: int, proc: subprocess.Popen[bytes], seconds: float) -> bool:
    deadline = time.monotonic() + seconds
    while time.monotonic() < deadline and proc.poll() is None:
        try:
            with socket.create_connection(("127.0.0.1", port), timeout=0.5):
                return True
        except OSError:
            time.sleep(0.2)
    return False


def _check_through(port: int) -> None:
    """Raise unless the tunnel carries traffic: wireproxy listens even where the
    network drops WARP's UDP, and every request would then hang."""
    with httpx.Client(proxy=f"socks5://127.0.0.1:{port}", timeout=10) as client:
        if "warp=on" not in client.get(TRACE_URL).text:
            raise RuntimeError("traffic does not go through the tunnel")


def _sweep(exe: Path) -> None:
    """End the tunnels a killed server left: they would run until the machine stops."""
    exe = exe.resolve()
    for proc in psutil.process_iter(["name"]):
        try:
            if proc.info["name"] != exe.name or Path(proc.exe()) != exe:
                continue
            parent = proc.parent()
            # shortcut: an orphan has no parent on Windows and process 1 on Linux;
            # one adopted by a session manager stays, look at its name if they pile up.
            if parent is None or parent.pid == 1:
                proc.kill()
                logger.info("Ended a leftover WARP tunnel (process %d)", proc.pid)
        except psutil.Error:  # gone meanwhile, or not ours to touch
            continue


def _start() -> None:
    global _proc, _port
    build = _build()
    if build is None:
        raise RuntimeError(
            f"no wireproxy build for {platform.system()} {platform.machine()}"
        )
    folder = warp_dir()
    folder.mkdir(parents=True, exist_ok=True)
    exe = folder / ("wireproxy.exe" if build[0].startswith("windows") else "wireproxy")
    account_file = folder / "account.json"
    with httpx.Client(timeout=60, follow_redirects=True) as client:
        if not exe.is_file():
            install_wireproxy(client, exe, *build)
        if not account_file.is_file():
            account_file.write_text(json.dumps(register(client)), encoding="utf-8")
    account = json.loads(account_file.read_text(encoding="utf-8"))
    _sweep(exe)
    port = _free_port()
    conf = folder / "wireproxy.conf"
    conf.write_text(wireproxy_config(account, port), encoding="utf-8")
    proc = subprocess.Popen(
        [str(exe), "-s", "-c", str(conf)],
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
        creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
    )
    try:
        if not _wait_listening(port, proc, 15):
            raise RuntimeError("wireproxy did not start")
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


@atexit.register
def stop() -> None:
    """End this server's tunnel. `os._exit` runs no exit handler: call it first."""
    if _proc is not None and _proc.poll() is None:
        _proc.terminate()
