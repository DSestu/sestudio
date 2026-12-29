"""The sound AI makes for a video: cut into spans, made nearest first, mixed
into segments, kept. A fake stands in for the models (``voices_fake.py``)."""

import io
import socket
import subprocess
import sys
import threading
import time
import wave
from pathlib import Path
from types import SimpleNamespace

import numpy as np
import pytest

from sestudio import hls_encode
from sestudio.downloaded import ffmpeg_binary
from sestudio.voices import engine, sound
from sestudio.voices.sound import Ask
from sestudio.web import voices as playing
from sestudio.web.voices import ForTv

SECONDS = 30.0


@pytest.fixture
def fake(tmp_path, monkeypatch):
    """AI voices as if installed, the models faked."""
    monkeypatch.setenv("SESTUDIO_CONFIG", str(tmp_path / "config.json"))
    monkeypatch.setattr(engine, "WORKER", Path(__file__).with_name("voices_fake.py"))
    monkeypatch.setattr(engine, "_env_python", lambda: Path(sys.executable))
    monkeypatch.setattr(engine, "_llama", lambda: tmp_path / "llama-server")
    monkeypatch.setattr(engine, "ENGINE", engine.Engine())
    for kept in (sound.TAKES, sound.WANTS, sound.MISSED, sound.SPEED):
        kept.clear()
    yield
    engine.ENGINE.stop()


@pytest.fixture
def take(fake, tmp_path):
    source = tmp_path / "in.wav"
    t = np.arange(int(SECONDS * sound.RATE)) / sound.RATE
    y = (10000 * np.sin(2 * np.pi * 220 * t)).astype("<i2")
    with wave.open(str(source), "wb") as f:
        f.setnchannels(2), f.setsampwidth(2), f.setframerate(sound.RATE)
        f.writeframes(np.stack([y, y], 1).tobytes())

    def extract(at, seconds, to):
        cut = ["-map", "0:a:0"]
        sound.write_sound(["-ss", f"{at:.3f}"], str(source), cut, seconds, to)

    beside = tmp_path / "library" / "Show S01E01.mkv"
    return sound.take(sound.Media("k", SECONDS, extract, beside=beside))


def tone(raw: bytes | np.ndarray) -> float:
    """The loudest pitch in *raw*, in Hz."""
    y = np.frombuffer(raw, "<i2").reshape(-1, 2)[:, 0].astype(float)
    return float(
        np.argmax(np.abs(np.fft.rfft(y * np.hanning(len(y))))) * sound.RATE / len(y)
    )


@pytest.mark.parametrize(
    ("text", "ask"),
    [
        ("fr,30,en", Ask("fr", 30, "en")),
        (",0,src,b", Ask("", 0, "src", True)),
        (",-400,", Ask("", -100)),
        (",0,", None),
        ("fr,0,,b", Ask("fr", burn=True)),  # waited for
        ("de,0,", None),
        ("", None),
    ],
)
def test_what_is_asked_is_read_from_an_address(text, ask):
    assert Ask.read(text) == ask
    if ask:
        assert Ask.read(str(ask)) == ask


def test_the_balance_turns_one_side_down_and_never_the_other_up():
    assert Ask(balance=0).gains == (1, 1)
    assert Ask(balance=100).gains == (1, 0)
    assert Ask(balance=-100).gains == (0, 1)
    assert Ask(balance=50).gains == (1, 0.5)


def silence(seconds: float) -> bytes:
    out = io.BytesIO()
    with wave.open(out, "wb") as f:
        f.setnchannels(2), f.setsampwidth(2), f.setframerate(sound.RATE)
        f.writeframes(bytes(4 * round(seconds * sound.RATE)))
    return out.getvalue()


def finish(take, ask, position=0.0, tries=1):
    for _ in range(40):
        if not sound.step(take, ask, position, tries):
            return
    raise AssertionError("it never ends")


def test_a_video_is_made_from_where_it_plays_and_leaves_no_hole(take):
    ask = Ask("fr")
    finish(take, ask, 14.0)
    assert take.spans[0].a == 12.0  # the start of the segment playing
    assert take.spans[-1].b == pytest.approx(SECONDS)
    assert take.ready(14.0, ask) == (14.0, pytest.approx(SECONDS))
    assert take.window(6.0, 6.0, ask) is None
    # Gone back to: what is before is made too, up to what is there.
    finish(take, ask, 0.0)
    assert take.spans[0].a == 0.0
    assert all(p.b == q.a for p, q in zip(take.spans, take.spans[1:]))
    assert take.ready(0.0, ask) == (0.0, pytest.approx(SECONDS))


def test_a_window_is_the_dub_over_the_background(take):
    finish(take, Ask("fr"))
    dubbed = take.window(6.0, 6.0, Ask("fr"))
    assert len(dubbed) == 6 * sound.RATE * 4
    assert tone(dubbed) == pytest.approx(440, abs=1)
    assert tone(take.window(6.0, 6.0, Ask())) == pytest.approx(220, abs=1)
    # Both halves of the original make it whole again.
    whole = np.frombuffer(take.window(6.0, 6.0, Ask()), "<i2").astype(float)
    assert np.abs(whole).max() == pytest.approx(10000, abs=150)
    assert take.window(6.0, 6.0, Ask("en")) is None


def test_live_lines_come_before_voices_and_late_spans_are_left(take, monkeypatch):
    monkeypatch.setattr(sound, "_quick", [100.0])  # far slower than playback
    ask = Ask("fr")
    for _ in range(10):
        if not sound.step(take, ask, 0.0):
            break
    assert take.reaches(0.0, lambda s: s.text) == pytest.approx(SECONDS)
    assert not any(s.said for s in take.spans if s.lines)


def test_voices_do_not_wait_for_lines_nobody_needs_yet(take, monkeypatch):
    monkeypatch.setattr(sound, "_rate", [0.6])
    while not any(s.said for s in take.spans):
        assert sound.step(take, Ask("fr"), 5.0)
    # The segment playing is too near to be said in time; a third is not awaited.
    assert not take.spans[0].said and take.spans[-1].b < 24
    # Paused, nothing is too late.
    while not take.spans[0].said:
        assert sound.step(take, Ask("fr"), 0.0, playing=False)


def test_what_is_near_is_said_a_segment_at_a_time(take):
    ask = Ask("fr")
    take.media.duration = 120.0
    take.media.extract = lambda at, seconds, to: sound._replace(to, silence(seconds))
    while take.reaches(0.0, lambda s: s.text) < 60:
        sound._take_apart(
            take, ask, at := take.reaches(0.0, lambda s: s.text), near=at < 30
        )
    ends = [s.b for s in take.spans]
    assert ends[:2] == [6.0, 11.0] and max(b - a for a, b in zip(ends, ends[1:])) > 6
    for span in take.spans:
        assert all(span.a <= x["a"] < span.b for x in span.lines)
    # Its first segment said, the player is to fetch it again: not the one after,
    # unless the first is about to play and may be kept as it was.
    take.spans = [sound.Span(6.0, 12.0, True, to=["fr"], said={"fr": 1})]
    sound.MISSED["k"] = {1, 2}
    assert sound.state(take, ask, 1.0)["swap"]
    assert not sound.state(take, ask, 5.0)["swap"]


def test_what_would_be_late_is_said_without_being_listened_to(take, monkeypatch):
    asked, ask = [], engine.ENGINE.ask

    def told(op, **said):
        if op == "say":
            asked.append((said["at"], said["quick"], said["tries"]))
        return ask(op, **said)

    monkeypatch.setattr(engine.ENGINE, "ask", told)
    monkeypatch.setattr(sound, "_rate", [2.0])
    monkeypatch.setattr(sound, "_quick", [0.1])
    while sound.step(take, Ask("fr"), 0.0):
        pass
    quick = {at: q for at, q, _ in asked}
    assert quick[min(quick)] and not quick[max(quick)]  # there is time for the last
    assert all(tries == 1 for _, q, tries in asked if q)
    hurried = [s for s in take.spans if quick.get(s.a)]
    assert all(s.said["fr"] == 0 for s in hurried)
    # Paused, or prepared, nothing hurries: those are made again.
    asked.clear()
    sound.prepare(take, Ask("fr"), lambda done: True)
    assert {s.a for s in hurried} <= {at for at, _, _ in asked}
    assert not any(q for _, q, _ in asked)


def test_a_jump_stops_what_is_said_unless_it_is_what_is_waited_for(take, monkeypatch):
    ask, asked = Ask("fr"), []
    take.media.duration = 72.0
    take.spans = [sound.Span(a, a + 12.0, True, to=["fr"]) for a in range(0, 72, 12)]
    said = {"media": "k", "to": "fr", "at": 12.0, "tries": 1}
    monkeypatch.setattr(sound, "_run", lambda: None)
    monkeypatch.setattr(
        engine.ENGINE, "interrupt", lambda needed: asked.append(needed(said))
    )
    sound.want(take, ask, 0.0)  # opened: soon there
    assert asked == [True]
    sound.want(take, ask, 1.0)  # plays on
    assert len(asked) == 1
    sound.want(take, ask, 21.0)  # past it
    assert asked == [True, False]
    said["tries"] = 5  # begun with plenty of time, which is no more
    sound.want(take, ask, 0.0)
    assert asked == [True, False, False]
    said.update(tries=1, media="other")
    sound.want(take, ask, 40.0)
    assert asked == [True, False, False, False]
    for span in take.spans:
        span.said["fr"] = 1
    sound.want(take, ask, 0.0)  # nothing left to make: others may go on
    assert len(asked) == 4


def test_paused_the_segment_it_stopped_in_is_made_once_what_follows_is(take):
    """Playback goes on with what follows, so that is said first; then the one it
    stopped in, whole, which the player is to fetch again with it."""
    ask, said = Ask("fr"), []
    take.media.duration = 120.0
    take.spans = [sound.Span(a, a + 6.0, True, to=["fr"]) for a in range(0, 60, 6)]
    sound.MISSED["k"] = {2}
    while len(said) < 5:
        # Paused at 16 s, in the segment from 12 to 18 s.
        span = sound._next(take, ask, 16.0, playing=False)
        remade = sound.state(take, ask, 16.0, playing=False)["remade"]
        assert remade is (len(said) >= 3)
        span.said["fr"] = 1
        said.append(span.a)
    assert said == [18.0, 24.0, 12.0, 30.0, 36.0]
    # Playing, it is too late for that one; and sent with it, there is no need.
    assert not sound.state(take, ask, 16.0)["remade"]
    sound.MISSED["k"] = set()
    assert not sound.state(take, ask, 16.0, playing=False)["remade"]


def test_a_pause_and_its_end_stop_what_is_not_waited_for(take, monkeypatch):
    ask, asked = Ask("fr"), []
    take.media.duration = 120.0
    take.spans = [sound.Span(a, a + 6.0, True, to=["fr"]) for a in range(0, 120, 6)]
    said = {"media": "k", "to": "fr", "at": 72.0, "tries": 2}
    monkeypatch.setattr(sound, "_run", lambda: None)
    sound.want(take, ask, 16.0)
    monkeypatch.setattr(
        engine.ENGINE, "interrupt", lambda needed: asked.append(needed(said))
    )
    sound.want(take, ask, 16.0, playing=False)  # far ahead: what is near first
    said.update(at=12.0, tries=1)
    sound.want(take, ask, 16.0, playing=False)  # still paused
    assert asked == [False]
    sound.want(take, ask, 16.0)  # plays on: too late for the one it stopped in
    sound.want(take, ask, 16.0, playing=False)
    assert asked == [False, False, True]


def test_no_more_than_two_minutes_are_made_ahead(take):
    ask = Ask("fr")
    take.media.duration = 1200.0
    take.spans = [
        sound.Span(a, a + 24.0, True, to=["fr"], said={"fr": 1})
        for a in range(0, 144, 24)
    ]
    assert sound._next(take, ask, 23.0) is None
    assert sound._next(take, ask, 25.0) == 144.0


def test_lines_left_half_way_are_said_later(take, monkeypatch):
    real, left = engine.ENGINE.ask, []

    def ask(op, **with_):
        if op == "say" and not left:
            left.append(with_["at"])
            raise engine.Stopped
        return real(op, **with_)

    monkeypatch.setattr(engine.ENGINE, "ask", ask)
    finish(take, Ask("fr"))
    assert left and take.reaches(0.0, take.made(Ask("fr"))) == pytest.approx(SECONDS)


def test_lines_that_break_the_models_are_not_said_again_to_a_player(take, monkeypatch):
    real, asked = engine.ENGINE.ask, []

    def ask(op, **with_):
        if op == "say":
            asked.append(with_["at"])
            if with_["at"] == asked[0]:
                raise engine.Broken("The graphics card had an error.")
        return real(op, **with_)

    monkeypatch.setattr(engine.ENGINE, "ask", ask)
    monkeypatch.setattr(sound, "_spare", lambda *_: 100.0)
    ask_for = Ask("fr")
    with pytest.raises(engine.Broken):
        finish(take, ask_for, tries=0)
    finish(take, ask_for, tries=0)
    assert asked.count(asked[0]) == 1
    assert [s.a for s in take.spans if "fr" not in s.said] == [asked[0]]
    with pytest.raises(engine.Broken):  # prepared, it is to be whole
        finish(take, ask_for, tries=1)


def test_the_speed_told_counts_all_the_work_and_not_the_models_loading(
    take, monkeypatch
):
    clock, ask = [0.0], engine.ENGINE.ask
    monkeypatch.setattr(sound.time, "monotonic", lambda: clock[0])

    def slow(op, **said):
        found = ask(op, **said)
        clock[0] += {"span": 34.0, "say": 32.0}[op]
        return {**found, "loading": 30.0}

    monkeypatch.setattr(engine.ENGINE, "ask", slow)
    monkeypatch.setattr(sound, "_rate", [0.6])
    while not any(s.said for s in take.spans):
        sound.step(take, Ask("fr"), 0.0)
    made = next(s for s in take.spans if s.said)
    # Two seconds to say it, and its share of the four to take 11 s apart.
    long = made.b - made.a
    assert sound.SPEED["k"] == pytest.approx(long / (2 + 4 * long / 11))
    assert sound._rate[0] < 1  # or what is near is taken for out of reach


def test_lines_left_as_they_are_do_not_make_the_voice_look_fast(take, monkeypatch):
    ask = engine.ENGINE.ask

    def kept(op, **said):
        found = ask(op, **said)
        if op == "say":
            found["kept"] = sum(x["b"] - x["a"] for x in said["lines"])
        return found

    monkeypatch.setattr(engine.ENGINE, "ask", kept)
    monkeypatch.setattr(sound, "_rate", [0.6])
    finish(take, Ask("fr"), tries=1)
    assert sound._rate == [0.6]


def test_a_language_asked_later_is_translated_not_heard_again(take):
    finish(take, Ask(subs="fr"))
    before = [(s.a, s.b) for s in take.spans]
    finish(take, Ask(subs="en"))
    assert [(s.a, s.b) for s in take.spans] == before
    line = take.lines()[0]
    assert (line["src"], line["fr"], line["en"]) == (
        "line 0", "line 0 (fr)", "line 0 (en)",
    )  # fmt: skip


def test_what_the_models_are_told_is_the_settings_and_a_change_is_made_again(
    take, monkeypatch
):
    from sestudio.config import update_config

    asked = []
    real = engine.ENGINE.ask

    def ask(op, **with_):
        asked.append((op, with_.get("how"), with_.get("into")))
        return real(op, **with_)

    monkeypatch.setattr(engine.ENGINE, "ask", ask)
    finish(take, Ask("fr"))
    assert {a[2]["fr"] for a in asked if a[0] == "span"} == {
        "French as spoken in France"
    }
    assert {a[1] for a in asked if a[0] == "say"} == {"accent français de France"}

    asked.clear()
    update_config(lambda c: c.ai_prompts.update({"voice-fr": "whispered"}))
    sound.reword({"voice-fr"})
    assert take.window(6.0, 6.0, Ask("fr")) is None
    finish(take, Ask("fr"))
    assert {a[:2] for a in asked} == {("say", "whispered")}

    asked.clear()
    update_config(lambda c: c.ai_prompts.update({"into-fr": "Belgian French"}))
    sound.TAKES.clear()  # one that no player has open
    sound.reword({"into-fr"})
    again = sound.take(take.media)
    finish(again, Ask("fr"))
    assert {a[0] for a in asked} == {"translate", "say"}
    assert {a[2] for a in asked if a[0] == "translate"} == {"Belgian French"}


def test_subtitles_it_has_are_its_lines_but_not_what_is_spoken(take):
    take.media.cues = lambda: ([[1.0, 2.0, "Salut"], [5.0, 6.0, "Oui"]], "fr")
    finish(take, Ask(subs="en"))
    assert [x["src"] for x in take.lines()] == ["Salut", "Oui"]
    assert take.language == "fr"
    finish(take, Ask(subs="src"))
    assert take.lines()[0]["src"] == "line 0"


def test_subtitles_that_are_the_words_spoken_are_not_heard_again(take, monkeypatch):
    take.media.cues = lambda: ([[1.0, 2.0, "Salut"], [5.0, 6.0, "Oui"]], "fr")
    ask, said = engine.ENGINE.ask, []

    def exact(op, **told):
        said.append((op, told.get("cued")))
        return {**ask(op, **told), "verbatim": True}

    monkeypatch.setattr(engine.ENGINE, "ask", exact)
    finish(take, Ask("en"))
    assert ("say", False) in said and ("say", True) not in said
    said.clear()
    finish(take, Ask(subs="src"))
    assert [x["src"] for x in take.lines()] == ["Salut", "Oui"] and not said


def test_what_is_made_survives_a_restart(take):
    finish(take, Ask("fr"))
    sound.TAKES.clear()
    again = sound.take(take.media)
    assert again is not take and again.window(0.0, 6.0, Ask("fr")) is not None


@pytest.mark.slow
def test_a_video_whose_sound_ends_before_its_picture_is_prepared_to_its_end(take):
    take.media.duration = SECONDS + 0.7
    assert sound.prepare(take, Ask("fr"), lambda _done: True)
    assert take.reaches(0.0, take.made(Ask("fr"))) >= SECONDS + 0.6


@pytest.mark.slow
def test_a_video_prepared_is_kept_beside_it(take):
    seen = []
    ask = Ask("fr", subs="fr")
    assert sound.prepare(take, ask, lambda done: seen.append(done) or True)
    assert seen == sorted(seen) and seen[-1] == 1.0
    folder = take.media.beside.parent
    assert {f.name for f in folder.iterdir()} == {
        "Show S01E01.ai-fr.mka", "Show S01E01.ai-voices.mka",
        "Show S01E01.ai-background.mka", "Show S01E01.ai-fr.vtt",
        "Show S01E01.ai-ja.vtt",
    }  # fmt: skip
    take.spans.clear()  # its cache dropped
    assert take.ready(3.0, ask) == (3.0, SECONDS)
    assert tone(take.window(12.0, 6.0, ask)) == pytest.approx(440, abs=1)


@pytest.mark.slow
def test_a_video_prepared_plays_from_what_is_kept_alone(take, monkeypatch):
    ask = Ask("fr", subs="fr")
    beside = take.media.beside
    assert not sound.is_kept(beside, ask)
    assert sound.prepare(take, ask, lambda done: True)
    assert sound.is_kept(beside, ask) and not sound.is_kept(beside, Ask("en"))
    lines = take.lines()
    sound.drop("k")
    assert not (sound.config_dir() / "voices" / "cache" / "k").exists()
    engine.ENGINE.stop()
    again = sound.take(take.media)
    with monkeypatch.context() as m:
        m.setattr(engine.ENGINE, "ask", lambda *a, **k: pytest.fail("made again"))
        assert again.ready(0.0, ask) == (0.0, SECONDS)
        assert tone(again.window(12.0, 6.0, ask)) == pytest.approx(440, abs=1)
        assert not sound.step(again, ask, 0.0)
        assert sound.prepare(again, ask, lambda done: True)
    assert again.language == "Japanese"
    assert [(x["a"], x["src"], x["fr"]) for x in again.lines()] == [
        (x["a"], x["src"], x["fr"]) for x in lines
    ]
    # A dub it was not prepared in is made as for any video.
    finish(again, Ask("en"))
    assert tone(again.window(12.0, 6.0, Ask("en"))) == pytest.approx(880, abs=1)


@pytest.mark.slow
def test_what_a_player_had_in_a_hurry_is_made_better(take, monkeypatch):
    finish(take, Ask("fr"))
    asked = []
    real = engine.ENGINE.ask
    monkeypatch.setattr(
        engine.ENGINE, "ask", lambda op, **k: asked.append((op, k)) or real(op, **k)
    )
    assert sound.prepare(take, Ask("fr"), lambda done: True)
    assert {op for op, _ in asked} == {"say"}  # nothing is heard again
    assert min(k["tries"] for _, k in asked) > 1


def test_a_preparation_told_to_stop_stops(take):
    assert sound.prepare(take, Ask("fr"), lambda done: done < 0.3) is False
    assert not take.media.beside.parent.exists()


# --- segments ---------------------------------------------------------------------


def probe(path: Path, kind: str) -> tuple[float, float]:
    """The first and last timestamps of the sound ("a") or picture ("v")."""
    out = subprocess.run(
        [ffmpeg_binary(), "-v", "error", "-copyts", "-i", str(path), "-map", f"0:{kind}"]
        + ["-c", "copy", "-f", "framecrc", "-"],
        capture_output=True, text=True, check=True,
    ).stdout  # fmt: skip
    base = next(x for x in out.splitlines() if x.startswith("#tb")).split(":")[1]
    num, den = map(int, base.split("/"))
    times = [int(x.split(",")[2]) for x in out.splitlines() if x[0] != "#"]
    return times[0] * num / den, times[-1] * num / den


@pytest.fixture
def plain(tmp_path):
    """Segment 1 of a video, as the server makes them."""
    out = tmp_path / "seg.ts"
    subprocess.run(
        [ffmpeg_binary(), "-v", "error", "-f", "lavfi", "-i", "color=black:s=320x180:r=24"]
        + ["-f", "lavfi", "-i", "sine=1000:r=48000", "-t", "6", "-c:v", "libx264"]
        + ["-pix_fmt", "yuv420p", "-bf", "0", "-c:a", "aac", "-output_ts_offset", "6"]
        + ["-muxdelay", "0", "-muxpreload", "0", *hls_encode._TS_OUTPUT, str(out)],
        check=True,
    )  # fmt: skip
    return out


def decoded(path: Path) -> bytes:
    return subprocess.run(
        [ffmpeg_binary(), "-v", "error", "-i", str(path), "-map", "0:a", "-ac", "2"]
        + ["-ar", str(sound.RATE), "-f", "s16le", "-"],
        capture_output=True, check=True,
    ).stdout  # fmt: skip


def test_a_segment_ready_has_the_dub_on_the_same_clock(take, plain):
    finish(take, Ask("fr"))
    out = sound.segment(take, Ask("fr"), plain, 1, 6.0, 6.0)
    assert out != plain
    assert tone(decoded(out)) == pytest.approx(440, abs=2)
    for kind in "av":
        was, now = probe(plain, kind), probe(out, kind)
        assert now == pytest.approx(was, abs=0.05), kind
    # hls.js plays all of a stream at the rate its first sound had.
    assert sound._like(out) == sound._like(plain) == ["-ar", "48000", "-ac", "1"]
    # Made once: the same is sent again, another balance is another.
    assert sound.segment(take, Ask("fr"), plain, 1, 6.0, 6.0) == out
    assert sound.segment(take, Ask("fr", 40), plain, 1, 6.0, 6.0) != out


def test_a_segment_not_ready_plays_as_it_is_then_is_to_be_fetched_again(take, plain):
    ask = Ask("fr")
    assert sound.segment(take, ask, plain, 1, 6.0, 6.0) == plain
    assert not sound.state(take, ask, 1.0)["swap"]
    finish(take, ask)
    assert sound.state(take, ask, 1.0)["swap"]
    sound.segment(take, ask, plain, 1, 6.0, 6.0)
    assert not sound.state(take, ask, 1.0)["swap"]


def picture(path: Path) -> np.ndarray:
    raw = subprocess.run(
        [ffmpeg_binary(), "-v", "error", "-i", str(path), "-ss", "3.8", "-frames:v", "1"]
        + ["-pix_fmt", "gray", "-f", "rawvideo", "-"],
        capture_output=True, check=True,
    ).stdout  # fmt: skip
    return np.frombuffer(raw, np.uint8)


def test_a_late_dub_shows_its_lines_over_the_original_voices(take, plain):
    finish(take, Ask(subs="fr"))  # the lines, no voices: one from 9 to 11 s
    # A player is told them, and shows them as it does any subtitles.
    assert sound.segment(take, Ask("fr"), plain, 1, 6.0, 6.0) == plain
    late = [x for x in sound.state(take, Ask("fr"), 6.0)["speech"] if x["late"]]
    assert late and all(x["text"].endswith("(fr)") for x in late)
    assert not any("text" in x for x in take.speech(6.0, Ask("fr", subs="en")))
    # A screen that only plays what it is sent has them in the picture.
    out = sound.segment(take, Ask("fr", burn=True), plain, 1, 6.0, 6.0)
    assert out != plain
    assert picture(plain).max() < 40 < 150 < picture(out).max()
    assert tone(decoded(out)) == pytest.approx(1000, abs=2)
    assert probe(out, "v") == pytest.approx(probe(plain, "v"), abs=0.05)
    # Not over subtitles that show already.
    both = Ask("fr", subs="fr")
    assert sound.segment(take, both, plain, 1, 6.0, 6.0) == plain


def test_subtitles_are_burnt_in_only_where_the_screen_shows_none(take, plain):
    finish(take, Ask(subs="en"))
    assert sound.segment(take, Ask(subs="en"), plain, 1, 6.0, 6.0) == plain
    burnt = sound.segment(take, Ask(subs="en", burn=True), plain, 1, 6.0, 6.0)
    assert picture(burnt).max() > 150


# --- the thread -------------------------------------------------------------------


@pytest.mark.slow
def test_a_player_gets_its_dub_made_and_the_work_ends_with_it(take, monkeypatch):
    monkeypatch.setattr(sound, "GONE", 3.0)
    sound.want(take, Ask("fr"), 0.0, playing=False)
    thread = sound._thread[0]
    thread.join(20)
    assert not thread.is_alive() and not sound.WANTS
    assert "fr" in take.spans[0].said


def test_a_vtt_file_is_read_and_written():
    text = "WEBVTT\r\n\r\n1\r\n00:01.500 --> 01:00:02.000 line:0\r\nA <i>b</i>\r\nc\r\n\r\n"
    assert sound.vtt_cues(text) == [[1.5, 3602.0, "A <i>b</i>\nc"]]
    out = sound.as_vtt(
        [{"a": 1.5, "b": 2, "fr": "a < b --> c"}, {"a": 3, "b": 4}], "fr"
    )
    assert out.count(" --> ") == 1 and "a &lt; b → c" in out


def test_what_nobody_says_in_subtitles_is_left_out():
    drawn = "m 77.125 67 l 77.125 67 78 63 b 79 56.125 81 58 85 49"
    cues = [
        [1.0, 2.0, "ki " + drawn],
        [1.0, 2.0, "{=0}" + drawn],
        [3.0, 4.0, "<b>ma</b>"],
        [3.1, 4.2, "ma"],  # its outline
        [4.2, 5.0, "ma"],
        [6.0, 7.0, "Je m'appelle\nM 16 l'agent"],
        [8.0, 9.0, "♪♪"],
    ]
    assert sound.spoken_cues(cues) == [
        [1.0, 2.0, "ki"],
        [3.0, 4.2, "<b>ma</b>"],
        [4.2, 5.0, "ma"],
        [6.0, 7.0, "Je m'appelle\nM 16 l'agent"],
    ]


class Tv:
    """What ffmpeg reads of a TV's sound, and where that TV plays."""

    def __init__(self, take, ask, start=0.0):
        self.at = start
        self.run = ForTv(take, ask, start, lambda: self.at)
        host, port = self.run.input[-1].removeprefix("tcp://").split(":")
        self.sock = socket.create_connection((host, int(port)), timeout=20)

    def read(self, seconds):
        want, got = round(seconds * sound.RATE) * 4, b""
        while len(got) < want and (more := self.sock.recv(want - len(got))):
            got += more
        return got


@pytest.fixture
def unmade(monkeypatch):
    """Nothing is made but by the test itself, and no TV goes on asking after it:
    a video being prepared would wait for whoever watches."""
    monkeypatch.setattr(ForTv, "_ask_on", lambda self: None)


@pytest.mark.slow
def test_a_tv_waits_for_the_dub_while_it_has_enough_to_play(take, unmade):
    tv = Tv(take, Ask("fr"))
    first = tv.read(9)  # it holds nothing: the video's own sound
    assert tone(first) == pytest.approx(220, abs=1)
    tv.sock.settimeout(1.0)
    with pytest.raises(TimeoutError):  # 11 s sent, none played: it can wait
        tv.read(4)
    tv.sock.settimeout(20)
    finish(take, Ask("fr"))
    rest = b""
    while piece := tv.sock.recv(1 << 16):
        rest += piece
    assert tone(rest[-10 * sound.RATE * 4 :]) == pytest.approx(440, abs=1)
    assert tv.run.waited > 0.5 and not tv.run.late


def test_a_tv_s_sound_is_as_long_as_its_video_whatever_it_is_made_of(take, unmade):
    tv = Tv(take, Ask("fr"), 7.0)
    tv.at = 1e9  # it runs dry: nothing is waited for
    got = tv.read(3)
    making = threading.Thread(target=finish, args=(take, Ask("fr")))
    making.start()
    while piece := tv.sock.recv(1 << 16):
        got += piece
        time.sleep(0.001)
    assert len(got) == round((SECONDS - 7) * sound.RATE) * 4
    making.join()  # or it goes on in the next test, whose media has the same key
    assert tone(got[: sound.RATE * 4]) == pytest.approx(220, abs=1)


def test_a_tv_s_stream_starts_again_with_the_next_lines(take, unmade):
    ask = Ask(subs="en")
    before = ForTv(take, ask, 0.0, lambda: 0.0)
    assert before.input is None and before.titles is None
    assert before.waits(0.0, 30) and not before.waits(0.0, 5)
    assert not before.stale(0.0)
    sound.step(take, ask, 0.0, 1)
    assert before.stale(0.0) and not before.waits(0.0, 30)
    after = ForTv(take, ask, 0.0, lambda: 0.0)
    assert "line 0 (en)" in after.titles.read_text()
    assert not after.stale(1.0) and after.until == pytest.approx(take.spans[0].b)
    finish(take, ask)
    whole = ForTv(take, ask, 0.0, lambda: 0.0)
    assert whole.until == pytest.approx(SECONDS)
    assert not whole.stale(SECONDS) and not whole.waits(SECONDS, 30)


def test_a_segment_is_waited_for_only_when_it_is_almost_ready(take, monkeypatch):
    naps = []
    clock = SimpleNamespace(monotonic=time.monotonic, sleep=naps.append)
    monkeypatch.setattr(playing, "time", clock)
    ask = Ask("fr", burn=True)
    playing._wait(take, ask, 0.0, 6.0)
    assert not naps  # no telling how fast it is
    sound.SPEED[take.media.key] = 0.5  # 12 s from now
    playing._wait(take, ask, 0.0, 6.0)
    assert not naps
    sound.SPEED[take.media.key] = 2.0
    clock.sleep = lambda _s: finish(take, ask)
    playing._wait(take, ask, 0.0, 6.0)
    assert take.window(0.0, 6.0, ask) is not None
