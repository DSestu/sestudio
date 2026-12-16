from __future__ import annotations

import pytest
from pytest_httpx import HTTPXMock

from sestudio.models import StreamSource
from sestudio.providers.base import ProviderError, StreamProvider
from sestudio.sites import build_sites
from sestudio.sites.base import SiteError, StreamCandidate
from sestudio.sites.flemmix import (
    ALERT_URL,
    DECOY_ERROR,
    REDIRECT_URL,
    FlemmixSite,
    domain_from_alert,
    domain_from_redirect,
    h_check_cookie,
    is_flemmix_home,
    parse_flemmix_listing,
    parse_search,
    parse_tabs,
    player_form,
    provider_for_embed,
    request_embed,
    resolve_flemmix_domain,
)
from sestudio.http_client import new_client
from tests.conftest import load_fixture
from tests.sites.contract import SiteContractMixin

BASE = "https://flemmix.bio"
FILM_URL = f"{BASE}/film-en-streaming/37344-clayface.html"
SERIE_URL = f"{BASE}/vf/32002-dune-prophecy-saison-1.html"
SEARCH_URL = f"{BASE}/index.php?controller=ajax&mod=search"
PLAYER_URL = f"{BASE}/ajax_player.php"


def fx(name: str) -> str:
    return load_fixture(f"flemmix/{name}.html")


class TestFlemmixSiteContract(SiteContractMixin):
    @pytest.fixture()
    def site(self) -> FlemmixSite:
        return FlemmixSite(BASE)

    @pytest.fixture()
    def searchable_query(self, httpx_mock: HTTPXMock) -> str:
        httpx_mock.add_response(url=f"{BASE}/", method="GET", text=fx("home"))
        httpx_mock.add_response(url=SEARCH_URL, method="POST", text=fx("search"))
        return "dune"


# --- Live domain ----------------------------------------------------------------


def test_home_validation_accepts_flemmix_and_rejects_others():
    assert is_flemmix_home(fx("home"), BASE)
    # Right page, wrong host: a mirror that isn't the canonical domain.
    assert not is_flemmix_home(fx("home"), "https://flemmix.casa")
    assert not is_flemmix_home(fx("parked"), "https://www.flemmix.com")
    assert not is_flemmix_home(fx("clone"), "https://www.flemmix.fr")


def test_alert_page_names_the_live_domain():
    assert domain_from_alert(fx("alerte")) == BASE


def test_redirect_page_hides_the_live_domain():
    assert domain_from_redirect(fx("neuf")) == BASE
    assert domain_from_redirect("<html></html>") is None


def test_domain_kept_when_current_still_answers(httpx_mock: HTTPXMock):
    httpx_mock.add_response(url=f"{BASE}/", text=fx("home"))
    assert resolve_flemmix_domain(BASE) == BASE


def test_domain_falls_back_to_alert_page(httpx_mock: HTTPXMock):
    httpx_mock.add_response(url="https://flemmix.casa/", text=fx("parked"))
    httpx_mock.add_response(url=ALERT_URL, text=fx("alerte"))
    httpx_mock.add_response(url=f"{BASE}/", text=fx("home"))
    assert resolve_flemmix_domain("https://flemmix.casa") == BASE


def test_domain_falls_back_to_redirect_page(httpx_mock: HTTPXMock):
    httpx_mock.add_response(url="https://flemmix.casa/", status_code=404)
    httpx_mock.add_response(url=ALERT_URL, text="<html>maintenance</html>")
    httpx_mock.add_response(url=REDIRECT_URL, text=fx("neuf"))
    httpx_mock.add_response(url=f"{BASE}/", text=fx("home"))
    assert resolve_flemmix_domain("https://flemmix.casa") == BASE


def test_domain_kept_when_nothing_validates(httpx_mock: HTTPXMock):
    httpx_mock.add_response(url="https://flemmix.casa/", status_code=404)
    httpx_mock.add_response(url=ALERT_URL, status_code=500)
    httpx_mock.add_response(url=REDIRECT_URL, status_code=500)
    assert resolve_flemmix_domain("https://flemmix.casa") == "https://flemmix.casa"


# --- Player tokens --------------------------------------------------------------


def test_player_form_runs_the_pages_own_signer():
    v = parse_tabs(fx("film"))[1][(1, "vf")][0].v
    form = player_form(fx("film"), v, "flemmix.bio")
    # Reference computed by running the fixture's own _sg() in node.
    assert form == {
        "v": v,
        "k": "e8365874016aadd1",
        "b": "1",
        "s": "61bcaa60",
        "t": "1",
    }


def test_player_form_handles_the_obfuscated_signer():
    # Names and arithmetic rotate per page (2026-12); taken from a live page,
    # whose signature the server accepted with a real embed.
    form = player_form(fx("guard-obfuscated"), "fx1_x", "flemmix.channel")
    assert form["b"] == "1" and form["t"] == "1" and form["k"]
    assert len(form["s"]) == 8 and int(form["s"], 16) >= 0


def test_player_form_flags_a_changed_script():
    with pytest.raises(SiteError, match="player script changed"):
        player_form("<html></html>", "fx1_v", "flemmix.bio")


def test_request_embed_posts_the_signed_form(httpx_mock: HTTPXMock):
    httpx_mock.add_response(url=PLAYER_URL, json={"u": "https://voe.example/e/x"})
    with new_client() as client:
        url = request_embed(client, BASE, FILM_URL, {"v": "fx1_v", "s": "ab", "b": "1"})
    assert url == "https://voe.example/e/x"
    body = httpx_mock.get_requests()[0].content.decode()
    assert body == "v=fx1_v&s=ab&b=1"


# --- Pages ----------------------------------------------------------------------


def test_search_results_skip_upcoming_titles():
    cards = parse_search(fx("search"), BASE)
    titles = [c.title for c in cards]
    assert "Dune (2021)" in titles and "Dune : Prophecy - Saison 1" in titles
    assert not any("films-prochainement" in c.page_url for c in cards)
    prophecy = next(c for c in cards if c.title.startswith("Dune : Prophecy"))
    assert (prophecy.is_film, prophecy.season_number, prophecy.series_name) == (
        False,
        1,
        "Dune : Prophecy",
    )
    assert all(c.poster_url.startswith(BASE) for c in cards)


def test_search_sets_the_h_check_cookie(httpx_mock: HTTPXMock):
    assert h_check_cookie(fx("home")) == "25"
    httpx_mock.add_response(url=f"{BASE}/", method="GET", text=fx("home"))
    httpx_mock.add_response(url=SEARCH_URL, method="POST", text=fx("search"))
    FlemmixSite(BASE).search("dune")
    assert "h_check=25" in httpx_mock.get_requests()[1].headers["cookie"]


def test_film_page_lists_named_vf_hosters(httpx_mock: HTTPXMock):
    httpx_mock.add_response(url=FILM_URL, text=fx("film"))
    page = FlemmixSite(BASE).fetch_page(FILM_URL)
    assert page.is_film and page.season == 0
    assert page.available_langs == ["vf", "vostfr"]
    (ep,) = page.episodes
    assert ep.title == "Clayface"
    # Hosters without a resolver (DdStream, Save, Filelions, Fire) are left out.
    assert list(ep.embed_urls) == ["filmoon", "voe", "luluvid", "uqload"]
    assert ep.embed_urls["voe"] == f"{FILM_URL}#fx=vf:1:1"


def test_series_page_lists_episodes(httpx_mock: HTTPXMock):
    httpx_mock.add_response(url=SERIE_URL, text=fx("serie"))
    page = FlemmixSite(BASE).fetch_page(SERIE_URL)
    assert not page.is_film and page.season == 1
    assert [e.number for e in page.episodes] == [1, 2, 3, 4, 5, 6]
    assert list(page.episodes[0].embed_urls) == ["lecteur1", "lecteur2", "lecteur3"]


def test_old_domain_links_route_here_and_move_to_the_live_one():
    site = FlemmixSite(BASE)
    old = "https://flemmix.casa/vf/32002-dune-prophecy-saison-1.html"
    assert site.owns_url(old)
    assert not site.owns_url("https://fstream.top/x.html")
    assert site._live(old) == SERIE_URL


def test_embed_hosts_map_to_resolvers():
    assert provider_for_embed("https://vidara.to/e/x") == "filmoon"
    assert provider_for_embed("https://uqload.vc/embed-x.html") == "uqload"
    assert provider_for_embed("https://loritrainingstate.com/e/x") == "voe"
    assert provider_for_embed("https://playmogo.com/e/x") is None


# --- Playback -------------------------------------------------------------------


class _Resolver(StreamProvider):
    def __init__(self, error: str | None = None) -> None:
        self.error = error
        self.calls: list[str] = []

    def get_stream_url(self, embed_url: str) -> StreamSource:
        self.calls.append(embed_url)
        if self.error:
            raise ProviderError(self.error)
        return StreamSource(
            url="https://cdn.example/master.m3u8", referer="", provider="x"
        )


def test_play_trades_the_token_then_resolves(httpx_mock: HTTPXMock):
    httpx_mock.add_response(url=FILM_URL, text=fx("film"))
    httpx_mock.add_response(
        url=PLAYER_URL, json={"u": "https://loritrainingstate.com/e/x"}
    )
    voe = _Resolver()
    src = FlemmixSite(BASE).resolve_candidate(
        StreamCandidate("voe", f"{FILM_URL}#fx=vf:1:1"), {"voe": voe}
    )
    assert src.url == "https://cdn.example/master.m3u8"
    assert voe.calls == ["https://loritrainingstate.com/e/x"]


def test_unnamed_tab_picks_its_resolver_from_the_embed_host(httpx_mock: HTTPXMock):
    httpx_mock.add_response(url=SERIE_URL, text=fx("serie"))
    httpx_mock.add_response(url=PLAYER_URL, json={"u": "https://vidara.to/e/x"})
    filmoon = _Resolver()
    FlemmixSite(BASE).resolve_candidate(
        StreamCandidate("lecteur1", f"{SERIE_URL}#fx=vf:1:0"), {"filmoon": filmoon}
    )
    assert filmoon.calls == ["https://vidara.to/e/x"]


def test_decoy_is_retried_once_then_reported(httpx_mock: HTTPXMock):
    for _ in range(2):
        httpx_mock.add_response(url=FILM_URL, text=fx("film"))
        httpx_mock.add_response(
            url=PLAYER_URL, json={"u": "https://loritrainingstate.com/e/x"}
        )
    voe = _Resolver("HTTP 404 fetching VOE embed")
    with pytest.raises(SiteError, match=DECOY_ERROR):
        FlemmixSite(BASE).resolve_candidate(
            StreamCandidate("voe", f"{FILM_URL}#fx=vf:1:1"), {"voe": voe}
        )
    assert len(voe.calls) == 2


def test_registered_in_build_sites():
    assert isinstance(build_sites()["flemmix"], FlemmixSite)


# --- Discover -------------------------------------------------------------------


def test_film_listing_cards():
    found = parse_flemmix_listing(fx("listing"), BASE)
    assert len(found) == 20
    card, _ = found[0]
    assert (card.title, card.is_film, card.year) == ("Clayface", True, 2026)
    assert card.page_url == FILM_URL and card.poster_url.startswith(
        f"{BASE}/checkimg.php"
    )


def test_series_listing_cards():
    found = parse_flemmix_listing(fx("slisting"), BASE)
    card, _ = found[0]
    assert (card.is_film, card.season_number, card.series_name) == (
        False,
        2,
        "Dexter : Resurrection",
    )


def test_discover_lists_a_genre_page(httpx_mock: HTTPXMock):
    url = f"{BASE}/film-en-streaming/action/page/2/"
    httpx_mock.add_response(url=url, method="GET", text=fx("listing"))
    got = FlemmixSite(BASE).discover(
        {"kind": "films", "genre": "/film-en-streaming/action/"}, 2
    )
    assert len(got["cards"]) == 20 and got["has_more"]
    assert httpx_mock.get_requests()[0].url == url


def test_discover_sorts_with_a_dle_form_post(httpx_mock: HTTPXMock):
    httpx_mock.add_response(
        url=f"{BASE}/serie-en-streaming/", method="POST", text=fx("slisting")
    )
    FlemmixSite(BASE).discover({"kind": "series", "sort": "rating"}, 1)
    body = httpx_mock.get_requests()[0].content.decode()
    assert "dlenewssortby=rating" in body


def test_discover_follows_the_live_domain(httpx_mock: HTTPXMock):
    site = FlemmixSite("https://flemmix.casa")
    site.base_url = BASE  # as refresh() would after a move
    httpx_mock.add_response(url=f"{BASE}/film-en-streaming/", text=fx("listing"))
    assert site.discover({"kind": "films"}, 1)["cards"]


def test_schema_offers_genres_lists_and_sorts():
    fields = {f.key: f for f in FlemmixSite(BASE).schema({"kind": "films"})}
    assert {"kind", "sort", "genre", "list"} <= set(fields)
    assert len(fields["genre"].options) == 25  # "All" + 24 genres


def test_listed_in_discover():
    from sestudio.catalogs import build_catalogs

    assert "flemmix" in build_catalogs(build_sites())


def test_player_exchange_goes_through_warp(httpx_mock: HTTPXMock, monkeypatch):
    from sestudio.sites import flemmix

    monkeypatch.setattr("sestudio.warp.proxy_url", lambda: "socks5://127.0.0.1:1")
    seen = []
    real = flemmix.new_client

    def spy(**kwargs):
        seen.append(kwargs.get("proxy"))
        kwargs.pop("proxy", None)  # the mock transport can't dial a SOCKS proxy
        return real(**kwargs)

    monkeypatch.setattr(flemmix, "new_client", spy)
    httpx_mock.add_response(url=FILM_URL, text=fx("film"))
    httpx_mock.add_response(url=PLAYER_URL, json={"u": "https://vidara.to/e/x"})
    FlemmixSite(BASE)._embed_for(f"{FILM_URL}#fx=vf:1:0")
    assert seen == ["socks5://127.0.0.1:1"]
