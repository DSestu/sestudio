"""Which film or show a title is, asked once and only believed when sure
(docs/SPEC-media.md §4)."""

from __future__ import annotations

import json
import time

import httpx
import pytest

from sestudio import identify, library, tmdb
from sestudio.identify import Asked, best, look_up


def film(title: str, year: int, votes: int = 500, original: str = "", **more) -> dict:
    return {
        "id": year,
        "title": title,
        "original_title": original or title,
        "release_date": f"{year}-05-01",
        "vote_count": votes,
        "vote_average": 7.25,
        "genre_ids": [18, 99999],
        "poster_path": "/p.jpg",
        **more,
    }


@pytest.mark.parametrize(
    ("results", "name", "year", "found"),
    [
        # The French name, the original one, whatever the accents.
        ([film("Là-haut", 2009, original="Up")], "la haut", 0, 2009),
        ([film("Walkyrie", 2008, original="Valkyrie")], "Valkyrie", 0, 2008),
        # Not the first hit, which is only close.
        ([film("Keeping Up", 2001), film("Up", 2009)], "Up", 0, 2009),
        ([film("Matrix Reloaded", 2003)], "Matrix", 0, None),
        # A year that disagrees is another film; one off is a release abroad.
        ([film("Dune", 1984), film("Dune", 2021)], "Dune", 2021, 2021),
        ([film("Mine", 2017)], "Mine", 2016, 2017),
        ([film("Mine", 2019)], "Mine", 2016, None),
        # Namesakes and no year: the one meant is far better known, or it is unsure.
        ([film("Halloween", 1978, 6000), film("Halloween", 2007, 2500)], "Halloween", 0, None),
        ([film("Titanic", 1997, 26000), film("Titanic", 1953, 200)], "Titanic", 0, 1997),
        ([film("Garrison", 2008, 3)], "Garrison", 0, None),
        ([film("Broke", 2025, 3)], "Broke", 2025, 2025),
        # "X 2" is the film TMDB calls "X 2 : the subtitle".
        ([film("Transformers 2 : La Revanche", 2009)], "Transformers 2", 0, 2009),
        ([film("Alien : Romulus", 2024)], "Alien", 0, None),
        ([], "Anything", 0, None),
    ],
)  # fmt: skip
def test_only_a_sure_match_counts(results, name, year, found):
    match = best(results, name, year)
    assert (match and match["id"]) == found


@pytest.fixture()
def asked(tmp_path, monkeypatch):
    """TMDB as this list of films, and what it was asked."""
    monkeypatch.setenv("SESTUDIO_DB", str(tmp_path / "library.db"))
    monkeypatch.setenv("SESTUDIO_CONFIG", str(tmp_path / "config.json"))
    monkeypatch.setenv("TMDB_API_KEY", "k")
    library.reset_connection()
    monkeypatch.setattr(identify, "_not_before", 0.0)
    monkeypatch.setattr(tmdb, "genres", lambda kind: [{"id": 18, "name": "Drame"}])
    films = [film("La Mort dans la peau", 2004), film("Harry Potter et la Coupe", 2005)]
    calls: list[tuple[str, str]] = []

    def answer(client, kind, query, language):
        calls.append((query, language))
        return films

    monkeypatch.setattr(tmdb, "search_page", answer)
    yield calls
    library.reset_connection()


def settle():
    for _ in range(500):
        if not identify.pending():
            return
        time.sleep(0.01)
    raise AssertionError("still asking")


def test_a_title_is_asked_once_and_so_is_a_miss(asked):
    titles = [Asked("movie", "la mort dans la peau"), Asked("movie", "Nobody Knows It")]
    identify.fill(titles)
    settle()
    known = identify.known()
    assert known[titles[0].key] == {
        "id": 2004,
        "kind": "movie",
        "title": "La Mort dans la peau",
        "original": "La Mort dans la peau",
        "year": 2004,
        "poster": "https://image.tmdb.org/t/p/w342/p.jpg",
        "rating": 7.2,
        "genres": ["Drame"],
    }
    assert known[titles[1].key] is None
    before = len(asked)
    identify.fill(titles)
    settle()
    assert len(asked) == before

    # A miss is asked again a month later; what was found is not.
    with library.tx() as conn:
        conn.execute("UPDATE media_titles SET asked = 0")
    asked.clear()
    identify.fill(titles)
    settle()
    assert {q for q, _ in asked} == {"Nobody Knows It"}


def test_the_number_and_the_series_in_front_are_let_go(asked):
    for name, year in (
        ("Jason Bourne 2 - La mort dans la peau", 2004),
        ("Harry Potter 4 et la Coupe", 2005),
    ):
        found = look_up(httpx.Client(), Asked("movie", name))
        assert found and found["year"] == year


def test_tmdb_failing_is_not_a_miss(asked, monkeypatch):
    def down(*_):
        raise httpx.ConnectError("no")

    monkeypatch.setattr(tmdb, "search_page", down)
    title = Asked("movie", "la mort dans la peau")
    identify.fill([title])
    settle()
    assert identify.known() == {}
    # It is left alone for a while, then asked again.
    assert identify._not_before > time.monotonic()


def test_without_a_key_nothing_is_asked(asked, monkeypatch):
    monkeypatch.setattr(identify, "tmdb_key", lambda: "")
    identify.fill([Asked("movie", "la mort dans la peau")])
    assert identify.pending() == 0 and not asked


def test_the_answer_is_kept_readable(asked):
    identify.keep("movie|x|", {"title": "É"})
    with library.read() as conn:
        (row,) = conn.execute("SELECT meta FROM media_titles").fetchall()
    assert json.loads(row["meta"]) == {"title": "É"}


def test_a_search_gives_that_very_name_first_then_the_best_known(monkeypatch):
    found = {
        "tv": [{"id": 1, "name": "Alpha Beta", "vote_count": 900}],
        "movie": [
            {"id": 2, "title": "Alpha", "vote_count": 5, "release_date": "2001-02-03"},
            {"id": 3, "title": "Alpha Gamma", "vote_count": 50},
        ],
    }
    monkeypatch.setattr(identify, "tmdb_key", lambda: "k")
    monkeypatch.setattr(identify.tmdb, "genres", lambda kind: [])
    monkeypatch.setattr(
        identify.tmdb, "search_page", lambda client, kind, q, lang: found[kind]
    )
    got = identify.search("alpha")
    assert [(m["id"], m["kind"], m["year"]) for m in got] == [
        (2, "movie", 2001),
        (1, "tv", 0),
        (3, "movie", 0),
    ]
