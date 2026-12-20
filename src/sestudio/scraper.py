from __future__ import annotations

import html
import json
import logging
import re

import httpx
from bs4 import BeautifulSoup

from sestudio.http_client import new_client
from sestudio.models import Episode, SeasonCard
from sestudio.sites.base import DEFAULT_PROVIDER_ORDER

logger = logging.getLogger(__name__)

HEADERS: dict[str, str] = {
    "User-Agent": "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36",
    "Accept-Language": "fr-FR,fr;q=0.9",
    # fstream fronts every page with a JS "Verification..." interstitial that just
    # sets this cookie client-side and reloads; sending it up front skips the
    # challenge and returns the real content. (Harmless to the anime domain.)
    # The value changes now and then: fetch() picks up the new one.
    "Cookie": "fsschal=k7x2m9q4v3b8",
}

# The interstitial's script: document.cookie="fsschal=<value>; ...".
_CHALLENGE_RE = re.compile(r'document\.cookie="fsschal=([A-Za-z0-9]+)[;"]')


def fetch(
    client: httpx.Client, method: str, url: str, **kwargs: object
) -> httpx.Response:
    """client.request(), past fstream's anti-bot interstitial.

    When the answer is the challenge page, adopt the cookie value its script
    sets (for this client and every later one) and ask once more.
    """
    resp = client.request(method, url, **kwargs)  # type: ignore[arg-type]
    m = _CHALLENGE_RE.search(resp.text[:4096])
    if m and HEADERS["Cookie"] != f"fsschal={m[1]}":
        logger.info("fstream challenge cookie changed to %s", m[1])
        HEADERS["Cookie"] = client.headers["Cookie"] = f"fsschal={m[1]}"
        resp = client.request(method, url, **kwargs)  # type: ignore[arg-type]
    return resp


SEASON_RE = re.compile(r"[Ss]aison\s+(\d+)", re.IGNORECASE)


_ONCLICK_RE = re.compile(r"location\.href='([^']+)'")
_NEWSID_RE = re.compile(r"/(\d+)-")
_YEAR_RE = re.compile(r"\s*\((\d{4})\)\s*$")
_SERIES_SUFFIX_RE = re.compile(r"\s*-\s*s[ée]rie\s*$", re.IGNORECASE)


def _unslash(text: str) -> str:
    """The site's engine backslash-escapes quotes in titles ("l\\'ombre") and
    leaves HTML entities in them, sometimes encoded twice ("&amp;amp;")."""
    for _ in range(3):
        decoded = html.unescape(text)
        if decoded == text:
            break
        text = decoded
    return text.replace("\\'", "'").replace('\\"', '"')


def search_one(
    query: str, base_url: str, *, is_anime: bool = False
) -> list[SeasonCard]:
    """Search a single domain and return SeasonCard list."""
    with new_client(headers=HEADERS) as client:
        # Resolve the final URL (some domains redirect to a versioned subdomain)
        head = fetch(client, "GET", base_url)
        resolved_origin = "/".join(str(head.url).split("/")[:3])

        # fstream's server 403s search.php (Dec 2026) but serves the same search
        # through DLE's controller; French-Manga still answers on search.php.
        for path in ("search.php", "controller.php?mod=search"):
            search_url = f"{resolved_origin}/engine/ajax/{path}"
            logger.debug("Searching: POST %s query=%r", search_url, query)
            resp = fetch(
                client,
                "POST",
                search_url,
                data={
                    "query": query,
                    "search_start": "0",
                    "full_search": "0",
                    "result_from": "1",
                },
                headers={
                    "Referer": f"{resolved_origin}/",
                    "Origin": resolved_origin,
                    "X-Requested-With": "XMLHttpRequest",
                },
            )
            if resp.status_code != 403:
                break
        resp.raise_for_status()

    soup = BeautifulSoup(resp.text, "html.parser")
    cards: list[SeasonCard] = []

    for item in soup.find_all("div", class_="search-item"):
        img = item.find("img")
        title_el = item.find("div", class_="search-title")
        item_title = _unslash(title_el.get_text(strip=True)) if title_el else ""
        # fstream (Dec 2026) groups a series' seasons into one item whose
        # data-seasons lists them ({"n": season, "l": url, "p": poster}).
        seasons = item.get("data-seasons")
        if seasons:
            name = _SERIES_SUFFIX_RE.sub("", item_title)
            entries = [
                (s["l"], s.get("p", ""), f"{name} - Saison {s['n']}")
                for s in json.loads(seasons)
            ]
        else:
            m_url = _ONCLICK_RE.search(item.get("onclick", ""))
            if not m_url:
                continue
            poster = img["src"] if img else ""  # type: ignore[index]
            entries = [(m_url.group(1), poster, item_title)]
        for rel_url, poster_url, raw_title in entries:
            cards.append(
                _search_card(rel_url, poster_url, raw_title, resolved_origin, is_anime)
            )

    logger.debug(
        "Search returned %d cards for %r (anime=%s)", len(cards), query, is_anime
    )
    return cards


def _search_card(
    rel_url: str, poster_url: str, raw_title: str, origin: str, is_anime: bool
) -> SeasonCard:
    page_url = rel_url if rel_url.startswith("http") else f"{origin}{rel_url}"
    m_id = _NEWSID_RE.search(rel_url)
    newsid = m_id.group(1) if m_id else ""
    # The trailing "(2019)" is stripped from the display title, but kept —
    # it disambiguates remakes when matching against metadata providers.
    m_year = _YEAR_RE.search(raw_title)
    year = int(m_year.group(1)) if m_year else 0
    title = _YEAR_RE.sub("", raw_title).strip()

    m_season = SEASON_RE.search(title)
    season_number = int(m_season.group(1)) if m_season else 0
    series_name = SEASON_RE.split(title)[0].rstrip(" -").strip() if m_season else title
    is_film = not bool(m_season) and not is_anime
    return SeasonCard(
        newsid=newsid,
        title=title,
        series_name=series_name,
        season_number=season_number,
        poster_url=poster_url,
        page_url=page_url,
        is_film=is_film,
        is_anime=is_anime,
        year=year,
    )


_LISTING_ID_RE = re.compile(r"newsid=(\d+)|/(\d+)-")
_SLUG_RE = re.compile(r"[^a-z0-9]+")


def parse_listing(
    html: str, origin: str, *, is_anime: bool = False, series_only: bool = False
) -> list[tuple[SeasonCard, str]]:
    """A DLE category page's cards, each with its blurb ("" if none).
    Listings link titles as ?newsid=N, which the
    title-page parsers can't read, so each card gets the /N-slug.html form:
    DLE serves a title under any slug."""
    soup = BeautifulSoup(html, "html.parser")
    found: list[tuple[SeasonCard, str]] = []
    for short in soup.select("#dle-content div.short"):
        link = short.select_one("a.short-poster")
        m_id = _LISTING_ID_RE.search(str(link.get("href", ""))) if link else None
        title_el = short.select_one(".short-title")
        if not m_id or not title_el:
            continue
        newsid = m_id.group(1) or m_id.group(2)
        title = _YEAR_RE.sub("", _unslash(title_el.get_text(strip=True))).strip()
        year_el = short.select_one(".short-year")
        year_text = year_el.get_text(strip=True) if year_el else ""
        img = short.find("img")
        m_season = SEASON_RE.search(title)
        slug = _SLUG_RE.sub("-", title.lower()).strip("-")
        desc = short.select_one(f"#desc-{newsid}")
        found.append(
            (
                SeasonCard(
                    newsid=newsid,
                    title=title,
                    series_name=(
                        SEASON_RE.split(title)[0].rstrip(" -").strip()
                        if m_season
                        else title
                    ),
                    season_number=int(m_season.group(1)) if m_season else 0,
                    poster_url=str(img.get("src", "")) if img else "",
                    page_url=f"{origin}/{newsid}-{slug or 'title'}.html",
                    is_film=not m_season and not is_anime and not series_only,
                    is_anime=is_anime,
                    year=int(year_text) if year_text.isdigit() else 0,
                ),
                desc.get_text(strip=True) if desc else "",
            )
        )
    return found


def fetch_season(url: str, lang: str = "vf") -> tuple[int, list[Episode], list[str]]:
    """Fetch a season page; return (season_number, episodes, available_langs)."""
    logger.debug("Fetching season page: %s (lang=%s)", url, lang)
    with new_client(headers=HEADERS) as client:
        page_resp = fetch(client, "GET", url)
        page_resp.raise_for_status()

        soup = BeautifulSoup(page_resp.text, "html.parser")
        # Parse the news ID first: its absence (no #serie-config) is what marks a
        # film. The season number is optional — some series (e.g. sketch shows)
        # have no "Saison N" in their title yet still expose full episode data.
        news_id = _parse_news_id(soup)
        season = _parse_season_number(soup)

        base_url = str(page_resp.url)
        base_origin = "/".join(base_url.split("/")[:3])
        eps_url = f"{base_origin}/data/eps_{news_id}.txt"

        logger.debug("Fetching episode data: %s", eps_url)
        eps_resp = client.get(eps_url, headers={"Referer": url})
        if eps_resp.status_code == 404:
            manga_url = f"{base_origin}/engine/ajax/manga_episodes_api.php?id={news_id}"
            logger.debug("eps txt 404, trying manga API: %s", manga_url)
            eps_resp = client.get(
                manga_url,
                headers={"Referer": url, "X-Requested-With": "XMLHttpRequest"},
            )
        eps_resp.raise_for_status()

    data: dict[str, dict[str, object]] = eps_resp.json()
    lang_data: dict[str, dict[str, str]] = data.get(lang, {})  # type: ignore[assignment]
    info_data: dict[str, object] = data.get("info", {})  # type: ignore[assignment]

    # Only report a language that actually has episodes: some titles list a lang
    # key (e.g. "vf") with an empty map, which otherwise makes the UI think the
    # language exists and show an empty season instead of switching to a real one.
    available_langs = sorted(
        k
        for k, v in data.items()
        if k not in ("info", "alt_titles") and isinstance(v, dict) and v
    )

    # The payload holds every language at once, so per-episode availability is
    # free here: a season is rarely uniform, and a fresh episode is often vostfr
    # before it is vf.
    langs_by_episode: dict[int, list[str]] = {}
    for key, block in data.items():
        if key in ("info", "alt_titles") or not isinstance(block, dict):
            continue
        for ep_key, providers in block.items():
            if not isinstance(providers, dict) or not any(providers.values()):
                continue
            langs_by_episode.setdefault(int(ep_key), []).append(key)
    for langs in langs_by_episode.values():
        langs.sort()

    def _title_of(num: int) -> str:
        info = info_data.get(str(num), {})
        title: str | None = info.get("title") if isinstance(info, dict) else None  # type: ignore[union-attr]
        return _unslash(title) if title else f"Episode {num}"

    episodes: list[Episode] = []
    for key, providers in lang_data.items():
        num = int(key)
        ep = Episode(
            number=num,
            title=_title_of(num),
            season=season,
            embed_urls={k: v for k, v in providers.items() if v},
            langs=langs_by_episode.get(num, []),
        )
        episodes.append(ep)

    # Episodes this language lacks are still listed, without embeds, so the UI
    # can show that they exist elsewhere instead of hiding them until the
    # viewer happens to switch language.
    listed = {e.number for e in episodes}
    for num, langs in langs_by_episode.items():
        if num in listed:
            continue
        episodes.append(
            Episode(number=num, title=_title_of(num), season=season, langs=langs)
        )

    episodes.sort(key=lambda e: e.number)
    logger.debug("Found %d episodes for season %d (%s)", len(episodes), season, lang)
    return season, episodes, available_langs


# Maps a substring of an embed URL to the provider that handles it. Matching on
# provider *names* alone silently drops embeds, because the site's URLs mostly do
# not contain them: premium is served from fsvid.lol, luluvid from luluvdo.com or
# rotating aliases like vidhsareup.io, and voe/netu arrive as wrapper paths
# (/voe1/, /moon2/) on kakaflix.lol. First hit wins.
_PROVIDER_URL_HINTS: tuple[tuple[str, str], ...] = (
    ("uqload", "uqload"),
    ("vidzy", "vidzy"),
    ("fsvid", "premium"),
    ("premium", "premium"),
    ("luluvdo", "luluvid"),
    ("luluvid", "luluvid"),
    ("lulustream", "luluvid"),
    ("vidhsareup", "luluvid"),
    ("lplaygo", "luluvid"),
    ("voe", "voe"),
    ("vidaraa", "filmoon"),
    ("filmoon", "filmoon"),
    ("/viper", "filmoon"),
    ("chamber_go", "filmoon"),
    ("netu", "netu"),
    ("/moon", "netu"),
    ("byse", "netu"),
)


def _provider_from_embed_url(src: str) -> str | None:
    """Return the provider that handles this embed URL, or None if unrecognised."""
    low = src.lower()
    for hint, provider in _PROVIDER_URL_HINTS:
        if hint in low:
            return provider
    return None


_TITLE_SUFFIX_RE = re.compile(
    r"\s+[-–|]\s+.*$"
)  # space-dash-space avoids breaking hyphenated titles
_FILM_PREFIX_RE = re.compile(r"^(?:Film|Movie)\s+", re.IGNORECASE)

# Supported providers, in the shared preference order.
_FILM_PROVIDERS = DEFAULT_PROVIDER_ORDER
# The API carries two distinct French dubs — vff (France) and vfq (Québec) — and a
# title may have either, both, or one of them pointing at a dead wrapper link. So a
# requested language maps to an *ordered list* of candidate keys rather than a
# single one, and the first non-empty entry wins.
#
# "vf" prefers vff because that is what the site itself serves as `default`
# (verified: default == vff for every provider on a sampled title). Mapping "vf"
# to vfq alone meant the app picked the Québec entry even when vff existed —
# yielding the wrong dub, and on some providers a wrapper URL that cannot be
# resolved at all while the vff URL works fine.
_FILM_LANG_KEYS: dict[str, tuple[str, ...]] = {
    "vf": ("vff", "vfq"),
    "vff": ("vff", "vfq"),
    "vfq": ("vfq", "vff"),
    "vostfr": ("vostfr",),
    "vo": ("vostfr",),
}


def _fetch_film_api(
    client: httpx.Client, base_origin: str, news_id: str, referer: str, lang: str
) -> tuple[dict[str, str], list[str]]:
    """Call /engine/ajax/film_api.php and return (embed_urls, available_langs)."""
    api_url = f"{base_origin}/engine/ajax/film_api.php?id={news_id}"
    logger.debug("Fetching film API: %s", api_url)
    resp = client.get(
        api_url, headers={"Referer": referer, "X-Requested-With": "XMLHttpRequest"}
    )
    resp.raise_for_status()
    data: dict[str, object] = resp.json()
    if data.get("error"):
        raise ValueError(f"Film API error: {data['error']}")

    players: dict[str, dict[str, str]] = data.get("players", {})  # type: ignore[assignment]
    lang_keys = _FILM_LANG_KEYS.get(lang.lower(), ("vff", "vfq"))

    embed_urls: dict[str, str] = {}
    for provider in _FILM_PROVIDERS:
        variants = players.get(provider, {})
        url = next(
            (variants[key] for key in lang_keys if variants.get(key)),
            variants.get("default") or "",
        )
        if url:
            embed_urls[provider] = url

    # Detect available languages from which lang_keys are non-empty across all providers
    available: set[str] = set()
    for variants in players.values():
        if variants.get("vfq") or variants.get("vff"):
            available.add("vf")
        if variants.get("vostfr"):
            available.add("vostfr")
    if not available and players:
        available.add("vf")

    logger.debug(
        "Film API embed_urls: %s, langs: %s", list(embed_urls), sorted(available)
    )
    return embed_urls, sorted(available)


def fetch_page(
    url: str, lang: str = "vf"
) -> tuple[int, list[Episode], bool, list[str]]:
    """Fetch either a series season or a film page.

    Returns (season, episodes, is_film, available_langs).
    """
    try:
        season, episodes, available_langs = fetch_season(url, lang)
        return season, episodes, False, available_langs
    except ValueError:
        _, episodes, available_langs = fetch_film(url, lang)
        return 0, episodes, True, available_langs


def fetch_film(url: str, lang: str = "vf") -> tuple[str, list[Episode], list[str]]:
    """Fetch a film page (no #serie-config).

    Returns (film_title, [single Episode], available_langs).
    """
    logger.debug("Fetching film page: %s (lang=%s)", url, lang)

    m_id = _NEWSID_RE.search(url)
    if not m_id:
        raise ValueError(f"Cannot extract news ID from film URL: {url}")
    news_id = m_id.group(1)

    with new_client(headers=HEADERS) as client:
        page_resp = fetch(client, "GET", url)
        page_resp.raise_for_status()
        soup = BeautifulSoup(page_resp.text, "html.parser")

        # Extract title from <title> tag, stripping site suffix
        raw_page_title = soup.title.string if soup.title else ""
        film_title = _TITLE_SUFFIX_RE.sub("", raw_page_title).strip()
        film_title = _FILM_PREFIX_RE.sub("", film_title).strip() or f"film_{news_id}"

        base_origin = "/".join(str(page_resp.url).split("/")[:3])

        # Primary: call the film API endpoint
        embed_urls: dict[str, str] = {}
        available_langs: list[str] = []
        try:
            embed_urls, available_langs = _fetch_film_api(
                client, base_origin, news_id, url, lang
            )
        except Exception as exc:
            logger.warning(
                "Film API unavailable for %s: %s — trying fallbacks", news_id, exc
            )

        # Fallback: scrape iframes (src and data-src)
        if not embed_urls:
            logger.debug("Falling back to iframe scraping for film %s", url)
            for iframe in soup.find_all("iframe"):
                src: str = iframe.get("src") or iframe.get("data-src") or ""
                pname = _provider_from_embed_url(src) if src else None
                if pname:
                    embed_urls[pname] = src

        if not embed_urls:
            logger.warning("No embed URLs found for film %s", url)

    episode = Episode(
        number=1,
        title=film_title,
        season=0,
        embed_urls=embed_urls,
        # A film is its own season, so the page's languages are the episode's.
        langs=list(available_langs),
    )
    return film_title, [episode], available_langs


def _parse_season_number(soup: BeautifulSoup) -> int:
    """Return the season number, or 0 when the page carries no "Saison N" label.

    A series without a season number (e.g. a sketch show) is still a valid
    series; only a missing #serie-config (handled by _parse_news_id) marks a film.
    """
    config = soup.find(id="serie-config")
    if config:
        title: str = config.get("data-title", "")  # type: ignore[assignment]
        m = SEASON_RE.search(title)
        if m:
            return int(m.group(1))

    page_title = soup.title.string if soup.title else ""
    m = SEASON_RE.search(page_title or "")
    if m:
        return int(m.group(1))

    return 0


def _parse_news_id(soup: BeautifulSoup) -> str:
    config = soup.find(id="serie-config")
    if config:
        news_id: str | None = config.get("data-news-id")  # type: ignore[assignment]
        if news_id:
            return news_id
    raise ValueError("Could not find news ID in page (missing #serie-config)")
