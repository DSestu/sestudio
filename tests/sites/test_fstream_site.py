from __future__ import annotations

import pytest
from pytest_httpx import HTTPXMock

from sestudio.sites import build_sites, site_for
from sestudio.sites.base import SiteBusy, SiteError
from sestudio.sites.fstream import FstreamSite
from tests.conftest import load_fixture
from tests.sites.contract import SiteContractMixin

BASE = "https://fs03.lol"
SEASON_URL = f"{BASE}/16676-stargate-sg-1-saison-1-streaming-complet-vf-vostfr.html"

SEARCH_HTML = """
<div class='search-item' onclick="location.href='/16676-stargate-sg-1-saison-1-streaming.html'">
  <div class='search-poster'><img src='https://image.tmdb.org/poster.jpg' alt='x'></div>
  <div class='search-info'><div class='search-title'>Stargate SG-1 - Saison 1 (1997)</div></div>
</div>
"""


class TestFstreamSiteContract(SiteContractMixin):
    @pytest.fixture()
    def site(self) -> FstreamSite:
        return FstreamSite("fstream", "FStream", BASE)

    @pytest.fixture()
    def searchable_query(self, httpx_mock: HTTPXMock) -> str:
        httpx_mock.add_response(url=BASE, method="GET", text="")
        httpx_mock.add_response(
            url=f"{BASE}/engine/ajax/search.php", method="POST", text=SEARCH_HTML
        )
        return "stargate"


def test_build_sites_registers_both_instances():
    sites = build_sites(BASE)
    assert {"fstream", "french-manga"} <= set(sites)
    assert sites["fstream"].base_url == BASE
    assert not sites["fstream"].is_anime
    assert sites["french-manga"].is_anime
    # Both DLE instances keep the historical films folder — no disk migration.
    assert sites["fstream"].films_dirname == "sestudio_films"
    assert sites["french-manga"].films_dirname == "sestudio_films"


def test_fetch_page_returns_langs_in_one_pass(httpx_mock: HTTPXMock):
    httpx_mock.add_response(url=SEASON_URL, text=load_fixture("season_page.html"))
    httpx_mock.add_response(
        url=f"{BASE}/data/eps_16676.txt",
        text=load_fixture("eps_16676.json"),
        headers={"Content-Type": "application/json"},
    )
    site = FstreamSite("fstream", "FStream", BASE)
    page = site.fetch_page(SEASON_URL, lang="vf")
    assert page.season == 1
    assert not page.is_film
    assert len(page.episodes) == 22
    assert "vf" in page.available_langs


def test_anime_instance_marks_cards(httpx_mock: HTTPXMock):
    httpx_mock.add_response(url="https://french-manga.net", method="GET", text="")
    httpx_mock.add_response(
        url="https://french-manga.net/engine/ajax/search.php",
        method="POST",
        text=SEARCH_HTML,
    )
    site = FstreamSite(
        "french-manga", "French-Manga", "https://french-manga.net", is_anime=True
    )
    cards = site.search("stargate")
    assert cards
    assert all(c.source == "french-manga" and c.is_anime for c in cards)


def test_search_falls_back_to_controller_when_search_php_forbidden(
    httpx_mock: HTTPXMock,
):
    httpx_mock.add_response(url=BASE, method="GET", text="")
    httpx_mock.add_response(
        url=f"{BASE}/engine/ajax/search.php", method="POST", status_code=403
    )
    httpx_mock.add_response(
        url=f"{BASE}/engine/ajax/controller.php?mod=search",
        method="POST",
        text=SEARCH_HTML,
    )
    cards = FstreamSite("fstream", "FStream", BASE).search("stargate")
    assert [c.title for c in cards] == ["Stargate SG-1 - Saison 1"]


def test_owns_url_matches_own_host_only():
    site = FstreamSite("fstream", "FStream", BASE)
    assert site.owns_url(f"{BASE}/16676-x.html")
    assert not site.owns_url("https://french-manga.net/123-y.html")
    assert not site.owns_url("")
    anime = FstreamSite("french-manga", "French-Manga", "https://french-manga.net")
    assert anime.owns_url("https://w16.french-manga.net/123-y.html")
    assert not anime.owns_url("https://notfrench-manga.net/123-y.html")


@pytest.mark.parametrize(
    ("source", "url", "expected"),
    [
        # Saved as "fstream", the old default, though the page is French-Manga's.
        ("fstream", "https://w16.french-manga.net/165586-erased.html", "french-manga"),
        # A domain FStream has left since is still FStream's.
        ("fstream", "https://fs16.lol/1-x.html", "fstream"),
        ("fstream", "", "fstream"),
        ("flemmix", "https://w16.french-manga.net/165586-erased.html", "flemmix"),
    ],
)
def test_an_old_fstream_label_gives_way_to_the_site_owning_the_page(
    source, url, expected
):
    assert site_for(build_sites(BASE), source, url).id == expected


LISTING_HTML = """
<div id="dle-content">
  <div class="short"><div class="short-in nl">
    <div class="short-year"><a href="#">2025</a></div>
    <span id="desc-111" style="display:none;">Un flic et son chien.</span>
    <a class="short-poster" href="/index.php?newsid=111"><img src="https://img/111.jpg"></a>
    <div class="short-title">Muzzle: City of Wolves</div>
  </div></div>
  <div class="short"><div class="short-in nl">
    <a class="short-poster" href="/index.php?newsid=222"><img src="https://img/222.jpg"></a>
    <div class="short-title">Lupin - Saison 4</div>
  </div></div>
</div>
<span class="pnext"><a href="/index.php?cstart=2">next</a></span>
"""


def _listing_site() -> FstreamSite:
    return build_sites(BASE)["fstream"]  # type: ignore[return-value]


def test_discover_reads_a_listing_into_openable_cards(httpx_mock: HTTPXMock):
    httpx_mock.add_response(url=BASE, method="GET", text="")
    httpx_mock.add_response(url=f"{BASE}/films/actions/", text=LISTING_HTML)
    got = _listing_site().discover({"kind": "films", "genre": "/films/actions/"}, 1)
    film, series = (c["open"]["card"] for c in got["cards"])
    assert got["has_more"] and got["note"] == ""
    # DLE serves a title under any slug; the parsers need the /N-slug.html form.
    assert film["page_url"] == f"{BASE}/111-muzzle-city-of-wolves.html"
    assert film["is_film"] and film["year"] == 2025 and film["source"] == "fstream"
    assert got["cards"][0]["overview"] == "Un flic et son chien."
    assert (series["series_name"], series["season_number"]) == ("Lupin", 4)
    assert not series["is_film"]


def test_discover_sorts_by_post_and_lets_a_genre_win_over_a_list(
    httpx_mock: HTTPXMock,
):
    httpx_mock.add_response(url=BASE, method="GET", text="")
    httpx_mock.add_response(
        url=f"{BASE}/k-drama-/page/2/", method="POST", text="<div id='dle-content'>"
    )
    got = _listing_site().discover(
        {
            "kind": "series",
            "genre": "/k-drama-/",
            "list": "/s-tv/s-vf/",
            "sort": "title",
        },
        2,
    )
    body = httpx_mock.get_requests()[-1].content.decode()
    assert "dlenewssortby=title" in body and "dledirection=asc" in body
    assert got["cards"] == [] and not got["has_more"]
    assert "Genre only" in got["note"]


def test_discover_past_the_last_page_is_empty(httpx_mock: HTTPXMock):
    httpx_mock.add_response(url=BASE, method="GET", text="")
    httpx_mock.add_response(url=f"{BASE}/films/page/99/", status_code=404)
    got = _listing_site().discover({}, 99)
    assert got["cards"] == [] and not got["has_more"]


def test_schema_lists_the_genres_of_the_chosen_kind():
    site = _listing_site()
    genres = {f.key: f for f in site.schema({"kind": "series"})}["genre"]
    assert {"value": "/k-drama-/", "label": "K-drama"} in genres.options
    assert [f.key for f in build_sites(BASE)["french-manga"].schema({})] == [
        "sort",
        "genre",
        "list",
    ]


# The token of a real fsprotect link, carrying an uqload embed.
FSPROTECT = (
    "https://fsprotect.link/protect/embed.php?t=dXJsOmFIUjBjSE02THk5MWNXeHZZV1F1ZG1NdlpXM"
    "WlaV1F0ZW1zNWFqazRNVzR5YW5kcUxtaDBiV3d8ZFhGc2IyRmt8MTc5NjY4NzIwMnxtUGpHaTBZbW93b2Z"
    "VUUowMUlyaGkxVnhhUzN4US1uV29KME9qRFVhcll3"
)


@pytest.mark.parametrize(
    ("link", "expected"),
    [
        (FSPROTECT, "https://uqload.vc/embed-zk9j981n2jwj.html"),
        ("https://vidzy.org/embed-x.html", "https://vidzy.org/embed-x.html"),
        # Not the token it should carry: passed on for the host to fail on.
        ("https://fsprotect.link/protect/embed.php?t=%%%", None),
        ("https://fsprotect.link/protect/embed.php", None),
    ],
)
def test_fsprotect_links_are_unwrapped_to_the_host_they_carry(link, expected):
    from sestudio.sites.fstream import unwrap

    assert unwrap(link) == (expected or link)


def test_a_wrapped_candidate_reaches_its_host_resolver_unwrapped():
    from sestudio.models import StreamSource
    from sestudio.sites.base import StreamCandidate

    seen: list[str] = []

    class Uqload:
        def get_stream_url(self, url: str) -> StreamSource:
            seen.append(url)
            return StreamSource(url="https://cdn/x.m3u8", referer="", provider="uqload")

    site = FstreamSite("fstream", "FStream", BASE)
    site.resolve_candidate(StreamCandidate("uqload", FSPROTECT), {"uqload": Uqload()})
    assert seen == ["https://uqload.vc/embed-zk9j981n2jwj.html"]


GROUPED_SEARCH_HTML = """
<div class='search-item search-series' onclick='showSeasons(this)' data-seasons='[{&quot;n&quot;:1,&quot;l&quot;:&quot;\\/15108739-loki-saison-1.html&quot;,&quot;p&quot;:&quot;https:\\/\\/img\\/s1.jpg&quot;},{&quot;n&quot;:2,&quot;l&quot;:&quot;\\/15115181-loki-saison-2.html&quot;,&quot;p&quot;:&quot;https:\\/\\/img\\/s2.jpg&quot;}]'>
  <div class='search-poster'><img src='https://img/s1.jpg' alt='Loki'></div>
  <div class='search-info'><div class='search-title'>Loki - série</div></div>
</div>
<div class='search-item' onclick="location.href='/15113232-tori-et-lokita.html'">
  <div class='search-info'><div class='search-title'>Tori et Lokita (2022)</div></div>
</div>
"""


def test_search_expands_a_series_grouped_by_season(httpx_mock: HTTPXMock):
    httpx_mock.add_response(url=BASE, method="GET", text="")
    httpx_mock.add_response(
        url=f"{BASE}/engine/ajax/search.php", method="POST", text=GROUPED_SEARCH_HTML
    )
    cards = FstreamSite("fstream", "FStream", BASE).search("loki")
    assert [(c.series_name, c.season_number, c.newsid) for c in cards] == [
        ("Loki", 1, "15108739"),
        ("Loki", 2, "15115181"),
        ("Tori et Lokita", 0, "15113232"),
    ]
    assert cards[1].poster_url == "https://img/s2.jpg"
    assert cards[1].page_url == f"{BASE}/15115181-loki-saison-2.html"
    assert not cards[0].is_film and cards[2].is_film


STALE = "https://fstream.top"
OTHER = "https://brave.com"  # the landing page also links a browser, an IPTV site...


def _live_site_answers(httpx_mock: HTTPXMock, origin: str = BASE) -> None:
    httpx_mock.add_response(url=origin, method="GET", text="", is_reusable=True)
    httpx_mock.add_response(
        url=f"{origin}/engine/ajax/search.php",
        method="POST",
        text=SEARCH_HTML,
        is_reusable=True,
    )


def _has_no_search(httpx_mock: HTTPXMock, origin: str) -> None:
    httpx_mock.add_response(url=origin, method="GET", text="", is_reusable=True)
    httpx_mock.add_response(
        url=f"{origin}/engine/ajax/search.php",
        method="POST",
        status_code=404,
        is_reusable=True,
    )


def _landing_links(monkeypatch: pytest.MonkeyPatch, *origins: str) -> list[int]:
    """fstream.top links these origins, in this order; counts the lookups."""
    lookups: list[int] = []

    def candidates() -> list[str]:
        lookups.append(1)
        return list(origins)

    monkeypatch.setattr(
        "sestudio.sites.fstream.resolver.live_domain_candidates", candidates
    )
    return lookups


def test_search_moves_to_the_live_domain_when_the_old_one_fails(
    httpx_mock: HTTPXMock, monkeypatch: pytest.MonkeyPatch
):
    _landing_links(monkeypatch, BASE)
    _has_no_search(httpx_mock, STALE)
    _live_site_answers(httpx_mock)
    site = FstreamSite("fstream", "FStream", STALE, rotating=True)

    cards = site.search("stargate")

    assert cards[0].title.startswith("Stargate SG-1")
    assert site.base_url == site.home_url == BASE


def test_a_link_that_is_not_the_site_is_skipped_for_the_one_that_is(
    httpx_mock: HTTPXMock, monkeypatch: pytest.MonkeyPatch
):
    _landing_links(monkeypatch, OTHER, BASE)
    _has_no_search(httpx_mock, OTHER)
    _live_site_answers(httpx_mock)
    site = FstreamSite("fstream", "FStream", STALE, rotating=True)

    site.refresh()

    assert site.base_url == BASE


def test_refresh_moves_nowhere_when_no_link_is_the_site(
    httpx_mock: HTTPXMock, monkeypatch: pytest.MonkeyPatch
):
    _landing_links(monkeypatch, OTHER)
    _has_no_search(httpx_mock, OTHER)
    site = FstreamSite("fstream", "FStream", BASE, rotating=True)

    with pytest.raises(SiteError):
        site.refresh()

    assert site.base_url == BASE
    assert site.web_url(SEASON_URL.replace(BASE, "https://fs02.lol")).startswith(
        "https://fs02.lol/"
    )  # nothing proven yet, so saved URLs stay where they are


def test_saved_pages_on_an_old_domain_open_on_the_live_one(
    httpx_mock: HTTPXMock, monkeypatch: pytest.MonkeyPatch
):
    _landing_links(monkeypatch, BASE)
    _live_site_answers(httpx_mock)
    site = FstreamSite("fstream", "FStream", BASE, rotating=True)
    site.refresh()
    old = SEASON_URL.replace(BASE, "https://fs02.lol") + "?x=1"

    assert site.web_url(old) == SEASON_URL + "?x=1"


def test_failing_requests_look_the_domain_up_once_a_minute_at_most(
    httpx_mock: HTTPXMock, monkeypatch: pytest.MonkeyPatch
):
    lookups = _landing_links(monkeypatch, STALE)
    _has_no_search(httpx_mock, STALE)
    site = FstreamSite("fstream", "FStream", STALE, rotating=True)

    for _ in range(3):
        with pytest.raises(SiteError):
            site.search("stargate")

    assert lookups == [1]


def test_a_site_that_does_not_rotate_never_looks_up_a_domain(
    httpx_mock: HTTPXMock, monkeypatch: pytest.MonkeyPatch
):
    lookups = _landing_links(monkeypatch, BASE)
    _has_no_search(httpx_mock, STALE)
    site = FstreamSite("french-manga", "French-Manga", STALE, is_anime=True)

    site.refresh()
    with pytest.raises(SiteError):
        site.search("naruto")

    assert lookups == [] and site.base_url == STALE


def test_self_test_reports_a_search_that_is_gone(
    httpx_mock: HTTPXMock, monkeypatch: pytest.MonkeyPatch
):
    _landing_links(monkeypatch, STALE)
    _has_no_search(httpx_mock, STALE)
    site = FstreamSite("fstream", "FStream", STALE, rotating=True)

    assert "404" in (site.self_test() or "")


def test_self_test_passes_once_the_site_is_followed(
    httpx_mock: HTTPXMock, monkeypatch: pytest.MonkeyPatch
):
    _landing_links(monkeypatch, BASE)
    _live_site_answers(httpx_mock)
    site = FstreamSite("fstream", "FStream", BASE, rotating=True)

    assert site.self_test() is None


def test_too_many_searches_is_busy_not_broken_and_not_a_move(
    httpx_mock: HTTPXMock, monkeypatch: pytest.MonkeyPatch
):
    lookups = _landing_links(monkeypatch, OTHER)
    httpx_mock.add_response(url=BASE, text="<html></html>", is_reusable=True)
    httpx_mock.add_response(
        url=f"{BASE}/engine/ajax/search.php",
        method="POST",
        status_code=429,
        is_reusable=True,
    )
    site = FstreamSite("fstream", "FStream", BASE, rotating=True)

    with pytest.raises(SiteBusy) as refused:
        site.search("dune")

    assert refused.value.wait == 20
    assert lookups == []
    assert site.self_test() is None
