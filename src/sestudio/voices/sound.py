"""The sound AI makes for a video: what was asked, what is made of it, and the
one thread that makes the rest, nearest to what plays first.

Everything a video needs is two sounds, mixed: its *background*, and voices, its
own or a dub's. Both are kept, so the balance between them can change without the
GPU. They are made a span at a time (see ``worker.py``) and played a segment at a
time, whole or not at all: a segment that is not ready plays as it is.
"""

from __future__ import annotations

import contextlib
import glob
import hashlib
import html
import json
import logging
import os
import re
import shutil
import subprocess
import threading
import time
import wave
from collections.abc import Callable
from dataclasses import asdict, dataclass, field, replace
from pathlib import Path
from typing import Any

import numpy as np

from sestudio import hls_encode
from sestudio.config import AI_PROMPTS, config_dir, load_config
from sestudio.downloaded import ffmpeg_binary
from sestudio.voices import engine

logger = logging.getLogger(__name__)

RATE = 44100
#: The languages a dub is made in, and subtitles translated to.
DUBS = ("fr", "en")
#: Seconds of sound taken apart at once, and the first time, to have it sooner.
SPAN, FIRST_SPAN = 24.0, 12.0
#: Seconds of lines written ahead of what plays before voices are made too. With
#: more the dub starts later; with none, it is begun too near to be ready in time.
TEXT_FIRST = 14.0
#: Seconds to spare under which a dub is said without being listened to again: what
#: taking the next piece apart takes, or that one would be late.
SPARE = 10.0
#: Seconds a player is from where it would have played to by now, to have jumped.
JUMP = 5.0
#: Seconds made ahead of what plays, and no more: a film left after ten minutes
#: is not dubbed to its end, and the GPU rests. Under 100, lines are said again
#: less often until they are right (see ``_tries``).
LEAD = 120.0
#: Seconds a player needs to fetch a segment again before it plays.
SETTLED = 2.0
#: Seconds past what plays within which a piece is said a segment at a time.
NEAR = 30.0
#: Seconds after which a player not heard from is gone.
GONE = 20.0
#: What is kept of videos not played lately, in bytes.
_CACHE_BYTES = 6 * 1024**3


@dataclass(frozen=True)
class Ask:
    """What is asked of a video's sound: written ``voice,balance,subtitles`` in
    addresses, as ``fr,30,en``; ``fr,30,en,b`` for a screen that only plays what
    it is sent, and once: its subtitles come in the picture, and a part almost
    ready is waited for."""

    #: A language to dub in; "" for the video's own voices.
    voice: str = ""
    #: -100, the background alone; 0, as it is; 100, the voices alone.
    balance: int = 0
    #: Subtitles made by AI: a language of :data:`DUBS`, "src" for the one
    #: spoken, "" for none.
    subs: str = ""
    burn: bool = False

    @classmethod
    def read(cls, text: str) -> Ask | None:
        """None when nothing is asked, or not in this form."""
        found = re.fullmatch(r"(|fr|en),(-?\d{1,3}),(|src|fr|en)(,b)?", text or "")
        if not found:
            return None
        ask = cls(
            found[1],
            max(-100, min(100, int(found[2]))),
            found[3],
            bool(found[4]),
        )
        return ask if ask.sounds or ask.subs else None

    def __str__(self) -> str:
        return f"{self.voice},{self.balance},{self.subs}{',b' if self.burn else ''}"

    @property
    def sounds(self) -> bool:
        """Whether it changes what is heard."""
        return bool(self.voice or self.balance)

    @property
    def remade(self) -> bool:
        """Whether what is sent differs from the video as it is: subtitles a
        player shows itself come apart."""
        return self.sounds or bool(self.burn and self.subs)

    @property
    def to(self) -> list[str]:
        """The languages lines are translated into."""
        return [g for g in DUBS if g in (self.voice, self.subs)]

    @property
    def text(self) -> bool:
        return bool(self.voice or self.subs)

    @property
    def gains(self) -> tuple[float, float]:
        """Of the voices, and of the background."""
        return min(1.0, 1 + self.balance / 100), min(1.0, 1 - self.balance / 100)


@dataclass
class Span:
    a: float
    b: float
    #: Whether its lines are written down, and in which languages besides.
    text: bool = False
    #: Its lines are subtitles the video had, which are not the words spoken.
    cued: bool = False
    to: list[str] = field(default_factory=list)
    lines: list[dict[str, Any]] = field(default_factory=list)
    #: Per dub made of it, the tries each line had; 0 when not listened to.
    said: dict[str, int] = field(default_factory=dict)

    def has(self, ask: Ask) -> bool:
        """Whether all but the dub is there."""
        return not ask.text or (
            self.text
            and set(ask.to) <= set(self.to)
            and not (self.cued and ask.subs == "src")
        )


@dataclass
class Media:
    """A video as this module needs it, whatever it comes from."""

    #: Names it in caches; nothing private in it.
    key: str
    duration: float
    #: Writes its sound from a second on, for so many seconds, as a WAV file.
    extract: Callable[[float, float, Path], None]
    #: Its own subtitles, if any: the cues and their language.
    cues: Callable[[], tuple[list[list[Any]], str] | None] = lambda: None
    #: Where what is made of the whole of it is kept: beside it, or here.
    beside: Path | None = None
    #: Whether a player said which subtitles it has, for a stream.
    captioned: bool = False
    #: A live stream (see ``web/live_hls.py``): *duration* is what came so far,
    #: and what is too old to be played again is dropped.
    live: bool = False
    #: A song: made in one piece, as its lines are cut by the music and not by
    #: silences, and kept once made, as it is played again.
    whole: bool = False

    def open_from(self, at: float) -> bool:
        """Whether there is enough past *at* to take apart: of a live stream, a
        whole span, or it would be cut in the middle of a word."""
        return self.duration - at > (FIRST_SPAN if self.live else 0.05)


def write_sound(
    options: list[str], source: str, cut: list[str], seconds: float, to: Path
) -> None:
    """*seconds* of the sound of *source*, as a WAV file."""
    subprocess.run(
        [ffmpeg_binary(), "-nostdin", "-v", "error", *options, "-i", source, *cut]
        + ["-t", f"{seconds:.3f}", "-vn", "-sn"]
        # Silence where the source has none, or all after it would be early, and
        # past its end: a video's sound often ends before its picture.
        + ["-af", "aresample=async=1:first_pts=0,apad", "-ac", "2", "-ar", str(RATE)]
        + ["-c:a", "pcm_s16le", "-y", str(to)],
        check=True, timeout=180, stdin=subprocess.DEVNULL, capture_output=True,
    )  # fmt: skip


def vtt_cues(text: str) -> list[list[Any]]:
    """The cues of a WebVTT file: [start, end, text]."""

    def seconds(clock: str) -> float:
        return sum(float(x) * 60**i for i, x in enumerate(reversed(clock.split(":"))))

    return [
        [seconds(a), seconds(b), said.strip()]
        for a, b, said in re.findall(
            r"([\d:.]+) --> ([\d:.]+)[^\n]*\n(.*?)(?:\n\s*\n|\Z)",
            text.replace("\r", ""),
            re.S,
        )
    ]


#: A shape in fansub subtitles ("m 0 0 l 100 0 100 50"): once they are WebVTT,
#: nothing tells it from words.
_DRAWN = re.compile(
    r"\bm(?:\s+-?[\d.]+){2}\s+[mnlbspc]\s+-?[\d.]+(?:\s+(?:[mnlbspc]\b|-?[\d.]+))*"
)


def spoken_cues(cues: list[list[Any]]) -> list[list[Any]]:
    """*cues* less what nobody says: shapes, and the copies of a text laid over
    itself for its outline or its glow."""
    kept: list[list[Any]] = []
    last: dict[str, list[Any]] = {}
    for a, b, text in cues:
        text = _DRAWN.sub("", text).strip()
        bare = re.sub(r"<[^>]*>|\{[^}]*\}", "", text).strip()
        if not re.search(r"\w", bare):
            continue
        under = last.get(bare)
        if under and a < under[1]:
            under[1] = max(under[1], b)
            continue
        last[bare] = [a, b, text]
        kept.append(last[bare])
    return kept


def _clock(t: float) -> str:
    ms = max(0, round(t * 1000))
    return (
        f"{ms // 3600000:02}:{ms // 60000 % 60:02}:{ms // 1000 % 60:02}.{ms % 1000:03}"
    )


def as_vtt(
    lines: list[dict[str, Any]], subs: str, shift: float = 0.0, notes: tuple = ()
) -> str:
    """Subtitles of *lines* in *subs* (see :class:`Ask`), *shift* seconds later.
    *notes*, one line each, are shown by no player."""
    out = ["WEBVTT", "", *(x for note in notes for x in (f"NOTE {note}", ""))]
    for line in lines:
        said = str(line.get("src" if subs == "src" else subs, "")).strip()
        if said:
            # "-->" would end the cue, "<" open a tag.
            said = said.replace("-->", "→").replace("&", "&amp;").replace("<", "&lt;")
            a, b = _clock(line["a"] + shift), _clock(line["b"] + shift)
            out += [f"{a} --> {b}", said, ""]
    return "\n".join(out)


#: The sounds kept of a whole video: beside it, `<its name>.ai-<which>.mka`.
#: Not a suffix the library takes for music.
def beside_name(stem: str, which: str) -> str:
    return f"{stem}.ai-{which}.mka"


def kept_files(beside: Path) -> list[Path]:
    """The sounds and subtitles AI made of the whole of a video, kept by it."""
    found = beside.parent.glob(f"{glob.escape(beside.stem)}.ai-*")
    return sorted(f for f in found if f.suffix in (".mka", ".vtt"))


def is_kept(beside: Path, ask: Ask) -> bool:
    """Whether all *ask* wants of a video is kept by it."""
    names = [beside_name(beside.stem, w) for w in _sounds(ask)] if ask.sounds else []
    names += [f"{beside.stem}.ai-{g}.vtt" for g in ask.to]
    return all(beside.with_name(name).is_file() for name in names) and (
        ask.subs != "src"
        or any(
            "NOTE spoken:" in f.read_text("utf-8", "replace")
            for f in kept_files(beside)
            if f.suffix == ".vtt"
        )
    )


#: Raised when lines come out better than those in the cache, which are then made
#: again.
MADE = 5


class Take:
    """What is made of one video so far."""

    def __init__(self, media: Media) -> None:
        self.media = media
        self.folder = config_dir() / "voices" / "cache" / media.key
        self.spans: list[Span] = []
        self.language: str | None = None
        self.lock = threading.RLock()
        #: What went wrong last, in words; None while it goes well.
        self.failed: str | None = None
        self._cues: tuple[list[list[Any]], str] | None = None
        self._cues_read = False
        self._cues_lock = threading.Lock()
        #: Seconds spans took to take apart, by their start: a dub's speed counts
        #: them too.
        self.apart: dict[float, float] = {}
        #: Spans whose lines broke the models, by their start: not said again to a
        #: player, or loading them all again would never end.
        self.broke: set[float] = set()
        with contextlib.suppress(OSError, ValueError, TypeError, KeyError):
            kept = json.loads((self.folder / "spans.json").read_text(encoding="utf-8"))
            if kept.get("made") != MADE:
                raise ValueError("made otherwise")
            self.language = kept["language"]
            self.spans = [Span(**s) for s in kept["spans"]]
        #: Whether its lines are those kept beside the video, their sounds whole.
        self.recalled = not self.spans and self._recall()

    def _recall(self) -> bool:
        """Read back the lines kept beside the video: the rest of what they were
        made with is dropped once it is prepared (see :func:`keep`)."""
        beside = self.media.beside
        if beside is None:
            return False
        lines: dict[tuple[float, float], dict[str, Any]] = {}
        languages = []
        for path in kept_files(beside):
            if path.suffix != ".vtt":
                continue
            language = path.stem.rpartition(".ai-")[2]
            text = path.read_text("utf-8", "replace")
            if spoken := re.search(r"^NOTE spoken: (.+)$", text, re.M):
                self.language = spoken[1].strip()
            cues = vtt_cues(text)
            voices = re.search(r"^NOTE who: ([\d ]+)$", text, re.M)
            who = [int(n) for n in voices[1].split()] if voices else []
            if len(who) != len(cues):  # kept before they were told apart, or edited
                who = [0] * len(cues)
            for (a, b, said), n in zip(cues, who):
                line = lines.setdefault((a, b), {"a": a, "b": b, "who": n, "src": ""})
                line[language] = html.unescape(said)
                if spoken:
                    line["src"] = line[language]
            languages.append(language)
        if not languages:
            return False
        said = {g: 5 for g in DUBS if self.whole(g)}
        to = [g for g in DUBS if g in languages]
        ordered = [lines[k] for k in sorted(lines)]
        self.spans = [Span(0.0, self.media.duration, True, False, to, ordered, said)]
        return True

    def save(self) -> None:
        self.folder.mkdir(parents=True, exist_ok=True)
        part = self.folder / "spans.part"
        kept = {"made": MADE, "language": self.language}
        kept["spans"] = [asdict(s) for s in self.spans]
        part.write_text(json.dumps(kept, ensure_ascii=False), encoding="utf-8")
        part.replace(self.folder / "spans.json")

    def cues(self) -> tuple[list[list[Any]], str] | None:
        with self._cues_lock:
            if not self._cues_read:
                try:
                    self._cues = self.media.cues()
                except Exception as exc:  # noqa: BLE001 — then it listens instead
                    logger.info("Subtitles could not be read for the dub: %s", exc)
                self._cues_read = True
            return self._cues

    def whole(self, which: str) -> Path | None:
        """The file holding sound *which* of all of it, if it is made."""
        if self.media.beside is None:
            return None
        path = self.media.beside.with_name(beside_name(self.media.beside.stem, which))
        return path if path.is_file() else None

    def file(self, span: Span, which: str) -> Path:
        return self.folder / f"{round(span.a * 1000):09d}-{which}.wav"

    def reaches(self, t: float, done: Callable[[Span], bool]) -> float:
        """How far *done* spans follow one another from *t*."""
        with self.lock:
            for span in self.spans:
                if span.a <= t + 0.01 and t < span.b - 0.01 and done(span):
                    t = span.b
        return t

    def made(self, ask: Ask) -> Callable[[Span], bool]:
        """Whether a span has all *ask* wants."""
        return lambda s: s.has(ask) and (not ask.voice or ask.voice in s.said)

    def ready(self, t: float, ask: Ask) -> tuple[float, float] | None:
        """From when to when, *t* on, it can next be played as asked."""
        kept = [self.whole(w) for w in _sounds(ask)] if ask.sounds else []
        if kept and all(kept):
            return t, self.media.duration
        done = self.made(ask)
        with self.lock:
            first = next((s for s in self.spans if s.b > t + 0.01 and done(s)), None)
        if first is None:
            return None
        at = max(t, first.a)
        return at, self.reaches(at, done)

    def lines(self) -> list[dict[str, Any]]:
        with self.lock:
            return [line for s in self.spans for line in s.lines]

    def speech(self, t: float, ask: Ask) -> list[dict[str, Any]]:
        """When people speak around *t*: whether each phrase has the sound and the
        subtitle asked for, and whether the player was sent it without. Such a
        phrase has its *text* in the dub's language, to be read meanwhile."""
        sounds = replace(ask, subs="")
        whole = ask.sounds and all(self.whole(w) for w in _sounds(ask))
        done = self.made(sounds)
        missed = MISSED.get(self.media.key, set()) if not self.media.live else set()
        read = "" if ask.subs else ask.voice
        seconds = MISSED_SECONDS.get(self.media.key, set())
        with self.lock:
            return [
                {
                    "a": round(x["a"], 1),
                    "b": round(x["b"], 1),
                    "dub": bool(ask.sounds and (whole or done(s))),
                    "sub": bool(ask.subs and x.get(ask.subs)),
                    "late": (
                        late := int(x["a"] // hls_encode.HLS_SEGMENT_SECONDS) in missed
                        or round(x["a"]) in seconds
                    ),
                    **({"text": x[read]} if late and x.get(read) else {}),
                }
                for s in self.spans
                for x in s.lines
                if x["b"] > t - 6 and x["a"] < t + 36
            ]

    def window(self, a: float, seconds: float, ask: Ask) -> bytes | None:
        """The sound from *a*, mixed as asked, as 16-bit stereo; None while it is
        not all there."""
        frames = round(seconds * RATE)
        mixed = np.zeros((frames, 2), np.float32)
        end = min(a + seconds, self.media.duration)
        for which, gain in zip(_sounds(ask), ask.gains):
            if whole := self.whole(which):
                piece = _read_whole(whole, a, seconds)
                mixed[: len(piece)] += gain * piece[:frames]
                continue
            with self.lock:
                spans = [s for s in self.spans if s.a < end - 0.01 and s.b > a + 0.01]
                done = self.made(ask)
                if (
                    not spans
                    or not all(map(done, spans))
                    or spans[0].a > a + 0.01
                    or spans[-1].b < end - 0.02
                    or any(q.a - p.b > 0.01 for p, q in zip(spans, spans[1:]))
                ):
                    return None
            for span in spans:
                _add(mixed, self.file(span, which), span.a - a, gain)
        return (np.clip(mixed, -1, 1) * 32767).astype("<i2").tobytes()

    def let_go(self, before: float) -> None:
        """Drop what is made of a live stream *before* a second of it."""
        with self.lock:
            old = [s for s in self.spans if s.b < before]
            if not old:
                return
            self.spans = [s for s in self.spans if s.b >= before]
            self.save()
        for span in old:
            for path in self.folder.glob(f"{self.file(span, '*').name}"):
                with contextlib.suppress(OSError):
                    path.unlink()

    def put(self, span: Span) -> None:
        """Keep *span*, in place of what it covers."""
        with self.lock:
            self.spans = sorted(
                [s for s in self.spans if s.b <= span.a + 0.01 or s.a >= span.b - 0.01]
                + [span],
                key=lambda s: s.a,
            )
            self.save()


def _sounds(ask: Ask) -> tuple[str, str]:
    return ask.voice or "voices", "background"


def _add(mixed: np.ndarray, path: Path, at: float, gain: float) -> None:
    """Add the sound in *path*, which starts *at* seconds into *mixed*."""
    start = round(at * RATE)
    with contextlib.suppress(OSError, wave.Error), wave.open(str(path), "rb") as f:
        skip = max(0, -start)
        f.setpos(min(skip, f.getnframes()))
        room = len(mixed) - max(0, start)
        raw = f.readframes(max(0, room))
        piece = np.frombuffer(raw, "<i2").reshape(-1, 2).astype(np.float32) / 32768
        mixed[max(0, start) : max(0, start) + len(piece)] += gain * piece


#: Read before a place, then dropped: the first sound a decoder gives is not right.
WARM = 0.25


def _read_whole(path: Path, at: float, seconds: float) -> np.ndarray:
    warm = min(at, WARM)
    raw = subprocess.run(
        [ffmpeg_binary(), "-nostdin", "-v", "error", "-ss", f"{at - warm:.3f}", "-i", str(path)]
        + ["-t", f"{warm + seconds:.3f}", "-ac", "2", "-ar", str(RATE), "-f", "s16le", "pipe:1"],
        capture_output=True, timeout=60, check=True,
    ).stdout  # fmt: skip
    piece = np.frombuffer(raw, "<i2").reshape(-1, 2).astype(np.float32) / 32768
    return piece[round(warm * RATE) :]


TAKES: dict[str, Take] = {}
_takes_lock = threading.Lock()


def take(media: Media) -> Take:
    """What is made of *media*, read back from disk the first time."""
    with _takes_lock:
        found = TAKES.get(media.key)
        if found is None:
            _prune()
            found = TAKES[media.key] = Take(media)
        if media.captioned and not found.media.captioned:
            # First known from a segment, which says nothing of its subtitles.
            found.media, found._cues_read = media, False
        return found


def _prune() -> None:
    """Drop the oldest videos' sounds over :data:`_CACHE_BYTES`."""
    folder = config_dir() / "voices" / "cache"
    kept = []
    for d in folder.glob("*"):
        with contextlib.suppress(OSError):
            sizes = [f.stat().st_size for f in d.iterdir()]
            kept.append((d.stat().st_mtime, sum(sizes), d))
    left = sum(size for _, size, _ in kept)
    for _, size, d in sorted(kept):
        if left <= _CACHE_BYTES:
            return
        if d.name not in TAKES:
            shutil.rmtree(d, ignore_errors=True)
            left -= size


# --- making it ------------------------------------------------------------------


@dataclass
class Want:
    """A player on a video: where it is, and what it asked."""

    take: Take
    ask: Ask
    position: float
    at: float
    playing: bool = True

    def now(self) -> float:
        gone = time.monotonic() - self.at if self.playing else 0.0
        return min(self.position + gone, self.take.media.duration)


#: The players asking, by the media they play.
WANTS: dict[str, Want] = {}
_wake = threading.Condition()
_thread: list[threading.Thread] = []
#: Seconds of work a second of speech takes to say, as last measured.
_rate = [0.6]
#: The same, of what is said without being listened to again.
_quick = [0.3]
#: How many times faster than playback spans were last made, by media.
SPEED: dict[str, float] = {}


def want(found: Take, ask: Ask | None, position: float, playing: bool = True) -> None:
    """Note that a player is at *position* and asks *ask*: heard from every few
    seconds, or it is taken for gone."""
    if ask and ask.text and found.media.key not in WANTS:
        # Out of a large file they take a while: read as the models load.
        threading.Thread(target=found.cues, daemon=True).start()
    with _wake:
        if ask is None:
            WANTS.pop(found.media.key, None)
            return
        was = WANTS.get(found.media.key)
        WANTS[found.media.key] = Want(found, ask, position, time.monotonic(), playing)
        if not _thread or not _thread[0].is_alive():
            _thread[:] = [threading.Thread(target=_run, name="voices", daemon=True)]
            _thread[0].start()
        _wake.notify()
    if (
        was is None
        or was.ask.voice != ask.voice
        or was.playing != playing
        or abs(position - was.now()) > JUMP
    ) and _next(found, ask, position, playing=playing) is not None:
        engine.ENGINE.interrupt(
            lambda said: _needed(found, ask, position, said, playing)
        )


def _segment(position: float) -> float:
    """Where the segment that plays at *position* starts."""
    return position - position % hls_encode.HLS_SEGMENT_SECONDS


def _needed(
    found: Take, ask: Ask, position: float, said: dict[str, Any], playing: bool = True
) -> bool:
    """Whether the lines being *said* are still what a player who jumped to
    *position*, paused or played on waits for, and in no more tries than there
    is time for."""
    if not playing:
        position = _segment(position)
    a = said["at"]
    if (said["media"], said["to"]) != (found.media.key, ask.voice):
        return False
    with found.lock:
        span = next((s for s in found.spans if s.a == a), None)
    return (
        span is not None
        and position < span.b - (hls_encode.HLS_SEGMENT_SECONDS if playing else 0.0)
        and said["tries"] <= _tries(a - position)
        and (a - position < 30 or found.reaches(position, found.made(ask)) > a - 0.01)
    )


def watched() -> bool:
    """Whether somebody plays a video with any of it: one being prepared waits."""
    now = time.monotonic()
    return any(w.playing and now - w.at < GONE for w in list(WANTS.values()))


def _run() -> None:
    while True:
        with _wake:
            now = time.monotonic()
            for key in [k for k, w in WANTS.items() if now - w.at > GONE]:
                del WANTS[key]
            if not WANTS:
                _thread.clear()
                return
            current = max(WANTS.values(), key=lambda w: w.at)
        try:
            worked = step(
                current.take, current.ask, current.now(), playing=current.playing
            )
            if not worked and current.take.media.whole:
                _settle(current.take, current.ask)
            current.take.failed = None
        except Exception as exc:  # noqa: BLE001 — said to the player; tried again
            logger.warning("AI voices: %s", exc)
            current.take.failed = str(exc).partition("\n")[0][-300:]
            time.sleep(5)  # then again, for as long as somebody plays it
            worked = True
        if not worked:
            with _wake:
                _wake.wait(2)


def step(
    found: Take, ask: Ask, position: float, tries: int = 0, lead: float = LEAD,
    playing: bool = True,
) -> bool:  # fmt: skip
    """Make the next piece *ask* lacks from *position* on. Lines first, then the
    voices they are said in; False when there is nothing to do.

    *tries* is how often a line is said again until it is right; 0 for as many
    as the time before it plays allows, less being heard on the first try. Not
    *playing*, the player waits there: nothing past it is too late, nor is all of
    the segment it stopped in, which it fetches again (see ``state``)."""
    if found.recalled and ask.voice and not found.whole(ask.voice):
        # A dub it does not have is made of sounds no longer there.
        found.recalled, found.spans = False, []
    media = found.media
    piece = _next(found, ask, position, tries, lead, playing)
    if piece is None:
        return False
    if isinstance(piece, Span):
        quick = (
            playing and not tries and _spare(media, piece, position, _rate[0]) < SPARE
        )
        _say(found, piece, ask.voice, tries or _tries(piece.a - position), quick)
    else:
        _take_apart(found, ask, piece, near=piece - position < NEAR)
    return True


def _spare(media: Media, span: Span, position: float, rate: float) -> float:
    """Seconds left once *span* is said, at *rate*, before it is too late."""
    # Its last segment, at least, is to be ready when it plays.
    last = 2.0 if media.live else hls_encode.HLS_SEGMENT_SECONDS
    spoken = sum(x["b"] - x["a"] for x in span.lines)
    return span.b - last - (position + 1 + spoken * rate)


def _next(
    found: Take, ask: Ask, position: float, tries: int = 0, lead: float = LEAD,
    playing: bool = True,
) -> Span | float | None:  # fmt: skip
    """What :func:`step` makes next: the voices of a span, or a piece taken apart
    from some second on; None when there is nothing to do."""
    media = found.media
    if media.beside and is_kept(media.beside, ask):
        return None
    paused = not playing and not media.live and not media.whole
    if paused:
        position = _segment(position)
    written = found.reaches(position, lambda s: s.has(ask))
    if ask.voice:
        with found.lock:
            todo = [
                s for s in found.spans if s.has(ask) and ask.voice not in s.said
                and s.b > position and s.a < position + lead
            ]  # fmt: skip
        if paused:
            # What playback goes on with first; then the segment it stopped in.
            after = position + hls_encode.HLS_SEGMENT_SECONDS
            then = after + 2 * hls_encode.HLS_SEGMENT_SECONDS
            todo.sort(key=lambda s: 1 if s.b <= after else 0 if s.a < then else 2)
        for span in todo:
            if span.a in found.broke and not tries:
                continue
            late = _spare(media, span, position, _quick[0]) < 0
            if late and playing and not tries:
                continue
            if (
                tries
                or media.live  # there is never much ahead
                or written - position >= TEXT_FIRST
                or not media.open_from(written)
            ):
                return span
            break
    if written < position + lead and media.open_from(written):
        return written
    return None


#: What is kept of songs not played lately, in bytes: some three hundred.
_SONGS_BYTES = 3 * 1024**3


def _settle(found: Take, ask: Ask) -> None:
    """Keep a song once it is made, in place of what it was made with."""
    beside = found.media.beside
    if beside is None or found.reaches(0.0, found.made(ask)) < found.media.duration - 1:
        return
    kept = found.whole("background")
    if not kept or not is_kept(beside, ask):
        keep(found, ask)
        for made in found.folder.glob("*.wav"):
            with contextlib.suppress(OSError):
                made.unlink()
        _prune_songs(beside.parent)
    else:
        kept.touch()  # the last to go


def _prune_songs(folder: Path) -> None:
    songs: dict[str, list[os.DirEntry[str]]] = {}
    for file in os.scandir(folder):
        songs.setdefault(file.name.partition(".")[0], []).append(file)
    left = sum(f.stat().st_size for files in songs.values() for f in files)
    for key, files in sorted(
        songs.items(), key=lambda s: max(f.stat().st_mtime for f in s[1])
    ):
        if left <= _SONGS_BYTES:
            return
        if key not in WANTS:
            left -= sum(f.stat().st_size for f in files)
            for file in files:
                with contextlib.suppress(OSError):
                    os.unlink(file.path)
            drop(key)


def _prompt(kind: str, language: str) -> str:
    """What the models are told, by the settings: see ``config.AI_PROMPTS``."""
    key = f"{kind}-{language}"
    return load_config().ai_prompts.get(key, AI_PROMPTS[key])


def reword(changed: set[str]) -> None:
    """Have made again what the prompts *changed* made. What is kept beside a
    video stays as it is."""

    def forget(spans: list[Span]) -> None:
        for key, span in ((k, s) for k in changed for s in spans):
            kind, _, language = key.partition("-")
            span.said.pop(language, None)
            if kind == "into" and language in span.to:
                span.to.remove(language)

    with _takes_lock:
        for path in (config_dir() / "voices" / "cache").glob("*/spans.json"):
            if path.parent.name not in TAKES:
                with contextlib.suppress(OSError, ValueError, TypeError, KeyError):
                    kept = json.loads(path.read_text(encoding="utf-8"))
                    spans = [Span(**s) for s in kept["spans"]]
                    forget(spans)
                    kept["spans"] = [asdict(s) for s in spans]
                    _replace(path, json.dumps(kept, ensure_ascii=False).encode())
        takes = [t for t in TAKES.values() if not t.recalled and t.spans]
    for found in takes:
        with found.lock:
            forget(found.spans)
            found.save()


def _tries(ahead: float) -> int:
    return 1 if ahead < 45 else 2 if ahead < 100 else 5


def _take_apart(found: Take, ask: Ask, at: float, near: bool) -> None:
    """The span starting at or around *at*: its voices, background and lines. In
    parts when it is *near* what plays, to be said and heard one by one."""
    began = time.monotonic()
    media = found.media
    with found.lock:
        here = next(
            (s for s in found.spans if s.a <= at + 0.01 and s.b > at + 0.05), None
        )
        end = float("inf") if media.live else media.duration
        after = next((s.a for s in found.spans if s.a > at + 0.05), end)
        fresh = not any(abs(s.b - at) < 0.05 for s in found.spans)
    if here is not None and here.text and ask.text and not (
        here.cued and ask.subs == "src"
    ):  # fmt: skip
        # Its lines are there, but not in a language now asked.
        for g in set(ask.to) - set(here.to):
            into = _prompt("into", g)
            said = engine.ENGINE.ask(
                "translate",
                lines=here.lines,
                to=g,
                language=found.language,
                into=into,
                sung=media.whole,
            )["said"]
            for line, text in zip(here.lines, said):
                line[g] = text
            if into == _prompt("into", g):  # or it was changed meanwhile
                here.to.append(g)
        found.save()
        return
    if here is not None:
        at, after = here.a, here.b
    elif fresh and not media.live:
        # Whole segments: one is played as asked only if all of it is there.
        start = at - at % hls_encode.HLS_SEGMENT_SECONDS
        at = max([start, *(s.b for s in found.spans if start < s.b <= at)])
    # Small ones until the dub is under way: the first is heard sooner.
    began_dub = any(
        ask.voice in s.said and at - 60 < s.b < at + 0.05 for s in found.spans
    )
    short = media.live or (fresh and not here) or bool(ask.voice and not began_dub)
    length = min(after - at, FIRST_SPAN if short else SPAN)
    if media.whole:
        at, after = 0.0, media.duration
        length = after
    # No crumb left before what follows.
    elif after - at - length < 4:
        length = after - at
    parted = near and bool(ask.voice) and not (media.live or media.whole)
    pre = min(1.0, at)
    found.folder.mkdir(parents=True, exist_ok=True)
    source = found.folder / "source.wav"
    media.extract(at - pre, length + pre, source)
    cues = found.cues() if ask.text and ask.subs != "src" else None
    into = {g: _prompt("into", g) for g in ask.to}
    answer = engine.ENGINE.ask(
        "span",
        media=media.key,
        work=str(found.folder),
        src=str(source),
        at=at,
        pre=pre,
        last=at + length >= after - 0.01,
        cues=[c for c in cues[0] if c[1] > at - 1 and c[0] < at + length + 1]
        if cues
        else None,
        cues_in=cues[1] if cues else None,
        to=ask.to,
        text=ask.text,
        sung=media.whole,
        into=into,
        edges=_edges(at, length) if parted else [],
    )
    source.unlink(missing_ok=True)
    found.language = answer["language"] or found.language
    to = [g for g in ask.to if into[g] == _prompt("into", g)]
    ends = [*answer.get("cuts", []), answer["to"]]
    # Subtitles that are the very words spoken are as good as listening.
    cued = bool(cues) and not answer.get("verbatim")
    for a, b in zip([at, *ends], ends):
        lines = [x for x in answer["lines"] if a <= x["a"] < b]
        found.put(Span(a, b, ask.text, cued, list(to), lines))
    took = time.monotonic() - began - answer.get("loading", 0.0)
    if ask.voice:
        for a, b in zip([at, *ends], ends):
            found.apart[a] = took * (b - a) / (answer["to"] - at)
    else:
        _paced(found, answer["to"] - at, took)


def _edges(at: float, length: float) -> list[float]:
    """The segments that begin within a piece: said one by one, the first is heard
    without waiting for the last."""
    step_ = hls_encode.HLS_SEGMENT_SECONDS
    first = at - at % step_ + step_
    return [e for e in np.arange(first, at + length - 2, step_) if e - at >= 3]


def _say(
    found: Take, span: Span, language: str, tries: int, quick: bool = False
) -> None:
    """*quick*: not listened to again, there being no time for it."""
    began, how = time.monotonic(), _prompt("voice", language)
    try:
        answer = engine.ENGINE.ask(
            "say", media=found.media.key, work=str(found.folder), at=span.a,
            lines=span.lines, to=language, tries=tries, how=how, cued=span.cued,
            quick=quick,
        )  # fmt: skip
    except engine.Stopped:
        return  # somebody plays elsewhere: what they need comes first
    except engine.Broken:
        found.broke.add(span.a)
        raise
    if how != _prompt("voice", language) or language not in span.to:
        return  # changed meanwhile: said again
    # Less the models' loading, or it would seem too slow to make what is near.
    took = time.monotonic() - began - answer.get("loading", 0.0)
    spoken = sum(x["b"] - x["a"] for x in span.lines)
    if tries == 1 and spoken > 3:
        rate = _quick if quick else _rate
        rate[0] += 0.4 * (took / spoken - rate[0])
    with found.lock:
        # None that counts, when nobody listened: it is made better if prepared.
        span.said[language] = 0 if quick else tries
        found.save()
    _paced(found, span.b - span.a, took + found.apart.pop(span.a, 0.0))


def _paced(found: Take, seconds: float, took: float) -> None:
    took = max(0.01, took)
    before = SPEED.get(found.media.key)
    now = seconds / took
    SPEED[found.media.key] = now if before is None else 0.6 * before + 0.4 * now


def prepare(
    found: Take, ask: Ask, tell: Callable[[float], bool], tries: int = 5
) -> bool:
    """Make all of *found* as asked, and keep it beside the video. *tell* is told
    how far it is, 0..1, between two pieces: it may wait, and False stops it."""
    whole = found.media.duration
    if found.media.beside and is_kept(found.media.beside, ask):
        return tell(1.0)
    with found.lock:
        # What was made in a hurry, for a player, is made again.
        for span in found.spans:
            if span.said.get(ask.voice, tries) < tries:
                del span.said[ask.voice]
    while True:
        # From the start each time: a player may have made some meanwhile.
        done = found.reaches(0.0, found.made(ask))
        if not tell(min(1.0, done / whole) if whole else 0.0):
            return False
        if not step(found, ask, done, tries, whole):
            break
    keep(found, ask)
    return tell(1.0)


def keep(found: Take, ask: Ask) -> None:
    """Write what is made of all of a video beside it."""
    beside = found.media.beside
    if beside is None:
        return
    beside.parent.mkdir(parents=True, exist_ok=True)
    spoken = (found.language or "src")[:2].lower()
    for name in dict.fromkeys([spoken, *ask.to]) if ask.text else []:
        subs = name if name in ask.to else "src"
        voices = [x["who"] for x in found.lines() if str(x.get(subs, "")).strip()]
        notes = (f"spoken: {found.language}",) if name == spoken else ()
        notes += (f"who: {' '.join(map(str, voices))}",)
        text = as_vtt(found.lines(), subs, notes=notes)
        _replace(beside.with_name(f"{beside.stem}.ai-{name}.vtt"), text.encode())
    if not (ask.sounds or found.media.whole) or all(map(found.whole, _sounds(ask))):
        return
    for which in dict.fromkeys(("voices", *_sounds(ask))):
        out = beside.with_name(beside_name(beside.stem, which))
        part = out.with_name(f".{out.name}.{os.getpid()}.part")
        listed = found.folder / "list.txt"
        listed.write_text(
            "".join(f"file '{found.file(s, which).name}'\n" for s in found.spans),
            encoding="utf-8",
        )
        try:
            subprocess.run(
                [ffmpeg_binary(), "-nostdin", "-v", "error", "-f", "concat"]
                + ["-i", str(listed), "-c:a", "libopus", "-b:a", "128k"]
                + ["-f", "matroska", "-y", str(part)],
                check=True, capture_output=True, timeout=900,
            )  # fmt: skip
            part.replace(out)
        finally:
            part.unlink(missing_ok=True)


def drop(key: str) -> None:
    """Remove what a video's sounds were made with, unless one plays it."""
    if key not in WANTS:
        with _takes_lock:
            TAKES.pop(key, None)
        shutil.rmtree(config_dir() / "voices" / "cache" / key, ignore_errors=True)


def _replace(path: Path, body: bytes) -> None:
    part = path.with_name(f".{path.name}.part")
    part.write_bytes(body)
    part.replace(path)


# --- playing it -----------------------------------------------------------------

#: Per media, the segments last sent without what was asked, not ready in time.
MISSED: dict[str, set[int]] = {}
#: The same of a sound file, by the second: its pieces are that short.
MISSED_SECONDS: dict[str, set[int]] = {}


def segment(
    found: Take, ask: Ask, plain: Path, index: int, start: float, seconds: float,
    clock: float | None = None,
) -> Path:  # fmt: skip
    """Segment *index*, *plain* as it is, with the sound asked for; *plain* itself
    while that is not ready: a player never waits on the GPU.

    With a dub late, a screen that only plays what it is sent has its lines in the
    picture, if those are ready; a player shows them itself (see :meth:`Take.speech`).
    *clock*: the timestamp *start* has in *plain*, where they differ."""
    clock = start if clock is None else clock
    missed = MISSED.setdefault(found.media.key, set())
    sound = found.window(start, seconds, ask) if ask.sounds else None
    late = ask.sounds and sound is None
    burn = (ask.subs or (ask.voice if late else "")) if ask.burn else ""
    if ask.burn and ask.subs and found.reaches(start, lambda s: s.has(ask)) < min(
        start + seconds, found.media.duration
    ) - 0.05:  # fmt: skip
        late = True
    (missed.add if late else missed.discard)(index)
    lines = [
        x for x in found.lines()
        if x["b"] > start and x["a"] < start + seconds and x.get(burn)
    ] if burn else []  # fmt: skip
    if sound is None and not lines:
        return plain
    tag = hashlib.sha1(
        f"2|{ask.voice}|{ask.voice and _prompt('voice', ask.voice)}|{ask.balance}|{[(x['a'], x[burn]) for x in lines]}"
        f"|{[s.said for s in found.spans if s.b > start and s.a < start + seconds]}".encode()
    ).hexdigest()[:12]
    out = plain.with_name(f"{plain.stem}-v{tag}.ts")
    if out.is_file():
        out.touch()
        return out
    tmp = out.with_name(f"{out.stem}.{os.getpid()}.{threading.get_ident()}.tmp.ts")
    head = [ffmpeg_binary(), "-nostdin", "-v", "error", "-copyts", "-i", str(plain)]
    tail = [
        "-muxdelay",
        "0",
        "-muxpreload",
        "0",
        *hls_encode._TS_OUTPUT,
        "-y",
        str(tmp),
    ]
    titles = tmp.with_suffix(".vtt")
    try:
        command = head
        if sound is not None:
            command += ["-itsoffset", f"{clock:.3f}", "-f", "s16le"]
            command += ["-ar", str(RATE), "-ac", "2", "-i", "pipe:0"]
        command += ["-map", "0:v:0", "-map", "0:a?" if sound is None else "1:a"]
        if lines:
            titles.write_text(as_vtt(lines, burn, clock - start), encoding="utf-8")
            command += ["-vf", f"subtitles=filename={_escaped(titles)}"]
            command += hls_encode._h264_args(hls_encode.h264_encoder(), 23)
            command += ["-bf", "0"]
        else:
            command += ["-c:v", "copy"]
        if sound is None:
            command += ["-c:a", "copy"]
        else:
            command += ["-c:a", "aac", "-b:a", "160k", *_like(plain)]
        command += tail
        subprocess.run(
            command, input=sound, capture_output=True, check=True, timeout=60
        )
        os.replace(tmp, out)
        return out
    except (OSError, subprocess.SubprocessError) as exc:
        logger.warning("A segment keeps its own sound: %s", exc)
        return plain
    finally:
        for left in (tmp, titles):
            with contextlib.suppress(OSError):
                left.unlink(missing_ok=True)


def _like(plain: Path) -> list[str]:
    """The sample rate and channels of *plain*'s sound, for one that takes its
    place: hls.js plays all of a stream at the rate it began with."""
    report = subprocess.run(
        [ffmpeg_binary(), "-nostdin", "-hide_banner", "-i", str(plain)],
        capture_output=True, text=True, errors="replace", timeout=15,
    ).stderr  # fmt: skip
    found = re.search(r"Audio: .*?(\d+) Hz, (mono|stereo)", report)
    return ["-ar", found[1], "-ac", "1" if found[2] == "mono" else "2"] if found else []


def _escaped(path: Path) -> str:
    from sestudio.tv_encode import _filter_value

    return _filter_value(str(path).replace("\\", "/"))


def state(
    found: Take, ask: Ask, position: float, playing: bool = True
) -> dict[str, Any]:
    """How far it is, for the player to show and act on."""
    whole, step_ = found.media.duration, hls_encode.HLS_SEGMENT_SECONDS
    ready = found.ready(position, ask)
    # The segment past the one playing; and one more when that is about to play,
    # as a player may then keep it as it was. As for AI frames (hls.playhead).
    after = (position // step_ + 1) * step_
    need = step_ if after - position > SETTLED else 2 * step_
    ahead = found.ready(after, ask)
    swap = (
        ahead is not None
        and ahead[0] <= after + 0.05
        and ahead[1] >= min(after + need, whole) - 0.05
        and bool(
            {int(after // step_), int(after // step_) + 1}
            & MISSED.get(found.media.key, set())
        )
    )
    here = _segment(position)
    remade = (
        not playing
        and int(here // step_) in MISSED.get(found.media.key, set())
        and (now := found.ready(here, ask)) is not None
        and now[0] <= here + 0.05
        and now[1] >= min(here + 3 * step_, whole) - 0.05
    )
    return {
        #: Seconds until it starts; None while that is not known.
        "starts": None if ready is None else round(ready[0] - position, 1),
        #: The second of the video it is ready up to.
        "until": None if ready is None else round(ready[1], 1),
        "done": ready is not None
        and not found.media.live
        and ready[0] <= position
        and ready[1] >= whole - 0.1,
        # A live stream's player has no time to fetch again.
        "swap": swap and not found.media.live,
        #: Paused, the segment it stopped in is ready too, that was sent without.
        "remade": remade and not found.media.live,
        "speed": SPEED.get(found.media.key),
        "language": found.language,
        "error": found.failed,
        "speech": found.speech(position, ask),
    }
