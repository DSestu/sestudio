from __future__ import annotations

import json
import re
from datetime import date

import httpx
import pytest
from fastapi.testclient import TestClient
from pytest_httpx import HTTPXMock

from sestudio import config, tmdb
from sestudio.catalogs import months_before
from sestudio.web.app import create_app
from sestudio.web.routes import tmdb as tmdb_routes

# Matched as regexes so the query string (api key, language, …) is ignored.
SEARCH = re.compile(r"https://api\.themoviedb\.org/3/search/tv\?.*")
DETAIL = re.compile(r"https://api\.themoviedb\.org/3/tv/42\?.*")
TRENDING = re.compile(r"https://api\.themoviedb\.org/3/trending/all/week\?.*")
DISCOVER = re.compile(r"https://api\.themoviedb\.org/3/discover/movie\?.*")
GENRES = re.compile(r"https://api\.themoviedb\.org/3/genre/movie/list\?.*")
PERSON = re.compile(r"https://api\.themoviedb\.org/3/person/7\?.*")


@pytest.fixture(autouse=True)
def isolated_tmdb(tmp_path, monkeypatch):
    """Point config (and thus the cache) at a temp dir, with a key set."""
    monkeypatch.setenv("SESTUDIO_CONFIG", str(tmp_path / "config.json"))
    monkeypatch.setenv("TMDB_API_KEY", "test-key")
    tmdb.clear_cache()
    yield
    tmdb.clear_cache()


@pytest.fixture()
def client():
    return TestClient(create_app(live_domain="https://fs03.lol"))


def _detail_payload():
    return {
        "id": 42,
        "name": "Dark",
        "overview": "A missing child.",
        "first_air_date": "2017-12-01",
        "vote_average": 8.44,
        "poster_path": "/poster.jpg",
        "backdrop_path": "/back.jpg",
        "genres": [{"name": "Drame"}, {"name": "Science-Fiction"}],
        "vote_count": 5321,
        "created_by": [{"id": 7, "name": "Baran bo Odar"}],
        "credits": {
            "cast": [
                {
                    "id": 11,
                    "name": "Louis H.",
                    "character": "Jonas",
                    "profile_path": "/p.jpg",
                }
            ]
        },
        "recommendations": {
            "results": [
                {
                    "id": 99,
                    "media_type": "tv",
                    "name": "1899",
                    "first_air_date": "2022-11-17",
                    "vote_average": 7.8,
                    "poster_path": "/r.jpg",
                }
            ]
        },
        "videos": {
            "results": [
                {"site": "YouTube", "type": "Trailer", "key": "abc123"},
                {"site": "YouTube", "type": "Teaser", "key": "ignored"},
            ]
        },
    }


def test_enrich_normalises_the_payload(client, httpx_mock: HTTPXMock):
    httpx_mock.add_response(url=SEARCH, json={"results": [{"id": 42, "name": "Dark"}]})
    httpx_mock.add_response(url=DETAIL, json=_detail_payload())

    resp = client.get("/api/tmdb/enrich", params={"title": "Dark", "year": 2017})
    assert resp.status_code == 200
    data = resp.json()
    assert data["tmdb_id"] == 42
    assert data["title"] == "Dark"
    assert data["year"] == 2017
    assert data["rating"] == 8.4  # rounded for display
    assert data["genres"] == ["Drame", "Science-Fiction"]
    assert data["poster_url"].endswith("/w342/poster.jpg")
    assert data["backdrop_url"].endswith("/w1280/back.jpg")
    assert data["cast"][0]["character"] == "Jonas"
    assert data["cast"][0]["id"] == 11
    assert data["vote_count"] == 5321
    assert data["directors"] == [{"id": 7, "name": "Baran bo Odar"}]
    assert data["recommendations"][0]["title"] == "1899"
    assert data["recommendations"][0]["kind"] == "tv"
    assert data["trailer_key"] == "abc123"  # the trailer, not the teaser
    assert data["anime"] is False


@pytest.mark.parametrize(
    ("language", "genre", "anime"),
    [("ja", 16, True), ("cn", 16, True), ("en", 16, False), ("ja", 18, False)],
)
def test_anime_is_animation_in_an_asian_language(language, genre, anime):
    detail = {"original_language": language, "genres": [{"id": genre, "name": "x"}]}
    assert tmdb._normalise(detail, "tv")["anime"] is anime


def test_second_lookup_is_served_from_cache(client, httpx_mock: HTTPXMock):
    httpx_mock.add_response(url=SEARCH, json={"results": [{"id": 42, "name": "Dark"}]})
    httpx_mock.add_response(url=DETAIL, json=_detail_payload())

    first = client.get("/api/tmdb/enrich", params={"title": "Dark", "year": 2017})
    assert first.status_code == 200
    before = len(httpx_mock.get_requests())

    second = client.get("/api/tmdb/enrich", params={"title": "Dark", "year": 2017})
    assert second.json() == first.json()
    # No further TMDB traffic: the cache answered it.
    assert len(httpx_mock.get_requests()) == before


def test_entries_of_older_versions_are_dropped_on_load(client):
    current = f"v{tmdb._CACHE_VERSION}:tv:dark:2017"
    kept = {current: {"tmdb_id": 42}, "tvid:v2: the return": 7}
    path = tmdb._cache_path()
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps({**kept, "v1:tv:dark:2017": {"tmdb_id": 1}}))
    tmdb._memory = None

    assert tmdb._load_disk_cache() == kept


def test_no_match_returns_null_and_is_cached(client, httpx_mock: HTTPXMock):
    # Two empty results: the year-filtered search, then the retry without it.
    httpx_mock.add_response(url=SEARCH, json={"results": []})
    httpx_mock.add_response(url=SEARCH, json={"results": []})

    resp = client.get("/api/tmdb/enrich", params={"title": "Nope", "year": 1999})
    assert resp.status_code == 200
    assert resp.json() is None

    # A cached miss must not hit the API again.
    before = len(httpx_mock.get_requests())
    client.get("/api/tmdb/enrich", params={"title": "Nope", "year": 1999})
    assert len(httpx_mock.get_requests()) == before


def test_year_is_dropped_when_it_finds_nothing(client, httpx_mock: HTTPXMock):
    """A scraped year can be wrong, so a failed search retries without it."""
    httpx_mock.add_response(url=SEARCH, json={"results": []})
    httpx_mock.add_response(url=SEARCH, json={"results": [{"id": 42, "name": "Dark"}]})
    httpx_mock.add_response(url=DETAIL, json=_detail_payload())

    resp = client.get("/api/tmdb/enrich", params={"title": "Dark", "year": 1911})
    assert resp.status_code == 200
    assert resp.json()["tmdb_id"] == 42
    assert "year=1911" in str(httpx_mock.get_requests()[0].url)
    assert "year=" not in str(httpx_mock.get_requests()[1].url)


@pytest.mark.parametrize(
    ("title", "names", "expected"),
    [
        # The exact name wins over the more popular first hit, at any length.
        ("H", ["M*A*S*H", "H"], 1),
        ("Bad Trip", ["The Hangover Part III", "Bad Trip"], 1),
        ("B'TX", ["Other", "B'T X"], 1),
        # A short title takes no other name than one it starts.
        ("Up", ["Keeping Up with the Kardashians", "Shake It Up!"], None),
        ("VF", ["VfB inTeam"], None),
        ("Magi", ["Magi: The Labyrinth of Magic"], 0),
        # A longer one keeps TMDB's first hit, often its translation.
        ("Hero Tales", ["Juushin Enbu"], 0),
        ("Nope", [], None),
    ],
)
def test_best_match(title, names, expected):
    results = [{"id": i, "original_name": name} for i, name in enumerate(names)]
    found = tmdb._best_match(title, results)
    assert (found and found["id"]) == expected


def test_api_error_degrades_to_null(client, httpx_mock: HTTPXMock):
    """TMDB trouble must never break search — enrichment is optional."""
    httpx_mock.add_response(url=SEARCH, status_code=500)
    resp = client.get("/api/tmdb/enrich", params={"title": "Dark"})
    assert resp.status_code == 200
    assert resp.json() is None


def test_without_a_key_the_feature_reports_disabled(client, monkeypatch):
    monkeypatch.delenv("TMDB_API_KEY", raising=False)
    # Release wheels bake in a default key; neutralise it so this covers the
    # genuinely unconfigured case.
    monkeypatch.setattr(config, "_DEFAULT_TMDB_API_KEY", "")
    resp = client.get("/api/tmdb/enrich", params={"title": "Dark"})
    assert resp.status_code == 503


def test_trending_returns_cards(httpx_mock: HTTPXMock):
    httpx_mock.add_response(
        url=TRENDING,
        json={
            "results": [
                {
                    "id": 1,
                    "media_type": "movie",
                    "title": "Film",
                    "release_date": "2024-05-01",
                    "vote_average": 7.25,
                    "poster_path": "/f.jpg",
                },
                {"id": 2, "media_type": "person", "name": "Someone"},
            ]
        },
    )
    cards = tmdb.catalog()
    # People are filtered out — only playable media types are shown.
    assert len(cards) == 1
    assert cards[0] == {
        "tmdb_id": 1,
        "kind": "movie",
        "title": "Film",
        "year": 2024,
        # The day as well as the year, so the client can tell an announced
        # title from a released one.
        "release_date": "2024-05-01",
        "rating": 7.2,
        "poster_url": "https://image.tmdb.org/t/p/w342/f.jpg",
        # Absent upstream rather than omitted here, so the client needn't guard.
        "overview": "",
        "genre_ids": [],
    }


def test_discover_passes_filters_and_returns_cards(httpx_mock: HTTPXMock):
    httpx_mock.add_response(
        url=DISCOVER,
        json={
            "page": 2,
            "total_pages": 40,
            "results": [
                {
                    "id": 3,
                    "title": "Chef d'œuvre",
                    "release_date": "1994-09-14",
                    "vote_average": 8.71,
                    "poster_path": "/c.jpg",
                    "overview": "Un synopsis.",
                    "genre_ids": [18, 80],
                }
            ],
        },
    )
    data = tmdb.discover(
        "movie",
        "vote_average.desc",
        "18,80",
        min_score=4,
        max_score=7,
        min_votes=300,
        page=2,
    )
    assert data["page"] == 2
    assert data["total_pages"] == 40
    assert data["results"][0]["title"] == "Chef d'œuvre"
    # Carried through for the browse list's detail rows, at no extra request.
    assert data["results"][0]["overview"] == "Un synopsis."
    assert data["results"][0]["genre_ids"] == [18, 80]
    sent = str(httpx_mock.get_requests()[0].url)
    assert "sort_by=vote_average.desc" in sent
    assert "with_genres=18%2C80" in sent
    assert "vote_average.gte=4" in sent
    assert "vote_average.lte=7" in sent
    assert "vote_count.gte=300" in sent


def _discover_page():
    return {"page": 1, "total_pages": 1, "results": []}


def test_discover_bounds_release_date_per_media_type(httpx_mock: HTTPXMock):
    """A date window becomes the release-date field of the kind being browsed."""
    httpx_mock.add_response(url=DISCOVER, json=_discover_page())
    tmdb.discover("movie", from_date="2026-07-01", to_date="2026-08-17")
    sent = str(httpx_mock.get_requests()[0].url)
    assert "primary_release_date.gte=2026-07-01" in sent
    assert "primary_release_date.lte=2026-08-17" in sent


def test_discover_dates_series_by_first_air_date(httpx_mock: HTTPXMock):
    httpx_mock.add_response(
        url=re.compile(r"https://api\.themoviedb\.org/3/discover/tv\?.*"),
        json=_discover_page(),
    )
    tmdb.discover("tv", from_date="2026-07-01")
    assert "first_air_date.gte=2026-07-01" in str(httpx_mock.get_requests()[0].url)


def test_discover_drops_malformed_dates(httpx_mock: HTTPXMock):
    """TMDB answers a bad date with an unfiltered page — never forward one."""
    httpx_mock.add_response(url=DISCOVER, json=_discover_page())
    tmdb.discover("movie", from_date="last month", to_date="2026")
    sent = str(httpx_mock.get_requests()[0].url)
    assert "primary_release_date" not in sent


def test_discover_rejects_unknown_sort():
    with pytest.raises(ValueError):
        tmdb.discover("movie", "hackable.desc")


def test_catalogue_maps_generic_filters_onto_tmdb(client, httpx_mock: HTTPXMock):
    """The catalogue speaks generic sorts and a release choice; TMDB gets its
    own per-kind field names."""
    httpx_mock.add_response(
        url=re.compile(r"https://api\.themoviedb\.org/3/genre/tv/list\?.*"),
        json={"genres": [{"id": 18, "name": "Drame"}]},
        is_reusable=True,
    )
    httpx_mock.add_response(
        url=re.compile(r"https://api\.themoviedb\.org/3/discover/tv\?.*"),
        json={
            "page": 1,
            "total_pages": 3,
            "results": [
                {
                    "id": 5,
                    "name": "Série",
                    "genre_ids": [18],
                    "first_air_date": "2999-01-01",
                }
            ],
        },
    )
    resp = client.get(
        "/api/catalogs/tmdb/discover",
        params={
            "kind": "tv",
            "sort": "date.desc",
            "release": "all",
            "years": "1950,2010",
        },
    )
    assert resp.status_code == 200
    data = resp.json()
    assert data["has_more"] is True
    card = data["cards"][0]
    assert card["genres"] == ["Drame"]
    assert card["badge"] == "2999-01-01"
    assert card["open"] == {"search": {"term": "Série", "year": 2999, "film": False}}
    sent = next(
        r for r in httpx_mock.get_requests() if "/discover/" in str(r.url)
    ).url.params
    assert sent["sort_by"] == "first_air_date.desc"
    assert sent["first_air_date.lte"] == "2010-12-31"
    assert sent["first_air_date.gte"] == "1950-01-01"


def _discover_params(client, httpx_mock: HTTPXMock, **params):
    """What TMDB is sent for one page of the catalogue, and the page itself."""
    kind = params.get("kind", "movie").removeprefix("anime-")
    url = re.compile(DISCOVER.pattern.replace("/movie", f"/{kind}"))
    httpx_mock.add_response(url=url, json=_discover_page(), is_reusable=True)
    data = client.get("/api/catalogs/tmdb/discover", params=params).json()
    return httpx_mock.get_requests()[-1].url.params, data


@pytest.mark.parametrize(
    ("params", "floor"),
    [
        # Unfloored, Top rated lists titles rated 10 by a single vote.
        ({"sort": "vote_average.desc"}, "200"),
        ({"sort": "vote_average.asc"}, "200"),
        ({"sort": "vote_average.asc", "years": "last:12"}, "50"),
        ({"sort": "vote_average.desc", "score": "7,10"}, "200"),
        ({"score": "7,10"}, "50"),
        # Good & recent asks for 50, whatever the sort or the kind.
        ({"score": "7,10", "years": "last:12"}, "50"),
        ({"score": "7,10", "years": "last:12", "kind": "tv"}, "50"),
        (
            {"score": "7,10", "years": "last:12", "sort": "vote_average.desc"},
            "50",
        ),
        ({"sort": "popularity.desc"}, None),
        # Nothing upcoming has votes yet.
        ({"sort": "vote_average.desc", "release": "upcoming"}, None),
        # Filters an old link still carries.
        ({"votes": "1000"}, None),
    ],
)
def test_ratings_only_count_with_enough_votes(
    client, httpx_mock: HTTPXMock, params, floor
):
    sent, _ = _discover_params(client, httpx_mock, **params)
    assert sent.get("vote_count.gte") == floor


def test_a_removed_sort_falls_back_to_popular(client, httpx_mock: HTTPXMock):
    sent, _ = _discover_params(client, httpx_mock, sort="vote_count.desc")
    assert sent["sort_by"] == "popularity.desc"


@pytest.mark.parametrize("kind", ["movie", "tv"])
def test_lowest_rated_lists_the_worst_first(client, httpx_mock: HTTPXMock, kind: str):
    sent, _ = _discover_params(client, httpx_mock, kind=kind, sort="vote_average.asc")
    assert sent["sort_by"] == "vote_average.asc"


@pytest.mark.parametrize(
    ("day", "months", "before"),
    [
        (date(2026, 12, 25), 12, date(2025, 12, 25)),
        (date(2026, 2, 10), 3, date(2025, 11, 10)),
        (date(2026, 5, 31), 3, date(2026, 2, 28)),
        (date(2028, 2, 29), 12, date(2027, 2, 28)),
    ],
)
def test_months_before(day, months, before):
    assert months_before(day, months) == before


def test_a_recent_period_ends_today(client, httpx_mock: HTTPXMock):
    today = date.today()
    sent, _ = _discover_params(client, httpx_mock, years="last:12", release="all")
    assert (
        sent["primary_release_date.gte"],
        sent["primary_release_date.lte"],
    ) == (months_before(today, 12).isoformat(), today.isoformat())


@pytest.mark.parametrize(("sent_as", "expected"), [("ko", "ko"), ("xx&y=1", None)])
def test_language_is_the_original_one(client, httpx_mock: HTTPXMock, sent_as, expected):
    sent, _ = _discover_params(client, httpx_mock, language=sent_as)
    assert sent.get("with_original_language") == expected


@pytest.mark.parametrize(
    ("params", "left_out"),
    [
        ({"kind": "tv"}, True),
        ({"kind": "tv", "genres": "18"}, True),
        ({"kind": "tv", "genres": "10767"}, False),
        ({"kind": "tv", "sort": "vote_average.desc"}, False),
        (
            {
                "kind": "tv",
                "sort": "date.desc",
                "years": "last:12",
                "score": "7,10",
            },
            True,
        ),
        ({"kind": "movie"}, False),
    ],
)
def test_daily_shows_are_left_out_of_popular_series(
    client, httpx_mock: HTTPXMock, params, left_out
):
    sent, data = _discover_params(client, httpx_mock, **params)
    assert ("without_genres" in sent) is left_out
    assert bool(data["note"]) is left_out


@pytest.mark.parametrize(
    ("params", "genres", "language", "without"),
    [
        ({"kind": "anime-tv"}, "16", "ja|zh|ko|th|cn", "10762"),
        ({"kind": "anime-movie"}, "16", "ja|zh|ko|th|cn", None),
        ({"kind": "anime-tv", "language": "ko"}, "16", "ko", "10762"),
        # Not a language anime is made in: left over from another type.
        ({"kind": "anime-tv", "language": "fr"}, "16", "ja|zh|ko|th|cn", "10762"),
        # Always all of them: any of these would list films that aren't animated.
        (
            {"kind": "anime-tv", "genres": "18,16,35", "match": "any"},
            "16,18,35",
            "ja|zh|ko|th|cn",
            "10762",
        ),
        ({"kind": "anime-tv", "genres": "10762"}, "16,10762", "ja|zh|ko|th|cn", None),
    ],
)
def test_anime_is_animation_made_in_asia(
    client, httpx_mock: HTTPXMock, params, genres, language, without
):
    sent, data = _discover_params(client, httpx_mock, **params)
    assert sent["with_genres"] == genres
    assert sent["with_original_language"] == language
    assert sent.get("without_genres") == without
    assert "without_keywords" not in sent
    assert bool(data["note"]) is (without is not None)


@pytest.mark.parametrize(
    ("params", "left_out"),
    [
        ({"genres": "16"}, True),
        ({"kind": "tv", "genres": "16"}, True),
        ({"genres": "16", "language": "fr"}, True),
        ({"genres": "16", "language": "ja"}, False),
        ({"genres": "28"}, False),
        ({}, False),
    ],
)
def test_the_animation_genre_leaves_anime_out(
    client, httpx_mock: HTTPXMock, params, left_out
):
    sent, data = _discover_params(client, httpx_mock, **params)
    assert sent.get("without_keywords") == ("210024" if left_out else None)
    assert ("Anime" in data["note"]) is left_out


def test_anime_offers_its_own_genres_and_languages(client, httpx_mock: HTTPXMock):
    httpx_mock.add_response(
        url=GENRES,
        json={
            "genres": [{"id": 16, "name": "Animation"}, {"id": 28, "name": "Action"}]
        },
    )
    resp = client.get(
        "/api/catalogs/tmdb/schema",
        params={"kind": "anime-movie", "genres": "28,18", "sort": "trending"},
    )
    fields = {f["key"]: f for f in resp.json()}
    assert [o["value"] for o in fields["genres"]["options"]] == ["28"]
    assert "match" not in fields
    assert [o["value"] for o in fields["language"]["options"]] == [
        "",
        "ja",
        "zh",
        "ko",
        "th",
    ]
    assert "trending" not in [o["value"] for o in fields["sort"]["options"]]


@pytest.mark.parametrize("english", ["Bloom", "", None])
def test_a_title_in_another_script_takes_its_english_name(
    httpx_mock: HTTPXMock, english
):
    """None: TMDB fails the second request, which must not lose the page."""

    def respond(request):
        french = request.url.params["language"] == "fr-FR"
        if not french and english is None:
            return httpx.Response(500)
        names = ("ブルーム", "Amélie ☆") if french else (english, "Amelie")
        return httpx.Response(
            200, json={"results": [{"id": i, "title": n} for i, n in enumerate(names)]}
        )

    httpx_mock.add_callback(respond, is_reusable=True)
    titles = [r["title"] for r in tmdb.discover("movie")["results"]]
    assert titles == [english or "ブルーム", "Amélie ☆"]


def test_only_unreadable_titles_cost_a_second_request(httpx_mock: HTTPXMock):
    httpx_mock.add_response(url=DISCOVER, json={"results": [{"id": 1, "title": "Ça"}]})
    tmdb.discover("movie")
    assert len(httpx_mock.get_requests()) == 1


@pytest.mark.parametrize(
    ("kind", "total", "label"),
    [
        ("movie", 561, "561 films"),
        ("movie", 1, "1 film"),
        ("movie", 20001, "20,000+ films"),
        ("tv", 1234, "1,234 series"),
    ],
)
def test_a_page_says_how_many_titles_match(
    client, httpx_mock: HTTPXMock, kind, total, label
):
    httpx_mock.add_response(json={**_discover_page(), "total_results": total})
    data = client.get("/api/catalogs/tmdb/discover", params={"kind": kind}).json()
    assert (data["total"], data["total_label"]) == (total, label)


def test_the_schema_offers_the_new_filters(client, httpx_mock: HTTPXMock):
    httpx_mock.add_response(url=GENRES, json={"genres": [{"id": 28, "name": "Action"}]})
    fields = {f["key"]: f for f in client.get("/api/catalogs/tmdb/schema").json()}
    assert list(fields) == [
        "kind",
        "sort",
        "good-recent",
        "genres",
        "years",
        "language",
        "score",
        "release",
    ]
    assert fields["genres"]["common"] == ["28"]  # only genres TMDB still has
    for key, value in fields["good-recent"]["sets"].items():
        assert value in [o["value"] for o in fields[key]["options"]]


@pytest.mark.parametrize(
    ("params", "joined"), [({}, "18|80"), ({"match": "all"}, "18,80")]
)
def test_several_genres_match_any_unless_asked(
    client, httpx_mock: HTTPXMock, params, joined
):
    sent, _ = _discover_params(client, httpx_mock, genres="18,80", **params)
    assert sent["with_genres"] == joined


def test_genre_match_is_offered_from_two_genres(client, httpx_mock: HTTPXMock):
    httpx_mock.add_response(url=GENRES, json={"genres": [{"id": 18, "name": "Drame"}]})

    def keys(genres: str) -> list[str]:
        resp = client.get("/api/catalogs/tmdb/schema", params={"genres": genres})
        return [f["key"] for f in resp.json()]

    assert "match" not in keys("18")
    assert "match" in keys("18,80")


@pytest.mark.parametrize("path", ["discover", "schema", "shelves"])
def test_a_tmdb_outage_is_an_error_not_an_empty_list(
    client, httpx_mock: HTTPXMock, path
):
    httpx_mock.add_response(
        url=re.compile(r"https://api\.themoviedb\.org/3/.*"), status_code=500
    )
    resp = client.get(f"/api/catalogs/tmdb/{path}")
    assert resp.status_code == 502
    # The httpx message would carry the request URL, and the key with it.
    assert resp.json() == {"detail": "TMDB didn't answer"}


def _title(n: int, day: str, name: str = "") -> dict:
    return {
        "id": n,
        "title": name or f"T{n}",
        "name": name or f"T{n}",
        "release_date": day,
        "first_air_date": day,
    }


def _fake_tmdb(httpx_mock: HTTPXMock, total: int = 40, down: str = "") -> None:
    """Answers any list with two titles per page, unless its path has *down*."""

    def respond(request):
        path, q = request.url.path, request.url.params
        if down and down in path:
            return httpx.Response(500)
        if "/genre/" in path:
            ids = [28, 35] if "movie" in path else [80, 18]
            return httpx.Response(
                200, json={"genres": [{"id": i, "name": f"G{i}"} for i in ids]}
            )
        page = int(q.get("page", 1))
        return httpx.Response(
            200,
            json={
                "page": page,
                "total_pages": 9,
                "total_results": total,
                # Later pages hold the sooner titles, and one repeats.
                "results": [
                    _title(page, f"2999-01-{20 - page:02}", f"Z{9 - page}"),
                    _title(page + 1, f"2999-01-{19 - page:02}", f"Z{8 - page}"),
                ],
            },
        )

    httpx_mock.add_callback(respond, is_reusable=True)


@pytest.mark.parametrize(
    ("kind", "genres"),
    [("movie", ["genre-28", "genre-35"]), ("tv", ["genre-80", "genre-18"])],
)
def test_each_kind_has_its_own_shelves(client, httpx_mock: HTTPXMock, kind, genres):
    _fake_tmdb(httpx_mock)
    shelves = client.get(
        "/api/catalogs/tmdb/shelves", params={"kind": kind, "landing": "1"}
    ).json()
    assert [s["id"] for s in shelves] == [
        "good-recent",
        "trending",
        "upcoming",
        *genres,
    ]
    assert all(s["values"]["kind"] == kind for s in shelves)


def test_anime_has_shelves_of_its_own(client, httpx_mock: HTTPXMock):
    _fake_tmdb(httpx_mock)
    shelves = client.get("/api/catalogs/tmdb/shelves?landing=1&kind=anime-tv").json()
    assert [s["id"] for s in shelves] == [
        "good-recent",
        "new",
        "upcoming",
        "chinese",
        "korean",
        "genre-18",
    ]
    assert all(s["values"]["kind"] == "anime-tv" for s in shelves)


@pytest.mark.parametrize("kind", ["movie", "anime-tv"])
def test_see_all_opens_the_shelf_s_own_list(client, httpx_mock: HTTPXMock, kind):
    _fake_tmdb(httpx_mock)
    for shelf in client.get(
        "/api/catalogs/tmdb/shelves", params={"landing": "1", "kind": kind}
    ).json():
        page = client.get("/api/catalogs/tmdb/discover", params=shelf["values"]).json()
        assert page["cards"][: len(shelf["cards"])] == shelf["cards"], shelf["id"]


def test_a_row_outside_discover_keeps_films_and_series_together(
    client, httpx_mock: HTTPXMock
):
    httpx_mock.add_response(url=GENRES, json={"genres": []})
    httpx_mock.add_response(
        url=TRENDING,
        json={"results": [{**_title(1, "2024-01-01"), "media_type": "movie"}]},
    )
    [shelf] = client.get("/api/catalogs/tmdb/shelves").json()
    assert shelf["id"] == "trending"


@pytest.mark.parametrize(
    ("total", "sort", "label"),
    [
        (40, "", "40 films"),
        (900, "", "100 most awaited"),
        # Not an order Coming soon offers.
        (900, "vote_average.desc", "100 most awaited"),
    ],
)
def test_coming_soon_is_the_most_awaited_by_date(
    client, httpx_mock: HTTPXMock, total, sort, label
):
    _fake_tmdb(httpx_mock, total)
    data = client.get(
        "/api/catalogs/tmdb/discover", params={"release": "upcoming", "sort": sort}
    ).json()
    asked = [r for r in httpx_mock.get_requests() if "/discover/" in r.url.path]
    assert {r.url.params["sort_by"] for r in asked} == {"popularity.desc"}
    assert [c["title"] for c in data["cards"]] == ["Z3", "Z4", "Z5", "Z6", "Z7", "Z8"]
    assert all(c["badge"] for c in data["cards"])  # each one dated
    assert (data["total_label"], data["has_more"]) == (label, False)


def test_trending_has_more_pages_and_stands_alone(client, httpx_mock: HTTPXMock):
    _fake_tmdb(httpx_mock)
    data = client.get("/api/catalogs/tmdb/discover?sort=trending&kind=tv&page=2").json()
    sent = httpx_mock.get_requests()[0].url
    assert (sent.path, sent.params["page"]) == ("/3/trending/tv/week", "2")
    assert data["has_more"] is True
    # TMDB cannot filter it: with a filter, it is no longer on offer.
    client.get("/api/catalogs/tmdb/discover?sort=trending&genres=28")
    [sent] = [r.url for r in httpx_mock.get_requests() if "/discover/" in r.url.path]
    assert sent.params["sort_by"] == "popularity.desc"

    def sorts(query: str) -> list[str]:
        fields = client.get(f"/api/catalogs/tmdb/schema?{query}").json()
        return [o["value"] for f in fields if f["key"] == "sort" for o in f["options"]]

    assert "trending" in sorts("sort=trending")
    assert "trending" not in sorts("sort=trending&genres=28")
    assert "trending" not in sorts("")


@pytest.mark.parametrize("query", ["", "?landing=1"])
def test_shelves_that_all_fail_are_an_error_and_not_cached(
    client, httpx_mock: HTTPXMock, query
):
    httpx_mock.add_callback(
        lambda r: (
            httpx.Response(200, json={"genres": []})
            if "/genre/" in r.url.path
            else httpx.Response(500)
        ),
        is_reusable=True,
    )
    assert client.get(f"/api/catalogs/tmdb/shelves{query}").status_code == 502
    assert client.get(f"/api/catalogs/tmdb/shelves{query}").status_code == 502


def test_one_shelf_failing_hides_only_itself(client, httpx_mock: HTTPXMock):
    _fake_tmdb(httpx_mock, down="trending")
    ids = [s["id"] for s in client.get("/api/catalogs/tmdb/shelves?landing=1").json()]
    assert ids == ["good-recent", "upcoming", "genre-28", "genre-35"]


def test_genres_are_cached_per_process(client, httpx_mock: HTTPXMock):
    httpx_mock.add_response(url=GENRES, json={"genres": [{"id": 18, "name": "Drame"}]})
    first = client.get("/api/tmdb/genres", params={"kind": "movie"})
    assert first.json() == [{"id": 18, "name": "Drame"}]
    before = len(httpx_mock.get_requests())
    second = client.get("/api/tmdb/genres", params={"kind": "movie"})
    assert second.json() == first.json()
    assert len(httpx_mock.get_requests()) == before


def test_person_merges_acting_and_directing_credits(client, httpx_mock: HTTPXMock):
    httpx_mock.add_response(
        url=PERSON,
        json={
            "id": 7,
            "name": "Jordan Peele",
            "biography": "Bio.",
            "known_for_department": "Directing",
            "profile_path": "/jp.jpg",
            "birthday": "1979-02-21",
            "combined_credits": {
                "cast": [
                    {
                        "id": 100,
                        "media_type": "movie",
                        "title": "Get Out",
                        "release_date": "2017-02-24",
                        "vote_average": 7.6,
                        "poster_path": "/g.jpg",
                        "character": "Cameo",
                        "popularity": 50,
                    },
                    {"id": 1, "media_type": "person", "name": "filtered"},
                ],
                "crew": [
                    {
                        "id": 100,
                        "media_type": "movie",
                        "title": "Get Out",
                        "release_date": "2017-02-24",
                        "vote_average": 7.6,
                        "poster_path": "/g.jpg",
                        "job": "Director",
                        "popularity": 50,
                    },
                    {
                        "id": 200,
                        "media_type": "movie",
                        "title": "Nope",
                        "release_date": "2022-07-22",
                        "vote_average": 6.9,
                        "poster_path": "/n.jpg",
                        "job": "Director",
                        "popularity": 80,
                    },
                ],
            },
        },
    )
    resp = client.get("/api/tmdb/person/7")
    assert resp.status_code == 200
    data = resp.json()
    assert data["name"] == "Jordan Peele"
    assert data["profile_url"].endswith("/w342/jp.jpg")
    # Deduped: Get Out appears once carrying both roles; sorted by popularity.
    titles = [c["title"] for c in data["credits"]]
    assert titles == ["Nope", "Get Out"]
    get_out = data["credits"][1]
    assert get_out["role"] == "Cameo · Director"
    assert "popularity" not in get_out


PEOPLE = re.compile(r"https://api\.themoviedb\.org/3/search/person\?.*")


def _people_payload():
    return {
        "results": [
            {
                "id": 138,
                "name": "Quentin Tarantino",
                "known_for_department": "Directing",
                "profile_path": "/qt.jpg",
                "known_for": [
                    {"media_type": "movie", "title": "Pulp Fiction"},
                    {"media_type": "tv", "name": "ER"},
                    {"media_type": "person", "name": "ignored"},
                    {"media_type": "movie", "title": "Kill Bill"},
                    {"media_type": "movie", "title": "Fourth Title"},
                ],
            }
        ]
    }


def test_people_search_returns_named_matches(client, httpx_mock: HTTPXMock):
    httpx_mock.add_response(url=PEOPLE, json=_people_payload())
    resp = client.get("/api/tmdb/people?q=tarantino")
    assert resp.status_code == 200
    hit = resp.json()[0]
    assert hit["id"] == 138
    assert hit["name"] == "Quentin Tarantino"
    assert hit["known_for_department"] == "Directing"
    assert hit["profile_url"].endswith("/qt.jpg")


def test_people_search_lists_a_few_titles_to_tell_namesakes_apart(
    client, httpx_mock: HTTPXMock
):
    httpx_mock.add_response(url=PEOPLE, json=_people_payload())
    known = client.get("/api/tmdb/people?q=tarantino").json()[0]["known_for"]
    # Capped at three, and non-title entries are dropped.
    assert known == ["Pulp Fiction", "ER", "Kill Bill"]


def test_blank_people_query_does_not_call_tmdb(client):
    """No mocked response: a request would fail the test."""
    assert client.get("/api/tmdb/people?q=%20").json() == []


def test_people_search_without_a_key_is_503(client, monkeypatch):
    monkeypatch.delenv("TMDB_API_KEY", raising=False)
    monkeypatch.setattr(config, "_DEFAULT_TMDB_API_KEY", "", raising=False)
    assert client.get("/api/tmdb/people?q=tarantino").status_code == 503


def test_people_search_when_tmdb_fails_is_502_not_empty(client, httpx_mock: HTTPXMock):
    httpx_mock.add_response(url=PEOPLE, status_code=500)
    assert client.get("/api/tmdb/people?q=tarantino").status_code == 502


MULTI = re.compile(r"https://api\.themoviedb\.org/3/search/multi\?.*")


def _multi_by_query(found: dict[str, list[dict]]):
    """A search/multi stand-in answering per spelling; anything else finds nothing."""

    def respond(request):
        import httpx

        return httpx.Response(
            200, json={"results": found.get(request.url.params["query"], [])}
        )

    return respond


def test_suggest_finds_the_title_a_typo_meant(client, httpx_mock: HTTPXMock):
    httpx_mock.add_callback(
        _multi_by_query(
            {
                "dune": [
                    {
                        "media_type": "movie",
                        "id": 1,
                        "title": "Dune",
                        "release_date": "2021-09-15",
                        "popularity": 90,
                    },
                    {
                        "media_type": "movie",
                        "id": 2,
                        "title": "Dune",
                        "release_date": "1984-12-14",
                        "popularity": 20,
                    },
                ],
            }
        ),
        url=MULTI,
        is_reusable=True,
    )
    hit = client.get("/api/tmdb/suggest?q=dnue").json()
    assert (hit["title"], hit["year"]) == ("Dune", 2021)


def test_suggest_only_takes_an_exact_title(client, httpx_mock: HTTPXMock):
    """A spelling that merely appears inside a title is no suggestion."""
    httpx_mock.add_callback(
        _multi_by_query(
            {
                "dune": [
                    {
                        "media_type": "movie",
                        "id": 3,
                        "title": "Dune Drifter",
                        "popularity": 5,
                    }
                ]
            }
        ),
        url=MULTI,
        is_reusable=True,
    )
    assert client.get("/api/tmdb/suggest?q=dnue").json() is None


def test_suggest_without_a_key_is_503(client, monkeypatch):
    monkeypatch.delenv("TMDB_API_KEY", raising=False)
    monkeypatch.setattr(config, "_DEFAULT_TMDB_API_KEY", "", raising=False)
    assert client.get("/api/tmdb/suggest?q=dnue").status_code == 503


def test_cache_writes_are_debounced_and_flushed(tmp_path, monkeypatch):
    writes: list[int] = []
    real = tmdb.write_json_atomic

    def counting(*a, **k):
        writes.append(1)
        real(*a, **k)

    monkeypatch.setattr(tmdb, "write_json_atomic", counting)
    monkeypatch.setattr(tmdb, "_FLUSH_EVERY", 3600.0)  # the timer never fires here
    with tmdb._lock:
        for i in range(5):
            tmdb._load_cache()[f"k{i}"] = i
            tmdb._save_cache(tmdb._load_cache())
    assert writes == []
    tmdb.flush_cache()
    tmdb.flush_cache()  # nothing changed since: no second write
    assert writes == [1]
    assert json.loads((tmp_path / "tmdb_cache.json").read_text())["k4"] == 4


STILLS = re.compile(r"https://api\.themoviedb\.org/3/tv/42/season/2\?.*")


@pytest.fixture()
def stills(client):
    tmdb_routes._stills_cache.drop("42/2")
    yield lambda: client.get("/api/tmdb/tv/42/season/2/stills")
    tmdb_routes._stills_cache.drop("42/2")


def test_season_stills_are_by_episode_and_asked_for_once(stills, httpx_mock: HTTPXMock):
    episodes = [
        {"episode_number": 1, "still_path": "/one.jpg"},
        {"episode_number": 2, "still_path": None},
    ]
    httpx_mock.add_response(url=STILLS, json={"episodes": episodes})
    for _ in range(2):
        assert stills().json() == {"1": "https://image.tmdb.org/t/p/w500/one.jpg"}
    assert len(httpx_mock.get_requests()) == 1


def test_season_tmdb_does_not_have_has_no_stills(stills, httpx_mock: HTTPXMock):
    httpx_mock.add_response(url=STILLS, status_code=404)
    assert stills().json() == {}


def test_season_stills_when_tmdb_is_down_are_asked_for_again(
    stills, httpx_mock: HTTPXMock
):
    httpx_mock.add_response(url=STILLS, status_code=500)
    httpx_mock.add_response(url=STILLS, json={"episodes": []})
    assert stills().status_code == 502
    assert stills().status_code == 200


def test_season_stills_without_a_key_are_disabled(stills, monkeypatch):
    monkeypatch.delenv("TMDB_API_KEY", raising=False)
    monkeypatch.setattr(config, "_DEFAULT_TMDB_API_KEY", "")
    assert stills().status_code == 503
