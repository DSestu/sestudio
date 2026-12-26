"""The AI voices process: asked, answering, dying, and refused where it cannot run."""

import subprocess
import sys
import time
from types import SimpleNamespace

import httpx
import numpy as np
import pytest

from sestudio.voices import engine
from sestudio.voices import worker as worker_of_models

FAKE = """
import json, sys
for raw in sys.stdin:
    r = json.loads(raw)
    if r["op"] == "die":
        sys.exit(1)
    if r["op"] == "bad":
        print(json.dumps({"error": "no such line"}), flush=True)
    else:
        print(json.dumps({"ok": {"got": r, "crowded": True}}), flush=True)
"""


@pytest.fixture
def worker(tmp_path, monkeypatch):
    script = tmp_path / "worker.py"
    script.write_text(FAKE)
    monkeypatch.setenv("SESTUDIO_CONFIG", str(tmp_path / "config.json"))
    monkeypatch.setattr(engine, "WORKER", script)
    monkeypatch.setattr(engine, "_env_python", lambda: engine.Path(sys.executable))
    monkeypatch.setattr(engine, "_llama", lambda: tmp_path / "llama-server")
    e = engine.Engine()
    yield e
    e.stop()


def test_it_starts_when_asked_and_answers(worker):
    assert not worker.running()
    assert worker.ask("say", at=1.5)["got"] == {"op": "say", "at": 1.5}
    assert worker.running() and worker.crowded
    worker.stop()
    assert not worker.running()


def test_a_refusal_leaves_it_running_and_a_death_starts_another(worker):
    with pytest.raises(engine.EngineError, match="no such line"):
        worker.ask("bad")
    assert worker.running()
    with pytest.raises(engine.EngineError, match="stopped"):
        worker.ask("die")
    assert worker.ask("say")["got"] == {"op": "say"}


def test_it_stops_after_a_while_unused(worker, monkeypatch):
    monkeypatch.setattr(engine, "IDLE", -1.0)
    monkeypatch.setattr(engine.time, "sleep", lambda _s: None)
    worker.ask("say")
    proc = worker._proc
    if proc is not None:
        proc.wait(10)
    assert not worker.running()


def test_kept_ready_it_leaves_the_card_and_not_the_memory(worker, monkeypatch):
    monkeypatch.setattr(engine, "kept_ready", lambda: True)
    worker.ask("say")
    proc = worker._proc
    worker.let_go()
    assert worker.parked and worker._proc is proc and proc.poll() is None
    worker.wake(["separate"])  # a video is opened
    until = time.monotonic() + 10
    while (worker.parked or worker._waking.locked()) and time.monotonic() < until:
        time.sleep(0.01)
    assert not worker.parked and worker._proc is proc
    monkeypatch.setattr(engine, "kept_ready", lambda: False)  # switched off
    worker.let_go()
    assert not worker.running()


def test_models_that_do_not_come_back_well_are_loaded_afresh(worker, monkeypatch):
    monkeypatch.setattr(engine, "kept_ready", lambda: True)
    worker.ask("say")
    worker.let_go()
    worker.ask("span")
    with pytest.raises(engine.EngineError, match="no such line"):
        worker.ask("bad")
    assert not worker.running() and not worker.parked


def test_it_loads_before_it_is_asked_and_says_so(worker, monkeypatch):
    asked, ask = [], worker.ask

    def spy(op, **said):
        assert op == "warm"
        asked.append((said["parts"], worker.loading))
        return ask(op, **said)

    monkeypatch.setattr(worker, "ask", spy)
    worker.wake(["separate", "speak"])
    until = time.monotonic() + 10
    while (len(asked) < 2 or worker.loading) and time.monotonic() < until:
        time.sleep(0.01)
    assert [parts for parts, _ in asked] == [["separate"], ["speak"]]
    assert asked[1][1] and not worker.loading
    worker.wake(["separate", "speak"])  # at work already
    time.sleep(0.05)
    assert len(asked) == 2


def test_a_translator_on_the_processor_moves_to_the_card_once_it_fits(
    monkeypatch, tmp_path
):
    w = worker_of_models
    started, free = [], [8.0]
    cuda = SimpleNamespace(memory_reserved=lambda: 0)
    monkeypatch.setitem(sys.modules, "torch", SimpleNamespace(cuda=cuda))
    monkeypatch.setattr(w, "_models", {})
    monkeypatch.setattr(w, "free_memory", lambda: free[0])
    (tmp_path / "mt").mkdir()
    (tmp_path / "mt" / "x.gguf").touch()
    a = SimpleNamespace(models=tmp_path, llama="llama", layers=0)
    monkeypatch.setattr(w, "A", a, raising=False)

    def popen(command, **_said):
        started.append("-ngl" in command)
        return SimpleNamespace(kill=lambda: None, poll=lambda: None)

    monkeypatch.setattr(w.subprocess, "Popen", popen)
    w.start_translator()
    assert started == [False]  # another program had the card
    free[0] = 24.0
    w.start_translator()
    assert started == [False]  # not looked at for every line
    w._models["look again"] = 0.0
    w.start_translator()
    assert started == [False, True] and a.layers == 99


@pytest.mark.parametrize(
    ("card", "why"),
    [(None, "there is none"), (("GTX", 8.0), "This one has 8 GB"), (("RTX", 24.0), None)],
)  # fmt: skip
def test_what_this_machine_lacks_is_said(monkeypatch, card, why):
    monkeypatch.setattr(engine.sys, "platform", "win32")
    monkeypatch.setattr(engine, "card", lambda: card)
    found = engine.refused()
    assert found is None if why is None else why in found


def test_a_download_goes_on_from_where_it_stopped(tmp_path, monkeypatch):
    whole = b"0123456789"
    asked = []

    def serve(request):
        asked.append(request.headers.get("range"))
        at = int(asked[-1][6:-1]) if asked[-1] else 0
        return httpx.Response(206 if at else 200, content=whole[at:])

    client = httpx.Client(transport=httpx.MockTransport(serve))
    monkeypatch.setattr(engine.httpx, "stream", client.stream)
    to = tmp_path / "m" / "weights.bin"
    to.parent.mkdir()
    to.with_name("weights.bin.part").write_bytes(whole[:4])
    seen = []
    engine._fetch("https://example.test/w", to, seen.append)
    assert to.read_bytes() == whole
    assert asked == ["bytes=4-"] and sum(seen) == 6


def test_the_worker_leaves_with_the_server_even_in_the_middle_of_a_job():
    busy = (
        "import os, stat, sys, time; sys.path.insert(0, sys.argv.pop(1));"
        "import worker as w; piped = lambda: stat.S_ISFIFO(os.fstat(0).st_mode);"
        "w.free_memory = lambda: 0;"
        "w.OPS['warm'] = lambda: (print('busy', piped(), file=sys.stderr), time.sleep(60));"
        "w.main()"
    )
    proc = subprocess.Popen(
        [sys.executable, "-u", "-c", busy, str(engine.WORKER.parent)]
        + ["--models", ".", "--llama", ".", "--work", "."],
        stdin=subprocess.PIPE,
        stdout=subprocess.DEVNULL,
        stderr=subprocess.PIPE,
    )
    try:
        assert proc.stdin and proc.stderr
        proc.stdin.write(b'{"op": "warm"}\n')
        proc.stdin.flush()
        said = next(line for line in proc.stderr if b"busy" in line)
        # Its stdin is not what it listens to, or loading a model hangs on Windows.
        assert said.split() == [b"busy", b"False"]
        proc.stdin.close()
        assert proc.wait(10) == 0
    finally:
        proc.kill()


def test_a_character_heard_as_two_people_is_one_again_with_one_voice(tmp_path):
    said = worker_of_models.Media()
    # Two halves of one person, and somebody else.
    said.speakers = [np.array(p) for p in ([1.0, 0, 0], [0, 0, 1.0], [0.6, 0.8, 0])]
    said.rejoin()
    assert [said.first(n) for n in range(3)] == [0, 1, 0]
    clip = lambda n, seconds: np.full(int(seconds * 16000), n, np.float32)  # noqa: E731
    said.bank = [
        (0.0, clip(1, 4), np.array([1.0, 0, 0]), 0),
        (5.0, clip(2, 9), np.array([0, 0, 1.0]), 1),
        (9.0, clip(3, 3), np.array([0.6, 0.8, 0]), 2),
    ]
    lines = [{"who": b[3], "clip": b[1], "print": b[2]} for b in said.bank]
    # Said in a noise: taken for them, but nothing to learn their voice from.
    said.bank.append((12.0, clip(5, 9), np.array([0, 0.1, 0.9]), 0))
    voice = worker_of_models.sample_of(said, lines[0], tmp_path)
    assert set(voice) == {0, 1, 3}  # both halves, and nobody else
    # What is heard later changes nothing, nor does a new process.
    said.bank.append((20.0, clip(4, 9), np.array([1.0, 0, 0]), 0))
    again = worker_of_models.Media()
    again.speakers, again.bank = said.speakers, said.bank[-1:]
    for media in (said, again):
        assert np.array_equal(
            worker_of_models.sample_of(media, lines[2], tmp_path), voice
        )


def test_a_line_is_said_by_whoever_it_sounds_like_even_heard_after_it(monkeypatch):
    voices = {1: [1.0, 0], 2: [0, 1.0], 3: [0.1, 0.05]}
    monkeypatch.setattr(
        worker_of_models, "print_of", lambda clip: np.array(voices[int(clip[800])])
    )
    v16 = np.zeros(16000 * 10, np.float32)
    units = [[0.0, 2.0, "a."], [3.0, 3.8, "b?"], [4.0, 6.0, "c."], [7.0, 7.6, "d!"]]
    for (a, b, _), who in zip(units, (1, 2, 2, 3)):
        v16[max(0, int((a - 0.05) * 16000)) : int((b + 0.05) * 16000)] = who
    lines = worker_of_models.told_apart(worker_of_models.Media(), 0.0, units, v16)
    # The last sounds like nobody: whoever spoke nearest to it.
    assert {x["src"]: x["who"] for x in lines} == {"a.": 0, "b? c.": 1, "d!": 1}


def test_a_voice_says_its_first_line_once_and_goes_on_from_it(tmp_path, monkeypatch):
    asked = []

    class Model:
        tts_model = type("", (), {"sample_rate": 16000})

        def generate(self, **told):
            asked.append(told)
            return np.full(16000, 0.5, np.float32)

    files = type("", (), {"write": lambda *a: None})
    monkeypatch.setitem(sys.modules, "soundfile", files)
    heard = {"text": worker_of_models.FIRST_LINE["fr"]}
    monkeypatch.setattr(worker_of_models, "voice", Model)
    monkeypatch.setattr(worker_of_models, "resample", lambda y, *rates: y)
    monkeypatch.setattr(worker_of_models, "print_of", lambda y: np.array([1.0, 0]))
    monkeypatch.setattr(
        worker_of_models.Speaker, "hear", lambda *a, **k: type("", (), heard)
    )
    sample = np.ones(16000 * 4, np.float32)
    for _process in range(2):
        media = worker_of_models.Media()
        media.samples[0] = sample
        who = worker_of_models.Speaker("fr", tmp_path, "calm")
        for text in ("La ferme.", "Je vais bien, merci."):
            first = worker_of_models.first_line(media, 0, who, sample, tmp_path)
            who.line(text, sample, 5.0, 1, first)
    assert [x["text"] for x in asked] == [
        "(calm)" + worker_of_models.FIRST_LINE["fr"],
        *(" La ferme.", " Je vais bien, merci.") * 2,
    ]
    assert "prompt_text" not in asked[0]
    assert asked[1]["prompt_text"] == asked[0]["text"]
