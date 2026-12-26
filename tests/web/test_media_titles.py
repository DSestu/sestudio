"""The listing says what each title is (docs/SPEC-media.md §4)."""

# ruff: noqa: F401, F811 - the fixtures come from test_private_storages

from __future__ import annotations

import pytest

from sestudio import downloaded, identify
from sestudio.identify import Asked

from .test_private_storages import _disk, _make_private, _session, c, folder

META = {"id": 7, "kind": "movie", "title": "Dune : Deuxième partie", "year": 2024}


@pytest.fixture()
def asked(monkeypatch):
    """What TMDB would be asked about."""
    seen: list[Asked] = []
    monkeypatch.setattr(identify, "fill", lambda titles: seen.extend(titles))
    return seen


def write(root, *paths: str) -> None:
    for path in paths:
        (root / path).parent.mkdir(parents=True, exist_ok=True)
        (root / path).write_bytes(b"VIDEO")
    downloaded.invalidate()


def titles(c) -> dict[str, dict]:
    return {t["series"]: t for t in c.get("/api/downloaded").json()}


def test_titles_get_a_name_a_kind_and_what_tmdb_says(c, tmp_path, asked):
    write(
        tmp_path / "out",
        "Dune.Part.Two.2024.HDRIP.mp4",
        "copy/Dune.Part.Two.2024.1080p.VOSTFR.mkv",
        "Alpha.S01.1080p/Alpha.S01E01.mkv",
        "Alpha.S02.720p/Alpha.S02E01.mkv",
        "rec/La ferme 2025_12_08_16_37_00 - Les champignons.ts",
        "rec/La ferme 2025_12_09_16_37_00 - Les noix.ts",
    )
    got = titles(c)
    one = got["Dune.Part.Two.2024.HDRIP"]
    assert (one["name"], one["year"], one["kind"]) == ("Dune Part Two", 2024, "film")
    assert one["meta"] is None
    # Two copies of a film, two seasons and two recordings are one thing each.
    assert one["show"] == got["Dune.Part.Two.2024.1080p.VOSTFR"]["show"]
    assert got["Alpha.S01.1080p"]["show"] == got["Alpha.S02.720p"]["show"]
    assert got["Alpha.S01.1080p"]["kind"] == "show"
    ferme = [t for t in got.values() if t["name"] == "La ferme"]
    assert {t["kind"] for t in ferme} == {"other"} and len(ferme) == 2
    assert len({t["show"] for t in ferme}) == 1
    assert ferme[0]["files"][0]["recorded"].startswith("2025-12-0")
    assert set(asked) == {
        Asked("movie", "Dune Part Two", 2024),
        Asked("tv", "Alpha"),
        Asked("movie", "La ferme"),
    }

    identify.keep(Asked("movie", "Dune Part Two", 2024).key, META)
    again = titles(c)["Dune.Part.Two.2024.HDRIP"]
    assert again["meta"] == META and again["show"] == "movie:7"


def test_a_numbered_folder_says_what_its_episodes_were(c, tmp_path, asked):
    write(tmp_path / "out", *(f"Show/Show Kai 0{n} - T{n}.mkv" for n in (1, 2, 3)))
    (show,) = titles(c).values()
    assert (show["series"], show["season"], show["kind"]) == ("Show", 1, "show")
    assert [f["was"] for f in show["files"]] == [
        f"Show Kai 0{n} - T{n}|S0|E0" for n in (1, 2, 3)
    ]
    # The watch page opens it under its new name.
    season = c.get("/api/downloaded/season", params={"series": "Show", "season": 1})
    assert [e["title"] for e in season.json()["episodes"]] == ["T1", "T2", "T3"]


def test_a_former_key_several_files_had_is_not_given(c, tmp_path, asked):
    # Read as one show whose every episode was number 0, before.
    write(tmp_path / "out", *(f"V/V 2025_12_0{n}_22_32_00.ts" for n in (1, 2, 3)))
    got = [f for t in titles(c).values() for f in t["files"]]
    assert len(got) == 3 and not any("was" in f for f in got)


def test_another_server_is_told_the_files_as_they_lie(c, tmp_path, asked):
    from sestudio.web.routes import downloaded as route

    write(tmp_path / "out", *(f"Show/Show Kai 0{n} - T{n}.mkv" for n in (1, 2, 3)))
    raw = route._listing(raw=True)
    assert {(t["season"], t["kind"]) for t in raw} == {(0, "video")}
    assert len(raw) == 3 and "said" not in raw[0]


def test_a_private_title_is_named_but_asked_of_nobody(c, folder, tmp_path, asked):
    # What was found while it was public goes when it stops being so.
    film = Asked("movie", "Zebra Heist Secret")
    identify.keep(film.key, {**META, "title": "Zebra Heist Secret"})
    _make_private(c, folder)
    disk = _disk(tmp_path)
    assert b"Zebra Heist" not in disk and b"zebraheist" not in disk
    _session(c)
    asked.clear()
    (one,) = c.get("/api/downloaded").json()
    assert (one["name"], one["private"], one["meta"]) == (film.name, True, None)
    # Nor is an answer about its namesake shown.
    identify.keep(film.key, META)
    assert [t["meta"] for t in c.get("/api/downloaded").json()] == [None]
    assert asked == []


# --- what the user says it is (M4) ----------------------------------------------------

KAI = {"id": 37854, "kind": "tv", "title": "One Piece", "year": 1999}
SHOW = [f"Kai/Saga 0{s}/Kai - 0{n} - T{n}.mkv" for s, n in ((1, 1), (1, 2), (1, 3), (2, 4), (2, 5), (2, 6))]  # fmt: skip


def say(c, paths, said, storage="local", **more):
    items = [{"storage": storage, "path": p} for p in paths]
    return c.post("/api/downloaded/title", json={"items": items, "said": said, **more})


@pytest.fixture()
def tmdb_says(monkeypatch):
    seen = []

    def by_id(kind, tmdb_id):
        seen.append((kind, tmdb_id))
        return {**KAI, "kind": kind} if tmdb_id == KAI["id"] else None

    monkeypatch.setattr(identify, "by_id", by_id)
    return seen


def test_a_folder_said_to_be_a_show_stays_it_and_so_does_what_is_added(
    c, tmp_path, asked, tmdb_says
):
    out = tmp_path / "out"
    write(out, *SHOW, "Other film 2001.mkv")
    resp = say(c, SHOW, "tmdb", id=KAI["id"], name="One Piece Kaï")
    assert resp.json() == {"files": 6}
    asked.clear()
    show = titles(c)["Kai"]
    assert (show["name"], show["meta"]["title"]) == ("One Piece Kaï", "One Piece Kaï")
    assert show["show"] != "tv:37854" and show["fixed"]
    # Its episodes and their former keys are read as before.
    assert [f["number"] for f in show["files"]] == [1, 2, 3, 4, 5, 6]
    assert all(f["was"] for f in show["files"])
    # Not looked up again; the film beside it still is.
    assert {a.name for a in asked} == {"Other film"}

    write(out, "Kai/Saga 03/Kai - 07 - T7.mkv", "Kai/bonus.mkv")
    got = titles(c)
    assert {t["show"] for t in got.values() if t["meta"]} == {show["show"]}
    assert sum(len(t["files"]) for t in got.values() if t["meta"]) == 8
    # Under TMDB's own name it is one card with any other copy of the show.
    say(
        c,
        [f["rel"] for t in got.values() if t["meta"] for f in t["files"]],
        "tmdb",
        id=KAI["id"],
    )
    assert {t["show"] for t in titles(c).values() if t["meta"]} == {"tv:37854"}


def test_kept_as_its_own_show_it_is_asked_of_nobody(c, tmp_path, asked):
    write(tmp_path / "out", *SHOW)
    identify.keep(Asked("tv", "Kai").key, KAI)
    assert titles(c)["Kai"]["meta"] == KAI
    assert say(c, SHOW, "own", name="Mine").status_code == 200
    asked.clear()
    show = titles(c)["Kai"]
    assert (show["name"], show["meta"], show["kind"]) == ("Mine", None, "show")
    assert asked == []
    assert say(c, SHOW, "own", name=" ").status_code == 422


def test_separate_videos_keep_their_progress_and_can_be_put_back(c, tmp_path, asked):
    write(tmp_path / "out", *SHOW)
    before = titles(c)["Kai"]
    say(c, SHOW, "separate")
    apart = c.get("/api/downloaded").json()
    assert len(apart) == 6 and {t["kind"] for t in apart} == {"film"}
    assert len({t["show"] for t in apart}) == 6
    # The key an episode's progress was written under while it was one.
    assert apart[0]["files"][0]["was"].startswith("Kai|S1|E")

    # One of them alone, while its folder says otherwise.
    say(c, SHOW[:1], "auto")
    assert len(titles(c)) == 6
    say(c, SHOW, "auto")
    assert titles(c)["Kai"] == before


def test_one_file_among_others_is_said_alone(c, tmp_path, asked, tmdb_says):
    write(tmp_path / "out", "Films/abc.mkv", "Films/xyz.mkv")
    say(c, ["Films/abc.mkv"], "tmdb", kind="movie", id=KAI["id"])
    got = titles(c)
    assert (got["abc"]["show"], got["abc"]["kind"]) == ("movie:37854", "film")
    assert got["abc"]["meta"]["title"] == "One Piece" and got["xyz"]["meta"] is None
    # The answer goes with the file's record.
    c.put("/api/settings", json={"allow_file_deletion": True})
    c.delete("/api/downloaded/file", params={"path": "Films/abc.mkv"})
    write(tmp_path / "out", "Films/abc.mkv")
    assert titles(c)["abc"]["meta"] is None


def test_what_cannot_be_said(c, tmp_path, asked, tmdb_says):
    write(tmp_path / "out", "abc.mkv")
    assert say(c, ["nothing.mkv"], "separate").status_code == 404
    assert say(c, ["abc.mkv"], "tmdb", id=1).status_code == 404
    assert titles(c)["abc"]["kind"] == "film" and "fixed" not in titles(c)["abc"]


def test_a_private_answer_is_sealed_and_never_looked_up(
    c, folder, tmp_path, asked, tmdb_says
):
    s = _make_private(c, folder)
    asked.clear()
    path = "Zebra Heist/Zebra Heist Secret.mp4"
    answer = {"storage": s["id"], "kind": "movie"}
    assert say(c, [path], "own", name="Zebra Heist Mine", **answer).status_code == 404
    _session(c)
    assert say(c, [path], "tmdb", id=KAI["id"], **answer).status_code == 422
    assert say(c, [path], "own", name="Zebra Heist Mine", **answer).status_code == 200
    (one,) = c.get("/api/downloaded").json()
    assert (one["name"], one["meta"]) == ("Zebra Heist Mine", None)
    assert b"Zebra Heist Mine" not in _disk(tmp_path)
    assert tmdb_says == [] and asked == []


def test_an_answer_goes_private_with_its_storage(c, folder, tmp_path, asked, tmdb_says):
    from sestudio import storage

    from .test_private_storages import _add_public

    s = _add_public(c, folder)
    path = "Zebra Heist/Zebra Heist Secret.mp4"
    say(c, [path], "tmdb", storage=s["id"], kind="movie", id=KAI["id"])
    assert c.get("/api/downloaded").json()[0]["meta"]["title"] == "One Piece"
    _session(c)
    storage.make_private(s["id"])
    (one,) = c.get("/api/downloaded").json()
    assert (one["name"], one["meta"], one["private"]) == ("One Piece", None, True)
    assert b"One Piece" not in _disk(tmp_path)
