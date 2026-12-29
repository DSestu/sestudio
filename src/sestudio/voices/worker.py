"""The models behind AI voices and subtitles, in a process of their own.

Run by :mod:`sestudio.voices.engine` in the runtime it installs, never imported by
the server: PyTorch and gigabytes of weights stay out of it, a crash in there
leaves playback going, and stopping the process gives all the GPU's memory back.

It reads one JSON request a line on stdin and answers one JSON line each on
stdout. One at a time, on one thread: a compiled model belongs to the thread that
compiled it. When stdin closes, the server is gone, and so is this.

A *span* is the unit of work: some seconds of a video's sound, cut at a silence.
First it is taken apart (voices, background, lines, their translation), which is
quick; then its lines are said again by the same voices, which is not. Two steps,
so that subtitles are there when the voices are late.
"""

from __future__ import annotations

import argparse
import contextlib
import difflib
import functools
import html
import gc
import hashlib
import itertools
import json
import os
import queue
import re
import subprocess
import sys
import threading
import time
import traceback
import urllib.request
from collections.abc import Callable, Iterator
from pathlib import Path
from typing import Any

import numpy as np

SR = 44100
LANGUAGES = {"fr": "French", "en": "English"}
#: Said before a line of a few words, which alone comes out garbled or in
#: another voice; then cut off.
LEAD_IN = {"fr": "Écoute-moi bien.", "en": "Listen to me carefully."}
#: What each voice says once, never heard: a line goes on from there when it comes
#: out wrong going on from the original one. It holds the voice, but is calm: what
#: goes on from it has none of the actor's tone.
FIRST_LINE = {
    "fr": "Écoute-moi bien, je vais tout t'expliquer, et après on verra.",
    "en": "Listen to me carefully, I'll explain it all, and then we'll see.",
}
#: Speakers closer than this (cosine) are one.
SAME_VOICE = 0.32
#: And two whose lines so far, taken together, are closer than this: a shout and
#: a whisper were taken for two people.
ONE_VOICE = 0.45
#: Below this, a clip sounds like nobody: a gasp, one word in a noise.
NO_VOICE = 0.2
#: Seconds of somebody's lines to clone their voice from, and how few will do.
SAMPLE, ENOUGH = 6.0, 3.0

#: Letters said in a second, in French as in English: more of them than a line
#: lasts are translated again, shorter.
LETTERS = 15
#: How much of its subtitles is to be heard for them to be the words spoken.
VERBATIM = 0.8

#: GPU memory everything but the translator takes, and the translator, in GB:
#: measured on an RTX 4090. What does not fit goes to the processor: past the
#: GPU's own memory, Windows swaps it and each step takes twenty times longer.
VOICES_NEED = 13.5
TRANSLATOR_NEED = 5.6
TRANSLATOR_LAYERS = 33

A: argparse.Namespace
_models: dict[str, Any] = {}
#: Seconds spent loading since the last answer, which are not how fast it works.
_loading = [0.0]
#: Whether the models wait in the computer's memory, off the graphics card.
_parked = [False]
#: Per step of the request at work, how many times it was taken and its seconds.
_spent: dict[str, tuple[int, float]] = {}
#: The request at work, by its place among all asked; and the last to be given up.
_now, _given_up = [0], [-1]

#: Seconds of speech in one step of the voice model.
STEP = 0.16
#: Steps its memory holds: a voice's sample (12 s), the line gone on from, the words
#: and what is said, five minutes in all. It comes with 8192, and each step looks at
#: every one of them.
MEMORY = 2048


class GivenUp(Exception):
    """The server wants something else sooner."""


def go_on() -> None:
    """Between two tries of a line: stop there if the server said so."""
    if _given_up[0] == _now[0]:
        raise GivenUp


def counted(step: str) -> Callable[[Callable], Callable]:
    """Count a function's calls and seconds in :data:`_spent`, as *step*."""

    def wrap(work: Callable) -> Callable:
        @functools.wraps(work)
        def timed(*args: Any, **named: Any) -> Any:
            began = time.monotonic()
            try:
                return work(*args, **named)
            finally:
                n, seconds = _spent.get(step, (0, 0.0))
                _spent[step] = n + 1, seconds + time.monotonic() - began

        return timed

    return wrap


def bare(text: str) -> str:
    return re.sub(r"[\W_]", "", text)


def latin(text: str) -> bool:
    """Whether *text* is written as every language of :data:`LANGUAGES` is."""
    return 2 * sum(c < "\u0250" for c in bare(text)) >= len(bare(text))


def words(text: str) -> list[str]:
    return re.sub(r"[^\w ]", " ", text.lower()).split()


def loudness(x: np.ndarray) -> float:
    """In dB, of the louder half: a pause does not make a line quieter."""
    if not len(x):
        return -99.0
    return 20 * np.log10(np.sqrt(np.mean(np.sort(x**2)[len(x) // 2 :])) + 1e-6)


def resample(x: np.ndarray, rate: int, to: int) -> np.ndarray:
    import torch
    import torchaudio

    y = torch.from_numpy(np.ascontiguousarray(x, dtype=np.float32))
    return torchaudio.functional.resample(y, rate, to).numpy()


# --- the models, each loaded on first use ---------------------------------------


def loads(load: Callable[[], Any]) -> Callable[[], Any]:
    """*load*, the time it takes counted in :data:`_loading`."""

    @functools.wraps(load)
    def timed() -> Any:
        began = time.monotonic()
        try:
            return load()
        finally:
            _loading[0] += time.monotonic() - began

    return timed


@loads
def separator() -> Any:
    if "separate" not in _models:
        os.environ["TORCH_HOME"] = str(A.models / "torch")
        from demucs.pretrained import get_model

        _models["separate"] = get_model("htdemucs").cuda().eval()
    return _models["separate"]


@loads
def vad() -> Any:
    if "vad" not in _models:
        from silero_vad import load_silero_vad

        _models["vad"] = load_silero_vad()
    return _models["vad"]


@loads
def speaker() -> Any:
    if "speaker" not in _models:
        from speechbrain.inference.speaker import EncoderClassifier
        from speechbrain.utils.fetching import LocalStrategy

        at = str(A.models / "ecapa")
        _models["speaker"] = EncoderClassifier.from_hparams(
            at, savedir=at, run_opts={"device": "cuda"},
            local_strategy=LocalStrategy.NO_LINK,
        )  # fmt: skip
    return _models["speaker"]


@loads
def listener() -> Any:
    if "listen" not in _models:
        import torch
        from qwen_asr import Qwen3ASRModel

        how = {"dtype": torch.bfloat16, "device_map": "cuda:0"}
        _models["listen"] = Qwen3ASRModel.from_pretrained(
            str(A.models / "asr"),
            max_new_tokens=256,
            forced_aligner=str(A.models / "align"),
            forced_aligner_kwargs=how,
            **how,
        )
    return _models["listen"]


@contextlib.contextmanager
def unfilled() -> Iterator[None]:
    """Have PyTorch leave new layers as they come: it fills them at random, ten
    seconds of it for the voice, just before their weights are read."""
    from torch import nn

    kinds = (nn.Linear, nn.Embedding)
    fill = [kind.reset_parameters for kind in kinds]
    for kind in kinds:
        kind.reset_parameters = lambda self: None
    try:
        yield
    finally:
        for kind, was in zip(kinds, fill):
            kind.reset_parameters = was


@loads
def voice() -> Any:
    if "speak" not in _models:
        from voxcpm import VoxCPM

        with unfilled():
            speaks = VoxCPM.from_pretrained(
                str(A.models / "vox"), load_denoiser=False, optimize=False
            )
        model = speaks.tts_model
        for part in (model.base_lm, model.residual_lm):
            was = part.kv_cache.kv_cache
            part.setup_cache(1, MEMORY, was.device, was.dtype)
        # Compiled as it first speaks, for the memory it has by then.
        model.optimize()
        model.generate(
            target_text="Hello, this is the first test sentence.", max_len=10
        )
        _models["speak"] = speaks
    return _models["speak"]


def free_memory() -> float:
    """Of the GPU, in GB. Asked of the driver: under Windows PyTorch is told of
    memory that other programs hold."""
    out = subprocess.run(
        ["nvidia-smi", "--query-gpu=memory.free", "--format=csv,noheader,nounits"],
        capture_output=True, text=True, timeout=10, check=True,
    ).stdout  # fmt: skip
    return int(out.split()[0]) / 1024


def room() -> int:
    """How many layers of the translator the card has room for, beside the rest."""
    import torch

    held = torch.cuda.memory_reserved() / 2**30  # by the models here
    if "llama" in _models:
        held += TRANSLATOR_NEED * min(1, A.layers / TRANSLATOR_LAYERS)
    spare = (free_memory() + held - VOICES_NEED) / TRANSLATOR_NEED
    return 99 if spare >= 1 else max(0, int(spare * TRANSLATOR_LAYERS))


def stop_translator() -> None:
    if "llama" in _models:
        _models["llama"].kill()
    for left in ("llama", "llama at", "translate"):
        _models.pop(left, None)


def start_translator() -> None:
    """Have the translator load, a llama.cpp server: beside the models here, as
    it is a process of its own. One that did not fit on the card is moved there
    once it does: on the processor it takes most of the time of a span."""
    if "llama" in _models:
        if A.layers >= 99 or time.monotonic() < _models["look again"]:
            return
        _models["look again"] = time.monotonic() + 15
        if room() < 99:
            return
        stop_translator()
    A.layers = room()
    print(f"translator layers on the GPU: {A.layers}", file=sys.stderr, flush=True)
    _models["look again"] = time.monotonic() + 15
    with __import__("socket").socket() as s:
        s.bind(("127.0.0.1", 0))
        port = s.getsockname()[1]
    gguf = next((A.models / "mt").glob("*.gguf"))
    _models["llama"] = subprocess.Popen(
        [str(A.llama), "-m", str(gguf), "-c", "2048", "-np", "1"]
        + (["-ngl", str(A.layers)] if A.layers else ["--device", "none"])
        + ["--host", "127.0.0.1", "--port", str(port)],
        stdin=subprocess.DEVNULL,
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
    )
    _models["llama at"] = f"http://127.0.0.1:{port}"


@loads
def translator() -> str:
    """The address of the translator, once it answers."""
    if "translate" not in _models:
        start_translator()
        url = _models["llama at"]
        until = time.time() + 120
        while True:
            try:
                urllib.request.urlopen(f"{url}/health", timeout=2)
                break
            except OSError as exc:
                if time.time() > until or _models["llama"].poll() is not None:
                    stop_translator()  # another is started next time
                    raise RuntimeError("the translator did not start") from exc
                time.sleep(0.3)
        _models["translate"] = url
    return _models["translate"]


def move(to: str) -> None:
    """Every model here, to the card ("cuda") or the computer's memory ("cpu")."""
    import torch

    if to == "cpu":
        # The compiled voice goes with what it recorded on the card, at addresses
        # given back: its code only knows how to replay that, and fails without.
        # Compiled again from the cache on disk as it next speaks, in seconds.
        torch.compiler.reset()
    if "separate" in _models:
        _models["separate"].to(to)
    if "speaker" in _models:
        _models["speaker"].mods.to(to)
    if "listen" in _models:
        _models["listen"].model.to(to)
        _models["listen"].forced_aligner.model.to(to)
    if "speak" in _models:
        speaks = _models["speak"].tts_model
        speaks.to(to)
        for part in (speaks.base_lm, speaks.residual_lm):
            part.kv_cache.kv_cache = part.kv_cache.kv_cache.to(to)
    gc.collect()
    torch.cuda.empty_cache()


def park() -> dict[str, Any]:
    """Give the card back, the models kept in the computer's memory: they are at
    work again in seconds, where loading and compiling them takes a minute."""
    if not _parked[0]:
        stop_translator()
        move("cpu")
        _parked[0] = True
    return {}


@loads
def unpark() -> None:
    if _parked[0]:
        move("cuda")
        _parked[0] = False


@counted("print")
def print_of(clip: np.ndarray) -> np.ndarray:
    """What *clip* (16 kHz) sounds like: two of one speaker are close."""
    import torch

    clip = np.pad(clip, (0, max(0, 8000 - len(clip))))
    with torch.no_grad():
        found = speaker().encode_batch(
            torch.from_numpy(np.ascontiguousarray(clip))[None]
        )
        return torch.nn.functional.normalize(found[0, 0], dim=0).cpu().numpy()


# --- one span -------------------------------------------------------------------


class Media:
    """What is remembered of a video from one span to the next."""

    def __init__(self) -> None:
        self.language: str | None = None
        #: Seconds heard for sure in others than that one.
        self.others: dict[str, float] = {}
        #: Whether its subtitles are the very words spoken; None until heard.
        self.verbatim: bool | None = None
        self.said: list[str] = []
        #: Lines heard so far, as voice samples: (start, clip, print, speaker).
        self.bank: list[tuple[float, np.ndarray, np.ndarray, int]] = []
        #: Per speaker, the sum of its prints. The same for two that are one.
        self.speakers: list[np.ndarray] = []
        #: Per speaker, what their voice is cloned from, once there is enough.
        self.samples: dict[int, np.ndarray] = {}
        #: The first line of each (see :data:`FIRST_LINE`), per speaker, language
        #: and how it is said. None: it came out wrong.
        self.firsts: dict[tuple[int, str, str], np.ndarray | None] = {}
        #: Per language, a dubbed line that runs past its span, and where from.
        self.tails: dict[str, tuple[float, np.ndarray]] = {}

    def close(self, p: np.ndarray) -> list[float]:
        """How much *p* sounds like each speaker."""
        return [float(p @ s / np.linalg.norm(s)) for s in self.speakers]

    def first(self, who: int) -> int:
        """The speaker *who* is, by the first number they were given."""
        for n, s in enumerate(self.speakers[:who]):
            if who < len(self.speakers) and np.array_equal(s, self.speakers[who]):
                return n
        return who

    def rejoin(self) -> None:
        """Make one of speakers who turn out to be: the more is heard of them,
        the better it shows. Both numbers stay, as lines are kept with them."""
        while True:
            firsts = [self.first(n) for n in range(len(self.speakers))]
            alike, a, b = max(
                (
                    (self.close(self.speakers[a])[b] / np.linalg.norm(self.speakers[a]), a, b)
                    for a, b in itertools.combinations(sorted(set(firsts)), 2)
                ),
                default=(0.0, 0, 0),
            )  # fmt: skip
            if alike < ONE_VOICE:
                return
            both = self.speakers[a] + self.speakers[b]
            self.speakers = [
                both if n in (a, b) else s for n, s in zip(firsts, self.speakers)
            ]


MEDIA: dict[str, Media] = {}


def remembered(media: str, work: str) -> Media:
    """What is known of *media*. A process that was stopped left who speaks in
    *work*: the voices keep their numbers."""
    known = MEDIA.get(media)
    if known is None:
        known = MEDIA[media] = Media()
        try:
            known.speakers = list(np.load(Path(work) / "speakers.npy"))
        except (OSError, ValueError):
            pass  # none was heard yet
    return known


def remember(known: Media, work: str) -> None:
    part = Path(work) / "speakers.part"
    with part.open("wb") as f:
        np.save(f, np.array(known.speakers))
    part.replace(Path(work) / "speakers.npy")


@counted("separate")
def separate(mix: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    """The voices of *mix* (2×n), and the rest."""
    import torch
    from demucs.apply import apply_model

    model = separator()
    with torch.no_grad():
        w = torch.from_numpy(mix)
        m, s = w.mean(), w.std() + 1e-8
        stems = apply_model(
            model, ((w - m) / s)[None].cuda(), device="cuda", split=True, overlap=0.1
        )[0]
        voices = (stems[model.sources.index("vocals")] * s + m).cpu().numpy()
    return voices, mix - voices


def speech(
    v16: np.ndarray, gap: int, longest: float = 1e9
) -> list[tuple[float, float]]:
    import torch
    from silero_vad import get_speech_timestamps

    found = get_speech_timestamps(
        torch.from_numpy(v16), vad(), min_silence_duration_ms=gap, speech_pad_ms=80,
        max_speech_duration_s=longest, min_speech_duration_ms=200,
    )  # fmt: skip
    return [(x["start"] / 16000, x["end"] / 16000) for x in found]


def sung_parts(v16: np.ndarray) -> list[tuple[float, float]]:
    """Where somebody sings: what tells speech from the rest misses much of it.
    The voices stand alone here, so where they are loud enough, in pieces of
    12 s or so, cut where they are quietest."""
    hop = 1600  # a tenth of a second
    n = len(v16) // hop
    if not n:
        return []
    level = 20 * np.log10(np.sqrt((v16[: n * hop].reshape(n, hop) ** 2).mean(1)) + 1e-6)
    loud = level > max(np.percentile(level, 95) - 30, -50)
    found: list[tuple[int, int]] = []
    for i in np.flatnonzero(loud):
        if found and i - found[-1][1] < 8:
            found[-1] = (found[-1][0], int(i) + 1)
        else:
            found.append((int(i), int(i) + 1))
    parts = []
    for a, b in found:
        while b - a > 150:
            cut = a + 80 + int(np.argmin(level[a + 80 : a + 150]))
            parts.append((a, cut))
            a = cut
        if b - a >= 4:
            parts.append((a, b))
    return [
        (max(0.0, a / 10 - 0.1), min(len(v16) / 16000, b / 10 + 0.1)) for a, b in parts
    ]


def cut_point(
    talk: list[tuple[float, float]], cues: list | None, length: float
) -> float:
    """Where to end a span of *length* seconds: in a silence, and between cues,
    so that no line is cut in two. The whole of it when somebody never stops."""
    edges = [b for b, a in zip([0.0, *(b for _, b in talk)], [*(a for a, _ in talk), length])
             if a - b > 0.25]  # fmt: skip
    if not talk or length - talk[-1][1] > 0.4:
        at = length
    else:
        late = [b + 0.12 for b in edges if b > length * 0.4]
        at = late[-1] if late else length
    for a, b, _text in sorted(cues or [], reverse=True):
        if a < at < b and a > length * 0.4:
            at = a - 0.02
    return at


def from_cues(cues: list, talk: list[tuple[float, float]], end: float) -> list[list]:
    """Lines from subtitles that exist already, moved onto the speech they go
    with. A cue nobody speaks under is a sign or a title."""
    units: list[list] = []
    for a, b, text in cues:
        text = re.sub(r"<[^>]*>|\{[^}]*\}", "", text).strip()
        if a >= end or b <= 0 or not re.search(r"\w", text):
            continue
        on = [
            (max(p, a - 0.3), min(q, b + 0.3))
            for p, q in talk
            if min(q, b) - max(p, a) > 0.1
        ]
        if sum(q - p for p, q in on) < 0.25:
            continue
        a, b = max(0.0, on[0][0]), min(end, on[-1][1])
        parts = [text]
        if re.match(r"\s*[-–]", text):  # "- one\n- two" is two speakers
            parts = [
                p.strip() for p in re.split(r"(?:^|\n)\s*[-–]\s*", text) if p.strip()
            ]
        total, t = sum(map(len, parts)), a
        for p in parts:
            e = t + (b - a) * len(p) / total
            units.append([t, e, " ".join(p.split())])
            t = e
    units.sort()
    for p, q in zip(units, units[1:]):
        p[1] = max(p[0] + 0.2, min(p[1], q[0]))
    return units


def spoken_in(texts: list[tuple[str, str, float]]) -> tuple[str | None, float]:
    """The language most is said in, and for how many seconds, of what was heard
    without being told one: (language, text, seconds). A hum over an intro comes
    out as a word or two of any language: too few for its length, it says
    nothing."""
    said: dict[str, float] = {}
    for language, text, seconds in texts:
        if language and len(bare(text)) >= 2 * seconds:
            said[language] = said.get(language, 0.0) + seconds
    best = max(said, key=lambda g: said[g], default=None)
    return best, said.get(best or "", 0.0)


def sure(language: str, text: str, seconds: float) -> bool:
    """Whether the *language* a clip was heard in, without being told one, can be
    trusted: a shout is "Hey, driver." or "嗯", few letters for how long it lasts.
    Measured on two shows in Japanese and one in English."""
    enough = 8 if latin(text) else 3
    return bool(language) and seconds >= 0.8 and len(bare(text)) >= enough * seconds


def tongues(
    media: Media, main: str | None, told: list[tuple[str, str, float]]
) -> list[str | None]:
    """The language of each piece *told* (see :func:`spoken_in`), None when in
    doubt: the *main* one of the video, or another heard for sure. That is one
    dubbed in, or any beside one: guessed for each, a shout is now Korean, now
    Chinese."""
    dubs = LANGUAGES.values()
    trusted = [
        sure(*x) and x[0] != main and (x[0] in dubs or main in dubs) for x in told
    ]
    for (language, _, seconds), good in zip(told, trusted):
        if good:
            media.others[language] = media.others.get(language, 0.0) + seconds
    # Enough of it, and a word or two is taken for it too.
    return [
        x[0] or None
        if good or not main or x[0] == main or media.others.get(x[0], 0.0) > 6
        else None
        for x, good in zip(told, trusted)
    ]


def one_language_each(
    spans: list[tuple[float, float]], pieces: list[tuple[float, float]],
    spoken: list[str | None], main: str | None,
) -> list[tuple[float, float, str | None]]:  # fmt: skip
    """*spans* cut where the language *spoken* in the *pieces* of them changes. A
    piece in doubt is in that of the one before."""
    found = []
    for a, b in spans:
        inside = [
            (p, g) for (p, q), g in zip(pieces, spoken) if g and a <= (p + q) / 2 < b
        ]
        language = inside[0][1] if inside else main
        for p, g in inside:
            if g != language:
                found.append((a, p, language))
                a, language = p, g
        found.append((a, b, language))
    return found


@counted("listen")
def heard(
    media: Media, v16: np.ndarray, names: list[str], sung: bool = False
) -> list[list]:
    """Lines from listening: one a sentence, timed by its words. Of a song, one
    ends where the singer breathes too, and before it is too long to read. Not of a
    song, each has its language too, "" when that is not known."""
    asr = listener()
    spans = sung_parts(v16) if sung else speech(v16, 500, 12)
    if not spans:
        return []

    def listen(
        to: list[tuple[float, float]], told: list[str | None], marks: bool
    ) -> list[Any]:
        clips = [(v16[int(a * 16000) : int(b * 16000)], 16000) for a, b in to]
        return [
            r
            for i in range(0, len(clips), 8)
            for r in asr.transcribe(
                audio=clips[i : i + 8],
                context=" ".join(names) if marks else "",
                language=told[i : i + 8],
                return_time_stamps=marks,
            )
        ]

    # Told a language, it makes up words in it where a singer only hums.
    spoken: list[str | None] = [None] * len(spans)
    if not sung:
        # Of two languages in one clip, all that is said in one is left out: each
        # piece between two breaths is listened to first, for its language.
        pieces = speech(v16, 100, 12)
        guesses = listen(pieces, [None] * len(pieces), False)
        told = [(r.language, r.text, b - a) for r, (a, b) in zip(guesses, pieces)]
        main = media.language
        if main is None:
            main, seconds = spoken_in(told)
            if seconds > 6:  # locked for the whole video
                media.language = main
        runs = one_language_each(spans, pieces, tongues(media, main, told), main)
        spans, spoken = [(a, b) for a, b, _ in runs], [g for *_, g in runs]
    found = listen(spans, spoken, True)
    units: list[list] = []
    for i, ((a, b), r) in enumerate(zip(spans, found)):
        if sum(n in r.text for n in names) >= 3:  # reading the hint back
            r = asr.transcribe(
                audio=(v16[int(a * 16000) : int(b * 16000)], 16000),
                language=spoken[i],
                return_time_stamps=True,
            )[0]
        marks = [(bare(k.text), k.start_time, k.end_time) for k in r.time_stamps or []]
        if sung:
            units += verses(r.text, marks, a, b)
            continue
        since = len(units)
        sentences(units, r.text, marks, a, b)
        for unit in units[since:]:
            # Two languages in one breath: Korean letters are not French.
            other = spoken[i] in LANGUAGES.values() and not latin(unit[2])
            unit.append("" if other else spoken[i] or "")
    if sung:
        media.language = sung_in(units, [r.language for r in found if r.text])
    return units


def sentences(units: list[list], text: str, marks: list, a: float, b: float) -> None:
    """Add to *units* the sentences and lines of *text*, spoken from *a* to *b*,
    its words timed by *marks*."""
    j = 0
    for x in re.split(r"(?<=[。！？])|(?<=[a-z,]{2}[.!?])\s+|\n", text):
        if not x or not bare(x):
            continue
        left, first = len(bare(x)), j
        while j < len(marks) and left > 0:
            left -= len(marks[j][0])
            j += 1
        if j > first:
            start = a + marks[first][1]
            stop = min(b, a + marks[j - 1][2] + 0.1)
            units.append([start, max(start + 0.35, stop), x.strip()])
        elif units:
            units[-1][2] += " " + x.strip()


@counted("listen")
def verbatim(media: Media, v16: np.ndarray, units: list[list]) -> bool:
    """Whether the subtitles of *media*, *units* here, are the very words spoken:
    its longest are listened to, once for the whole video. Those of another
    language, cut short or out of time are not."""
    if media.verbatim is None:
        longest = sorted(units, key=lambda u: u[0] - u[1])[:4]
        seconds = sum(b - a for a, b, _ in longest)
        if seconds < 6:
            return False  # too little to tell yet
        clips = [(v16[int(a * 16000) : int(b * 16000)], 16000) for a, b, _ in longest]
        told = listener().transcribe(audio=clips, language=None)
        spoken, _ = spoken_in(
            [(r.language, r.text, len(c) / 16000) for r, (c, _) in zip(told, clips)]
        )
        alike = sum(
            (b - a) * Speaker.match(text, r.text)
            for (a, b, text), r in zip(longest, told)
        )
        media.verbatim = spoken is not None and alike / seconds > VERBATIM
        if media.verbatim:
            media.language = spoken
    return media.verbatim


@counted("align")
def timed(media: Media, cues: list, v16: np.ndarray, end: float) -> list[list]:
    """Lines from subtitles that are the words spoken, each word put where it is
    said: nothing is left to listen to."""
    text, first, last, since = "", None, 0.0, 0.0
    for a, b, cue in cues:
        # One across an end of the span goes with the side that has most of it.
        if not 0 < a + b <= 2 * end:
            continue
        # Tags, and what is not spoken: "[Music]", "(laughs)".
        cue = re.sub(r"<[^>]*>|\{[^}]*\}|\[[^\]]*\]|\([^)]*\)", "", cue)
        for line in html.unescape(cue).split("\n"):
            # A dash or two arrows are where somebody else goes on.
            turn = re.match(r"\s*(?:[-–]|>>)\s*", line)
            line = line[turn.end() if turn else 0 :].strip()
            if not bare(line):
                continue
            # Cut in lines to be read, a sentence is one to say and to translate.
            apart = turn or a - last > 0.6 or b - since > 9
            if not text or apart or re.search(r"[.!?…。！？]\W*$", text):
                text, since = text + "\n", a
            else:
                text += " "
            text += line
            first, last = a if first is None else first, b
    if first is None:
        return []
    text = text.strip()
    a, b = max(0.0, first - 0.3), min(end, last + 0.3)
    clip = (v16[int(a * 16000) : int(b * 16000)], 16000)
    found = listener().forced_aligner.align(
        audio=clip, text=text, language=media.language
    )[0]
    units: list[list] = []
    marks = [(bare(k.text), k.start_time, k.end_time) for k in found.items]
    sentences(units, text, marks, a, b)
    return units


# Words no song goes without, that the languages near it do not share.
COMMON = {
    "English": "the and you to of my i we it that for with your me when what this be",
    "French": "je et les des une est pas dans pour mon nous vous sur avec moi toi du",
}


def sung_in(units: list[list], guesses: list[str]) -> str | None:
    """The language of a song's lines. *guesses* are what it sounded like, which
    is English for most of what is sung: only the words tell."""
    said = [w for _, _, text in units for w in words(text)]
    for language, common in COMMON.items():
        if sum(w in common.split() for w in said) > 0.12 * len(said):
            return language
    others = [g for g in guesses if g not in COMMON]
    return max(others, key=others.count) if others else None


def verses(text: str, marks: list, a: float, b: float) -> list[list]:
    """The lines of *text*, sung from *a* to *b*, its words timed by *marks*."""
    # Japanese and Chinese have no spaces: each character is a piece.
    alone = "\u3040-\u30ff\u3400-\u9fff"
    word = f"[^\\W_{alone}]"
    pieces = re.findall(rf"[{alone}]|{word}+(?:['’-]{word}+)*|[^\s\w]+|\s+|_", text)
    lines: list[list] = []
    left, j = "", 0
    for piece in pieces:
        if not bare(piece):
            left += piece
            continue
        need, first = len(bare(piece)), j
        while j < len(marks) and need > 0:
            need -= len(marks[j][0])
            j += 1
        start, stop = (
            (a + marks[first][1], min(b, a + marks[j - 1][2]))
            if j > first
            else (lines[-1][1], lines[-1][1]) if lines else (a, a)
        )  # fmt: skip
        line = lines[-1] if lines else None
        size = len(line[2]) if line else 0
        # A word or two held before the rest of a line are not a line.
        full = size > (4 if re.search(f"[{alone}]", text) else 12)
        breath = 0.6 if full or re.search(r"[,.!?。！？]\s*$", left) else 3.5
        if (
            line is None
            or start - line[1] > breath
            or (size > 12 and re.search(r"[,.!?;:、。！？]\s*$", left))
            or size > (22 if re.search(f"[{alone}]", text) else 60)
        ):
            if line and (tail := left.strip()):
                line[2] += tail
            lines.append([start, stop, piece])
        else:
            line[1], line[2] = max(line[1], stop), line[2] + left + piece
        left = ""
    if lines:
        lines[-1][2] += left.rstrip()
    for line, after in zip(lines, [*lines[1:], [b]]):
        line[1] = min(max(line[1], line[0] + 0.5), max(after[0], line[0] + 0.1))
    return lines


def told_apart(
    media: Media, at: float, units: list[list], v16: np.ndarray
) -> list[dict[str, Any]]:
    """*units* with who says each and in which language, joined where one person
    goes on talking."""
    clips = [
        v16[int(max(0, a - 0.05) * 16000) : int((b + 0.05) * 16000)]
        for a, b, *_ in units
    ]
    prints = [print_of(c) if len(c) > 6400 else None for c in clips]
    for (a, b, *_), p in zip(units, prints):
        if p is None:
            continue
        close = media.close(p)
        best = int(np.argmax(close)) if close else -1
        # A short clip's print is rough: only a long one is somebody new.
        if best < 0 or (b - a >= 1.2 and close[best] < SAME_VOICE):
            media.speakers.append(p.copy())
        elif b - a >= 1.2:
            media.speakers[best] += p  # in place: of all the numbers they have
    media.rejoin()
    # Only now: whoever a line sounds like may have been heard after it.
    who: list[int | None] = []
    for p in prints:
        close = [] if p is None else media.close(p)
        sure = max(close, default=0.0) > NO_VOICE
        who.append(media.first(int(np.argmax(close))) if sure else None)
    lines: list[dict[str, Any]] = []
    for i, (a, b, text, *its) in enumerate(units):
        language = its[0] if its else media.language
        spaced = language not in ("Japanese", "Chinese", "Cantonese")
        k = who[i]
        if k is None:  # too short to tell: whoever is nearest in time
            near = [j for j in range(len(units)) if who[j] is not None]
            k = who[min(near, key=lambda j: abs(units[j][0] - a))] if near else 0
        p = lines[-1] if lines else None
        if (
            p
            and p["who"] == k
            and p["in"] == language
            and a - p["b"] < 0.6
            and b - p["a"] < 9
            and (
                p["b"] - p["a"] < 1.5
                or b - a < 1.5
                or not re.search(r"[.!?…。！？]$", p["src"])
            )
        ):
            p["b"] = b
            p["src"] += (" " if spaced else "") + text
        else:
            lines.append({"a": a, "b": b, "who": k, "src": text, "in": language})
    for line in lines:
        clip = v16[int(line["a"] * 16000) : int(line["b"] * 16000)]
        line["clip"], line["print"] = clip, print_of(clip)
        media.bank.append((at + line["a"], clip, line["print"], line["who"]))
    # shortcut: the last ten minutes or so of lines; more only slows the search.
    del media.bank[:-240]
    return lines


def sample_of(media: Media, line: dict[str, Any], work: Path) -> np.ndarray:
    """What to clone a line's voice from: the lines most like whoever says it,
    until there are :data:`SAMPLE` seconds. Once there is :data:`ENOUGH` it is the
    same for all they say, even after a restart: cloned from each line, a voice
    changed with every one."""
    who = media.first(line["who"])
    known = who < len(media.speakers)  # not told apart, as in a song
    kept = work / f"voice-{who}.npy"
    if known and who not in media.samples:
        with contextlib.suppress(OSError, ValueError):
            media.samples[who] = np.load(kept)
    if known and who in media.samples:
        return media.samples[who]
    middle = media.speakers[who] if known else line["print"]
    middle = middle / np.linalg.norm(middle)
    mine = [
        b for b in media.bank
        if media.first(b[3]) == who and float(b[2] @ middle) >= SAME_VOICE
    ]  # fmt: skip
    # A short one is rough: taken last.
    mine.sort(key=lambda b: float(b[2] @ middle) * min(1.0, len(b[1]) / 32000))
    gap = np.zeros(3200, np.float32)
    parts: list[np.ndarray] = []
    have = 0.0
    while mine and have < SAMPLE:
        parts += [mine.pop()[1], gap]
        have += len(parts[-2]) / 16000
    sample = np.concatenate(parts or [line["clip"], gap])[: 12 * 16000]
    if known and have >= ENOUGH:
        media.samples[who] = sample
        _save(kept, sample)
    return sample


def first_line(
    media: Media, who: int, speaker: Speaker, sample: np.ndarray, work: Path
) -> np.ndarray | None:
    """:data:`FIRST_LINE` in the voice of *who*: said once, then kept as their
    sample is."""
    if who not in media.samples:
        return None
    key = (who, speaker.language, speaker.how)
    if key not in media.firsts:
        how = hashlib.sha1(speaker.how.encode()).hexdigest()[:8]
        kept = work / f"voice-{who}-{speaker.language}-{how}.npy"
        try:
            media.firsts[key] = np.load(kept)
        except (OSError, ValueError):
            y = speaker.line(FIRST_LINE[speaker.language], sample, 6.0, 3)
            good = y is not None and speaker.match(
                FIRST_LINE[speaker.language], speaker.hear(y).text
            )
            media.firsts[key] = y if good and good > 0.85 else None
            if y is not None and media.firsts[key] is not None:
                _save(kept, y)
    return media.firsts[key]


def _save(kept: Path, sound: np.ndarray) -> None:
    part = kept.with_suffix(".part")
    with part.open("wb") as f:
        np.save(f, sound)
    part.replace(kept)


def translate(
    text: str, before: list[str], language: str, names: dict[str, str],
    lasts: float = 0.0,
) -> str:  # fmt: skip
    """*text* in *language*, named as a person would: "French as in France". To be
    said in the seconds it *lasts*, or as long as it comes when that is 0."""
    said = _translate(text, before, language, names)
    if lasts >= 1 and len(bare(said)) > 1.1 * LETTERS * lasts:
        few = max(2, round(LETTERS * lasts / 4.6))  # letters a word
        short = _translate(text, before, language, names, few)
        if bare(short) and len(bare(short)) < len(bare(said)):
            return short
    return said


@counted("translate")
def _translate(
    text: str, before: list[str], language: str, names: dict[str, str], few: int = 0
) -> str:
    """In *few* words at most, if not 0."""
    glossary = "".join(f"{a} 翻译成 {b}\n" for a, b in names.items() if a in text)
    context = "\n".join(before)
    ask = f"参考下面的翻译：\n{glossary}\n" if glossary else ""
    brief = f"译文要简短口语化，不超过{few}个词，" if few else ""
    if context:
        ask += (
            f"{context}\n参考上面的信息，把下面的文本翻译成{language}，{brief}"
            f"注意不需要翻译上文，也不要额外解释：\n{text}"
        )
    elif few:
        ask += f"把下面的文本翻译成{language}，{brief}不要额外解释：\n{text}"
    else:
        ask += (
            f"Translate the following segment into {language}, "
            f"without additional explanation.\n\n{text}"
        )
    body = {
        "messages": [{"role": "user", "content": ask}],
        "temperature": 0,
        "max_tokens": 200,
    }
    request = urllib.request.Request(
        translator() + "/v1/chat/completions",
        json.dumps(body).encode(),
        {"Content-Type": "application/json"},
    )
    with urllib.request.urlopen(request, timeout=60) as r:
        said = json.load(r)["choices"][0]["message"]["content"]
    return " ".join(said.split())


class Speaker:
    """Says lines in a language with cloned voices, *how* in a few words."""

    def __init__(self, language: str, work: Path, how: str = "") -> None:
        self.language = language
        self.how = f"({how})" if how else ""
        self.model = voice()
        self.rate = self.model.tts_model.sample_rate
        self.sample = work / f"sample-{os.getpid()}.wav"
        self.first = work / f"first-{os.getpid()}.wav"

    @counted("speak")
    def say(
        self, text: str, sample: np.ndarray,
        before: tuple[np.ndarray, int, str] | None = None, room: float = 0.0,
    ) -> np.ndarray:  # fmt: skip
        """*text* in the voice of *sample* (16 kHz), as one who goes on from what
        was said *before*: its sound, the rate of it, and its words.

        A line listened to after says the *room* it is for: one that runs on, far
        past it, is cut there and heard to be wrong. Of another, the model itself
        says again what runs on."""
        import soundfile as sf

        sf.write(self.sample, sample, 16000)
        after: dict[str, str] = {}
        if before:
            sf.write(self.first, before[0], before[1])
            after["prompt_wav_path"] = str(self.first)
            after["prompt_text"] = self.how + before[2]
        made = self.model.generate(
            text=" " + text if before else self.how + text,
            reference_wav_path=str(self.sample),
            cfg_value=2.0, inference_timesteps=10, retry_badcase=not room,
            max_len=int((2.5 * room + 2) / STEP) if room else MEMORY * 2 // 3, **after,
        )  # fmt: skip
        return np.asarray(made, np.float32).reshape(-1)

    def trim(self, y: np.ndarray) -> np.ndarray:
        loud = np.where(np.abs(y) > 0.006)[0]
        if not len(loud):
            return y[:0]
        y = y[
            max(0, loud[0] - int(0.02 * self.rate)) : loud[-1] + int(0.05 * self.rate)
        ].copy()
        n = min(len(y) // 4, int(0.008 * self.rate))
        if n:
            y[:n] *= np.linspace(0, 1, n)
            y[-n:] *= np.linspace(1, 0, n)
        return y

    @counted("hear")
    def hear(self, y: np.ndarray, marks: bool = False, told: bool = True) -> Any:
        """What is said in *y*; not *told* the language, it says which it hears."""
        heard = np.pad(resample(y, self.rate, 16000), 4800)
        return listener().transcribe(
            audio=(heard, 16000), language=LANGUAGES[self.language] if told else None,
            return_time_stamps=marks,
        )[0]  # fmt: skip

    @staticmethod
    def match(want: str, got: str) -> float:
        return difflib.SequenceMatcher(
            None, "".join(words(want)), "".join(words(got))
        ).ratio()

    def right(self, y: np.ndarray, text: str, guess: bool) -> float:
        """How much of *text* is heard in *y*, 0..1. With *guess*, it must sound
        like its language too: going on from an actor, it can keep their accent."""
        got = self.hear(y, told=not guess)
        known = not guess or got.language == LANGUAGES[self.language]
        return self.match(text, got.text) * (1.0 if known else 0.7)

    def led(
        self, text: str, sample: np.ndarray, room: float
    ) -> tuple[np.ndarray | None, float]:
        """*text* said after :data:`LEAD_IN`, which is then cut off at the
        quietest point between the two."""
        lead = LEAD_IN[self.language]
        y = self.say(f"{lead} {text}", sample, room=room)
        marks = [k for k in self.hear(y, True).time_stamps or [] if words(k.text)]
        n = len(words(lead))
        if len(marks) <= n:
            return None, 0.0
        a = int(max(0, marks[n - 1].end_time - 0.35) * self.rate)
        b = int(max(a / self.rate + 0.06, marks[n].start_time - 0.25) * self.rate)
        q = int(0.03 * self.rate)
        at = min(
            range(a, max(a + 1, b), q // 2),
            key=lambda i: (
                float(np.abs(y[i : i + q]).mean()) if len(y[i : i + q]) else 9
            ),
        )
        got = " ".join(k.text for k in marks[n:])
        return self.trim(y[at + q // 2 :]), self.match(text, got)

    def line(
        self, text: str, sample: np.ndarray, room: float, tries: int,
        first: Callable[[], np.ndarray | None] = lambda: None,
        own: np.ndarray | None = None, said: str = "", quick: bool = False,
    ) -> np.ndarray | None:  # fmt: skip
        """*text* in the voice of *sample* (16 kHz), to fit in *room* seconds: the
        best of several, each listened to again.

        It goes on from the original line, its sound *own* (16 kHz) and what is
        *said* in it, which is how it gets the actor's voice and tone. When that
        comes out wrong *tries* times or so, it goes on from the *first* line of
        that voice, said only then; without either, from nothing. *quick*: there is
        no time to listen, so only its length tells it went wrong."""
        short = len(words(text)) <= 3
        acted = own is not None and bool(bare(said))
        # In the voice of that very line, then of all the actor says.
        plan: list[np.ndarray | None] = []
        if own is not None and acted:
            plan = [own, sample] * ((tries + 1) // 2)
        plain = len(plan)
        plan += [None] * (2 if acted else tries + 1)
        checked = (acted or tries > 1) and not quick
        target = print_of(sample) if checked else None
        # The language of a word or two is anybody's guess.
        guess = own is not None and len(own) >= 1.5 * 16000
        best: tuple[float, np.ndarray] | None = None
        for n, voice_of in enumerate(plan):
            if n == len(plan) - 1 and best is not None:
                break  # only there for when nothing came out at all
            go_on()
            ok = 1.0
            if own is not None and voice_of is not None:
                y = self.trim(self.say(text, voice_of, (own, 16000, said), room))
                if not quick or not len(y):
                    ok = self.right(y, text, guess) if len(y) else 0.0
            # Alone, a word or two comes out garbled: it needs a line before it.
            elif (begun := first()) is None and short and (n - plain) % 2 == 0:
                y, ok = self.led(text, sample, room)
            else:
                before = (begun, self.rate, FIRST_LINE[self.language])
                y = self.say(
                    text, sample, None if begun is None else before,
                    room if checked else 0.0,
                )  # fmt: skip
                y = self.trim(y)
                if checked and len(y):
                    ok = self.right(y, text, guess)
            if y is None or len(y) < 0.12 * self.rate:
                continue
            if quick and len(bare(text)) / (len(y) / self.rate) > 2 * LETTERS:
                ok = 0.0  # nobody talks so fast: most of it is missing
            long = max(0.0, len(y) / self.rate / room - 1.2)
            same = 1.0
            if target is not None:
                same = float(print_of(resample(y, self.rate, 16000)) @ target)
            score = ok + 0.8 * same - 0.5 * long
            if best is None or score > best[0]:
                best = (score, y)
            # In a hurry, clear is good enough; not heard, one that runs on is not.
            hurried = tries == 1 and (not quick or long < 0.3)
            fine = hurried or (same > (0.3 if short else 0.35) and not long)
            if ok > 0.85 and fine:
                return y
        return None if best is None else best[1]

    @counted("fit")
    def fitted(self, y: np.ndarray, own: float, room: float) -> np.ndarray:
        """*y* at 44.1 kHz, said faster when it is longer than the *own* seconds
        the line took, or than the *room* there is, and slower when shorter."""
        import imageio_ffmpeg

        faster = pace(len(y) / self.rate, own, room)
        if abs(faster - 1) < 0.02:
            return resample(y, self.rate, SR)
        out = subprocess.run(
            [imageio_ffmpeg.get_ffmpeg_exe(), "-v", "error", "-f", "f32le"]
            + ["-ar", str(self.rate), "-ac", "1", "-i", "pipe:0", "-af"]
            + [f"atempo={faster:.3f}", "-ar", str(SR), "-f", "f32le", "pipe:1"],
            input=y.astype("<f4").tobytes(),
            capture_output=True,
            check=True,
        ).stdout
        return np.frombuffer(out, "<f4").copy()


def pace(takes: float, own: float, room: float) -> float:
    """How much faster to say a line that *takes* so many seconds: a little, to
    end with the lips, which took *own*; more, not to run into the next line,
    *room* seconds after its start. Under 1, slower: a little, for the same."""
    if takes < own:
        return max(takes / own, 0.85)
    return min(max(takes / room, min(takes / (own + 0.3), 1.2), 1.0), 1.35)


def dubbed(
    media: Media, at: float, lines: list[dict[str, Any]], language: str,
    voices: np.ndarray, background: np.ndarray, tries: int, work: Path, how: str,
    quick: bool = False,
) -> np.ndarray:  # fmt: skip
    """The voices of a span, its lines said in *language*, and everything that
    is not a line (a sigh, a cry) kept, as is a line marked "kept". *quick*: see
    :meth:`Speaker.line`."""
    n = voices.shape[1]
    out = np.zeros((2, n + 20 * SR), np.float32)
    keep = np.ones(n, np.float32)
    left = media.tails.get(language)
    if left and abs(left[0] - at) < 0.05:
        out[:, : len(left[1])] += left[1][: out.shape[1]]
    who = Speaker(language, work, how)
    for i, line in enumerate(lines):
        if line.get("kept"):
            continue
        after = lines[i + 1] if i + 1 < len(lines) else None
        a, b = int(line["a"] * SR), int(line["b"] * SR)
        if after and after.get("kept"):  # not a letter of it is cut
            b = min(b, int(after["a"] * SR))
        own = voices[:, a:b].mean(0)
        if loudness(own) < -50:  # nobody speaks here
            continue
        # No line anybody says: past its memory, the voice model takes the card down.
        if len(line[language]) + len(line["src"]) > MEMORY // 2:
            continue
        until = after["a"] if after else n / SR + 0.3
        room = max(line["b"] - line["a"], until - line["a"] - 0.05)
        sample = sample_of(media, line, work)
        first = functools.partial(
            first_line, media, media.first(line["who"]), who, sample, work
        )
        # Not of a song, where nobody is told apart: it would go on singing.
        acted = line["clip"] if media.first(line["who"]) < len(media.speakers) else None
        y = who.line(
            line[language], sample, room, tries, first, acted, line["src"], quick
        )
        if y is None:
            continue
        y = who.fitted(y, line["b"] - line["a"], room)
        under = background[:, a : a + len(y)].mean(0)
        aim = max(loudness(own), min(loudness(under) + 4, loudness(own) + 8))
        y = y * min(10 ** ((aim - loudness(y)) / 20), 6)
        out[:, a : a + len(y)] += y[: out.shape[1] - a]
        keep[a:b] = 0
    window = np.hanning(883)
    keep = np.convolve(keep, window / window.sum(), "same").astype(np.float32)
    out[:, :n] += voices * keep
    # Only now: given up half way, this is all to be said again.
    media.tails.pop(language, None)
    tail = out[0, n:]
    if np.abs(tail).max() > 1e-4:
        media.tails[language] = (
            at + n / SR,
            tail[: np.nonzero(tail)[0][-1] + 1].copy(),
        )
    return out[:, :n]


def _sound(path: str | Path) -> np.ndarray:
    import soundfile as sf

    y, rate = sf.read(path, dtype="float32", always_2d=True)
    if rate != SR:
        raise ValueError(f"{SR} Hz expected")
    return y.T if y.shape[1] == 2 else np.repeat(y.T[:1], 2, 0)


def _write(work: str, at: float, what: str, y: np.ndarray) -> None:
    """`<start in ms>-<what>.wav`, whole or not there."""
    import soundfile as sf

    out = Path(work) / f"{round(at * 1000):09d}-{what}.wav"
    part = out.with_suffix(".part")
    sf.write(part, np.clip(y, -1, 1).T, SR, subtype="PCM_16", format="WAV")
    part.replace(out)


def parted(lines: list[dict[str, Any]], end: float, edges: list[float]) -> list[float]:
    """Where to part a span of *end* seconds, to say it a part at a time: past each
    of *edges*, just before the next line that follows a silence."""
    cuts = [0.0]
    for edge in edges:
        for before, line in itertools.pairwise(lines):
            cut = line["a"] - 0.05
            if cut >= max(edge, cuts[-1] + 2) and cut > before["b"]:
                if end - cut >= 2:
                    cuts.append(cut)
                break
    return cuts[1:]


def span(
    media: str, work: str, src: str, at: float, pre: float = 0.0, last: bool = False,
    cues: list | None = None, cues_in: str | None = None, names: dict | None = None,
    to: list[str] | None = None, text: bool = True, sung: bool = False,
    into: dict[str, str] | None = None, edges: list[float] | None = None,
) -> dict[str, Any]:  # fmt: skip
    """Take a span of *media* apart: its voices, the rest, and with *text* its
    lines, translated into each language of *to*.

    *src* is its sound, from *pre* seconds before *at* on. *cues*: subtitles that
    exist, [start, end, text] on the video's clock, in the language *cues_in*.
    *sung*: it is a whole song, whose lines are kept as they are sung. *into*:
    how to name each language of *to* to the translator.
    *edges*: seconds of the video past which it is to be parted, each part kept as
    a span of its own; "cuts" says where it was.
    Says where the span ends, which is where the next one is to start: the end of
    *src* when it is the *last*, or runs into one that is done.
    """
    to, names = to or [], names or {}
    known = remembered(media, work)
    if to:
        start_translator()
    mix = _sound(src)
    voices, background = separate(mix)
    skip = int(pre * SR)
    voices, background = voices[:, skip:], background[:, skip:]
    v16 = resample(voices.mean(0), SR, 16000)
    length = voices.shape[1] / SR
    talk = [] if sung else speech(v16, 150)
    mine = None if cues is None else [[a - at, b - at, t] for a, b, t in cues]
    n = int((length if last else cut_point(talk, mine, length)) * SR)
    end = n / SR
    voices, background, v16 = voices[:, :n], background[:, :n], v16[: int(end * 16000)]
    lines: list[dict[str, Any]] = []
    exact = False
    if text:
        if mine is not None:
            units = from_cues([c for c in mine if c[0] < end - 0.1], talk, end)
            if exact := verbatim(known, v16, units):
                units = timed(known, mine, v16, end)
        else:
            units = heard(known, v16, list(names), sung)
        if sung:
            lines = [{"a": a, "b": b, "who": 0, "src": t} for a, b, t in units]
        else:
            lines = told_apart(known, at, units, v16)
            if known.speakers:
                remember(known, work)
        for line in lines:
            line["in"] = cues_in or line.get("in", known.language) or ""
            for g in to:
                same = line["in"] in (g, LANGUAGES[g])
                line[g] = (
                    line["src"]
                    if same
                    else translate(
                        line["src"],
                        known.said[-5:],
                        (into or {}).get(g) or LANGUAGES[g],
                        names,
                        0.0 if sung else line["b"] - line["a"],
                    )
                )
            known.said.append(line["src"])
        del known.said[:-5]
    cuts = [round(at + c, 4) for c in parted(lines, end, [e - at for e in edges or []])]
    for a, b in itertools.pairwise([at, *cuts, at + end]):
        i, j = round((a - at) * SR), round((b - at) * SR)
        _write(work, a, "voices", voices[:, i:j])
        _write(work, a, "background", background[:, i:j])
    return {
        "cuts": cuts,
        "to": round(at + end, 4),
        "language": cues_in or known.language,
        # Its lines come from subtitles, and are the words spoken all the same.
        "verbatim": exact,
        # The translator did not fit on the graphics card beside the rest.
        "crowded": bool(to) and A.layers < 99,
        "lines": [
            {
                "a": round(at + x["a"], 2),
                "b": round(at + x["b"], 2),
                "who": x["who"],
                **{k: x[k] for k in ("src", "in", *to)},
            }
            for x in lines
        ],
    }


def already(told: Any, text: str, seconds: float, language: str) -> bool:
    """Whether a line of so many *seconds*, *told* by listening without a language
    given, is spoken in *language* as it is. The language of a word or two is
    anybody's guess: it is to be heard saying its *text* in that language."""
    return told.language == LANGUAGES[language] and (
        sure(told.language, told.text, seconds) or Speaker.match(text, told.text) > 0.6
    )


def mixed(clip: np.ndarray, language: str) -> bool:
    """Whether some of *clip*, heard in *language*, is in another: of two in one
    clip, listening to it gives one."""
    pieces = speech(clip, 100, 12)
    if len(pieces) < 2:
        return False
    told = listener().transcribe(
        audio=[(clip[int(a * 16000) : int(b * 16000)], 16000) for a, b in pieces],
        language=None,
    )
    return any(
        r.language != LANGUAGES[language] and sure(r.language, r.text, b - a)
        for r, (a, b) in zip(told, pieces)
    )


def say(
    media: str, work: str, at: float, lines: list[dict[str, Any]], to: str,
    tries: int = 1, how: str = "", cued: bool = False, quick: bool = False,
) -> dict[str, Any]:  # fmt: skip
    """The *lines* of a span already taken apart, said in the language *to*:
    *how*, in a few words, or as each voice comes. *cued*: they are written as in
    subtitles, which are not the words spoken. *quick*: see :meth:`Speaker.line`.

    A line spoken in *to* already is left to the actor. Only the ear tells: French
    subtitles may be of French or of Korean. "kept" is how many seconds were."""
    known = remembered(media, work)
    stem = f"{round(at * 1000):09d}"
    voices = _sound(Path(work) / f"{stem}-voices.wav")
    background = _sound(Path(work) / f"{stem}-background.wav")
    v16 = resample(voices.mean(0), SR, 16000)
    own = []
    for line in lines:
        a, b = line["a"] - at, line["b"] - at
        clip = v16[int(a * 16000) : int(b * 16000)]
        own.append({**line, "a": a, "b": b, "clip": clip, "print": print_of(clip)})
    # Of words written as spoken, only those that need no translation may be.
    listen = [x for x in own if cued or Speaker.match(x["src"], x[to]) > 0.8]
    for i in range(0, len(listen), 8):
        some = listen[i : i + 8]
        clips = [(x["clip"], 16000) for x in some]
        for x, r in zip(some, listener().transcribe(audio=clips, language=None)):
            x["kept"] = already(r, x[to], x["b"] - x["a"], to) and not mixed(
                x["clip"], to
            )
            if cued:
                x["src"] = r.text
    heard_at = {round(b[0], 1) for b in known.bank}
    # Taken apart by a process since stopped: its voices are not in the bank.
    known.bank += [
        (at + x["a"], x["clip"], x["print"], x["who"])
        for x in own
        if round(at + x["a"], 1) not in heard_at
    ]
    made = dubbed(known, at, own, to, voices, background, tries, Path(work), how, quick)
    _write(work, at, to, made)
    return {"kept": round(sum(x["b"] - x["a"] for x in own if x.get("kept")), 2)}


def translate_lines(
    lines: list[dict[str, Any]], to: str, language: str | None = None, into: str = "",
    sung: bool = False,
) -> dict[str, Any]:  # fmt: skip
    """*lines* written down already, in one more language."""
    said, before = [], []
    for line in lines:
        same = line.get("in", language) in (to, LANGUAGES[to])
        said.append(
            line["src"]
            if same
            else translate(
                line["src"],
                before[-5:],
                into or LANGUAGES[to],
                {},
                0.0 if sung else line["b"] - line["a"],
            )
        )
        before.append(line["src"])
    return {"said": said}


def warm(parts: list[str]) -> dict[str, Any]:
    """Load models before they are needed. The voice is compiled as it first
    speaks, which takes a minute or two."""
    took = {}
    for part in parts:
        clock = time.time()
        if part == "separate":
            separate(
                np.random.default_rng(0).normal(0, 0.01, (2, SR)).astype(np.float32)
            )
            vad()
            speaker()
        elif part == "listen":
            listener()
        elif part == "translate":
            translator()
        elif part == "speak":
            who = Speaker("en", A.work)
            t = np.arange(3 * 16000) / 16000
            hum = 0.1 * np.sin(2 * np.pi * 150 * t) * (1 + np.sin(2 * np.pi * 3 * t))
            for text in ("Hello, how are you today?", "Good morning."):
                who.say(text, hum.astype(np.float32))
        took[part] = round(time.time() - clock, 1)
    return {"took": took, "crowded": "llama" in _models and A.layers < 99}


def forget(media: str) -> dict[str, Any]:
    MEDIA.pop(media, None)
    return {}


OPS = {
    "span": span,
    "say": say,
    "translate": translate_lines,
    "warm": warm,
    "forget": forget,
    "park": park,
}


def requests() -> Iterator[dict[str, Any]]:
    """What the server asks, until it is gone: a span takes long enough that
    the GPU cannot wait for its end to be free. Nor can who is to be answered
    sooner: "stop" is heard at once, and has no answer of its own."""
    asked: queue.SimpleQueue[dict[str, Any]] = queue.SimpleQueue()
    # Not left as stdin: Windows holds up whatever looks at a pipe being read, as
    # the libraries of the models do when they load, and neither would ever end.
    server = os.fdopen(os.dup(0), "rb")
    os.dup2(os.open(os.devnull, os.O_RDONLY), 0)

    def listen() -> None:
        for raw in server:
            request = json.loads(raw)
            if request["op"] == "stop":
                _given_up[0] = request["n"]
            else:
                asked.put(request)
        stop_translator()
        os._exit(0)

    threading.Thread(target=listen, daemon=True).start()
    while True:
        yield asked.get()


def _tell(op: str, request: dict[str, Any], took: float) -> None:
    """A request in the log: what it was, and where its time went."""
    what = [f"{k} {request[k]}" for k in ("at", "tries", "parts") if k in request]
    if op == "say":
        lines = request["lines"]
        what.append(
            f"{len(lines)} lines of {sum(x['b'] - x['a'] for x in lines):.1f} s"
        )
    steps = [f"{k} {n}x {s:.1f}" for k, (n, s) in _spent.items()]
    print(
        f"took {op} {took:.1f} s, loading {_loading[0]:.1f}: "
        + ", ".join(what + steps),
        file=sys.stderr,
        flush=True,
    )


def main() -> None:
    global A
    parser = argparse.ArgumentParser()
    parser.add_argument("--models", type=Path, required=True)
    parser.add_argument("--llama", type=Path, required=True)
    parser.add_argument("--work", type=Path, required=True)
    A = parser.parse_args()
    A.layers = 0
    # Libraries print where they like: answers go to the real stdout, and what
    # they print to the log.
    answers = os.fdopen(os.dup(1), "w", encoding="utf-8", buffering=1)
    os.dup2(2, 1)
    try:
        for _now[0], request in enumerate(requests(), 1):
            _loading[0] = 0.0
            _spent.clear()
            began, op = time.monotonic(), request.pop("op")
            try:
                if op not in ("park", "forget"):
                    unpark()
                found = OPS[op](**request)
                if _loading[0] > 0.1:
                    found["loading"] = round(_loading[0], 1)
                answers.write(json.dumps({"ok": found}) + "\n")
            except GivenUp:
                answers.write(json.dumps({"stopped": True}) + "\n")
            except Exception as exc:  # noqa: BLE001 — said to the server, which goes on
                traceback.print_exc()
                answers.write(
                    json.dumps({"error": f"{type(exc).__name__}: {exc}"}) + "\n"
                )
            _tell(op, request, time.monotonic() - began)
    finally:
        stop_translator()


if __name__ == "__main__":
    main()
