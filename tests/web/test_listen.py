# ruff: noqa: F811  (imported fixtures are used as arguments)
"""What is said in a folder's audio (docs/SPEC-media-listen.md §7-§9)."""

import json
import time
import wave

import numpy as np
import pytest
from fastapi.testclient import TestClient

from sestudio import downloaded, storage
from sestudio.voices import engine, sound
from sestudio.web import listen
from sestudio.web.routes import cast
from tests.conftest import encode
from tests.fake_dlna_tv import FakeTv

from .test_private_storages import (  # noqa: F401  (fixtures)
    PASS,
    _add_public,
    _session,
    c,
)
from .test_voices_route import client, on  # noqa: F401  (fixtures)

SECONDS = 20


def _talk(path, seconds=SECONDS):
    path.parent.mkdir(parents=True, exist_ok=True)
    encode(path, "-f", "lavfi", "-i", f"sine=300:r=44100:d={seconds}")


@pytest.fixture
def talks(client, tmp_path):
    root = tmp_path / "library" / "Talks"
    for name in ("One.mp3", "Two.mp3", "Deep/Three.mp3"):
        _talk(root / name)
    downloaded.invalidate()
    storage.invalidate()
    on("ai_dubbing")
    return client


def url(path, where="file"):
    return f"/api/downloaded/{where}?path={path}"


def read(client, path, ask=",0,fr", **body):
    """Have *path* read to its end, as a page open on it does."""
    until = time.monotonic() + 30
    while True:
        r = client.post(
            "/api/voices/state",
            json={"url": url(path), "ask": ask, "playing": False, "reading": True}
            | body,
        )
        assert r.status_code == 200, r.text
        if r.json()["done"]:
            return r.json()
        assert r.json()["error"] is None and time.monotonic() < until
        time.sleep(0.1)


def asked(client, what, path, **more):
    r = client.get(
        f"/api/voices/{what}", params={"storage": "local", "path": path, **more}
    )
    assert r.status_code == 200, r.text
    assert r.headers["cache-control"] == "no-store"
    return r.json()


def test_a_page_gets_its_lines_with_their_voices_and_both_languages(talks):
    # Dubs alone are on: enough for a page made of its lines.
    found = read(talks, "Talks/One.mp3")
    assert found["lines"][:2] == [
        {"a": 1, "b": 3, "who": 0, "src": "line 0", "fr": "line 0 (fr)"},
        {"a": 5, "b": 7, "who": 1, "src": "line 1", "fr": "line 1 (fr)"},
    ]
    assert found["read"] == [[0, pytest.approx(SECONDS, abs=0.2)]]
    assert "lines" not in read(talks, "Talks/One.mp3", have=found["lines_at"])
    more = read(talks, "Talks/One.mp3", ask=",0,en", have=found["lines_at"])
    assert more["lines"][0]["en"] == "line 0 (en)"


def test_a_folder_says_who_speaks_when_without_starting_the_engine(talks, monkeypatch):
    read(talks, "Talks/One.mp3")
    sound.TAKES.clear()
    sound.WANTS.clear()
    engine.ENGINE.stop()
    monkeypatch.setattr(engine.ENGINE, "ask", lambda *a, **k: pytest.fail("started"))
    files = {f["path"]: f for f in asked(talks, "ribbons", "Talks")["files"]}
    assert set(files) == {"Talks/One.mp3", "Talks/Two.mp3"}
    one, two = files["Talks/One.mp3"], files["Talks/Two.mp3"]
    assert (two["read"], two["voices"]) == ([], [])
    assert one["read"] == [[0, pytest.approx(SECONDS, abs=0.2)]]
    first, second = one["voices"]
    assert len(first) == listen.POINTS
    # The first voice speaks from 1 to 3 s of 20, the second from 5 to 7.
    at = [round(s * listen.POINTS / one["duration"]) for s in (2, 6)]
    assert [first[i] for i in at] == ["9", "0"]
    assert [second[i] for i in at] == ["0", "9"]
    assert not sound.TAKES  # nothing is left in memory for it
    assert asked(talks, "lines", "Talks/One.mp3")["lines"][1]["who"] == 1
    assert asked(talks, "lines", "Talks/Two.mp3")["lines"] == []


def test_a_ribbon_gives_its_voices_as_they_are_heard_the_shared_one_last(talks):
    read(talks, "Talks/One.mp3")
    [take] = sound.TAKES.values()
    for line, who in zip(take.lines(), (4, 2, 9, 4, 7)):
        line["who"] = who
    one = asked(talks, "ribbons", "Talks")["files"][0]
    spoken = ["9" in v for v in one["voices"]]
    # Voice 4, then voice 2, and those past the sixth together.
    assert spoken == [True, True, False, False, False, False, True]
    assert one["voices"][0].index("9") < one["voices"][1].index("9")


def test_a_word_is_found_in_the_folder_and_below_whatever_its_accents(talks, tmp_path):
    read(talks, "Talks/One.mp3")
    read(talks, "Talks/Deep/Three.mp3")
    [take] = [
        t for t in sound.TAKES.values() if t.media.beside.name.startswith("Three")
    ]
    take.spans[0].lines[0] |= {"src": "The pipe", "fr": "La forêt d’Été"}
    found = asked(talks, "search", "Talks", q="FORET d'ete")
    assert (found["files"], found["read"], found["places"]) == (3, 2, 1)
    [hit] = found["hits"]
    assert hit["voice"] == 0
    assert (hit["path"], hit["a"], hit["src"]) == (
        "Talks/Deep/Three.mp3",
        1,
        "The pipe",
    )
    assert asked(talks, "search", "Talks/Deep", q="line")["files"] == 1
    assert asked(talks, "search", "Talks", q="nobody")["hits"] == []


def test_a_storage_opened_folder_by_folder_is_searched_too(talks, tmp_path):
    root = tmp_path / "far"
    _talk(root / "A" / "B" / "Four.mp3")
    added = talks.post(
        "/api/storages",
        json={"kind": "folder", "roles": ["video"], "path": str(root), "browse_only": True},
    ).json()  # fmt: skip
    params = {"storage": added["id"], "path": "", "q": "line"}
    key = f"{added['id']}:A/B/Four.mp3"
    read(talks, key)
    found = talks.get("/api/voices/search", params=params).json()
    assert found["read"] == 1 and found["hits"][0]["path"] == "A/B/Four.mp3"
    params = {"storage": added["id"], "path": "A/B"}
    [one] = talks.get("/api/voices/ribbons", params=params).json()["files"]
    assert one["duration"] == pytest.approx(SECONDS, abs=0.2)


@pytest.mark.slow
def test_a_prepared_file_keeps_its_voices(talks):
    was = read(talks, "Talks/One.mp3")["lines"]
    [take] = sound.TAKES.values()
    assert sound.prepare(take, sound.Ask("fr", 0, "fr"), lambda done: True)
    kept = take.media.beside.with_name("One.ai-fr.vtt")
    assert "NOTE who: 0 1 0 1 0" in kept.read_text()
    sound.WANTS.clear()
    sound.drop(take.media.key)
    assert [x["who"] for x in was] == [0, 1, 0, 1, 0]
    again = asked(talks, "lines", "Talks/One.mp3")
    assert [x["who"] for x in again["lines"]] == [0, 1, 0, 1, 0]
    assert again["language"] == "Japanese"
    # One kept before voices were told apart is one voice.
    for vtt in kept.parent.glob("One.ai-*.vtt"):
        vtt.write_text(vtt.read_text().replace("NOTE who", "NOTE was"))
    again = asked(talks, "lines", "Talks/One.mp3")
    assert {x["who"] for x in again["lines"]} == {0} and len(again["lines"]) == 5


def test_voices_keep_their_numbers_when_the_worker_starts_again(tmp_path):
    from sestudio.voices import worker

    worker.MEDIA.clear()
    known = worker.remembered("k", str(tmp_path))
    assert known.speakers == []
    known.speakers = [np.array([1.0, 0.0]), np.array([0.0, 1.0])]
    worker.remember(known, str(tmp_path))
    worker.MEDIA.clear()
    again = worker.remembered("k", str(tmp_path))
    assert [list(s) for s in again.speakers] == [[1, 0], [0, 1]]
    assert worker.remembered("k", str(tmp_path)) is again


def _pcm(body: bytes) -> np.ndarray:
    return np.frombuffer(body[44:], "<i2").reshape(-1, 2)[:, 0].astype(float)


def _tone(y: np.ndarray) -> float:
    return float(np.argmax(np.abs(np.fft.rfft(y))) * sound.RATE / len(y))


def test_the_sound_is_one_file_its_own_then_dubbed(talks, tmp_path):
    plain = talks.get(url("Talks/One.mp3", "voiced.wav"))
    assert plain.status_code == 200 and plain.headers["content-type"] == "audio/wav"
    out = tmp_path / "plain.wav"
    out.write_bytes(plain.content)
    with wave.open(str(out)) as f:
        assert f.getnframes() / sound.RATE == pytest.approx(SECONDS, abs=0.1)
    own = _pcm(plain.content)
    assert _tone(own[sound.RATE * 5 : sound.RATE * 9]) == pytest.approx(300, abs=1)
    # Asked for by a player far ahead of what is heard: not held back.
    talks.post("/api/voices/state", json={"url": url("Talks/One.mp3"), "ask": ",0,fr"})
    late = talks.get(
        url("Talks/One.mp3", "voiced.wav"), headers={"Range": "bytes=3000000-3000999"}
    )
    assert late.status_code == 206 and late.content == plain.content[3000000:3001000]
    dub = url("Talks/One.mp3", "voiced.wav") + "&ask=fr,0,"
    read(talks, "Talks/One.mp3", ask="fr,0,fr")
    heard = _pcm(talks.get(dub).content)
    assert len(heard) == len(own)
    assert _tone(heard[sound.RATE * 5 : sound.RATE * 9]) == pytest.approx(440, abs=1)


def test_the_page_is_told_which_lines_went_out_without_the_dub(talks, monkeypatch):
    dub = url("Talks/One.mp3", "voiced.wav") + "&ask=fr,0,"
    read(talks, "Talks/One.mp3", ask="fr,0,")

    def late():
        said = read(talks, "Talks/One.mp3", ask="fr,0,", position=0)["speech"]
        assert said and all(p["dub"] for p in said)
        return [p["late"] for p in said]

    assert not any(late())
    with monkeypatch.context() as m:  # not made yet
        m.setattr(sound.Take, "window", lambda *a: None)
        sound.WANTS.clear()
        talks.get(dub)
    assert all(late())
    # Sent again from the second line on, now with it.
    talks.get(dub, headers={"Range": f"bytes={44 + sound.RATE * 4 * 4}-"})
    first, *others = late()
    assert first and not any(others)


def test_how_loud_a_file_is_is_kept(talks):
    path = "Talks/Two.mp3"
    shape = asked(talks, "shape", path)["shape"]
    assert len(shape) == 2 * listen.POINTS and set(shape) <= set("0123456789")
    kept = list((sound.config_dir() / "voices" / "shapes").iterdir())
    assert json.loads(kept[0].read_text()) == shape


def test_nothing_is_said_of_a_private_file_while_locked(c, tmp_path):
    root = tmp_path / "zebra_secret_folder"
    _talk(root / "In" / "Zebra Talk.mp3", 2)
    _session(c)
    s = _add_public(c, root)
    r = c.post(f"/api/storages/{s['id']}/private")
    assert r.status_code == 200, r.text
    asks = [
        ("voices/lines", {"path": "In/Zebra Talk.mp3"}),
        ("voices/ribbons", {"path": "In"}),
        ("voices/search", {"path": "", "q": "line"}),
        ("voices/shape", {"path": "In/Zebra Talk.mp3"}),
        ("downloaded/voiced.wav", {"path": "In/Zebra Talk.mp3"}),
    ]
    for what, params in asks:
        r = c.get(f"/api/{what}", params={"storage": s["id"], **params})
        assert r.status_code == 200, (what, r.text)
        assert r.headers["cache-control"] == "no-store"
    assert not (sound.config_dir() / "voices" / "shapes").exists()
    c.post("/api/private/lock")
    for what, params in asks:
        r = c.get(f"/api/{what}", params={"storage": s["id"], **params})
        assert r.status_code == 404, (what, r.text)
    # The same as a storage that never was.
    r = c.get("/api/voices/ribbons", params={"storage": "nope", "path": ""})
    assert r.status_code == 404


def test_a_screen_is_sent_the_file_or_its_dub_never_a_picture(talks):
    def plan(screen, path="Talks/One.mp3", ask=""):
        body = {"url": url(path), "screen": screen, "ai": ask}
        r = talks.post("/api/media/plan", json=body)
        assert r.status_code == 200, r.text
        return r.json()

    for screen in ("chromecast", "dlna"):
        found = plan(screen)
        assert found["url"] == url("Talks/One.mp3")
        assert (found["kind"], found["mime"]) == ("audio", "audio/mpeg")
        assert (found["mode"], found["untouched"]) == ("untouched", None)
        assert found["duration"] == pytest.approx(SECONDS, abs=0.2)
        # Subtitles alone change nothing of what is heard.
        assert plan(screen, ask=",0,fr")["url"] == found["url"]
        dub = plan(screen, ask="fr,0,")
        assert dub["mime"] == "audio/wav" and dub["untouched"]["url"] == found["url"]
        assert talks.head(dub["url"]).headers["content-type"] == "audio/wav"
        assert int(talks.head(dub["url"]).headers["content-length"]) > 3_000_000


def test_a_sound_a_tv_may_not_know_is_sent_as_wav(talks, tmp_path):
    _talk(tmp_path / "library" / "Talks" / "Four.opus", 2)
    downloaded.invalidate()
    body = {"url": url("Talks/Four.opus")}
    at = {
        screen: talks.post("/api/media/plan", json=body | {"screen": screen}).json()
        for screen in ("chromecast", "dlna")
    }
    assert at["chromecast"]["mime"] == "audio/ogg"
    assert at["dlna"]["mime"] == "audio/wav" and at["dlna"]["untouched"] is None


def test_a_tv_is_told_it_is_sound_and_its_dub_changes_in_place(talks, monkeypatch):
    tv = FakeTv("127.0.0.1", port=0, ssdp=False)
    try:
        talks.app.state.dlna_renderers = {"tv": tv.location}
        monkeypatch.setattr(cast, "_local_ip_for", lambda host: "127.0.0.1")
        body = {"renderer_udn": "tv", "proxy_url": url("Talks/One.mp3"), "title": "One"}
        r = talks.post("/api/cast/dlna/play", json=body)
        assert r.status_code == 200, r.text
        assert "object.item.audioItem.musicTrack" in tv.metadata
        assert "audio/mpeg" in tv.metadata and 'duration="0:00:20' in tv.metadata
        status = talks.get("/api/cast/dlna/status").json()
        assert status["media"] == url("Talks/One.mp3")
        change = {"id": "dlna", "ai": "fr,0,"}
        assert talks.post("/api/cast/live", json=change).json()["restarted"] is True
        assert "voiced.wav" in tv.uri and "ask=fr%2C0%2C" in tv.uri
        assert "audio/wav" in tv.metadata
    finally:
        tv.close()


def test_a_private_sound_goes_to_a_tv_only_with_its_pass(c, tmp_path):
    root = tmp_path / "zebra_secret_folder"
    _talk(root / "Zebra Talk.mp3", 2)
    _session(c)
    s = _add_public(c, root)
    assert c.post(f"/api/storages/{s['id']}/private").status_code == 200
    file = url(f"{s['id']}:Zebra Talk.mp3")
    body = {"url": file, "screen": "chromecast"}
    assert c.post("/api/media/plan", json=body).status_code == 403
    r = c.post("/api/private/cast", json={"url": file, "passphrase": PASS})
    pt = r.json()["pt"]
    found = c.post("/api/media/plan", json=body | {"url": f"{file}&pt={pt}"}).json()
    tv = TestClient(c.app)  # it has no session
    assert tv.get(found["url"]).status_code == 200
    c.post("/api/private/lock")
    # A TV that began goes on reading it, dubbed or not.
    assert tv.get(found["url"]).status_code == 200
    assert tv.head(found["url"].replace("/file?", "/voiced.wav?")).status_code == 200
    assert c.get(file).status_code == 404
