from __future__ import annotations

import dataclasses
from abc import ABC, abstractmethod
from collections.abc import Callable
from dataclasses import dataclass, field

from sestudio.models import Episode, SeasonCard, StreamSource, Subtitle
from sestudio.providers.base import StreamProvider

# Preferred host-resolver order shared by stream resolution and downloads.
# Single source of truth — sites may override via provider_order().
DEFAULT_PROVIDER_ORDER: tuple[str, ...] = (
    "uqload",
    "vidzy",
    "premium",
    "netu",
    "luluvid",
    "filmoon",
    "voe",
)


@dataclass
class PageResult:
    """Everything a title page yields in one fetch."""

    season: int  # 0 for films
    episodes: list[Episode]
    is_film: bool
    available_langs: list[str] = field(default_factory=list)


@dataclass(frozen=True)
class StreamCandidate:
    """One resolvable playback option for an episode.

    ``provider`` is the label shown in the UI and recorded on download jobs; by
    default it is a key into the shared host-resolver registry, but a site that
    overrides resolve_candidate() may use any scheme it likes.
    """

    provider: str
    embed_url: str


@dataclass(frozen=True)
class ProxyFix:
    """Extra request headers and a body rewrite for one proxied resource."""

    headers: dict[str, str]
    transform: Callable[[bytes], bytes]


class SiteError(Exception):
    """Raised by a site for scrape/parse failures (routes map it to 502)."""


class SiteBusy(SiteError):
    """The site works but refuses us for now: too many requests (429).
    *wait* is how long, in seconds, before it is worth asking again."""

    def __init__(self, message: str, wait: float = 3.0) -> None:
        super().__init__(message)
        self.wait = wait


# A search that always finds something: how Health tells a working site from
# one whose front page alone is up.
PROBE_QUERY = "star"


def _normalise(name: str) -> str:
    """Loose title identity: case, accents-as-written and punctuation dropped."""
    return "".join(ch for ch in name.casefold() if ch.isalnum())


def same_name(card: SeasonCard, title: str) -> bool:
    wanted = _normalise(title)
    return bool(wanted) and wanted in (
        _normalise(card.series_name),
        _normalise(card.title),
    )


class ContentSite(ABC):
    """A content catalog website (search + title pages + stream candidates).

    Distinct from StreamProvider: providers resolve a single host's embed to a
    playable URL and are shared across sites; a ContentSite owns everything
    specific to one website, including how its embeds become streams.
    """

    id: str
    display_name: str
    # The site's own front page, for a link out of the app ("" for none).
    home_url: str = ""
    is_anime: bool = False
    # Whether the title search asks this site at all.
    searchable: bool = True
    # How many titles a minute a check over many may ask, for a site that
    # counts searches; None is no limit but the usual gap.
    checks_a_minute: int | None = None
    # Download folder for standalone films (season == 0).
    films_dirname: str = "sestudio_films"

    @abstractmethod
    def search(self, query: str) -> list[SeasonCard]:
        """Return search results; every card must have card.source == self.id."""

    @abstractmethod
    def fetch_page(self, url: str, lang: str = "vf") -> PageResult:
        """Fetch a title page (series season or film) owned by this site."""

    def owns_url(self, url: str) -> bool:
        """Fallback routing when a request carries no source id."""
        return False

    def web_url(self, url: str) -> str:
        """Where a title's page_url opens in a browser, when the site's own
        pages live at another address than the one this app keys titles by."""
        return url

    def lookup(self, title: str) -> list[SeasonCard]:
        """The cards that may be this very title, for a check over many titles.

        A site whose search costs several requests overrides this with less.
        """
        return self.search(title)

    def refresh(self) -> None:
        """Re-resolve whatever the site caches about itself.

        Called at startup and then periodically. Sites whose domain rotates
        override this; for the rest it is a no-op. Runs in a worker thread, and
        raising is fine — the caller logs and carries on with the old value.
        """

    def self_test(self) -> str | None:
        """Why the site is broken though its front page answers, or None.

        Health asks this after the front page probe: a front page can stay up
        (cached, or a mere landing page) while the search behind it is gone.
        """
        if not self.searchable:
            return None
        try:
            if not self.search(PROBE_QUERY):
                return f"search finds nothing for {PROBE_QUERY!r}"
        except SiteBusy:
            return None
        except SiteError as exc:
            return str(exc)
        return None

    def provider_order(self) -> tuple[str, ...]:
        return DEFAULT_PROVIDER_ORDER

    def proxy_fix(self, url: str) -> ProxyFix | None:
        """How the stream proxy must fetch and rewrite this upstream URL, if at all.

        For hosts whose media only plays after their own player rewrites part
        of it (an obfuscated HLS key). The proxy reads such a body whole, so a
        site returns a fix only for the small resources that need one.
        """
        return None

    def stream_candidates(self, embed_urls: dict[str, str]) -> list[StreamCandidate]:
        """Order an episode's provider→embed map into resolvable candidates."""
        names = [p for p in self.provider_order() if p in embed_urls]
        names += [p for p in embed_urls if p not in names]
        return [StreamCandidate(p, embed_urls[p]) for p in names]

    def resolve_candidate(
        self,
        candidate: StreamCandidate,
        host_resolvers: dict[str, StreamProvider],
    ) -> StreamSource:
        """Resolve one candidate to a playable stream.

        Default: delegate to the shared host-resolver registry. Sites serving
        direct stream URLs override this and ignore host_resolvers.
        """
        handler = host_resolvers.get(candidate.provider)
        if handler is None:
            raise SiteError(f"No resolver for provider {candidate.provider!r}")
        return handler.get_stream_url(candidate.embed_url)

    def subtitles(self, path: str) -> list[Subtitle]:
        """The subtitles a StreamSource left to ask for (``subtitles_from``)."""
        return []

    def with_subtitles(self, source: StreamSource) -> StreamSource:
        """*source* with those it left to ask for, for what saves or needs them."""
        if source.subtitles_from is None:
            return source
        found = self.subtitles(source.subtitles_from[1])
        return dataclasses.replace(source, subtitles=found, subtitles_from=None)
