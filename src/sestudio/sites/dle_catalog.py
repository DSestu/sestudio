"""Discover support shared by the DLE-CMS sites (fstream, french-manga, flemmix).

A DLE site lists titles as category pages (``/films/``, ``/films/action/``),
pages them as ``page/N/`` and sorts them from a form post. Only the card markup
differs between sites, so each one supplies ``parse_listing``.
"""

from __future__ import annotations

from abc import abstractmethod
from dataclasses import dataclass, field
from typing import Any

from sestudio import scraper
from sestudio.catalogs import Catalog, FilterField, TtlCache, parallel
from sestudio.catalogs import card as catalog_card
from sestudio.http_client import new_client
from sestudio.models import SeasonCard
from sestudio.sites.base import SiteError

# DLE's own list orders; a title sort reads A–Z only ascending.
_SORTS = [
    ("date", "Newest"),
    ("rating", "Top rated"),
    ("news_read", "Most viewed"),
    ("comm_num", "Most commented"),
    ("title", "Title A–Z"),
]


@dataclass(frozen=True)
class Kind:
    """One kind of title a DLE site lists (films, series), as category paths."""

    label: str
    path: str
    genres: list[tuple[str, str]] = field(default_factory=list)
    # Other lists of the same kind: by version, platform, status, year.
    collections: list[tuple[str, str]] = field(default_factory=list)
    series_only: bool = False


@dataclass(frozen=True)
class Listings:
    description: str
    kinds: dict[str, Kind]
    # Home rows: (title, filter values).
    shelves: list[tuple[str, dict[str, str]]]


class DleCatalog(Catalog):
    """Discover for a DLE site. Needs ``id``, ``display_name``, ``base_url``,
    ``is_anime``, ``listings``, ``_origin`` and ``_shelves`` (TtlCaches)."""

    id: str
    display_name: str
    base_url: str
    is_anime: bool
    listings: Listings | None
    _origin: TtlCache
    _shelves: TtlCache

    @abstractmethod
    def parse_listing(
        self, html: str, origin: str, kind: Kind
    ) -> list[tuple[SeasonCard, str]]:
        """The (card, blurb) pairs of one listing page."""

    def available(self) -> bool:
        return self.listings is not None

    def _kind(self, values: dict[str, str]) -> tuple[str, Kind]:
        assert self.listings
        kinds = self.listings.kinds
        kid = values.get("kind", "")
        kid = kid if kid in kinds else next(iter(kinds))
        return kid, kinds[kid]

    def schema(self, values: dict[str, str]) -> list[FilterField]:
        assert self.listings
        kid, kind = self._kind(values)
        fields: list[FilterField] = []
        if len(self.listings.kinds) > 1:
            fields.append(
                FilterField(
                    "kind",
                    "Type",
                    "select",
                    [
                        {"value": k, "label": v.label}
                        for k, v in self.listings.kinds.items()
                    ],
                    default=next(iter(self.listings.kinds)),
                    reload=True,
                    lead="switch",
                )
            )
        fields.append(
            FilterField(
                "sort",
                "Sort",
                "select",
                [{"value": v, "label": label} for v, label in _SORTS],
                default="date",
                lead="menu",
            )
        )
        if kind.genres:
            fields.append(
                FilterField(
                    "genre",
                    "Genre",
                    "select",
                    [{"value": "", "label": "All"}]
                    + [{"value": p, "label": label} for label, p in kind.genres],
                    quick=True,
                )
            )
        if kind.collections:
            fields.append(
                FilterField(
                    "list",
                    "List",
                    "select",
                    [{"value": "", "label": f"All {kind.label.lower()}"}]
                    + [{"value": p, "label": label} for label, p in kind.collections],
                )
            )
        return fields

    def _resolve_origin(self) -> str:
        # Some domains redirect to a versioned subdomain, as search does.
        with new_client(headers=scraper.HEADERS) as client:
            resp = scraper.fetch(client, "GET", self.base_url)
        return "/".join(str(resp.url).split("/")[:3])

    def discover(self, values: dict[str, str], page: int) -> dict[str, Any]:
        _, kind = self._kind(values)
        known = lambda pairs, v: v if v in {p for _, p in pairs} else ""  # noqa: E731
        genre = known(kind.genres, values.get("genre", ""))
        listed = known(kind.collections, values.get("list", ""))
        # A DLE page is one category: a genre and a list can't be combined.
        path = (genre or listed or kind.path).rstrip("/") + "/"
        note = (
            f"Genre only: {self.display_name} can't list a genre within another list."
            if genre and listed
            else ""
        )
        sort = values.get("sort", "date")
        sort = sort if sort in dict(_SORTS) else "date"
        try:
            origin = self._origin.get("origin", self._resolve_origin)
            url = f"{origin}{path}" + (f"page/{page}/" if page > 1 else "")
            with new_client(headers=scraper.HEADERS) as client:
                if sort == "date":
                    resp = scraper.fetch(client, "GET", url)
                else:
                    # DLE sorts a list from a form post, not a query string.
                    scope = "xfsearch" if "/xfsearch/" in path else "cat"
                    resp = scraper.fetch(
                        client,
                        "POST",
                        url,
                        data={
                            "dlenewssortby": sort,
                            "dledirection": "asc" if sort == "title" else "desc",
                            "set_new_sort": f"dle_sort_{scope}",
                            "set_direction_sort": f"dle_direction_{scope}",
                        },
                    )
            # Past the last page DLE answers 404.
            if resp.status_code == 404 and page > 1:
                return {"cards": [], "page": page, "has_more": False, "note": note}
            resp.raise_for_status()
        except Exception as exc:
            raise SiteError(f"{self.id} listing failed: {exc}") from exc
        found = self.parse_listing(resp.text, origin, kind)
        cards = []
        for season_card, blurb in found:
            season_card.source = self.id
            cards.append(
                catalog_card(
                    season_card.newsid,
                    season_card.title,
                    season_card.poster_url,
                    {"card": vars(season_card)},
                    year=season_card.year,
                    overview=blurb,
                )
            )
        return {
            "cards": cards,
            "page": page,
            # The "next" arrow is a link until the last page.
            "has_more": 'class="pnext"><a ' in resp.text,
            "note": note,
        }

    def shelves(self, values: dict[str, str] | None = None) -> list[dict[str, Any]]:
        return self._shelves.get("all", self._fetch_shelves)

    def _fetch_shelves(self) -> list[dict[str, Any]]:
        assert self.listings
        specs = self.listings.shelves
        pages = parallel([lambda v=v: self.discover(v, 1) for _, v in specs])
        return [
            {
                "id": f"shelf-{i}",
                "title": title,
                "cards": got["cards"][:18],
                "values": values,
            }
            for i, ((title, values), got) in enumerate(zip(specs, pages))
            if got and got["cards"]
        ]
