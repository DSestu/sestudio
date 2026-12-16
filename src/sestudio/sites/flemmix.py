"""Flemmix (ex-Wiflix): French films and series on a DLE site whose domain rotates.

Two things set it apart from fstream (see docs/SPEC-flemmix.md):

* The domain moves after ISP blocks. The operator publishes the live one on
  sites under other names: an "address alert" page and a redirect page whose
  target is XOR-hidden. Every candidate is checked before use.
* Player links are opaque tokens. ``POST /ajax_player.php`` turns one into a
  host embed, but only answers with the real one when the request carries the
  page's "not headless" flag (``b=1``) and a signature from an obfuscated inline
  script; otherwise it returns a decoy embed that 404s at the host, with a
  normal 200. The script is run in a JS sandbox rather than reimplemented.
"""

from __future__ import annotations

import base64
import json
import logging
import re
from collections.abc import Callable
from dataclasses import dataclass
from urllib.parse import parse_qsl, urljoin, urlsplit

import httpx
from bs4 import BeautifulSoup, Tag

from sestudio import warp
from sestudio.catalogs import TtlCache
from sestudio.http_client import new_client
from sestudio.models import Episode, SeasonCard, StreamSource
from sestudio.providers.base import ProviderError, StreamProvider
from sestudio.providers.jsdecode import call_script_function
from sestudio.sites.base import ContentSite, PageResult, SiteError, StreamCandidate
from sestudio.sites.dle_catalog import DleCatalog, Kind, Listings

logger = logging.getLogger(__name__)

FLEMMIX_SEED = "https://flemmix.bio"
# The operator's own "address alert" page, linked from flemmix's news page.
ALERT_URL = "https://soutenir-fx.com/alerte/"
# Redirects to a page that hides the live domain as an XOR-ed char array.
REDIRECT_URL = "https://flemmix.studio"
# Earlier domains (the operator's own list), so saved links keep routing here.
FLEMMIX_HOSTS = frozenset(
    {
        "flemmix.bio",
        "flemmix.cafe",
        "flemmix.casa",
        "flemmix.men",
        "flemmix.prof",
        "flemmix.vip",
        "flemmix.wales",
        "wiflix.re",
        "wiflix.red",
    }
)

UA = (
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
    "(KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
)
HEADERS = {"User-Agent": UA, "Accept-Language": "fr-FR,fr;q=0.9"}

# data-n hoster name (lower case) -> host resolver key. Others are skipped.
HOSTER_PROVIDERS = {
    "voe": "voe",
    "vidara": "filmoon",
    "lulutv": "luluvid",
    "uqload": "uqload",
}
# Embed host -> resolver, for tabs the page leaves unnamed ("Lecteur 1").
_HOST_PROVIDERS = (
    ("vidara", "filmoon"),
    ("uqload", "uqload"),
    ("lplaygo", "luluvid"),
    ("luluvid", "luluvid"),
)
# Hosts we have no resolver for; anything else unnamed is a VOE mirror
# (VOE hides behind throwaway domains such as loritrainingstate.com).
_UNSUPPORTED_HOSTS = ("playmogo", "dood", "mixdrop", "morencius", "frstream")

_DECOY_HINTS = ("404", "not found", "expired", "deleted")
DECOY_ERROR = "Flemmix returned a decoy link — anti-bot scheme may have changed"


# --- Live domain --------------------------------------------------------------


def _origin(url: str) -> str:
    parts = urlsplit(url if "://" in url else f"https://{url}")
    return f"{parts.scheme}://{parts.hostname}"


def is_flemmix_home(html: str, origin: str) -> bool:
    """A real Flemmix front page: its template, and a canonical link to itself.
    Parked domains, ad redirects and clones fail one or the other."""
    if "/templates/flemmixnew/" not in html:
        return False
    m = re.search(r'<link rel="canonical" href="([^"]+)"', html)
    return bool(m) and urlsplit(m[1]).hostname == urlsplit(origin).hostname


def domain_from_alert(html: str) -> str | None:
    m = re.search(
        r"Adresse officielle active\s*:\s*<strong>\s*([a-z0-9.-]+\.[a-z]{2,})\s*<",
        html,
        re.I,
    )
    if m:
        return _origin(m[1])
    m = re.search(r'href="(https?://[^"/]+)/?"[^>]*>\s*\S*\s*Entrer sur', html)
    return _origin(m[1]) if m else None


def domain_from_redirect(html: str) -> str | None:
    chars = re.search(r"_d\s*=\s*\[([\d,\s]+)\]", html)
    key = re.search(r"_k\s*=\s*(\d+)", html)
    if not (chars and key):
        return None
    target = "".join(chr(int(c) ^ int(key[1])) for c in chars[1].split(","))
    return _origin(target) if target.startswith("http") else None


def _check(client: httpx.Client, candidate: str) -> str | None:
    try:
        resp = client.get(candidate + "/")
    except httpx.HTTPError:
        return None
    live = _origin(str(resp.url))
    if resp.status_code == 200 and is_flemmix_home(resp.text, live):
        return live
    return None


def resolve_flemmix_domain(current: str) -> str:
    """The live Flemmix origin: the current one if it still answers, else the
    first validated domain from the alert page, then the redirect page.
    Keeps ``current`` when nothing validates."""
    with new_client(headers=HEADERS, follow_redirects=True) as client:

        def from_page(url: str, parse: Callable[[str], str | None]) -> str | None:
            try:
                return parse(client.get(url).text)
            except httpx.HTTPError:
                return None

        sources: list[Callable[[], str | None]] = [
            lambda: current,
            lambda: from_page(ALERT_URL, domain_from_alert),
            lambda: from_page(REDIRECT_URL, domain_from_redirect),
        ]
        for source in sources:
            candidate = source()
            if candidate and (live := _check(client, candidate)):
                return live
    logger.warning("Flemmix: no live domain found, keeping %s", current)
    return current


# --- Player tokens ------------------------------------------------------------


# The page's own XHR signer runs in a bare JS sandbox (see providers/jsdecode.py):
# these are the only browser objects it touches. document.documentElement matters:
# without it the script silently poisons the hash, like it does for bots.
_GUARD_SHIM = (
    "document.documentElement={};"
    f"var navigator={{userAgent:{json.dumps(UA)},webdriver:false}};"
    "window.navigator=navigator;window.addEventListener=function(){};"
    "function XMLHttpRequest(){}"
    "XMLHttpRequest.prototype.open=function(){};"
    "XMLHttpRequest.prototype.send=function(b){this.__body=b;};"
    "window.XMLHttpRequest=XMLHttpRequest;"
)
# The body the page's _resolveToken() sends, before its hook signs it.
_GUARD_CALL = (
    "function __fxBody(v){var x=new XMLHttpRequest();"
    "x.open('POST','/ajax_player.php',true);"
    "x.send('v='+encodeURIComponent(v)+'&k='+encodeURIComponent(window._fx_k||'')"
    "+'&b=1');return x.__body;}"
)


def guard_script(html: str) -> str:
    """The inline script that hooks XMLHttpRequest to sign player requests.
    Its names and arithmetic are re-obfuscated per page, so we run it rather
    than parse it."""
    for script in BeautifulSoup(html, "html.parser").find_all("script"):
        text = script.get_text()
        if "XMLHttpRequest.prototype.send" in text and "ajax_player" in text:
            return text
    raise SiteError("Flemmix player script changed")


def player_form(html: str, v: str, host: str) -> dict[str, str]:
    """The signed ``ajax_player.php`` form for token ``v``, as the page's own
    hook builds it for a human (``b=1``, ``t=1``)."""
    body = call_script_function(
        _GUARD_SHIM + guard_script(html) + _GUARD_CALL, "__fxBody", [v], host
    )
    form = dict(parse_qsl(body or ""))
    if not form.get("s"):
        raise SiteError("Flemmix player script changed")
    return form


def request_embed(
    client: httpx.Client, origin: str, page_url: str, form: dict[str, str]
) -> str:
    """Trade a signed player form for its host embed URL."""
    try:
        resp = client.post(
            f"{origin}/ajax_player.php",
            data=form,
            headers={
                "Referer": page_url,
                "Origin": origin,
                "X-Requested-With": "XMLHttpRequest",
            },
        )
        resp.raise_for_status()
        url = resp.json().get("u")
    except (httpx.HTTPError, ValueError) as exc:
        raise SiteError(f"Flemmix player request failed: {exc}") from exc
    if not isinstance(url, str) or not url.startswith("http"):
        raise SiteError("Flemmix player returned no link")
    return url


# --- Pages --------------------------------------------------------------------


@dataclass(frozen=True)
class Tab:
    v: str
    # Lower-case hoster name from data-n; "" when the page leaves it unnamed.
    name: str


def _tab(a: Tag) -> Tab | None:
    v = a.get("data-v")
    if not isinstance(v, str) or not v.startswith("fx1_"):
        return None
    span = a.find("span", attrs={"data-n": True})
    name = ""
    if isinstance(span, Tag):
        try:
            name = base64.b64decode(str(span["data-n"])).decode().strip().lower()
        except ValueError:
            name = ""
    return Tab(v, name)


def parse_tabs(html: str) -> tuple[bool, dict[tuple[int, str], list[Tab]]]:
    """(is_film, {(episode, lang): tabs}). Films are episode 1; a series page
    groups each episode's tabs in ``div.ep{N}vf`` / ``div.ep{N}vs``."""
    soup = BeautifulSoup(html, "html.parser")
    found: dict[tuple[int, str], list[Tab]] = {}
    for div in soup.find_all("div", class_=re.compile(r"^ep\d+v[fs]$")):
        m = re.match(r"ep(\d+)v([fs])", " ".join(div.get("class") or []))
        if not m or int(m[1]) == 0:
            continue
        tabs = [t for a in div.find_all("a") if (t := _tab(a))]
        if tabs:
            found[(int(m[1]), "vf" if m[2] == "f" else "vostfr")] = tabs
    if found:
        return False, found
    box = soup.select_one(".linkstab")
    if box:
        for a in box.find_all("a"):
            if tab := _tab(a):
                lang = "vostfr" if a.find_parent(class_="vostfr-links") else "vf"
                found.setdefault((1, lang), []).append(tab)
    return True, found


def _provider_key(tab: Tab, index: int) -> str | None:
    """The embed_urls key of a tab: its resolver when named, else its slot."""
    if tab.name:
        return HOSTER_PROVIDERS.get(tab.name)
    return f"lecteur{index + 1}"


def provider_for_embed(url: str) -> str | None:
    host = urlsplit(url).hostname or ""
    for needle, provider in _HOST_PROVIDERS:
        if needle in host:
            return provider
    if any(needle in host for needle in _UNSUPPORTED_HOSTS):
        return None
    return "voe"


def _season_of(url: str) -> int:
    m = re.search(r"-saison-(\d+)\.html$", url)
    return int(m[1]) if m else 1


def _card(
    page_url: str, title: str, poster: str, year: int, origin: str
) -> SeasonCard | None:
    path = urlsplit(page_url).path
    m = re.match(r"/[a-z-]+/(\d+)-", path)
    if not m or path.startswith("/films-prochainement/"):
        return None
    is_film = "-saison-" not in path
    return SeasonCard(
        newsid=m[1],
        title=title,
        series_name=re.sub(r"\s*[-–]\s*Saison\s+\d+\s*$", "", title, flags=re.I),
        season_number=0 if is_film else _season_of(path),
        poster_url=urljoin(origin + "/", poster) if poster else "",
        page_url=page_url,
        is_film=is_film,
        year=year,
        source="flemmix",
    )


def parse_search(html: str, origin: str) -> list[SeasonCard]:
    soup = BeautifulSoup(html, "html.parser")
    cards = []
    for row in soup.select(".fast-search-result"):
        a = row.select_one("a[href]")
        title = row.select_one(".fsr-title")
        if not (a and title):
            continue
        img = row.select_one("img")
        year = row.select_one(".fsr-year")
        card = _card(
            str(a["href"]),
            title.get_text(strip=True),
            str(img["src"]) if img and img.get("src") else "",
            int(year.get_text(strip=True))
            if year and year.get_text(strip=True).isdigit()
            else 0,
            origin,
        )
        if card:
            cards.append(card)
    return cards


def parse_flemmix_listing(html: str, origin: str) -> list[tuple[SeasonCard, str]]:
    """The cards of a category page (``div.mov``); upcoming titles are dropped."""
    soup = BeautifulSoup(html, "html.parser")
    found = []
    for mov in soup.select("div.mov"):
        a = mov.select_one("a.mov-t[href]")
        if not a:
            continue
        img = mov.select_one("img[src]")
        year = 0
        for label in mov.select(".ml-label"):
            if label.get_text(strip=True).lower().startswith("date de sortie"):
                desc = label.find_next_sibling(class_="ml-desc")
                text = desc.get_text(strip=True) if desc else ""
                year = int(text) if text.isdigit() else 0
        card = _card(
            str(a["href"]),
            a.get_text(strip=True),
            str(img["src"]) if img else "",
            year,
            origin,
        )
        if card:
            found.append((card, ""))
    return found


_FILM_GENRES = [
    ("Action", "action"),
    ("Animation", "animation"),
    ("Arts martiaux", "arts-martiaux"),
    ("Aventure", "aventure"),
    ("Biopic", "biopic"),
    ("Comédie", "comedie"),
    ("Comédie dramatique", "comedie-dramatique"),
    ("Crime", "crime"),
    ("Documentaire", "documentaire"),
    ("Drame", "drame"),
    ("Espionnage", "espionnage"),
    ("Exclus", "exclue"),
    ("Famille", "famille"),
    ("Fantastique", "fantastique"),
    ("Guerre", "guerre"),
    ("Historique", "historique"),
    ("Horreur", "horreur"),
    ("Musical", "musical"),
    ("Policier", "policier"),
    ("Romance", "romance"),
    ("Science-fiction", "science-fiction"),
    ("Spectacles", "spectacles"),
    ("Thriller", "thriller"),
    ("Western", "western"),
]

# /films-prochainement/ is left out: nothing in it plays yet.
FLEMMIX_LISTINGS = Listings(
    description="Films & séries · VF & VOSTFR",
    kinds={
        "films": Kind(
            "Films",
            "/film-en-streaming/",
            genres=[
                (label, f"/film-en-streaming/{slug}/") for label, slug in _FILM_GENRES
            ],
            collections=[("Films anciens", "/film-ancien/")],
        ),
        "series": Kind(
            "Séries",
            "/serie-en-streaming/",
            collections=[
                ("Saisons complètes", "/saison-complete/"),
                ("VF", "/vf/"),
                ("VOSTFR", "/vostfr/"),
            ],
            series_only=True,
        ),
    },
    shelves=[
        ("Nouveaux films", {"kind": "films"}),
        ("Nouveaux épisodes", {"kind": "series"}),
        ("Saisons complètes", {"kind": "series", "list": "/saison-complete/"}),
    ],
)


_H_CHECK_RE = re.compile(r'h_check="\s*\+\s*\(([\d+\s]+)\)')


def h_check_cookie(home_html: str) -> str:
    """The cookie the home page's script sets; search answers 403 without it."""
    m = _H_CHECK_RE.search(home_html)
    return str(sum(int(n) for n in m[1].split("+"))) if m else "25"


class FlemmixSite(ContentSite, DleCatalog):
    id = "flemmix"
    display_name = "Flemmix"
    films_dirname = "sestudio_films"

    def __init__(self, base_url: str = FLEMMIX_SEED) -> None:
        self.base_url = base_url
        self.home_url = base_url
        self.label = self.display_name
        self.listings = FLEMMIX_LISTINGS
        self.description = FLEMMIX_LISTINGS.description
        # TTL 0: the origin is whatever refresh() last found, read every time.
        self._origin = TtlCache(0)
        self._shelves = TtlCache(600)

    def _resolve_origin(self) -> str:
        return self.base_url

    def parse_listing(
        self, html: str, origin: str, kind: Kind
    ) -> list[tuple[SeasonCard, str]]:
        return parse_flemmix_listing(html, origin)

    def refresh(self) -> None:
        self.base_url = self.home_url = resolve_flemmix_domain(self.base_url)

    def owns_url(self, url: str) -> bool:
        host = (urlsplit(url).hostname or "").removeprefix("www.")
        return host in FLEMMIX_HOSTS or host == urlsplit(self.base_url).hostname

    def _live(self, url: str) -> str:
        """A saved page URL moved onto the current domain."""
        parts = urlsplit(url)
        return self.base_url + parts.path + (f"?{parts.query}" if parts.query else "")

    def provider_order(self) -> tuple[str, ...]:
        return (
            "voe",
            "filmoon",
            "luluvid",
            "uqload",
            "lecteur1",
            "lecteur2",
            "lecteur3",
        )

    def search(self, query: str) -> list[SeasonCard]:
        origin = self.base_url
        try:
            with new_client(headers=HEADERS) as client:
                home = client.get(origin + "/")
                home.raise_for_status()
                m = re.search(r"dle_login_hash\s*=\s*'([^']+)'", home.text)
                client.cookies.set("h_check", h_check_cookie(home.text))
                resp = client.post(
                    f"{origin}/index.php?controller=ajax&mod=search",
                    data={
                        "query": query,
                        "skin": "flemmixnew",
                        "user_hash": m[1] if m else "",
                        "aff_genres": "",
                        "aff_actors": "",
                    },
                    headers={
                        "Referer": origin + "/",
                        "Origin": origin,
                        "X-Requested-With": "XMLHttpRequest",
                    },
                )
                resp.raise_for_status()
        except httpx.HTTPError as exc:
            raise SiteError(f"flemmix search failed: {exc}") from exc
        return parse_search(resp.text, origin)

    def fetch_page(self, url: str, lang: str = "vf") -> PageResult:
        url = self._live(url)
        try:
            with new_client(headers=HEADERS) as client:
                resp = client.get(url)
                resp.raise_for_status()
        except httpx.HTTPError as exc:
            raise SiteError(f"flemmix page failed: {exc}") from exc
        is_film, tabs = parse_tabs(resp.text)
        available = sorted({lg for _, lg in tabs}, key=["vf", "vostfr"].index)
        if lang not in available and available:
            lang = available[0]
        h1 = BeautifulSoup(resp.text, "html.parser").find("h1")
        title = h1.get_text(strip=True) if h1 else ""
        season = 0 if is_film else _season_of(url)
        numbers = sorted({n for n, _ in tabs})
        episodes = []
        for n in numbers:
            embeds = {}
            for i, tab in enumerate(tabs.get((n, lang), [])):
                key = _provider_key(tab, i)
                if key and key not in embeds:
                    embeds[key] = f"{url}#fx={lang}:{n}:{i}"
            if not embeds:
                continue
            episodes.append(
                Episode(
                    number=n,
                    title=title if is_film else f"Episode {n}",
                    season=season,
                    embed_urls=embeds,
                    langs=[lg for lg in ("vf", "vostfr") if (n, lg) in tabs],
                )
            )
        return PageResult(
            season=season, episodes=episodes, is_film=is_film, available_langs=available
        )

    def _embed_for(self, ref: str) -> str:
        """Fetch the page fresh (tokens may be tied to its keys) and trade the
        referenced tab for its host embed."""
        page_url, _, frag = ref.partition("#fx=")
        try:
            lang, n, i = frag.split(":")
            slot = (int(n), lang)
            index = int(i)
        except ValueError as exc:
            raise SiteError(f"Not a Flemmix player reference: {ref}") from exc
        page_url = self._live(page_url)
        # Home connections get decoys for this exchange, VPN exits real links:
        # the page load and the player request both go through WARP.
        with new_client(headers=HEADERS, proxy=warp.proxy_url()) as client:
            try:
                resp = client.get(page_url)
                resp.raise_for_status()
            except httpx.HTTPError as exc:
                raise SiteError(f"flemmix page failed: {exc}") from exc
            tabs = parse_tabs(resp.text)[1].get(slot, [])
            if index >= len(tabs):
                raise SiteError("Flemmix player tab is gone")
            form = player_form(
                resp.text, tabs[index].v, urlsplit(page_url).hostname or ""
            )
            return request_embed(client, self.base_url, page_url, form)

    def resolve_candidate(
        self,
        candidate: StreamCandidate,
        host_resolvers: dict[str, StreamProvider],
    ) -> StreamSource:
        last: Exception | None = None
        for _ in range(2):  # one retry: a decoy may be a one-off
            embed = self._embed_for(candidate.embed_url)
            provider = (
                candidate.provider
                if candidate.provider in host_resolvers
                else provider_for_embed(embed)
            )
            handler = host_resolvers.get(provider or "")
            if handler is None:
                raise SiteError(
                    f"No resolver for Flemmix host {urlsplit(embed).hostname}"
                )
            try:
                return handler.get_stream_url(embed)
            except ProviderError as exc:
                if not any(h in str(exc).lower() for h in _DECOY_HINTS):
                    raise
                last = exc
        raise SiteError(DECOY_ERROR) from last
