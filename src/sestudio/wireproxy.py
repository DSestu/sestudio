"""``wireproxy``: WireGuard in a process of its own, with no network card, no admin
rights and no Android VPN permission. WARP (``warp``) and the Freeboxes in other
homes (``boxvpn``) each run one per tunnel.
"""

from __future__ import annotations

import atexit
import hashlib
import io
import logging
import platform
import socket
import subprocess
import tarfile
import threading
import time
from pathlib import Path

import httpx
import psutil

from sestudio.config import config_dir

logger = logging.getLogger(__name__)

URL = (
    "https://github.com/pufferffish/wireproxy/releases/download/v1.1.3/"
    "wireproxy_{}.tar.gz"
)
# (system, machine) -> (release asset, SHA-256 of its tarball)
BUILDS = {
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

_lock = threading.Lock()
_running: list[subprocess.Popen[bytes]] = []


def folder() -> Path:
    """Where the program is kept: WARP's folder, where it always was."""
    return config_dir() / "warp"


def build() -> tuple[str, str] | None:
    machine = _MACHINES.get(platform.machine().lower(), "")
    return BUILDS.get((platform.system().lower(), machine))


def install(client: httpx.Client, target: Path, asset: str, sha: str) -> None:
    """Download the pinned build into *target*, refusing a wrong checksum."""
    resp = client.get(URL.format(asset))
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


def ensure() -> Path:
    """The program, downloaded the first time."""
    found = build()
    if found is None:
        raise RuntimeError(
            f"no wireproxy build for {platform.system()} {platform.machine()}"
        )
    exe = folder() / (
        "wireproxy.exe" if found[0].startswith("windows") else "wireproxy"
    )
    with _lock:  # two tunnels started together download it once
        if not exe.is_file():
            with httpx.Client(timeout=60, follow_redirects=True) as client:
                install(client, exe, *found)
    return exe


def free_port() -> int:
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return int(s.getsockname()[1])


def wait_listening(port: int, proc: subprocess.Popen[bytes], seconds: float) -> bool:
    deadline = time.monotonic() + seconds
    while time.monotonic() < deadline and proc.poll() is None:
        try:
            with socket.create_connection(("127.0.0.1", port), timeout=0.5):
                return True
        except OSError:
            time.sleep(0.2)
    return False


def sweep(exe: Path) -> None:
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
                logger.info("Ended a leftover tunnel (process %d)", proc.pid)
        except psutil.Error:  # gone meanwhile, or not ours to touch
            continue


def launch(exe: Path, conf: Path, *ports: int) -> subprocess.Popen[bytes]:
    """Run a tunnel from *conf*, back once it listens on each of *ports*."""
    sweep(exe)
    proc = subprocess.Popen(
        [str(exe), "-s", "-c", str(conf)],
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
        creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
    )
    if not all(wait_listening(port, proc, 15) for port in ports):
        proc.kill()
        raise RuntimeError("wireproxy did not start")
    with _lock:
        _running[:] = [p for p in _running if p.poll() is None] + [proc]
    return proc


@atexit.register
def stop() -> None:
    """End this server's tunnels. `os._exit` runs no exit handler: call it first."""
    for proc in list(_running):
        if proc.poll() is None:
            proc.terminate()
