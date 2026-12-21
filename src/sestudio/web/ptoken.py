"""Stream tokens for private files (SPEC-private-mode §14.0): a TV or Chromecast
fetches with no cookie, so a cast carries ``pt=<expiry>.<hmac>`` for that one media
key, signed like ``proxy.sign`` with the process's ``proxy_secret``."""

from __future__ import annotations

import hashlib
import hmac
import time

TTL = 12 * 3600


def _sig(secret: bytes, key: str, expiry: int) -> str:
    return hmac.new(secret, f"{key}|{expiry}".encode(), hashlib.sha256).hexdigest()


def mint(secret: bytes, key: str, *, now: float | None = None) -> str:
    expiry = int((time.time() if now is None else now) + TTL)
    return f"{expiry}.{_sig(secret, key, expiry)}"


def ok(secret: bytes, key: str, token: str, *, now: float | None = None) -> bool:
    """Whether *token* was minted for exactly *key* and has not expired."""
    exp, _, sig = token.partition(".")
    if not exp.isdigit() or int(exp) < (time.time() if now is None else now):
        return False
    return hmac.compare_digest(_sig(secret, key, int(exp)), sig)
