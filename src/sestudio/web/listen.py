"""What is said in the audio of a folder (docs/SPEC-media-listen.md §8, §9), as AI
voices wrote it down: read from this disk alone. Nothing here starts the engine, and
only :func:`shape` opens a file."""

from __future__ import annotations

import json
import re
import subprocess
import threading
import unicodedata
from dataclasses import dataclass
from pathlib import Path
from types import SimpleNamespace
from typing import Any

import numpy as np

from sestudio import private, storage, transfers
from sestudio.config import config_dir
from sestudio.downloaded import ffmpeg_binary
from sestudio.remotefs import media_input
from sestudio.voices import kept, sound

#: Points of a ribbon, along the whole of a file.
POINTS = 300
#: Voices with a colour of their own; those after them share the last ribbon.
VOICES = 6
#: Places a search gives at most.
HITS = 200
#: What a line is written in.
_TONGUES = ("src", *sound.DUBS)
#: Folders a search opens on a storage that is not listed ahead.
_FOLDERS = 200


class Missing(Exception):
    """No such storage or file, or not for this caller."""


@dataclass
class File:
    """An audio file, as its storage lists it."""

    key: str
    path: str
    mtime: float
    size: int
    duration: float
    #: The file itself, where it is on this machine.
    here: Path | None

    @property
    def name(self) -> str:
        return self.path.rpartition("/")[2]

    def stat(self) -> SimpleNamespace:
        return SimpleNamespace(st_mtime=self.mtime, st_size=self.size)

    def take(self) -> sound.Take:
        """What is made of it, without keeping it in memory for a player."""
        name = kept.name_of(self, self.key)
        if (live := sound.TAKES.get(name)) is not None:
            return live
        beside = kept.beside(self.here or self, self.key)
        return sound.Take(sound.Media(name, self.duration, _never, beside=beside))


def _never(*_: Any) -> None:
    raise RuntimeError("Only what is made already is read here")


def files(
    storage_id: str, folder: str, session: bool, below: bool = False
) -> list[File]:
    """The audio files of a *folder*, and with *below* of those under it, from
    the storage's last listing. Raises :class:`Missing`, or what
    ``transfers.browse`` does."""
    try:
        s = storage.get(storage_id, session)
    except storage.Invalid as exc:
        raise Missing(str(exc)) from None
    parts = [p for p in folder.split("/") if p not in ("", ".")]
    folder = "/".join(parts)
    found: list[tuple[str, float, int, float]] = []
    if s.get("browse_only"):
        todo = [folder]
        for at in todo:
            level = transfers.browse(storage_id, at, session)
            found += [
                (f["path"], f["mtime"], f["size"], 0.0)
                for f in level["files"]
                if f.get("kind") == "audio"
            ]
            if below:
                todo += [f"{at}/{name}".strip("/") for name in level["folders"]]
                del todo[_FOLDERS:]
    else:
        under = f"{folder}/" if folder else ""
        found = [
            (f.path, f.mtime, f.size, f.duration or 0.0)
            for f in storage.files_of(s)
            if f.kind == "audio"
            and f.path.startswith(under)
            and (below or "/" not in f.path[len(under) :])
        ]
    root = Path(s["path"]) if s["kind"] == storage.FOLDER else None
    return [
        File(
            path if storage_id == storage.LOCAL else f"{storage_id}:{path}",
            path, mtime, size, duration, root and root / path,
        )
        for path, mtime, size, duration in found
    ]  # fmt: skip


def one(storage_id: str, path: str, session: bool) -> File:
    for f in files(storage_id, path.rpartition("/")[0], session):
        if f.path == path:
            return f
    raise Missing("No such file")


def line(found: dict[str, Any]) -> dict[str, Any]:
    """A line as a page reads it: its voice, what is said, and in what languages."""
    return {k: found[k] for k in ("a", "b", "who", *_TONGUES) if k in found}


def heard(take: sound.Take) -> list[list[float]]:
    """From when to when it was listened to."""
    out: list[list[float]] = []
    with take.lock:
        for span in take.spans:
            if not span.text:
                continue
            if out and span.a <= out[-1][1] + 0.1:
                out[-1][1] = span.b
            else:
                out.append([span.a, span.b])
    return out


def _length(file: File, take: sound.Take) -> float:
    # A storage opened folder by folder says no length.
    return take.media.duration or max((s.b for s in take.spans), default=0.0)


def lines(file: File) -> dict[str, Any]:
    take = file.take()
    return {
        "duration": _length(file, take),
        "language": take.language,
        "read": heard(take),
        "lines": [line(x) for x in take.lines()],
    }


def _digits(y: np.ndarray) -> str:
    """0 to 1, as one digit each."""
    return "".join(map(str, np.clip(np.ceil(y * 9), 0, 9).astype(int)))


def ribbon(file: File) -> dict[str, Any]:
    """Who speaks when: for each voice, the first heard first, how much of each of
    :data:`POINTS` parts of the file it fills, a digit each."""
    take = file.take()
    whole = _length(file, take)
    out: dict[str, Any] = {
        "path": file.path, "duration": whole, "language": take.language,
        "read": heard(take), "voices": [],
    }  # fmt: skip
    said = take.lines()
    if not said or not whole:
        return out
    a = np.array([x["a"] for x in said]) * POINTS / whole
    b = np.array([x["b"] for x in said]) * POINTS / whole
    who = np.minimum([x["who"] for x in said], VOICES)
    edges = np.arange(POINTS + 1)
    # As a page colours them: in the order they are heard in, the shared one last.
    order = [n for n in dict.fromkeys(who.tolist()) if n < VOICES]
    if (who == VOICES).any():
        order += [-1] * (VOICES - len(order)) + [VOICES]
    for n in order:
        mine = who == n
        # How much was said before each edge, then between two of them.
        before = np.clip(edges[:, None], a[mine], b[mine]) - a[mine]
        out["voices"].append(_digits(np.diff(before.sum(1))))
    return out


#: Accents, and the marks of Japanese, once apart from their letters.
_MARKS = re.compile("[\u0300-\u036f\u3099\u309a]")


def folded(text: str) -> str:
    """*text* without capitals nor accents."""
    apart = unicodedata.normalize("NFKD", text.replace("\u2019", "'"))
    return _MARKS.sub("", apart).casefold()


def search(among: list[File], q: str) -> dict[str, Any]:
    """The lines *q* is in, in any language they are written in."""
    want = " ".join(folded(q).split())
    read, places, hits = 0, 0, []
    for file in among:
        take = file.take()
        said = take.lines()
        read += bool(heard(take))
        texts = ["\n".join(x.get(g) or "" for g in _TONGUES) for x in said]
        if not want or want not in folded("\n".join(texts)):
            continue  # most files: a whole one is folded at once
        # The number a page gives a voice: which one it is heard, the shared one last.
        heard_in = dict.fromkeys(x["who"] for x in said if x["who"] < VOICES)
        rank = {who: n for n, who in enumerate(heard_in)}
        for x, text in zip(said, texts):
            if want in folded(text):
                places += 1
                if len(hits) < HITS:
                    voice = rank.get(x["who"], VOICES)
                    hits.append({"path": file.path, "voice": voice, **line(x)})
    return {"files": len(among), "read": read, "places": places, "hits": hits}


_shaping = threading.Lock()


def shape(file: Any, key: str) -> str:
    """How loud *file*, known as *key*, is along it: twice :data:`POINTS` digits,
    "" when it cannot be read. Kept, unless it is private."""
    name = f"{kept.name_of(file, key)}.json"
    out = config_dir() / "voices" / "shapes" / name
    if out.is_file():
        return json.loads(out.read_text())
    with _shaping:  # one file at a time: it is all read, maybe over a network
        loud = _loudness(media_input(file))
    if not len(loud):
        return ""
    edges = np.linspace(0, len(loud), 2 * POINTS + 1).astype(int)
    level = np.array([loud[a : max(b, a + 1)].mean() for a, b in zip(edges, edges[1:])])
    made = _digits(level / max(float(np.percentile(level, 98)), 1.0))
    if not private.holds(key):
        out.parent.mkdir(parents=True, exist_ok=True)
        sound._replace(out, json.dumps(made).encode())
    return made


def _loudness(source: str) -> np.ndarray:
    """The level of *source*, ten times a second."""
    rate, levels = 4000, []
    with subprocess.Popen(
        [ffmpeg_binary(), "-nostdin", "-v", "error", "-i", source, "-map", "0:a:0"]
        + ["-ac", "1", "-ar", str(rate), "-f", "s16le", "-"],
        stdin=subprocess.DEVNULL, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL,
    ) as process:  # fmt: skip
        assert process.stdout is not None
        while piece := process.stdout.read(rate * 2 * 60):
            y = np.frombuffer(piece[: len(piece) // 2 * 2], "<i2").astype(np.float32)
            y = np.pad(y, (0, -len(y) % (rate // 10))).reshape(-1, rate // 10)
            levels.append(np.sqrt((y**2).mean(1)))
    return np.concatenate(levels) if levels else np.zeros(0)
