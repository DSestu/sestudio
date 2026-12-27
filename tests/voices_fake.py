"""A stand-in for ``sestudio/voices/worker.py``: the same requests and answers,
without models. The voices of a span are half its sound and the background the
other half; one of two people speaks from 1 to 3 s of every four; a dub is a steady tone.

Run as a script by the tests, in place of the real one.
"""

import json
import sys
import wave
from pathlib import Path

import numpy as np

SR = 44100
TONE = {"fr": 440, "en": 880}


def _read(path):
    with wave.open(str(path), "rb") as f:
        return np.frombuffer(f.readframes(f.getnframes()), "<i2").reshape(-1, 2)


def _write(work, at, what, y):
    path = Path(work) / f"{round(at * 1000):09d}-{what}.wav"
    with wave.open(str(path), "wb") as f:
        f.setnchannels(2), f.setsampwidth(2), f.setframerate(SR)
        f.writeframes(y.astype("<i2").tobytes())


def span(media, work, src, at, pre=0.0, last=False, cues=None, cues_in=None,
         names=None, to=None, text=True, sung=False, into=None, edges=()):  # fmt: skip
    y = _read(src)[int(pre * SR) :] // 2
    # A real one ends at a silence: here a second short, unless it is the last.
    n = len(y) if last else len(y) - SR
    end = at + n / SR
    # Parted there, and not at the next line as a real one is.
    cuts = [e for e in edges if e < end - 2]
    for a, b in zip([at, *cuts], [*cuts, end]):
        i, j = round((a - at) * SR), round((b - at) * SR)
        _write(work, a, "voices", y[i:j])
        _write(work, a, "background", y[i:j])
    if cues is not None:
        said = [(a, b, t) for a, b, t in cues if a >= at and b <= end]
    else:
        starts = range(int(at // 4) * 4, int(end), 4)
        said = [(s + 1.0, s + 3.0, f"line {s // 4}") for s in starts]
        said = [x for x in said if x[0] >= at and x[1] <= end] if text else []
    lines = [
        {
            "a": a,
            "b": b,
            "who": int(a // 4) % 2,
            "src": t,
            **{g: f"{t} ({g})" for g in to or []},
        }
        for a, b, t in said
    ]
    return {"to": end, "cuts": cuts, "language": cues_in or "Japanese", "lines": lines}


def say(media, work, at, lines, to, tries=1, how="", cued=False, quick=False):
    voices = _read(Path(work) / f"{round(at * 1000):09d}-voices.wav")
    t = np.arange(len(voices)) / SR
    tone = 8000 * np.sin(2 * np.pi * TONE[to] * t)
    _write(work, at, to, np.stack([tone, tone], 1))
    return {}


def translate(lines, to, language=None, into="", sung=False):
    return {"said": [f"{x['src']} ({to})" for x in lines]}


def main():
    for raw in sys.stdin:
        ask = json.loads(raw)
        op = ask.pop("op")
        if op == "stop":  # has no answer; too late here, all it says is said
            continue
        try:
            found = {
                "span": span,
                "say": say,
                "translate": translate,
                "warm": lambda parts: {"took": {}, "crowded": False},
                "forget": lambda media: {},
            }[op](**ask)
            print(json.dumps({"ok": found}), flush=True)
        except Exception as exc:  # noqa: BLE001 — as the real one
            print(json.dumps({"error": repr(exc)}), flush=True)


if __name__ == "__main__":
    main()
