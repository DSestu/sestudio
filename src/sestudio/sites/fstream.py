from __future__ import annotations

import base64
import binascii
import logging
import threading
import time
from collections.abc import Callable
from dataclasses import replace
from typing import Any, TypeVar
from urllib.parse import parse_qs, urlsplit, urlunsplit

import httpx

from sestudio import resolver, scraper
from sestudio.catalogs import TtlCache
from sestudio.models import SeasonCard, StreamSource
from sestudio.providers.base import StreamProvider
from sestudio.sites.base import (
    PROBE_QUERY,
    ContentSite,
    PageResult,
    SiteBusy,
    SiteError,
    StreamCandidate,
)
from sestudio.sites.dle_catalog import DleCatalog, Kind, Listings

logger = logging.getLogger(__name__)

T = TypeVar("T")

# How many of fstream.top's outside links a lookup tries, the live one first.
MAX_CANDIDATES = 6
# The shortest gap between two lookups that a failing request starts.
FOLLOW_COOLDOWN = 60.0

__all__ = [
    "FRENCH_MANGA_LISTINGS",
    "FSTREAM_LISTINGS",
    "FstreamSite",
    "Kind",
    "Listings",
    "unwrap",
]


def _b64(text: str) -> str:
    return base64.urlsafe_b64decode(text + "=" * (-len(text) % 4)).decode()


def unwrap(embed_url: str) -> str:
    """The host link behind fstream's fsprotect.link wrapper, which shows a
    Turnstile page before forwarding. Its ``t`` parameter carries the target
    itself: base64 of ``url:<base64 link>|<base64 host>|<expiry>|<signature>``.
    Any other link, or one that does not read that way, comes back as it is."""
    parts = urlsplit(embed_url)
    if parts.hostname != "fsprotect.link":
        return embed_url
    try:
        head = _b64(parse_qs(parts.query)["t"][0]).split("|", 1)[0]
        return _b64(head.removeprefix("url:")) if head.startswith("url:") else embed_url
    except (KeyError, binascii.Error, UnicodeDecodeError):
        return embed_url


def _refused(exc: Exception) -> bool:
    return isinstance(exc, httpx.HTTPStatusError) and exc.response.status_code == 429


class FstreamSite(ContentSite, DleCatalog):
    """DLE-CMS site adapter covering fstream and its anime sibling french-manga."""

    # Each site takes 20 searches in 60 s, then answers 429 until those 60 s are
    # over (measured 2026-12-25). The rest is for the user's own searches. Another
    # sestudio at the same address counts too, so a refusal can still come; being
    # refused doesn't prolong it, hence the short pause in search().
    checks_a_minute = 15

    def __init__(
        self,
        site_id: str,
        display_name: str,
        base_url: str,
        *,
        is_anime: bool = False,
        listings: Listings | None = None,
        rotating: bool = False,
    ) -> None:
        self.id = site_id
        self.display_name = display_name
        self.label = display_name
        self.base_url = base_url
        self.home_url = base_url
        self.is_anime = is_anime
        self.listings = listings
        self.description = listings.description if listings else ""
        self._origin = TtlCache(3600)
        self._shelves = TtlCache(600)
        # fstream's domain rotates (fs10 -> fs11 ...) behind the fstream.top
        # landing page; refresh() follows it. Until one lookup has worked,
        # base_url may be that landing page, which serves no titles.
        self.rotating = rotating
        self._resolved = False
        self._follow_lock = threading.Lock()
        self._followed_at = -FOLLOW_COOLDOWN

    def search(self, query: str) -> list[SeasonCard]:
        try:
            cards = self._retrying(
                lambda: scraper.search_one(query, self.base_url, is_anime=self.is_anime)
            )
        except Exception as exc:
            if _refused(exc):
                raise SiteBusy(f"{self.id} is refusing searches (429)", 20) from exc
            raise SiteError(f"{self.id} search failed: {exc}") from exc
        for card in cards:
            card.source = self.id
        return cards

    def fetch_page(self, url: str, lang: str = "vf") -> PageResult:
        season, episodes, is_film, available_langs = self._retrying(
            lambda: scraper.fetch_page(self._live(url), lang)
        )
        return PageResult(
            season=season,
            episodes=episodes,
            is_film=is_film,
            available_langs=available_langs,
        )

    def discover(self, values: dict[str, str], page: int) -> dict[str, Any]:
        return self._retrying(lambda: DleCatalog.discover(self, values, page))

    def web_url(self, url: str) -> str:
        return self._live(url)

    def refresh(self) -> None:
        if self.rotating:
            with self._follow_lock:
                self._follow_now()

    def _follow_now(self) -> None:
        """Move to the live domain: the first link on fstream.top that a search
        proves is the site, since the page also links a browser, an IPTV
        site... Raises when none is."""
        self._followed_at = time.monotonic()
        candidates = resolver.live_domain_candidates()[:MAX_CANDIDATES]
        if self._resolved and candidates[:1] == [self.base_url]:
            return
        for live in candidates:
            try:
                found = scraper.search_one(PROBE_QUERY, live)
            except Exception as exc:
                logger.info("%s: %s is not the site (%s)", self.id, live, exc)
                continue
            if not found:
                continue
            if live != self.base_url:
                logger.warning("%s moved from %s to %s", self.id, self.base_url, live)
                self._origin = TtlCache(3600)
                self._shelves = TtlCache(600)
                self.base_url = self.home_url = live
            self._resolved = True
            return
        raise SiteError(f"no link on {resolver.FSTREAM_ENTRYPOINT} is the site")

    def _retrying(self, call: Callable[[], T]) -> T:
        """call(), and once more if it failed because the site moved."""
        before = self.base_url
        try:
            return call()
        except Exception as exc:
            if not self.rotating or _refused(exc):
                raise
            self._follow(before)
            if self.base_url == before:
                raise
            return call()

    def _follow(self, before: str) -> None:
        """Look for the live domain after a failure on *before*: one lookup at
        a time, and not again within FOLLOW_COOLDOWN, so a site that is simply
        down isn't asked once per failing request."""
        with self._follow_lock:
            if self.base_url != before:  # another request already moved it
                return
            if time.monotonic() - self._followed_at < FOLLOW_COOLDOWN:
                return
            try:
                self._follow_now()
            except Exception as exc:
                logger.warning("%s: could not find its live domain: %s", self.id, exc)

    def _live(self, url: str) -> str:
        """A saved page URL moved onto the current domain."""
        if not (self.rotating and self._resolved):
            return url
        parts = urlsplit(url)
        live = urlsplit(self.base_url)
        return urlunsplit(parts._replace(scheme=live.scheme, netloc=live.netloc))

    def resolve_candidate(
        self,
        candidate: StreamCandidate,
        host_resolvers: dict[str, StreamProvider],
    ) -> StreamSource:
        # Here, the one step the player, downloads and watchers all go through.
        return super().resolve_candidate(
            replace(candidate, embed_url=unwrap(candidate.embed_url)), host_resolvers
        )

    def owns_url(self, url: str) -> bool:
        host = urlsplit(url).hostname or ""
        own = urlsplit(self.base_url).hostname or ""
        # French-Manga serves its pages from a numbered subdomain (w16.).
        return bool(own) and (host == own or host.endswith(f".{own}"))

    def parse_listing(
        self, html: str, origin: str, kind: Kind
    ) -> list[tuple[SeasonCard, str]]:
        return scraper.parse_listing(
            html, origin, is_anime=self.is_anime, series_only=kind.series_only
        )


FSTREAM_LISTINGS = Listings(
    description="Films & series · French audio",
    kinds={
        "films": Kind(
            "Films",
            "/films/",
            genres=[
                ("Action", "/films/actions/"),
                ("Animation", "/films/animations/"),
                ("Arts martiaux", "/art-martiaux/"),
                ("Aventure", "/films/aventures/"),
                ("Biopic", "/films/biopics/"),
                ("Comédie", "/films/comedies/"),
                ("Documentaire", "/films/documentaires/"),
                ("Drame", "/films/drames/"),
                ("Espionnage", "/films/espionnages/"),
                ("Famille", "/films/familles/"),
                ("Fantastique", "/films/fantastiques/"),
                ("Guerre", "/films/guerres/"),
                ("Historique", "/films/historiques/"),
                ("Horreur", "/films/epouvante-horreurs/"),
                ("Policier", "/films/policiers/"),
                ("Romance", "/films/romances/"),
                ("Science-fiction", "/films/science-fictions/"),
                ("Thriller", "/films/thrillers/"),
                ("Western", "/films/westerns/"),
            ],
            collections=[
                ("Films du moment", "/films/top-film/"),
                ("Notre sélection", "/films/cultes/"),
                ("Avec VF", "/films/vf/"),
                ("Avec VOSTFR", "/xfsearch/version-film/VOSTFR/"),
                ("Sortis en 2026", "/xfsearch/date-de-sortie/2026/"),
                ("Sortis en 2025", "/xfsearch/date-de-sortie/2025/"),
                ("Sortis en 2024", "/xfsearch/date-de-sortie/2024/"),
            ],
        ),
        "series": Kind(
            "Series",
            "/s-tv/",
            genres=[
                ("Action", "/action-serie-/"),
                ("Animation", "/animation-serie-/"),
                ("Aventure", "/aventure-series-/"),
                ("Biopic", "/serie-biopic-/"),
                ("Comédie", "/comedie-serie-/"),
                ("Documentaire", "/documentaire-serie-/"),
                ("Drame", "/drame-serie-/"),
                ("Famille", "/familles-series-/"),
                ("Fantastique", "/fantastique-series-/"),
                ("Historique", "/serie-historiques-/"),
                ("Horreur", "/horreur-serie-/"),
                ("Judiciaire", "/judiciare-series-/"),
                ("K-drama", "/k-drama-/"),
                ("Médical", "/medical-series-/"),
                ("Policier", "/policier-series-/"),
                ("Romance", "/romance-series-/"),
                ("Science-fiction", "/science-fiction-series-/"),
                ("Télé-réalité", "/streaming-tv-realits/"),
                ("Thriller", "/thriller-series-/"),
                ("Western", "/western-series-/"),
            ],
            collections=[
                ("Séries du moment", "/s-tv/sries-du-moment/"),
                ("Avec VF", "/s-tv/s-vf/"),
                ("VOSTFR", "/s-tv/s-vostfr/"),
                ("VOSTENG", "/s-tv/s-vo/"),
                ("Netflix", "/s-tv/netflix-series-/"),
                ("Prime Video", "/s-tv/serie-amazon-prime-videos/"),
                ("Disney+", "/s-tv/series-disney-plus/"),
                ("Apple TV+", "/s-tv/series-apple-tv/"),
                ("En cours", "/series/en-cours/"),
                ("Terminées", "/series/terminees/"),
                ("Annulées", "/series/annulees/"),
            ],
            series_only=True,
        ),
    },
    shelves=[
        ("Films du moment", {"kind": "films", "list": "/films/top-film/"}),
        ("Séries du moment", {"kind": "series", "list": "/s-tv/sries-du-moment/"}),
        ("Nouveaux films", {"kind": "films"}),
        ("Nouvelles séries", {"kind": "series"}),
        ("Films · Action", {"kind": "films", "genre": "/films/actions/"}),
        ("Films · Comédie", {"kind": "films", "genre": "/films/comedies/"}),
    ],
)

FRENCH_MANGA_LISTINGS = Listings(
    description="Anime · French dubs & subtitles",
    kinds={
        "anime": Kind(
            "Anime",
            "/manga-streaming-1/",
            genres=[
                ("Action", "/xfsearch/manga_genre/Action/"),
                ("Action & aventure", "/xfsearch/manga_genre/Action+%26+Adventure/"),
                ("Aventure", "/xfsearch/manga_genre/Aventure/"),
                ("Comédie", "/xfsearch/manga_genre/Com%C3%A9die/"),
                ("Crime", "/xfsearch/manga_genre/Crime/"),
                ("Drame", "/xfsearch/manga_genre/Drame/"),
                ("Fantastique", "/xfsearch/manga_genre/Fantastique/"),
                ("Guerre & politique", "/xfsearch/manga_genre/War+%26+Politics/"),
                ("Mystère", "/xfsearch/manga_genre/Myst%C3%A8re/"),
                ("Romance", "/xfsearch/manga_genre/Romance/"),
                ("Science-fiction", "/xfsearch/manga_genre/Science-Fiction/"),
                (
                    "SF & fantastique",
                    "/xfsearch/manga_genre/Science-Fiction+%26+Fantastique/",
                ),
                ("Thriller", "/xfsearch/manga_genre/Thriller/"),
            ],
            collections=[
                ("VF", "/mangas-vf/"),
                ("VOSTFR", "/mangas-vostfr/"),
                ("VF + VOSTFR", "/xfsearch/version-serie/VF+VOSTFR/"),
                ("VOSTENG", "/xfsearch/version-serie/VOSTENG/"),
                ("En cours", "/xfsearch/serie-statut/En+cours/"),
                ("Terminés", "/xfsearch/serie-statut/Termin%C3%A9/"),
                ("Films", "/xfsearch/serie-statut/Film/"),
                ("Films d'animation", "/manga-streaming-1/film-danimation/"),
                ("Coups de cœur", "/manga-streaming-1/coups-de-cur/"),
            ],
        ),
    },
    shelves=[
        ("Récemment mis à jour", {}),
        ("Coups de cœur", {"list": "/manga-streaming-1/coups-de-cur/"}),
        ("En VF", {"list": "/mangas-vf/"}),
        ("Films d'animation", {"list": "/manga-streaming-1/film-danimation/"}),
        ("Action", {"genre": "/xfsearch/manga_genre/Action/"}),
        ("Romance", {"genre": "/xfsearch/manga_genre/Romance/"}),
    ],
)
