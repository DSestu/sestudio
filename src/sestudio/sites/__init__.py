from __future__ import annotations

from sestudio.sites.base import (
    DEFAULT_PROVIDER_ORDER,
    ContentSite,
    PageResult,
    SiteError,
    StreamCandidate,
)

__all__ = [
    "DEFAULT_PROVIDER_ORDER",
    "ContentSite",
    "PageResult",
    "SiteError",
    "StreamCandidate",
    "build_sites",
    "site_for",
]

ANIME_DOMAIN = "https://french-manga.net"


def build_sites(fstream_domain: str | None = None) -> dict[str, ContentSite]:
    """Build the registry of content sites, keyed by site id."""
    # Imported here, not at module level: scraper imports sites.base, so a
    # top-level import of fstream (which imports scraper) would be circular.
    from sestudio.sites.bflix import BflixSite
    from sestudio.sites.creators import TwitchSite, YouTubeSite
    from sestudio.sites.fstream import (
        FRENCH_MANGA_LISTINGS,
        FSTREAM_LISTINGS,
        FstreamSite,
    )
    from sestudio.sites.flemmix import FlemmixSite
    from sestudio.sites.kisskh import KisskhSite
    from sestudio.sites.uniquestream import UniqueStreamSite
    from sestudio.sites.web import WebSite

    return {
        "flemmix": FlemmixSite(),
        "fstream": FstreamSite(
            "fstream",
            "FStream",
            fstream_domain or "https://fstream.top",
            listings=FSTREAM_LISTINGS,
            rotating=True,
        ),
        "french-manga": FstreamSite(
            "french-manga",
            "French-Manga",
            ANIME_DOMAIN,
            is_anime=True,
            listings=FRENCH_MANGA_LISTINGS,
        ),
        "kisskh": KisskhSite(),
        "uniquestream": UniqueStreamSite(),
        "bflix": BflixSite(),
        "youtube": YouTubeSite(),
        "twitch": TwitchSite(),
        "web": WebSite(),
    }


def site_for(
    sites: dict[str, ContentSite], source: str | None, url: str = ""
) -> ContentSite:
    """Pick the site owning a request.

    Explicit unknown source raises KeyError (routes map it to 400); an absent
    source falls back to owns_url() and finally to "fstream" so pre-multi-site
    deep links, library entries and API callers keep working. An explicit
    "fstream" is checked the same way: it was the default label for years, so
    old downloads carry it for pages of French-Manga.
    """
    if source and source != "fstream":
        return sites[source]
    if url:
        for site in sites.values():
            if site.owns_url(url):
                return site
    return sites["fstream"]
