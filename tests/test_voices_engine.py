"""The AI voices process: asked, answering, dying, and refused where it cannot run."""

import subprocess
import sys
import threading
import time
from functools import partial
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
    elif r["op"] == "break":
        error = "AcceleratorError: CUDA error: device-side assert triggered\\nSearch"
        print(json.dumps({"error": error}), flush=True)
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


def test_a_card_s_error_which_never_ends_starts_another(worker):
    worker.ask("say")
    with pytest.raises(engine.Broken, match="^The graphics card had an error"):
        worker.ask("break")
    assert not worker.running()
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


#: The real worker's loop, saying lines that never end unless they are given up.
ENDLESS = f"""
import sys, time
sys.path.insert(0, {str(engine.WORKER.parent)!r})
import worker as w
def say(media, lines, **_):
    while lines:
        w.go_on()
        time.sleep(0.01)
    return {{}}
w.OPS["say"] = say
w.OPS["forget"] = lambda media: {{"media": media}}
w.main()
"""


def test_what_it_says_is_left_for_something_wanted_sooner(worker, monkeypatch):
    engine.WORKER.write_text(ENDLESS)
    lines = [{"a": 1.0, "b": 3.5}]
    ended = []

    def say():
        with pytest.raises(engine.Stopped):
            worker.ask("say", media="k", at=12.0, lines=lines)
        ended.append(True)

    def stopped(needed):
        until = time.monotonic() + 10
        while not worker._saying and time.monotonic() < until:
            time.sleep(0.01)
        worker.interrupt(needed)
        saying.join(0.3 if needed(worker._saying or {}) else 10)
        return bool(ended)

    saying = threading.Thread(target=say)
    saying.start()
    assert not stopped(lambda said: said.get("at") == 12.0)
    assert stopped(lambda said: False)
    # It goes on, each request with an answer of its own.
    assert worker.ask("forget", media="k")["media"] == "k"
    # Told too late, it is not the next lines that are left.
    monkeypatch.setattr(worker, "_cut", float("-inf"))
    monkeypatch.setattr(worker, "_saying", {"at": 0.0})
    worker.interrupt(lambda said: False)
    assert worker.ask("say", media="k", at=24.0, lines=[]) == {}
    log = (engine.home() / "worker.log").read_text()
    assert "took say" in log and "at 12.0, 1 lines of 2.5 s" in log


def test_the_voice_is_compiled_for_the_memory_it_is_given(tmp_path, monkeypatch):
    done = []

    class Layer:
        def reset_parameters(self):
            done.append("filled")

    class Part:
        kv_cache = SimpleNamespace(kv_cache=SimpleNamespace(device="cuda", dtype="b"))

        def setup_cache(self, *how):
            done.append(how)

    class Vox:
        base_lm = residual_lm = Part()
        optimize = staticmethod(lambda: done.append("compiled"))
        generate = staticmethod(lambda **_: done.append("spoke"))

        @classmethod
        def from_pretrained(cls, *_, optimize, **__):
            assert not optimize
            Layer().reset_parameters()
            return SimpleNamespace(tts_model=cls)

    nn = SimpleNamespace(Linear=Layer, Embedding=type("E", (Layer,), {}))
    monkeypatch.setitem(sys.modules, "torch", SimpleNamespace(nn=nn))
    monkeypatch.setitem(sys.modules, "voxcpm", SimpleNamespace(VoxCPM=Vox))
    monkeypatch.setattr(worker_of_models, "_models", {})
    a = SimpleNamespace(models=tmp_path)
    monkeypatch.setattr(worker_of_models, "A", a, raising=False)
    worker_of_models.voice()
    memory = (1, worker_of_models.MEMORY, "cuda", "b")
    assert done == [memory, memory, "compiled", "spoke"]
    Layer().reset_parameters()
    assert done[-1] == "filled"  # as it was, for the other models


def test_the_voice_is_compiled_again_after_it_leaves_the_card(monkeypatch):
    # What is compiled replays what it recorded on the card, and fails without it.
    done = []
    torch = SimpleNamespace(
        compiler=SimpleNamespace(reset=lambda: done.append("forgotten")),
        cuda=SimpleNamespace(empty_cache=lambda: done.append("emptied")),
    )
    monkeypatch.setitem(sys.modules, "torch", torch)
    separate = SimpleNamespace(to=done.append)
    monkeypatch.setattr(worker_of_models, "_models", {"separate": separate})
    worker_of_models.move("cpu")
    assert done == ["forgotten", "cpu", "emptied"]
    worker_of_models.move("cuda")
    assert done[3:] == ["cuda", "emptied"]


def test_lines_given_up_leave_what_ran_over_into_them(tmp_path, monkeypatch):
    w = worker_of_models
    media, sr = w.Media(), w.SR
    media.speakers = [np.array([1.0])]
    media.tails["fr"] = (12.0, np.full(sr, 0.25, np.float32))
    monkeypatch.setattr(w, "sample_of", lambda *a: None)
    monkeypatch.setattr(w, "_given_up", [0])

    class Speaker:
        def __init__(self, *_):
            pass

        def line(self, *_):
            w.go_on()

    monkeypatch.setattr(w, "Speaker", Speaker)
    sound = np.full((2, 4 * sr), 0.1, np.float32)
    line = {"a": 2.0, "b": 3.0, "who": 0, "fr": "Oui.", "src": "Yes.", "clip": None}
    said = (media, 12.0, [line], "fr", sound, sound, 1, tmp_path, "")
    with pytest.raises(w.GivenUp):
        w.dubbed(*said)
    monkeypatch.setattr(w, "_given_up", [-1])
    assert w.dubbed(*said)[0, sr // 2] == pytest.approx(0.35)
    assert "fr" not in media.tails


def test_what_is_too_long_for_the_voice_s_memory_is_not_said(tmp_path, monkeypatch):
    w = worker_of_models
    media, sr, said = w.Media(), w.SR, []
    media.speakers = [np.array([1.0])]
    monkeypatch.setattr(w, "sample_of", lambda *a: None)

    class Speaker:
        def __init__(self, *_):
            pass

        def line(self, text, *_):
            said.append(text)

    monkeypatch.setattr(w, "Speaker", Speaker)
    sound = np.full((2, 4 * sr), 0.1, np.float32)
    line = {"who": 0, "src": "Yes.", "clip": None}
    lines = [
        {**line, "a": 0.5, "b": 1.0, "fr": "m 77.125 67 l 78 63 " * 2800},
        {**line, "a": 2.0, "b": 3.0, "fr": "Oui."},
    ]
    w.dubbed(media, 0.0, lines, "fr", sound, sound, 1, tmp_path, "")
    assert said == ["Oui."]


def test_a_span_is_parted_in_the_silences_past_each_edge():
    lines = [
        {"a": a, "b": b} for a, b in ((0, 5), (5.5, 7), (7, 9), (9.5, 11), (13, 14))
    ]
    parted = worker_of_models.parted
    assert parted(lines, 16.0, [6.0, 12.0]) == pytest.approx([9.45, 12.95])
    assert parted(lines, 14.5, [12.0]) == []  # a crumb would be left
    assert parted(lines, 16.0, []) == parted([], 16.0, [6.0]) == []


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


def test_subtitles_are_trusted_once_heard_to_be_what_is_spoken(monkeypatch):
    w, asked = worker_of_models, []
    told = type("", (), {"language": "French"})

    class Listener:
        def transcribe(self, audio, language):
            asked.append(len(audio))
            return [told] * len(audio)

    monkeypatch.setattr(w, "listener", Listener)
    v16 = np.zeros(16000 * 20, np.float32)
    units = [[0.0, 4.0, "Bonjour à toutes et à tous."], [5.0, 9.0, "Bonjour à tous."]]
    media = w.Media()
    told.text = "Bonjour à toutes et à tous !"
    assert not w.verbatim(media, v16, units[:1])  # too little to tell yet
    assert not asked and media.verbatim is None
    assert w.verbatim(media, v16, units) and w.verbatim(media, v16, [])
    assert asked == [2] and media.language == "French"
    told.text = "Welcome back to the channel, everyone"
    assert not w.verbatim(w.Media(), v16, units)


def test_the_words_of_subtitles_are_put_where_they_are_said(monkeypatch):
    w, asked = worker_of_models, []
    mark = lambda text, a, b: type(  # noqa: E731
        "", (), {"text": text, "start_time": a, "end_time": b}
    )

    class Listener:
        class forced_aligner:  # noqa: N801
            @staticmethod
            def align(audio, text, language):
                asked.append((len(audio[0]) / 16000, text, language))
                marks = [mark(x, i, i + 0.8) for i, x in enumerate(text.split())]
                return [type("", (), {"items": marks})]

    monkeypatch.setattr(w, "listener", Listener)
    media = w.Media()
    media.language = "French"
    cues = [
        [-3.0, 1.0, "Avant."],  # most of it is in the span before
        [2.0, 4.0, "[Musique] - Tu &amp; moi.\n>> <i>Oui</i>"],
        [4.0, 5.0, "(rires)"],
        [5.0, 6.0, "Et puis je"],
        [6.0, 7.0, "ne sais\nplus."],
        [9.0, 12.0, "Après."],
    ]
    # A sentence cut in lines to be read is one again.
    lines = ["Tu & moi.", "Oui", "Et puis je ne sais plus."]
    found = w.timed(media, cues, np.zeros(16000 * 20, np.float32), 10.0)
    assert asked == [(pytest.approx(5.6), "\n".join(lines), "French")]
    assert [x[2] for x in found] == lines


def _told(language, text):
    """What the listener answers: each word takes half a second."""
    marks = [
        type("", (), {"text": x, "start_time": i / 2, "end_time": i / 2 + 0.4})
        for i, x in enumerate(text.split())
    ]
    return type("", (), {"language": language, "text": text, "time_stamps": marks})


def _listening(monkeypatch, told, speech):
    """A listener who hears *told* by the level of a clip, or its language back when
    given one; and where somebody speaks, by the pause that parts two pieces."""
    asked = []

    class Listener:
        def transcribe(self, audio, language, **_):
            languages = language if isinstance(language, list) else [language]
            languages *= len(audio) // len(languages)
            asked.append(languages)
            clips = [told[round(float(c[len(c) // 2]) * 10)] for c, _rate in audio]
            return [_told(g or c.language, c.text) for g, c in zip(languages, clips)]

    monkeypatch.setattr(worker_of_models, "listener", Listener)
    monkeypatch.setattr(worker_of_models, "speech", lambda _, gap, *__: speech[gap])
    return asked


def test_languages_in_quick_succession_are_heard_apart(monkeypatch):
    w = worker_of_models
    told = {
        1: _told("French", "Je ne sais pas du tout."),
        2: _told("Korean", "저도 잘 모르겠어요."),
        3: _told("Chinese", "嗯。"),
        4: _told("French", "Et toi, tu viens ?"),
    }
    # One breath: French, Korean, a sigh, French. Then Korean.
    pieces = [(0.0, 2.0), (2.1, 4.0), (4.1, 4.5), (4.6, 6.0), (8.0, 10.0)]
    asked = _listening(monkeypatch, told, {500: [(0.0, 6.0), (8.0, 10.0)], 100: pieces})
    v16 = np.zeros(16000 * 11, np.float32)
    for (a, b), n in zip(pieces, (1, 2, 3, 4, 2)):
        v16[int(a * 16000) : int(b * 16000)] = n / 10
    media = w.Media()
    media.language = "Korean"
    found = [(text, language) for _, _, text, language in w.heard(media, v16, [])]
    assert found == [
        ("Je ne sais pas du tout.", "French"),
        ("저도 잘 모르겠어요.", "Korean"),  # and the sigh, no Chinese
        ("Et toi, tu viens ?", "French"),
        ("저도 잘 모르겠어요.", "Korean"),
    ]
    assert asked == [[None] * 5, ["French", "Korean", "French", "Korean"]]


def test_a_shout_is_in_doubt_until_enough_of_its_language_is_heard():
    w, media = worker_of_models, worker_of_models.Media()
    shout = ("English", "Hey, driver.", 1.8)
    long = ("English", "You are using a satellite.", 1.4)
    main = ("Japanese", "どこだ。", 0.7)
    heard = w.tongues(media, "Japanese", [shout, long, main, ("", "", 0.4)])
    assert heard == [None, "English", "Japanese", None]
    assert w.tongues(media, "Japanese", [long] * 4 + [shout])[-1] == "English"
    # Neither is one dubbed in: told apart too badly.
    other = ("Chinese", "你好你好你好你好你好你好", 2.0)
    assert w.tongues(media, "Japanese", [other] * 5) == [None] * 5


def test_a_clip_with_another_language_in_it_is_mixed(monkeypatch):
    told = {
        1: _told("French", "Je ne sais pas du tout."),
        2: _told("Korean", "저도 잘 모르겠어요."),
        3: _told("Chinese", "嗯。"),
    }
    _listening(monkeypatch, told, {100: [(0.0, 2.0), (2.1, 4.0)]})
    for then, mixed in ((1, False), (2, True), (3, False)):
        clip = np.repeat(np.array([1, then], np.float32) / 10, 32000)
        assert worker_of_models.mixed(clip, "fr") is mixed


@pytest.mark.parametrize("cued", [False, True])
def test_a_line_already_in_the_dub_s_language_keeps_its_voice(
    tmp_path, monkeypatch, cued
):
    w, said, wrote = worker_of_models, [], {}
    media, sr = w.Media(), w.SR
    media.speakers = [np.array([1.0])]
    told = {
        1: _told("French", "Je ne sais pas du tout, et toi ?"),
        2: _told("Korean", "저도 잘 모르겠어요."),
        3: _told("French", "Oui !"),
    }

    class Listener:
        def transcribe(self, audio, language):
            assert language is None
            return [told[round(float(c[0]) * 10)] for c, _rate in audio]

    class Speaker(w.Speaker):
        def __init__(self, *_):
            pass

        def line(self, text, *_):
            said.append(text)
            return np.full(sr, 0.5, np.float32)

        def fitted(self, y, *_):
            return y

    monkeypatch.setattr(w, "listener", Listener)
    monkeypatch.setattr(w, "Speaker", Speaker)
    monkeypatch.setattr(w, "sample_of", lambda *_: None)
    monkeypatch.setattr(w, "print_of", lambda _: np.array([1.0]))
    monkeypatch.setattr(w, "speech", lambda *_: [(0.0, 1.0)])
    monkeypatch.setattr(w, "remembered", lambda *_: media)
    monkeypatch.setattr(w, "resample", lambda x, *_: np.repeat(levels, 16000))
    monkeypatch.setattr(w, "_write", lambda _w, _at, what, y: wrote.update({what: y}))
    levels = np.array([0.1, 0.1, 0.1, 0.2, 0.2, 0.3, 0.3, 0.3], np.float32)
    voices = np.tile(np.repeat(levels, sr), (2, 1))
    monkeypatch.setattr(
        w, "_sound", lambda p: voices if "voices" in p.name else voices * 0
    )
    lines = [
        {"a": 0.0, "b": 3.0, "who": 0, "src": "Je ne sais pas, et toi ?"},
        {"a": 3.0, "b": 5.0, "who": 0, "src": "저도 잘 모르겠어요."},
        {"a": 6.0, "b": 7.0, "who": 0, "src": "Oui !"},
    ]
    # French subtitles are of what is said in Korean too.
    french = [lines[0]["src"], "Moi non plus.", "Oui !"]
    for line, text in zip(lines, french):
        line["fr"] = text
        if cued:
            line["src"] = text
    answer = w.say("k", str(tmp_path), 0.0, lines, "fr", cued=cued)
    assert said == ["Moi non plus."] and answer == {"kept": 4.0}
    made = wrote["fr"]
    assert np.allclose(made[:, sr : 2 * sr], 0.1)
    assert np.allclose(made[:, int(6.2 * sr) : int(6.8 * sr)], 0.3)
    assert np.allclose(made[:, int(4.2 * sr) : int(4.8 * sr)], 0)  # the dub is shorter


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
            first = partial(
                worker_of_models.first_line, media, 0, who, sample, tmp_path
            )
            who.line(text, sample, 5.0, 1, first)
    assert [x["text"] for x in asked] == [
        "(calm)" + worker_of_models.FIRST_LINE["fr"],
        *(" La ferme.", " Je vais bien, merci.") * 2,
    ]
    assert "prompt_text" not in asked[0]
    assert asked[1]["prompt_text"] == asked[0]["text"]
    # Right as it goes on from the actor's own line, it needs no other; and it is
    # listened to, so the model is not to say it again itself.
    asked.clear()
    heard["text"] = "La ferme."
    spare = partial(pytest.fail, "said for nothing")
    who.line("La ferme.", sample, 2.0, 1, spare, sample[:16000], "Shut up.")
    assert [x["prompt_text"] for x in asked] == ["(calm)Shut up."]
    assert not asked[0]["retry_badcase"] and 2 < asked[0]["max_len"] * 0.16 < 8
