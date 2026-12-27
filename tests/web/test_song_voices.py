"""Lyrics, karaoke and the dub of what is spoken, on music (SPEC-ai-voices D8)."""

import io
import subprocess
import time
import urllib.parse
import wave

import numpy as np
import pytest

from sestudio import downloaded, library
from sestudio.downloaded import ffmpeg_binary
from sestudio.music import mixer, queue
from sestudio.voices import engine, sound, worker
from sestudio.web import voices
from tests.test_music_mixer import FakePort, Files, energy
from tests.web.test_voices_route import client, on  # noqa: F401 - the fixture

SECONDS = 20.0


@pytest.fixture
def song(client, tmp_path):  # noqa: F811
    """The id of a song of twenty seconds, a steady note."""
    subprocess.run(
        [ffmpeg_binary(), "-v", "error", "-f", "lavfi", "-i", "sine=300:r=44100"]
        + ["-af", "volume=4", "-t", str(SECONDS), "-ac", "2"]
        + [str(tmp_path / "library" / "Song.flac")],
        check=True,
    )
    library.reset_connection()
    downloaded.invalidate()
    on("ai_dubbing", "ai_subtitles", "ai_balance")
    yield downloaded.track_id("Song.flac")
    library.reset_connection()


def url(song: str, ask: str) -> str:
    query = urllib.parse.urlencode({"library": "local", "track": song, "ask": ask})
    return f"/api/music/voiced.wav?{query}"


def made(client, song: str, ask: str, **body) -> dict:  # noqa: F811
    until = time.monotonic() + 30
    while True:
        body = {"url": url(song, ask), "ask": ask, "playing": False, **body}
        found = client.post("/api/voices/state", json=body).json()
        if found["done"]:
            return found
        assert found["error"] is None and time.monotonic() < until, found
        time.sleep(0.1)


@pytest.mark.slow
def test_a_song_is_made_whole_and_kept(client, song, tmp_path):  # noqa: F811
    found = made(client, song, ",0,fr", position=9)
    assert found["lines"][0] == {"a": 1, "b": 3, "text": "line 0 (fr)", "src": "line 0"}
    [take] = sound.TAKES.values()
    assert [(s.a, round(s.b)) for s in take.spans] == [(0.0, SECONDS)]
    songs = tmp_path / "voices" / "songs"
    until = time.monotonic() + 15
    want = ["ai-background.mka", "ai-fr.vtt", "ai-ja.vtt", "ai-voices.mka"]
    while (kept := sorted(f.name.partition(".")[2] for f in songs.iterdir())) != want:
        assert time.monotonic() < until, kept
        time.sleep(0.1)
    # Played again after a restart, without its singer: nothing is made again.
    sound.WANTS.clear(), sound.TAKES.clear()
    engine.ENGINE.stop()
    again = made(client, song, ",-100,fr")
    assert again["lines"][0]["src"] == "line 0" and not engine.ENGINE.running()


def test_a_song_plays_as_a_file_read_from_anywhere(client, song):  # noqa: F811
    made(client, song, ",-100,")
    whole = client.get(url(song, ",-100,"))
    assert whole.status_code == 200
    with wave.open(io.BytesIO(whole.content)) as f:
        assert f.getnframes() == SECONDS * sound.RATE
    part = client.get(url(song, ",-100,"), headers={"Range": "bytes=1000001-1200002"})
    assert part.status_code == 206
    assert (
        part.headers["content-range"] == f"bytes 1000001-1200002/{len(whole.content)}"
    )
    a, b = (
        np.frombuffer(x[3:-3], "<i2").astype(int)
        for x in (part.content, whole.content[1000001:1200003])
    )
    # What is kept is read from two places: the same but for the last bits.
    assert len(a) == len(b) and np.abs(a - b).max() < 400
    past = client.get(url(song, ",-100,"), headers={"Range": "bytes=99999999-"})
    assert past.status_code == 416
    assert client.get(url(song, ",0,fr")).status_code == 404


@pytest.mark.slow
def test_speech_is_dubbed_a_piece_at_a_time_and_not_kept(client, song, tmp_path):  # noqa: F811
    made(client, song, "fr,0,")
    [take] = sound.TAKES.values()
    assert len(take.spans) > 1 and not (tmp_path / "voices" / "songs").exists()
    raw = client.get(url(song, "fr,0,")).content[44:]
    heard = np.frombuffer(raw, "<i2").reshape(-1, 2)[5 * 44100 : 6 * 44100, 0]
    pitches = np.abs(np.fft.rfft(heard))
    assert pitches[440] > 5 * pitches[500]


def test_the_queue_says_what_is_asked_of_each_track(client, song):  # noqa: F811
    track = {"library": "local", "track_id": song}
    state = client.post("/api/music/queue", json={"tracks": [track, track]}).json()
    ids = [i["item_id"] for i in state["items"]]
    body = {"voices": "-100,fr", "dub": "en", "item_ids": ids[:1]}
    state = client.put("/api/music/queue/voices", json=body).json()
    assert [queue.ask_of(state, i) for i in state["items"]] == [
        "en,-100,fr",
        ",-100,fr",
    ]
    body = {"voices": "loud", "dub": "", "item_ids": []}
    assert client.put("/api/music/queue/voices", json=body).status_code >= 400


def test_the_station_loses_its_singer_as_it_plays(client, song, tmp_path):  # noqa: F811
    """What is put in is what was asked, at the same place, once it is made."""
    path = str(tmp_path / "library" / "Song.flac")
    port = FakePort([song])
    station = mixer.Mixer(port, Files({song: (path, None)}), voiced=voices.fill_track)
    port.listen(station._on_event)

    def heard(seconds: float) -> np.ndarray:
        blocks = [station.render(4410) for _ in range(round(seconds * 10))]
        return np.concatenate(blocks)

    until = time.monotonic() + 20
    while energy(heard(0.5), 0, 300) < 1:
        assert time.monotonic() < until
    before = energy(heard(0.5), 0, 300)
    port.s["voices"] = "-100,"
    port.emit(op="voices")
    while (now := energy(heard(0.5), 0, 300)) > 0.4 * before:
        assert time.monotonic() < until
        time.sleep(0.3)
    assert now == pytest.approx(before / 4, rel=0.1)  # half as loud: the fake's


def test_lines_are_cut_where_the_singer_breathes():
    said = "I waited all night long, for you to come, home tonight"
    names = [w.strip(",") for w in said.split()]
    times = [(w, i * 0.4 + (3 if i > 7 else 0), i * 0.4 + 0.3 + (3 if i > 7 else 0))
             for i, w in enumerate(names)]  # fmt: skip
    lines = worker.verses(said, times, 10.0, 20.0)
    assert [x[2] for x in lines] == [
        "I waited all night long,", "for you to", "come, home tonight",
    ] or [x[2] for x in lines] == ["I waited all night long,", "for you to come,", "home tonight"]  # fmt: skip
    assert lines[0][:2] == [10.0, pytest.approx(11.9)]
    marks = [(c, i * 0.2, i * 0.2 + 0.2) for i, c in enumerate("夜空を見上げて君の声")]
    marks[7:] = [(c, a + 2, b + 2) for c, a, b in marks[7:]]
    lines = worker.verses("夜空を見上げて君の声", marks, 0.0, 9.0)
    assert [x[2] for x in lines] == ["夜空を見上げて", "君の声"]


def test_a_word_held_before_its_line_is_not_a_line():
    marks = [("How", 0.0, 0.5), ("do", 3.0, 3.2), ("we", 3.2, 3.5), ("sleep", 3.5, 4.0)]
    assert [x[2] for x in worker.verses("How do we sleep", marks, 0, 9)] == [
        "How do we sleep"
    ]


def test_a_songs_language_is_told_by_its_words():
    """What is sung sounds English to the model, whatever it is."""

    def sung_in(text: str, *guesses: str) -> str | None:
        return worker.sung_in([[0, 1, text]], list(guesses))

    english = "What do you say when all the words are spoken"
    assert sung_in(english, "English") == "English"
    assert sung_in("Je ne regrette rien, ni le bien qu'on m'a fait", "English") is None
    assert sung_in("Je sais que je suis avec toi dans la nuit", "English") == "French"
    german = "Dein Atem kalt, das Herz in Flammen"
    assert sung_in(german, "English", "English") is None
    assert sung_in(german, "English", "German") == "German"
    assert sung_in("", "English") is None


def test_the_language_spoken_is_not_guessed_from_a_hum():
    hum, french = ("Chinese", "嗯。", 9.0), ("French", "Il faut que je te parle.", 4.0)
    assert worker.spoken_in([hum, hum]) == (None, 0.0)
    assert worker.spoken_in([hum, hum, french]) == ("French", 4.0)
    assert (
        worker.spoken_in([("Japanese", "昨日は学校に行きました", 3.0)])[0] == "Japanese"
    )


def test_a_dubbed_line_ends_with_the_lips_when_it_can():
    assert worker.pace(2.0, own=2.0, room=5.0) == 1.0
    assert worker.pace(2.6, own=2.0, room=5.0) == pytest.approx(2.6 / 2.3)
    assert worker.pace(4.0, own=2.0, room=5.0) == 1.2  # not rushed for silence
    assert worker.pace(2.6, own=2.0, room=2.0) == pytest.approx(1.3)
    assert worker.pace(9.0, own=2.0, room=2.0) == 1.35
    assert worker.pace(1.9, own=2.0, room=5.0) == pytest.approx(0.95)
    assert worker.pace(0.5, own=2.0, room=5.0) == 0.85  # slower, never drawling


def test_a_translation_too_long_to_be_said_in_time_is_asked_for_again(monkeypatch):
    asked = []

    def answer(text, before, language, names, few=0):
        asked.append(few)
        return "Je m'en occupe." if few else "Après, laisse-moi donc m'en occuper."

    monkeypatch.setattr(worker, "_translate", answer)
    assert worker.translate("x", [], "French", {}, 1.2) == "Je m'en occupe."
    assert asked == [0, 4]
    assert "Après" in worker.translate("x", [], "French", {}, 9.0)
    assert "Après" in worker.translate("x", [], "French", {})  # a song's


def test_a_line_goes_on_from_the_actor_until_it_is_clear(monkeypatch):
    import numpy as np

    class Speaker(worker.Speaker):
        def __init__(self, clear):
            self.language, self.how, self.rate = "fr", "", 16000
            self.clear, self.asked = clear, []

        def say(self, text, sample, before=None, room=0.0):
            self.asked.append((len(sample), before and before[2]))
            return np.full(16000, len(self.asked) / 10, np.float32)

        def right(self, y, text, guess):
            return 1.0 if len(self.asked) >= self.clear else 0.3

    monkeypatch.setattr(worker, "print_of", lambda clip: np.ones(1))
    monkeypatch.setattr(worker, "resample", lambda x, rate, to: x)
    sample, first, own = (np.ones(n, np.float32) for n in (300, 200, 32000))

    def ways(clear, tries=1, **original):
        who = Speaker(clear)
        made = who.line(
            "un deux trois quatre", sample, 2.0, tries, lambda: first, **original
        )
        assert made[500] == pytest.approx(min(clear, len(who.asked)) / 10)
        return who.asked

    calm = worker.FIRST_LINE["fr"]
    said = {"own": own, "said": "one two"}
    assert ways(1, **said) == [(32000, "one two")]
    assert ways(3, **said) == [(32000, "one two"), (300, "one two"), (300, calm)]
    assert ways(1) == [(300, calm)]  # nobody is known to say it
    assert len(ways(7, tries=5, **said)) == 7
    # With no time to listen, the first will do, whatever is said in it.
    who = Speaker(9)
    who.right = lambda *_: pytest.fail("listened to")
    who.line("un deux trois quatre", sample, 2.0, 1, lambda: first, quick=True, **said)
    assert who.asked == [(32000, "one two")]
    # Unless it is cut short, or runs on.
    for text, room in (("un deux trois quatre " * 3, 2.0), ("un deux trois", 0.5)):
        who.asked.clear()
        who.line(text, sample, room, 1, lambda: first, quick=True, **said)
        assert len(who.asked) == 3
