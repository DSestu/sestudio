"""Where what AI made of the whole of a stored video is kept (docs/SPEC-ai-voices.md,
D6): beside it, or in the config folder where it cannot go beside it. It follows the
video when that is moved, and goes with it."""

from __future__ import annotations

import contextlib
import hashlib
import logging
import os
import shutil
from pathlib import Path
from typing import Any

from sestudio import private
from sestudio.config import config_dir
from sestudio.voices import sound

logger = logging.getLogger(__name__)

#: More sound tracks than a video has.
_TRACKS = 12


def name_of(file: Any, key: str, audio: int = 0) -> str:
    """What the sound track *audio* of the stored *file*, known as *key*, goes by
    in caches: nothing of its name, and another once the file is another."""
    stat = file.stat()
    return hashlib.sha1(
        f"{private.cache_key(key)}|{int(stat.st_mtime)}|{stat.st_size}|a{audio}".encode()
    ).hexdigest()


def beside(file: Any, key: str, audio: int = 0) -> Path:
    """The file whose name and folder the kept ones take."""
    # On a server, in a folder that cannot be written to, or of one sound track
    # of several, it cannot go by the video's name.
    if isinstance(file, Path) and not audio and os.access(file.parent, os.W_OK):
        return file
    name = name_of(file, key, audio)
    return config_dir() / "voices" / "prepared" / f"{name}{Path(file.name).suffix}"


def places(file: Any, key: str) -> list[Path]:
    """The :func:`beside` of each sound track *file* may have. To be asked while
    the file is there."""
    try:
        return [beside(file, key, i) for i in range(_TRACKS)]
    except Exception as exc:  # noqa: BLE001 - its server is away: nothing to carry
        logger.debug("No AI voices to look for: %s", exc)
        return []


def follow(old: list[Path], file: Any, key: str, move: bool) -> None:
    """Bring what was kept at *old* (see :func:`places`) to *file*, the copy of
    that video now known as *key*; *move*, not to leave it there too."""
    for was, now in zip(old, places(file, key)):
        for path in sound.kept_files(was):
            target = now.with_name(now.stem + path.name[len(was.stem) :])
            try:
                target.parent.mkdir(parents=True, exist_ok=True)
                (shutil.move if move else shutil.copyfile)(path, target)
            except OSError as exc:  # it can be made again
                logger.warning("AI voices left behind: %s", exc)


def forget(old: list[Path], names: list[str]) -> None:
    """Remove what was kept at *old*, and made under *names*, of a video deleted."""
    for was in old:
        for path in sound.kept_files(was):
            with contextlib.suppress(OSError):
                path.unlink()
    for name in names:
        sound.drop(name)
