from __future__ import annotations

import base64
import hashlib
import json
import os
import re

import pytest
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from pytest_httpx import HTTPXMock

from sestudio.sites import SiteError, StreamCandidate
from sestudio.sites.bflix import (
    API,
    DEFAULT_SECRET,
    SERVERS,
    TMDB,
    BflixSite,
    title_url,
)
from tests.sites.contract import SiteContractMixin

SHOW = {
    "id": 1399,
    "name": "Game of Thrones",
    "first_air_date": "2011-04-17",
    "poster_path": "/got.jpg",
    "seasons": [
        {"season_number": 0, "episode_count": 9, "air_date": "2010-12-05"},
        {"season_number": 1, "episode_count": 10, "air_date": "2011-04-17"},
        {
            "season_number": 2,
            "episode_count": 10,
            "air_date": "2012-04-01",
            "poster_path": "/s2.jpg",
        },
        {"season_number": 3, "episode_count": 0, "air_date": None},
    ],
}
SEARCH = {
    "results": [
        {
            "id": 550,
            "media_type": "movie",
            "title": "Fight Club",
            "release_date": "1999-10-15",
        },
        {"id": 1399, "media_type": "tv", "name": "Game of Thrones"},
        {"id": 7, "media_type": "person", "name": "Someone"},
        {
            "id": 9,
            "media_type": "movie",
            "title": "Unreleased",
            "release_date": "2999-01-01",
        },
    ]
}


MASTER = "#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=1\nlow.m3u8\n"


def _tmdb(path: str) -> re.Pattern[str]:
    return re.compile(re.escape(f"{TMDB}/{path}") + r"\?.*")


def _vidnest(path: str) -> re.Pattern[str]:
    return re.compile(re.escape(f"{API}/{path}") + r"\?_n=[\w-]+$")


def _sealed(plain: object, secret: str = DEFAULT_SECRET) -> dict[str, object]:
    """A vidnest v2 answer, encrypted the way its API does."""
    nonce, iv = "abc", os.urandom(12)
    key = hashlib.sha256(f"{nonce}|{secret}".encode()).digest()
    blob = iv + AESGCM(key).encrypt(iv, json.dumps(plain).encode(), None)
    return {
        "v": 2,
        "n": nonce,
        "d": base64.urlsafe_b64encode(blob).decode().rstrip("="),
    }


@pytest.fixture(autouse=True)
def _key(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("TMDB_API_KEY", "k")


@pytest.fixture()
def site() -> BflixSite:
    return BflixSite()


class TestBflixContract(SiteContractMixin):
    @pytest.fixture()
    def searchable_query(self, httpx_mock: HTTPXMock) -> str:
        httpx_mock.add_response(url=_tmdb("search/multi"), json=SEARCH)
        httpx_mock.add_response(url=_tmdb("tv/1399"), json=SHOW)
        return "thrones"


def test_search_keeps_relevance_order_and_expands_aired_seasons(
    site, httpx_mock: HTTPXMock
):
    httpx_mock.add_response(url=_tmdb("search/multi"), json=SEARCH)
    httpx_mock.add_response(url=_tmdb("tv/1399"), json=SHOW)
    cards = site.search("thrones")
    assert [(c.title, c.season_number, c.is_film) for c in cards] == [
        ("Fight Club", 0, True),
        ("Game of Thrones - Saison 1", 1, False),
        ("Game of Thrones - Saison 2", 2, False),
    ]
    assert cards[0].page_url == "https://bflixs.cx/details.html?id=550&type=movie"
    assert (
        cards[2].page_url == "https://bflixs.cx/details.html?id=1399&type=tv&season=2"
    )
    assert cards[1].poster_url.endswith("/got.jpg")
    assert cards[2].poster_url.endswith("/s2.jpg")
    assert site.owns_url(cards[2].page_url)
    assert (
        site.web_url(cards[2].page_url)
        == "https://bflix.gd/details.html?id=1399&type=tv"
    )
    assert site.owns_url("https://bflix.gd/details?id=1399&type=tv")


def test_fetch_page_lists_aired_episodes_on_every_server(site, httpx_mock: HTTPXMock):
    httpx_mock.add_response(
        url=_tmdb("tv/1399/season/2"),
        json={
            "episodes": [
                {
                    "episode_number": 1,
                    "name": "Le Nord se souvient",
                    "air_date": "2012-04-01",
                },
                {"episode_number": 2, "name": "", "air_date": "2012-04-08"},
                {"episode_number": 3, "name": "Later", "air_date": None},
            ]
        },
    )
    page = site.fetch_page("https://bflixs.cx/details.html?id=1399&type=tv&season=2")
    assert (page.season, page.is_film, page.available_langs) == (2, False, ["vostfr"])
    assert [(e.number, e.title) for e in page.episodes] == [
        (1, "Le Nord se souvient"),
        (2, "Episode 2"),
    ]
    assert page.episodes[1].embed_urls == {s: "tv/1399/2/2" for s in SERVERS}


def test_fetch_page_rejects_foreign_urls(site):
    with pytest.raises(SiteError):
        site.fetch_page("https://bflixs.cx/home")


def _subtitle_lists(httpx_mock: HTTPXMock, v2: list, v1: list) -> None:
    for version, listed in (("v2", v2), ("v1", v1)):
        httpx_mock.add_response(
            url=f"https://sub.vdrk.site/{version}/tv/1399/1/1", json=listed
        )


def test_resolve_decrypts_the_stream_and_merges_subtitles(site, httpx_mock: HTTPXMock):
    httpx_mock.add_response(
        url=_vidnest("allmovies/tv/1399/1/1"),
        json=_sealed(
            {
                "streams": [
                    {"url": "/hls/relative", "type": "hls"},
                    {"url": "https://cdn.test/hindi.m3u8", "language": "Hindi"},
                    {
                        "url": "https://cdn.test/master.m3u8",
                        "language": "English",
                        "headers": {"Referer": "https://moviesapi.to/"},
                    },
                ]
            }
        ),
    )
    _subtitle_lists(
        httpx_mock,
        v2=[
            {"label": "English - English", "file": "https://cache.vdrk.site/en.vtt"},
            {"label": "French - Forced", "file": "https://cache.vdrk.site/signs.vtt"},
            {"label": "Arabic", "file": "https://cache.vdrk.site/ar.vtt"},
        ],
        v1=[
            {"label": "French Hi2", "file": "https://cache.vdrk.site/hi.vtt"},
            {"label": "French3", "file": "https://cache.vdrk.site/fr.vtt"},
            {"label": "English", "file": "https://cache.vdrk.site/en-v1.vtt"},
        ],
    )
    httpx_mock.add_response(url="https://cdn.test/master.m3u8", text=MASTER)
    source = site.resolve_candidate(StreamCandidate("allmovies", "tv/1399/1/1"), {})
    assert (source.url, source.referer, source.provider) == (
        "https://cdn.test/master.m3u8",
        "https://moviesapi.to/",
        "allmovies",
    )
    # Left to ask for: their host is slow, and the video does not wait.
    assert (source.subtitles, source.subtitles_from) == ([], ("bflix", "tv/1399/1/1"))
    # French first and on; v2 wins over v1 for English.
    found = site.with_subtitles(source).subtitles
    assert [(s.lang, s.url, s.default) for s in found] == [
        ("fr", "https://cache.vdrk.site/fr.vtt", True),
        ("en", "https://cache.vdrk.site/en.vtt", False),
    ]


def test_resolve_takes_a_top_level_url_and_survives_subtitle_failures(
    site, httpx_mock: HTTPXMock
):
    httpx_mock.add_response(
        url=_vidnest("flixhq/movie/550"),
        json=_sealed({"status": "success", "url": "https://w.test/hls/x.m3u8"}),
    )
    for version in ("v2", "v1"):
        httpx_mock.add_response(
            url=f"https://sub.vdrk.site/{version}/movie/550",
            status_code=500,
            is_reusable=True,
        )
    httpx_mock.add_response(url="https://w.test/hls/x.m3u8", text=MASTER)
    source = site.resolve_candidate(StreamCandidate("flixhq", "movie/550"), {})
    assert (source.url, source.referer) == (
        "https://w.test/hls/x.m3u8",
        "https://vidnest.fun/",
    )
    assert site.with_subtitles(source).subtitles == []


def test_a_subtitle_list_that_failed_is_asked_for_again(site, httpx_mock: HTTPXMock):
    v2 = "https://sub.vdrk.site/v2/movie/603"
    httpx_mock.add_response(url=v2, status_code=522)
    httpx_mock.add_response(
        url=v2, json=[{"label": "French", "file": "https://cache.vdrk.site/fr.vtt"}]
    )
    httpx_mock.add_response(url="https://sub.vdrk.site/v1/movie/603", json=[])
    assert [s.lang for s in site.subtitles("movie/603")] == ["fr"]


def test_a_rotated_secret_is_reread_from_the_bundle(site, httpx_mock: HTTPXMock):
    secret = "N3wS3cr3tN3wS3cr3tN3wS3cr3tN3wS3cr3t"
    httpx_mock.add_response(
        url=_vidnest("flixhq/movie/550"),
        json=_sealed({"url": "https://w.test/x.m3u8"}, secret),
    )
    httpx_mock.add_response(
        url="https://vidnest.fun/movie/550",
        text='<script src="/_next/static/chunks/a1.js"></script>',
    )
    httpx_mock.add_response(
        url="https://vidnest.fun/_next/static/chunks/a1.js",
        text=f'let r="{secret}",n="{API}";',
    )
    httpx_mock.add_response(url="https://w.test/x.m3u8", text=MASTER)
    source = site.resolve_candidate(StreamCandidate("flixhq", "movie/550"), {})
    assert source.url == "https://w.test/x.m3u8"
    assert site._secret == secret


def test_a_moved_api_host_is_reread_from_the_bundle(site, httpx_mock: HTTPXMock):
    moved = "https://next.vidnest.fun"
    # Cloudflare's "origin unreachable" on the old host.
    httpx_mock.add_response(url=_vidnest("flixhq/movie/550"), status_code=523)
    httpx_mock.add_response(
        url="https://vidnest.fun/movie/550",
        text='<script src="/_next/static/chunks/a1.js"></script>',
    )
    httpx_mock.add_response(
        url="https://vidnest.fun/_next/static/chunks/a1.js",
        text=f'let r="{DEFAULT_SECRET}",n="{moved}";',
    )
    httpx_mock.add_response(
        url=re.compile(re.escape(f"{moved}/flixhq/movie/550") + r"\?_n=[\w-]+$"),
        json=_sealed({"url": "https://w.test/x.m3u8"}),
    )
    httpx_mock.add_response(url="https://w.test/x.m3u8", text=MASTER)
    source = site.resolve_candidate(StreamCandidate("flixhq", "movie/550"), {})
    assert (source.url, site._api) == ("https://w.test/x.m3u8", moved)


def test_a_dead_api_host_the_bundle_still_names_fails_cleanly(
    site, httpx_mock: HTTPXMock
):
    httpx_mock.add_response(url=_vidnest("flixhq/movie/550"), status_code=522)
    httpx_mock.add_response(
        url="https://vidnest.fun/movie/550",
        text='<script src="/_next/static/chunks/a1.js"></script>',
    )
    httpx_mock.add_response(
        url="https://vidnest.fun/_next/static/chunks/a1.js",
        text=f'let r="{DEFAULT_SECRET}",n="{API}";',
    )
    with pytest.raises(SiteError, match="unreachable"):
        site.resolve_candidate(StreamCandidate("flixhq", "movie/550"), {})


def test_a_server_side_502_does_not_reread_the_bundle(site, httpx_mock: HTTPXMock):
    httpx_mock.add_response(url=_vidnest("ophim/movie/550"), status_code=502)
    with pytest.raises(SiteError, match="502"):
        site.resolve_candidate(StreamCandidate("ophim", "movie/550"), {})


def test_a_backend_with_only_dubs_has_no_stream(site, httpx_mock: HTTPXMock):
    httpx_mock.add_response(
        url=_vidnest("allmovies/movie/550"),
        json=_sealed(
            {"streams": [{"url": "https://cdn.test/hi.m3u8", "language": "Hindi"}]}
        ),
    )
    with pytest.raises(SiteError, match="no stream"):
        site.resolve_candidate(StreamCandidate("allmovies", "movie/550"), {})


@pytest.mark.parametrize(
    ("url", "answer", "error"),
    [
        ("https://cdn.test/film.mp4", None, "not a playlist"),
        ("https://cdn.test/master.txt", {"status_code": 404}, "dead master"),
        ("https://cdn.test/master.m3u8", {"status_code": 404}, "dead master"),
        ("https://cdn.test/master.m3u8", {"text": "<html>"}, "dead master"),
    ],
)
def test_a_dead_master_is_refused_so_the_next_server_is_tried(
    site, httpx_mock: HTTPXMock, url, answer, error
):
    httpx_mock.add_response(url=_vidnest("yflix/movie/550"), json=_sealed({"url": url}))
    if answer is not None:
        httpx_mock.add_response(url=url, **answer)
    with pytest.raises(SiteError, match=error):
        site.resolve_candidate(StreamCandidate("yflix", "movie/550"), {})


def test_without_a_tmdb_key_search_says_so(site, monkeypatch: pytest.MonkeyPatch):
    monkeypatch.setattr("sestudio.sites.bflix.tmdb_key", lambda: "")
    with pytest.raises(SiteError, match="TMDB API key"):
        site.search("anything")


def test_discover_cards_open_on_bflix_and_skip_unreleased(
    site, monkeypatch: pytest.MonkeyPatch
):
    def light(tmdb_id: int, kind: str, day: str) -> dict[str, object]:
        return {
            "tmdb_id": tmdb_id,
            "kind": kind,
            "title": f"T{tmdb_id}",
            "year": int(day[:4]) if day else 0,
            "release_date": day,
            "rating": 7.0,
            "poster_url": "",
            "overview": "",
            "genre_ids": [],
        }

    seen: dict[str, object] = {}

    def discover(kind: str, *args: object) -> dict[str, object]:
        seen["to_date"] = args[6]
        return {
            "results": [
                light(1399, "tv", "2011-04-17"),
                light(9, "tv", "2999-01-01"),
                light(8, "tv", ""),
            ],
            "page": 1,
            "total_pages": 1,
        }

    monkeypatch.setattr("sestudio.tmdb.genres", lambda kind: [])
    monkeypatch.setattr("sestudio.tmdb.discover", discover)
    # Its own filters, not TMDB's: those are only for the TMDB page.
    assert [f.key for f in site.schema({})] == [
        "kind",
        "sort",
        "genres",
        "years",
        "score",
        "votes",
    ]
    got = site.discover({"kind": "tv", "release": "upcoming"}, 1)
    # Upcoming is never asked of TMDB: nothing unreleased plays.
    assert seen["to_date"]
    [card] = got["cards"]
    assert card["open"]["card"]["page_url"] == title_url(1399, "tv", 1)
    assert card["open"]["card"]["source"] == "bflix"
    assert card["open"]["card"]["season_number"] == 1


def test_yflix_s_master_txt_is_a_playlist(httpx_mock: HTTPXMock, site: BflixSite):
    url = "https://cdn.test/a/master.txt"
    httpx_mock.add_response(url=_vidnest("yflix/movie/550"), json=_sealed({"url": url}))
    httpx_mock.add_response(url=url, text=MASTER)
    httpx_mock.add_response(is_reusable=True, is_optional=True, json=[])
    assert site.resolve_candidate(StreamCandidate("yflix", "movie/550"), {}).url == url


def test_refresh_follows_the_site_to_its_new_domain(site, httpx_mock: HTTPXMock):
    httpx_mock.add_response(
        url="https://bflix.gd",
        status_code=301,
        headers={"Location": "https://bflix.new/"},
    )
    httpx_mock.add_response(url="https://bflix.new/", text="<html>")
    httpx_mock.add_response(url="https://bflix.new/home", text="image.tmdb.org")
    site._follow_site()
    assert site.home_url == "https://bflix.new/home"
    saved = "https://bflixs.cx/details.html?id=550&type=movie"
    assert site.web_url(saved) == "https://bflix.new/details.html?id=550&type=movie"
    assert site.owns_url(site.web_url(saved)) and site.owns_url(saved)


def test_a_parked_domain_is_not_the_site(site, httpx_mock: HTTPXMock):
    httpx_mock.add_response(text="bflix is for sale", is_reusable=True)
    site._follow_site()
    assert site.home_url == "https://bflix.gd/home"


def test_primesrc_plays_its_original_stream(site, httpx_mock: HTTPXMock):
    url = "https://w.test/hls/prime.m3u8"
    httpx_mock.add_response(
        url=_vidnest("primesrc/movie/550"),
        json=_sealed({"streams": [{"url": url, "language": "Original"}]}),
    )
    httpx_mock.add_response(url=url, text=MASTER)
    source = site.resolve_candidate(StreamCandidate("primesrc", "movie/550"), {})
    assert source.url == url
