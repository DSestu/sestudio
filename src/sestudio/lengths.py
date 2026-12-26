"""How long each video runs (docs/SPEC-media.md §5), read once and kept.

Reading one takes ffmpeg about half a second, so a library's lengths are read in the
background, two at a time: first those of the folder someone is looking at, then
the rest, and those only while nothing plays, encodes or downloads.

They are kept in ``library.db`` under a hash of the file's cache key, so nothing in
there names a file, private or not. A file replaced by another is another key.
"""

from __future__ import annotations

import hashlib
import logging
import threading
import time
from collections.abc import Callable, Iterable
from typing import Any

from sestudio import downloaded, interpolate, library, private, transfers

logger = logging.getLogger(__name__)

WORKERS = 2
#: How long after a sign of playback the server still counts as playing something.
_PLAYING = 60.0
#: How long a worker with nothing it may do waits before it looks again.
_PAUSE = 5.0

#: Opens a media key for reading; raises when the file is gone or its storage away.
Open = Callable[[str], Any]

_wake = threading.Condition()
#: What to read, by key: asked for by an open folder, and the rest of the library.
_asked: dict[str, tuple[str, Open]] = {}
_rest: dict[str, tuple[str, Open]] = {}
#: Keys that could not be read; not tried again before the next start.
_failed: set[str] = set()
_workers: list[threading.Thread] = []
_reading: set[str] = set()
_played = float("-inf")
_downloading: Callable[[], bool] = bool  # nothing, until `fill` says


def key_of(cache_key: str, mtime: float, size: int) -> str:
    """What a file's length and still are kept under (see `private.cache_key`)."""
    return hashlib.sha1(f"{cache_key}|{int(mtime)}|{size}".encode()).hexdigest()


def known() -> dict[str, float]:
    """Every length read so far; 0 for a file that does not say."""
    with library.read() as conn:
        rows = conn.execute("SELECT key, seconds FROM media_lengths")
        return {row["key"]: row["seconds"] for row in rows}


def of(file: Any, media_key: str) -> float | None:
    """The length of *file*, kept once read; None when it cannot be told."""
    stat = file.stat()
    key = key_of(private.cache_key(media_key), stat.st_mtime, stat.st_size)
    with library.read() as conn:
        row = conn.execute(
            "SELECT seconds FROM media_lengths WHERE key = ?", (key,)
        ).fetchone()
    if row:
        return row["seconds"] or None
    seconds = downloaded.duration_of(file)
    if seconds is None and downloaded.measuring(file):
        return None  # still being read through: asked again later
    with library.tx() as conn:
        conn.execute(
            "INSERT OR REPLACE INTO media_lengths (key, seconds) VALUES (?, ?)",
            (key, seconds or 0),
        )
    return seconds


def playing() -> None:
    """Something plays: the rest of the library waits."""
    global _played
    _played = time.monotonic()


def _busy() -> bool:
    return (
        time.monotonic() - _played < _PLAYING
        or interpolate.watched()
        or _downloading()
        or any(j["status"] in ("queued", "running") for j in transfers.all_jobs(True))
    )


def ask(files: Iterable[tuple[str, str]], open_: Open) -> dict[str, float]:
    """Read these files' lengths now, ``(key, media key)`` each: an open folder's.
    Returns those already known; one that cannot be read counts as 0."""
    have, found = known(), {}
    with _wake:
        for key, media_key in files:
            if key in have or key in _failed:
                found[key] = have.get(key, 0)
            elif key not in _reading:
                _asked[key] = (media_key, open_)
        _start()
    return found


def fill(
    files: Iterable[tuple[str, str]], open_: Open, downloading: Callable[[], bool]
) -> None:
    """Read these files' lengths when there is nothing better to do: the library's."""
    global _downloading
    _downloading = downloading
    with _wake:
        _rest.clear()
        _rest.update(
            {k: (m, open_) for k, m in files if k not in _failed and k not in _reading}
        )
        _start()


def _start() -> None:
    _workers[:] = [w for w in _workers if w.is_alive()]
    while (_asked or _rest) and len(_workers) < WORKERS:
        worker = threading.Thread(target=_work, daemon=True, name="lengths")
        _workers.append(worker)
        worker.start()
    _wake.notify_all()


def _next() -> tuple[str, str, Open] | None:
    """The next file to read, waiting while only the rest is left and the server is
    busy. None when nothing is left."""
    with _wake:
        while _asked or _rest:
            if _asked or not _busy():
                todo = _asked or _rest
                key = next(iter(todo))
                media_key, open_ = todo.pop(key)
                _rest.pop(key, None)
                _reading.add(key)
                return key, media_key, open_
            _wake.wait(_PAUSE)
        _workers.remove(threading.current_thread())
        return None


def _work() -> None:
    while job := _next():
        key, media_key, open_ = job
        try:
            of(open_(media_key), media_key)
        except Exception as exc:  # noqa: BLE001 - gone, or its storage is away
            if getattr(exc, "status_code", 0) != 503:  # away: tried again later
                _failed.add(key)
            logger.debug("No length for a file: %s", type(exc).__name__)
        finally:
            _reading.discard(key)
