"""Browsable catalogues: shelves and filtered discovery, one per source of titles.

A catalogue is distinct from a ContentSite: a site plays video, a catalogue
lists titles to pick from. A site may be both (UniqueStream); TMDB is only a
catalogue, whose cards are found on the sites by searching their title.

Each catalogue describes its own filters as data (FilterField), so the UI draws
them without knowing the catalogue — a new source with its own discovery needs
no frontend code. Filter values travel as flat strings: a select is its value,
a multi is comma-joined, a range is "lo,hi".
"""

from __future__ import annotations

import time
from abc import ABC, abstractmethod
from calendar import monthrange
from collections.abc import Callable
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass, field
from datetime import date, timedelta
from typing import Any, TypeVar

from sestudio import tmdb
from sestudio.config import tmdb_key

T = TypeVar("T")


@dataclass
class FilterField:
    key: str
    label: str
    type: str  # "select" | "multi" | "range" | "preset"
    # A range's options are its named values ("1990s"); an option's `hint` is
    # read beside its label.
    options: list[dict[str, str]] = field(default_factory=list)
    # select: a value; multi: a comma-joined list ("" for none); range: "lo,hi".
    default: str = ""
    # Range bounds; a bound left at its extreme means "open".
    min: int = 0
    max: int = 0
    step: int = 1
    # Other fields' options depend on this one: the UI refetches the schema
    # when it changes and drops values the new options no longer offer.
    reload: bool = False
    # A multi the catalogue can only combine so far (0 = unlimited).
    max_selected: int = 0
    # The field people reach for most (genres): shown as one-click chips
    # where the screen has room, rather than behind a dropdown.
    quick: bool = False
    # Always first and never counted as a set filter: "switch" shows every
    # option side by side, "menu" opens them.
    lead: str = ""
    # The options to show first; the others wait behind "more" ([] = all).
    common: list[str] = field(default_factory=list)
    # The multi this select says how to combine: drawn with it, not on its own.
    modifies: str = ""
    # One line under the choices, saying what the field also does.
    hint: str = ""
    # preset: the values of other fields that one tap sets, or removes.
    sets: dict[str, str] = field(default_factory=dict)


class Catalog(ABC):
    id: str
    label: str
    # One line under the catalogue's name, saying what it lists.
    description: str = ""
    # The catalogue's own website, for a link out of the app ("" for none).
    home_url: str = ""

    def available(self) -> bool:
        return True

    @abstractmethod
    def schema(self, values: dict[str, str]) -> list[FilterField]:
        """The filters this catalogue offers, given the current values."""

    @abstractmethod
    def shelves(self) -> list[dict[str, Any]]:
        """Rows for a landing page: {id, title, cards, values} — `values` are
        the filters that list the same titles in full ("See all")."""

    @abstractmethod
    def discover(self, values: dict[str, str], page: int) -> dict[str, Any]:
        """One page of titles: {cards, page, has_more, note}. `note` says when
        the catalogue ignored part of the request, or added to it ("" otherwise).
        A catalogue that can count adds `total` and how it reads, `total_label`."""


def card(
    key: str,
    title: str,
    poster_url: str,
    open_: dict[str, Any],
    *,
    year: int = 0,
    rating: float = 0.0,
    overview: str = "",
    badge: str = "",
    genres: list[str] | None = None,
) -> dict[str, Any]:
    """A catalogue card. `open_` is {"card": <SeasonCard dict>} for a title a
    site plays directly, or {"search": {"term", "year"}} for one the sites
    must be searched for."""
    return {
        "key": key,
        "title": title,
        "year": year,
        "poster_url": poster_url,
        "rating": rating,
        "overview": overview,
        "badge": badge,
        "genres": genres or [],
        "open": open_,
    }


def split(value: str) -> list[str]:
    return [v for v in value.split(",") if v]


def parse_range(value: str, lo: int, hi: int) -> tuple[int, int]:
    """A "lo,hi" value clamped to the field's bounds; anything malformed is open."""
    try:
        a, b = (int(float(v)) for v in value.split(","))
    except ValueError:
        return lo, hi
    return max(lo, min(a, hi)), max(lo, min(b, hi))


def parallel(fns: list[Callable[[], T]]) -> list[T | None]:
    """Run blocking calls side by side; a failing one yields None, not an error,
    since a shelf that cannot load should only hide itself."""

    def safe(fn: Callable[[], T]) -> T | None:
        try:
            return fn()
        except Exception:  # noqa: BLE001
            return None

    with ThreadPoolExecutor(max_workers=8) as pool:
        return list(pool.map(safe, fns))


class TtlCache:
    """A tiny per-process cache: shelves are fetched on every Home visit, and
    the lists behind them change by the hour, not by the second."""

    def __init__(self, ttl: float) -> None:
        self.ttl = ttl
        self._items: dict[str, tuple[float, Any]] = {}

    def get(self, key: str, compute: Callable[[], T]) -> T:
        hit = self._items.get(key)
        if hit and time.monotonic() - hit[0] < self.ttl:
            return hit[1]
        value = compute()
        self._items[key] = (time.monotonic(), value)
        return value


# --- TMDB -------------------------------------------------------------------

_TMDB_SORTS = [
    ("popularity.desc", "Most popular"),
    ("vote_average.desc", "Top rated"),
    ("date.desc", "Newest"),
    ("date.asc", "Oldest"),
    ("title.asc", "Title A–Z"),
]
# A rating sort needs a floor: without one, page after page is titles nobody
# has heard of, rated 10 (or 0) by a single vote.
_RATING_SORT_MIN_VOTES = 200
# The genres Home shows a row for (TMDB movie genre ids).
_TMDB_SHELF_GENRES = [28, 35, 878, 27, 16, 18]
_FIRST_YEAR = 1900
# TMDB stops counting a list just above this.
_TMDB_COUNTS_TO = 20_000
# A minimum score needs one too: 7+ from a handful of votes says nothing. Lower,
# as is Top rated's over a recent period: new titles had less time to get votes.
_SCORE_MIN_VOTES = 50
# The genres to offer before the rest.
_TMDB_COMMON_GENRES = {
    "movie": [28, 35, 18, 27, 10749, 878, 53],
    "tv": [80, 35, 18, 10759, 10765, 16, 9648],
}
# News, soaps and talk shows air daily, which makes them TMDB's most popular
# series: left out of that list unless asked for.
_TMDB_DAILY_GENRES = ["10763", "10766", "10767"]
_TMDB_LANGUAGES = [
    ("", "Any"),
    ("fr", "French"),
    ("en", "English"),
    ("ko", "Korean"),
    ("ja", "Japanese"),
    ("es", "Spanish"),
    ("it", "Italian"),
    ("ar", "Arabic"),
    ("zh", "Chinese"),
    ("da", "Danish"),
    ("nl", "Dutch"),
    ("de", "German"),
    ("hi", "Hindi"),
    ("no", "Norwegian"),
    ("pl", "Polish"),
    ("pt", "Portuguese"),
    ("ru", "Russian"),
    ("sv", "Swedish"),
    ("th", "Thai"),
    ("tr", "Turkish"),
]
_RECENT_MONTHS = (3, 6, 12)
_GOOD_AND_RECENT = {"years": "last:12", "score": "7,10"}


def months_before(day: date, months: int) -> date:
    """The same day *months* earlier, or that month's last day if it is shorter."""
    year, month = divmod(day.year * 12 + day.month - 1 - months, 12)
    return date(year, month + 1, min(day.day, monthrange(year, month + 1)[1]))


def _count(kind: str, total: int) -> str:
    """How many titles match, as read: "561 films"."""
    noun = "series" if kind == "tv" else "film" if total == 1 else "films"
    if total > _TMDB_COUNTS_TO:
        return f"{_TMDB_COUNTS_TO:,}+ {noun}"
    return f"{total:,} {noun}"


def _recent_months(years: str) -> int:
    """The months of a "last:N" period, 0 for any other value."""
    n = years.removeprefix("last:")
    return int(n) if n != years and n in map(str, _RECENT_MONTHS) else 0


def _tmdb_sort(kind: str, sort: str) -> str:
    """The generic sort names mapped onto TMDB's per-kind field names."""
    if sort.startswith("date."):
        field_ = "primary_release_date" if kind == "movie" else "first_air_date"
        return field_ + sort[len("date") :]
    if sort.startswith("title."):
        return ("title" if kind == "movie" else "name") + sort[len("title") :]
    return sort


class TmdbCatalog(Catalog):
    id = "tmdb"
    label = "TMDB"
    description = "Every film & series · rated"
    home_url = "https://www.themoviedb.org"

    def __init__(self) -> None:
        self._shelves = TtlCache(600)

    def available(self) -> bool:
        return bool(tmdb_key())

    def _last_year(self) -> int:
        return date.today().year + 5

    def schema(self, values: dict[str, str]) -> list[FilterField]:
        kind = values.get("kind") if values.get("kind") in ("movie", "tv") else "movie"
        genres = tmdb.genres(kind)
        last = self._last_year()
        offered = {g["id"] for g in genres}
        top_votes = (
            _SCORE_MIN_VOTES
            if _recent_months(values.get("years", ""))
            else _RATING_SORT_MIN_VOTES
        )
        # How several genres combine is only a question once there are several.
        match = (
            [
                FilterField(
                    "match",
                    "Match",
                    "select",
                    [
                        {"value": "any", "label": "Any of these"},
                        {"value": "all", "label": "All of these"},
                    ],
                    default="any",
                    modifies="genres",
                )
            ]
            if len(split(values.get("genres", ""))) > 1
            else []
        )
        return [
            FilterField(
                "kind",
                "Type",
                "select",
                [
                    {"value": "movie", "label": "Films"},
                    {"value": "tv", "label": "Series"},
                ],
                default="movie",
                reload=True,
                lead="switch",
            ),
            FilterField(
                "sort",
                "Sort",
                "select",
                [
                    {
                        "value": v,
                        "label": label,
                        "hint": f"{top_votes}+ votes"
                        if v.startswith("vote_average.")
                        else "",
                    }
                    for v, label in _TMDB_SORTS
                ],
                default="popularity.desc",
                lead="menu",
            ),
            FilterField(
                "good-recent", "Good & recent", "preset", sets=dict(_GOOD_AND_RECENT)
            ),
            FilterField(
                "genres",
                "Genres",
                "multi",
                [{"value": str(g["id"]), "label": g["name"]} for g in genres],
                quick=True,
                reload=True,
                common=[str(g) for g in _TMDB_COMMON_GENRES[kind] if g in offered],
            ),
            *match,
            FilterField(
                "years",
                "Years",
                "range",
                [
                    {"value": f"last:{n}", "label": f"Last {n} months"}
                    for n in _RECENT_MONTHS
                ]
                + [
                    {"value": f"{y},{y + 9}", "label": f"{y}s"}
                    for y in range(2020, 1969, -10)
                ]
                + [{"value": f"{_FIRST_YEAR},1969", "label": "Before 1970"}],
                default=f"{_FIRST_YEAR},{last}",
                min=_FIRST_YEAR,
                max=last,
                reload=True,
            ),
            FilterField(
                "language",
                "Language",
                "select",
                [{"value": v, "label": label} for v, label in _TMDB_LANGUAGES],
                common=[v for v, _ in _TMDB_LANGUAGES[:7]],
                hint="The language it was made in.",
            ),
            FilterField(
                "score",
                "Score",
                "select",
                [{"value": "0,10", "label": "Any"}]
                + [{"value": f"{n},10", "label": f"{n}+"} for n in range(6, 10)],
                default="0,10",
                hint=f"A minimum also asks for {_SCORE_MIN_VOTES}+ votes.",
            ),
            FilterField(
                "release",
                "Release",
                "select",
                [
                    {"value": "out", "label": "Out now"},
                    {"value": "upcoming", "label": "Coming soon"},
                    {"value": "all", "label": "Both"},
                ],
                default="out",
            ),
        ]

    def _cards(self, results: list[dict[str, Any]]) -> list[dict[str, Any]]:
        names: dict[int, str] = {}
        for kind in {r["kind"] for r in results}:
            try:
                names.update({g["id"]: g["name"] for g in tmdb.genres(kind)})
            except tmdb.TmdbUnavailable:
                pass  # cards without genre names beat no cards
        today = date.today().isoformat()
        return [
            card(
                f"{r['kind']}-{r['tmdb_id']}",
                r["title"],
                r["poster_url"],
                {"search": {"term": r["title"], "year": r["year"]}},
                year=r["year"],
                rating=r["rating"],
                overview=r["overview"],
                # An announced title is dated to the day: the year alone would
                # not say how far off it is.
                badge=r["release_date"] if r["release_date"] > today else "",
                genres=[names[g] for g in r["genre_ids"] if g in names],
            )
            for r in results
        ]

    def discover(self, values: dict[str, str], page: int) -> dict[str, Any]:
        kind = values.get("kind") if values.get("kind") in ("movie", "tv") else "movie"
        sort = values.get("sort", "")
        if sort not in dict(_TMDB_SORTS):  # one an old link still carries
            sort = "popularity.desc"
        genres = split(values.get("genres", ""))
        years = values.get("years", "")
        score = values.get("score", "")
        today = date.today()
        last = self._last_year()
        recent = _recent_months(years)
        if recent:
            from_date = months_before(today, recent).isoformat()
            to_date = today.isoformat()
        else:
            lo, hi = parse_range(years, _FIRST_YEAR, last)
            from_date = f"{lo}-01-01" if lo > _FIRST_YEAR else ""
            to_date = f"{hi}-12-31" if hi < last else ""
        # Bound the request, not only the response: under a "Newest" sort every
        # title on page one would otherwise be an unreleased announcement.
        release = values.get("release", "out")
        if release == "out":
            to_date = min(to_date or today.isoformat(), today.isoformat())
        elif release == "upcoming":
            from_date = max(from_date, (today + timedelta(days=1)).isoformat())
        min_score, _ = parse_range(score, 0, 10)
        min_votes = 0
        # Upcoming titles have hardly any votes yet: a floor would list nothing.
        if release != "upcoming":
            if min_score:
                min_votes = _SCORE_MIN_VOTES
            if sort.startswith("vote_average."):
                min_votes = _SCORE_MIN_VOTES if recent else _RATING_SORT_MIN_VOTES
        left_out = (
            kind == "tv"
            and (
                sort == "popularity.desc"
                or _GOOD_AND_RECENT == {"years": years, "score": score}
            )
            and not set(genres) & set(_TMDB_DAILY_GENRES)
        )
        language = values.get("language", "")
        res = tmdb.discover(
            kind,
            _tmdb_sort(kind, sort),
            ("," if values.get("match") == "all" else "|").join(genres),
            min_score=float(min_score),
            min_votes=min_votes,
            from_date=from_date,
            to_date=to_date,
            page=page,
            original_language=language if language in dict(_TMDB_LANGUAGES) else "",
            without_genres="|".join(_TMDB_DAILY_GENRES) if left_out else "",
        )
        return {
            "cards": self._cards(res["results"]),
            "page": res["page"],
            "has_more": res["page"] < res["total_pages"],
            "total": res["total"],
            "total_label": _count(kind, res["total"]),
            "note": "News, talk shows and soaps are left out. Pick their genre to see them."
            if left_out
            else "",
        }

    def shelves(self) -> list[dict[str, Any]]:
        return self._shelves.get("all", self._fetch_shelves)

    def _fetch_shelves(self) -> list[dict[str, Any]]:
        names = {g["id"]: g["name"] for g in tmdb.genres("movie")}
        picked = [g for g in _TMDB_SHELF_GENRES if g in names]
        trending, *rows = parallel(
            [tmdb.catalog]
            + [
                (
                    lambda g=g: tmdb.discover(
                        "movie", genres=str(g), to_date=date.today().isoformat()
                    )["results"][:12]
                )
                for g in picked
            ]
        )
        shelves = [
            {
                "id": "trending",
                "title": "Trending this week",
                "cards": self._cards(trending or []),
                "values": {},
            }
        ] + [
            {
                "id": f"genre-{g}",
                "title": names[g],
                "cards": self._cards(row or []),
                "values": {"kind": "movie", "genres": str(g)},
            }
            for g, row in zip(picked, rows)
        ]
        found = [s for s in shelves if s["cards"]]
        if not found:
            # Every row failed: an error offers a retry, and isn't cached.
            raise tmdb.TmdbUnavailable("TMDB didn't answer")
        return found


def build_catalogs(sites: dict[str, Any]) -> dict[str, Catalog]:
    """Every catalogue, in the order the UI lists them: sites first."""
    catalogs: dict[str, Catalog] = {
        sid: site for sid, site in sites.items() if isinstance(site, Catalog)
    }
    catalogs["tmdb"] = TmdbCatalog()
    return catalogs
