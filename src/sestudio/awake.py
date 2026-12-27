"""Keeps this computer from sleeping while another screen plays from it: a laptop
that suspends, lid closed or left alone, cuts what a TV is showing."""

from __future__ import annotations

import contextlib
import ipaddress
import subprocess
import sys
import threading
import time
from collections.abc import Iterator

#: Seconds it is kept awake after the last read: a TV reads ahead, then pauses.
LINGER = 180.0
_CHECK = 5.0

_lock = threading.Lock()
_reading = 0
_last = 0.0
_holder: threading.Thread | None = None


@contextlib.contextmanager
def _kept_awake() -> Iterator[None]:
    if sys.platform == "win32":
        import ctypes

        # For the thread that asks, until it says otherwise or ends.
        continuous, system = 0x80000000, 0x00000001
        ctypes.windll.kernel32.SetThreadExecutionState(continuous | system)
        try:
            yield
        finally:
            ctypes.windll.kernel32.SetThreadExecutionState(continuous)
        return
    if sys.platform == "darwin":
        hold = ["caffeinate", "-i"]
    else:
        # "sleep" too: closing the lid is not being idle.
        hold = ["systemd-inhibit", "--what=idle:sleep", "--mode=block"]
        hold += ["--who=sestudio", "--why=A screen is playing from this computer"]
    try:
        # cat ends when its input closes, so with this server however it ends.
        process = subprocess.Popen(
            [*hold, "cat"],
            stdin=subprocess.PIPE,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
        )
    except OSError:  # no such tool here (Android holds its own lock)
        yield
        return
    try:
        yield
    finally:
        process.communicate()


def _hold() -> None:
    global _holder
    with _kept_awake():
        while True:
            time.sleep(_CHECK)
            with _lock:
                if not _reading and time.monotonic() - _last > LINGER:
                    _holder = None
                    return


@contextlib.contextmanager
def _read() -> Iterator[None]:
    """Something is being played from here, until this ends and a while after."""
    global _reading, _last, _holder
    with _lock:
        _reading += 1
        if _holder is None:
            _holder = threading.Thread(target=_hold, name="awake", daemon=True)
            _holder.start()
    try:
        yield
    finally:
        with _lock:
            _reading -= 1
            _last = time.monotonic()


def _elsewhere(scope) -> bool:
    """Whether a request comes from another device: here, ffmpeg and the
    downloads read through the server too, and a browser keeps itself awake."""
    try:
        return not ipaddress.ip_address((scope.get("client") or ("",))[0]).is_loopback
    except ValueError:
        return False


class AwakeWhilePlaying:
    """ASGI middleware: sound or video sent to another device counts as playing."""

    def __init__(self, app) -> None:
        self.app = app

    async def __call__(self, scope, receive, send) -> None:
        if scope["type"] != "http" or not _elsewhere(scope):
            await self.app(scope, receive, send)
            return
        with contextlib.ExitStack() as playing:

            async def watched(message) -> None:
                if message["type"] == "http.response.start":
                    kind = dict(message["headers"]).get(b"content-type", b"").lower()
                    if kind.startswith((b"video/", b"audio/")) or b"mpegurl" in kind:
                        playing.enter_context(_read())
                await send(message)

            await self.app(scope, receive, watched)
