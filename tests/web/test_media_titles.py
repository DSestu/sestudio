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
