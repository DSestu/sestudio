"""The private store (SPEC-private-mode §3.1, §3.2): one encrypted file, always there.

``private.bin`` in the config directory holds everything private: AES-256-GCM under a
random data key, plaintext padded to 256 KiB buckets so a fresh install and one with a
few private storages look the same. The key is held by the OS (DPAPI on Windows, an
owner-only file outside the config directory elsewhere). The passphrase encrypts
nothing: it is checked against a scrypt verifier kept inside the store.
"""

from __future__ import annotations

import hashlib
import hmac
import json
import os
import secrets
import sys
import threading
import time
import unicodedata
from dataclasses import dataclass
from pathlib import Path
from typing import Any

from cryptography.exceptions import InvalidTag
from cryptography.hazmat.primitives.ciphers.aead import AESGCM

from sestudio import errors
from sestudio.config import config_dir

_BUCKET = 256 * 1024
_NONCE = 12
_SCRYPT = {"n": 2**15, "r": 8, "p": 1, "maxmem": 2**27}
_DUMMY = {"salt": "00" * 16, "hash": "00" * 32}
_lock = threading.RLock()
_cache: tuple[tuple[int, int], dict[str, Any]] | None = None
_key: tuple[Path, bytes] | None = None


class Invalid(errors.Invalid):
    pass


class Unreadable(RuntimeError):
    """The store cannot be decrypted: wrong key or a changed file. Nothing is returned."""


def _empty() -> dict[str, Any]:
    return {
        "v": 1,
        "verifier": None,
        "search_tag": None,
        "sessions_epoch": 0,
        "storages": [],
        "secrets": {},
        "listings": {},
        "downloaded": {},
        "watch": {},
    }


def _owner_only(path: Path, data: bytes) -> None:
    """Atomic write, created owner-only so the content is never readable by others."""
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(path.suffix + ".tmp")
    fd = os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
    with os.fdopen(fd, "wb") as f:
        f.write(data)
    tmp.replace(path)


# --- the data key -----------------------------------------------------------


def _dpapi(unprotect: bool, data: bytes) -> bytes:
    """Windows only: seal (or open) *data* for the current user with DPAPI."""
    import ctypes
    from ctypes import wintypes

    class Blob(ctypes.Structure):
        _fields_ = [
            ("cbData", wintypes.DWORD),
            ("pbData", ctypes.POINTER(ctypes.c_char)),
        ]

    src = Blob(
        len(data), ctypes.cast(ctypes.c_char_p(data), ctypes.POINTER(ctypes.c_char))
    )
    out = Blob()
    crypt32 = ctypes.windll.crypt32  # type: ignore[attr-defined]
    fn = crypt32.CryptUnprotectData if unprotect else crypt32.CryptProtectData
    ok = fn(ctypes.byref(src), None, None, None, None, 0, ctypes.byref(out))
    if not ok:
        raise Unreadable("The private key cannot be opened by this Windows account")
    try:
        return ctypes.string_at(out.pbData, out.cbData)
    finally:
        ctypes.windll.kernel32.LocalFree(out.pbData)  # type: ignore[attr-defined]


def _key_path() -> Path:
    if sys.platform == "win32":
        return config_dir() / "private.key"
    base = os.environ.get("SESTUDIO_KEY_DIR") or "~/.local/share/sestudio"
    return Path(base).expanduser() / "private.key"


def _data_key() -> bytes:
    """The 32-byte data key, read once per process; created only with the store."""
    global _key
    if _key is not None and _key[0] == _key_path():
        return _key[1]
    path = _key_path()
    win = sys.platform == "win32"
    try:
        raw = path.read_bytes()
        key = _dpapi(True, raw) if win else raw
    except FileNotFoundError:
        if _path().exists():
            # A new key would make the store unreadable for good: refuse instead.
            raise Unreadable(f"The private key is missing ({path})") from None
        key = secrets.token_bytes(32)
        _owner_only(path, _dpapi(False, key) if win else key)
    _key = (path, key)
    return key


# --- the file ---------------------------------------------------------------


def _path() -> Path:
    return config_dir() / "private.bin"


def seal_bytes(plain: bytes) -> bytes:
    """*plain* encrypted with the store's key, for a file kept outside the store."""
    nonce = secrets.token_bytes(_NONCE)
    return nonce + AESGCM(_data_key()).encrypt(nonce, plain, None)


def open_bytes(blob: bytes) -> bytes:
    try:
        return AESGCM(_data_key()).decrypt(blob[:_NONCE], blob[_NONCE:], None)
    except (InvalidTag, ValueError) as exc:
        raise Unreadable("The private store cannot be read") from exc


def _seal(store: dict[str, Any]) -> bytes:
    body = json.dumps(store, separators=(",", ":")).encode()
    plain = len(body).to_bytes(4, "big") + body
    return seal_bytes(plain + b"\0" * (-len(plain) % _BUCKET))


def _open(blob: bytes) -> dict[str, Any]:
    plain = open_bytes(blob)
    size = int.from_bytes(plain[:4], "big")
    try:
        return json.loads(plain[4 : 4 + size])
    except ValueError as exc:
        raise Unreadable("The private store cannot be read") from exc


def forget() -> None:
    """Drop the decrypted copy (tests, and after the key changes)."""
    global _cache, _key
    with _lock:
        _cache = _key = None


def load() -> dict[str, Any]:
    """The decrypted store, re-read only when the file changes (§3.2)."""
    global _cache
    with _lock:
        st = _path().stat()
        sig = (st.st_mtime_ns, st.st_size)
        if _cache is None or _cache[0] != sig:
            _cache = (sig, _open(_path().read_bytes()))
        return _cache[1]


def save(store: dict[str, Any]) -> None:
    global _cache
    with _lock:
        _owner_only(_path(), _seal(store))
        st = _path().stat()
        _cache = ((st.st_mtime_ns, st.st_size), store)


def ensure() -> None:
    """Write the key and an empty store if missing, so every install has the file (§3.2)."""
    with _lock:
        if not _path().exists():
            save(_empty())


def update(change: Any) -> None:
    """Run *change(store)* on the store and write it back, under one lock."""
    with _lock:
        store = load()
        change(store)
        save(store)


def storages() -> list[dict[str, Any]]:
    """The private storages, each marked ``private`` (SPEC-private-mode §3.2)."""
    try:
        return [s | {"private": True} for s in load()["storages"]]
    except (OSError, Unreadable):  # no store yet, or unreadable: nothing private
        return []


def ids() -> set[str]:
    """Ids of the private storages."""
    return {s["id"] for s in storages()}


def downloaded() -> dict[str, Any]:
    try:
        return dict(load()["downloaded"])
    except (OSError, Unreadable):
        return {}


def short(storage_id: str) -> str:
    """What logs say about a private storage instead of its id or path."""
    return "private:" + hashlib.sha256(storage_id.encode()).hexdigest()[:6]


def holds(media_key: str) -> bool:
    """Whether *media_key* names a file on a private storage."""
    return media_key.partition(":")[0] in ids()


def cache_key(media_key: str) -> str:
    """What a cache file name (still, subtitle, audio, HLS segment) hashes for
    *media_key*: the key itself, or for a private storage an HMAC of it, so the
    file names on disk say nothing about the path (SPEC-private-mode §5, trap 3)."""
    if not holds(media_key):
        return media_key
    return hmac.new(_data_key(), media_key.encode(), hashlib.sha256).hexdigest()


# --- passphrase -------------------------------------------------------------


def normalise(passphrase: str) -> str:
    return unicodedata.normalize("NFC", passphrase.strip())


def _hash(passphrase: str, salt: bytes) -> bytes:
    return hashlib.scrypt(normalise(passphrase).encode(), salt=salt, **_SCRYPT)


def search_tag(q: str) -> str:
    return hmac.new(_data_key(), normalise(q).encode(), hashlib.sha256).hexdigest()


def set_passphrase(passphrase: str) -> None:
    """Store a new verifier and search tag; everything else in the store is kept (§3.8)."""
    if not normalise(passphrase):
        raise Invalid("The passphrase cannot be empty")
    salt = secrets.token_bytes(16)
    with _lock:
        store = dict(load())
        store["verifier"] = {"salt": salt.hex(), "hash": _hash(passphrase, salt).hex()}
        store["search_tag"] = search_tag(passphrase)
        save(store)


def has_passphrase() -> bool:
    return bool(load().get("verifier"))


def verify(passphrase: str) -> bool:
    """Whether *passphrase* is right; runs scrypt either way so timing tells nothing (§3.3)."""
    stored = load().get("verifier")
    v = stored or _DUMMY
    got = _hash(passphrase, bytes.fromhex(v["salt"]))
    return hmac.compare_digest(got, bytes.fromhex(v["hash"])) and bool(stored)


def matches_search(q: str) -> bool:
    tag = load().get("search_tag")
    return bool(tag) and hmac.compare_digest(search_tag(q), tag)


def is_passphrase_search(q: str) -> bool:
    """matches_search for the search routes: a store that cannot be read is no match."""
    try:
        return matches_search(q)
    except (Unreadable, OSError):
        return False


# --- sessions ---------------------------------------------------------------


def sessions_epoch() -> int:
    return int(load().get("sessions_epoch", 0))


def bump_epoch() -> int:
    """Make every live session older than the store, so the server drops them (§3.8)."""
    with _lock:
        store = dict(load())
        store["sessions_epoch"] = sessions_epoch() + 1
        save(store)
        return store["sessions_epoch"]


# --- live sessions (§3.3): in memory, this process only ----------------------

COOKIE = "sst_p"
# Since a page in use last asked (`keep`): the app was left, sleeps, or was killed.
AWAY = 5 * 60
LEFT = 15  # long enough for a phone to load the page again after a refresh
_sessions: dict[str, tuple[int, float]] = {}  # id -> (epoch, last_seen)


def open_session() -> str:
    sid = secrets.token_urlsafe(32)
    with _lock:
        _sessions[sid] = (sessions_epoch(), time.monotonic())
    return sid


def session_ok(sid: str | None, *, keep: bool = False) -> bool:
    """Whether *sid* is live; *keep* says a page in use asks, so it lasts AWAY from now.
    Unknown, ended or pre-bump ids are dropped."""
    if not sid:
        return False
    with _lock:
        got = _sessions.get(sid)
        now = time.monotonic()
        if got is None:
            return False
        if got[0] < sessions_epoch() or now - got[1] > AWAY:
            del _sessions[sid]
            return False
        if keep:
            _sessions[sid] = (got[0], now)
        return True


def session_left(sid: str | None) -> float:
    """Seconds until *sid* ends, if no page in use keeps it."""
    with _lock:
        got = _sessions.get(sid or "")
        return max(0.0, got[1] + AWAY - time.monotonic()) if got else 0.0


def live() -> bool:
    """Whether any session is live now (without touching one)."""
    with _lock:
        now = time.monotonic()
        return bool(_sessions) and any(
            e >= sessions_epoch() and now - t <= AWAY for e, t in _sessions.values()
        )


def leave_session(sid: str | None) -> None:
    """The page went away: the session ends in LEFT seconds, unless a page keeps it."""
    with _lock:
        got = _sessions.get(sid or "")
        if got:
            ends = time.monotonic() - AWAY + LEFT
            _sessions[sid or ""] = (got[0], min(got[1], ends))


def close_session(sid: str | None) -> None:
    with _lock:
        _sessions.pop(sid or "", None)


def session(request: Any) -> bool:
    return session_ok(request.cookies.get(COOKIE))


# --- casts (SPEC-private-cast): in memory, this process only -------------------

#: How long a pass waits for its cast to start, and lives past the TV's last request.
PASS_UNUSED = 10 * 60
PASS_IDLE = 6 * 3600


@dataclass
class _Pass:
    key: str
    sid: str
    epoch: int
    until: float
    used: bool = False


_passes: dict[str, _Pass] = {}


def cast_protected() -> bool:
    """Whether each private cast asks for the passphrase: on until turned off."""
    return load().get("cast_protection") is not False


def set_cast_protected(on: bool) -> None:
    update(lambda store: store.update(cast_protection=on))


def pass_for(key: str, sid: str) -> str:
    """A pass for one cast of the private file *key*, asked by the session *sid*.
    A TV has no cookie: it is the only thing that opens the file to one."""
    token = secrets.token_urlsafe(32)
    now = time.monotonic()
    with _lock:
        for old in [t for t, p in _passes.items() if p.until < now]:
            del _passes[old]
        _passes[token] = _Pass(key, sid, sessions_epoch(), now + PASS_UNUSED)
    return token


def pass_ok(token: str, key: str, *, tv: bool = False) -> bool:
    """Whether *token* opens exactly *key* now. *tv*: a TV is reading with it, which
    keeps it alive, past the lock of the session that asked for it too."""
    with _lock:
        p = _passes.get(token)
        now = time.monotonic()
        if p is None or p.key != key:
            return False
        if (
            p.until < now
            or p.epoch < sessions_epoch()
            or not (p.used or p.sid in _sessions)
        ):
            del _passes[token]
            return False
        if tv:
            p.used, p.until = True, now + PASS_IDLE
        return True


def end_pass(token: str) -> None:
    with _lock:
        _passes.pop(token, None)
