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

import threading
import time
from abc import ABC, abstractmethod
from calendar import monthrange
from collections import defaultdict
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
    # The landing page has shelves of its own for each value: choosing one stays
    # there instead of opening the filtered list.
    shelves: bool = False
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
    def shelves(self, values: dict[str, str] | None = None) -> list[dict[str, Any]]:
        """Rows for a landing page: {id, title, cards, values} — `values` are
        the filters that list the same titles in full ("See all"). Asked with
        the fields marked `shelves`, and `landing` when it is for Discover's
        own page rather than a row elsewhere (Home)."""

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
    site plays directly, or {"search": {"term", "year", "film"}} for one the sites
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

    def drop(self, key: str) -> None:
        self._items.pop(key, None)


class StaleCache:
    """A cache for lists that take seconds to make and change by the day: past
    its *ttl*, or once made from another *version* of its inputs, the old list
    is given at once and a new one made behind it."""

    def __init__(self, ttl: float) -> None:
        self.ttl = ttl
        self._items: dict[str, tuple[float, str, Any]] = {}
        # One maker per key: two pages opened together must not ask twice.
        self._locks: defaultdict[str, threading.Lock] = defaultdict(threading.Lock)

    def get(self, key: str, compute: Callable[[], T], version: str = "") -> T:
        lock = self._locks[key]
        if key not in self._items:
            with lock:
                if key not in self._items:
                    value = compute()
                    self._items[key] = (time.monotonic(), version, value)
        made, was, value = self._items[key]
        old = time.monotonic() - made >= self.ttl or was != version
        if old and lock.acquire(blocking=False):

            def refresh() -> None:
                try:
                    self._items[key] = (time.monotonic(), version, compute())
                except Exception:  # noqa: BLE001
                    # Keep the old list, and wait before asking again.
                    again = time.monotonic() - self.ttl + 600
                    self._items[key] = (again, version, value)
                finally:
                    lock.release()

            threading.Thread(target=refresh, daemon=True).start()
        return value


# --- TMDB -------------------------------------------------------------------

_TMDB_SORTS = [
    ("popularity.desc", "Most popular"),
    ("vote_average.desc", "Top rated"),
    ("vote_average.asc", "Lowest rated"),
    ("date.desc", "Newest"),
    ("date.asc", "Oldest"),
    ("title.asc", "Title A–Z"),
]
# A rating sort needs a floor: without one, page after page is titles nobody
# has heard of, rated 10 (or 0) by a single vote.
_RATING_SORT_MIN_VOTES = 200
# Coming soon has other questions than what is out: nothing is rated yet.
_UPCOMING_SORTS = [("popularity.desc", "Soonest"), ("title.asc", "Title A–Z")]
# The most awaited titles Coming soon lists. All of TMDB by date would start with
# titles nobody has heard of.
_UPCOMING_COUNT = 100
_TMDB_PAGE = 20
# The genres the landing page shows a shelf for.
_TMDB_SHELF_GENRES = {
    "movie": [28, 35, 878, 27, 16, 18],
    "tv": [80, 35, 18, 10759, 10765, 16],
}
_SHELF_SIZE = 12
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
# TMDB has no anime category: here it is animation made in one of these. Asking
# by country instead would add Western cartoons drawn in Asia.
_ANIME_LANGUAGES = [
    ("", "Any"),
    ("ja", "Japanese"),
    ("zh", "Chinese"),
    ("ko", "Korean"),
    ("th", "Thai"),
]
# TMDB files Cantonese under a code of its own.
_ANIME_ORIGINS = "|".join([*(v for v, _ in _ANIME_LANGUAGES if v), "cn"])
_ANIMATION = "16"
# Without this, Korean anime is mostly cartoons for toddlers. Films have no such
# genre, only Family, which Ghibli's are in too.
_KIDS = "10762"
# TMDB's own "anime" tag. Too few Chinese and Korean titles carry it to list
# anime by, but it keeps the best known out of the Animation genre.
_ANIME_KEYWORD = "210024"
_ANIME_GENRES = {
    "movie": [28, 878, 14, 18, 10749],
    "tv": [10759, 35, 10765, 18, 9648],
}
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


def _tmdb_kind(values: dict[str, str]) -> tuple[str, bool]:
    """TMDB's own kind for the type chosen, and whether it is the anime one."""
    kind = values.get("kind", "")
    return "tv" if kind.endswith("tv") else "movie", kind.startswith("anime-")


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
    description = "Every film, series & anime · rated"
    home_url = "https://www.themoviedb.org"

    def __init__(self) -> None:
        self._shelves = TtlCache(600)

    def available(self) -> bool:
        return bool(tmdb_key())

    def _last_year(self) -> int:
        return date.today().year + 5

    def _sorts(self, values: dict[str, str]) -> list[tuple[str, str]]:
        """The orders on offer. Trending is a list of its own that TMDB cannot
        filter: it is one only on its own, from its shelf."""
        if values.get("release") == "upcoming":
            return _UPCOMING_SORTS
        if (
            values.get("sort") == "trending"
            and not set(values) - {"kind", "sort"}
            and not _tmdb_kind(values)[1]
        ):
            return [("trending", "Trending this week"), *_TMDB_SORTS]
        return _TMDB_SORTS

    # Every field reloads the schema: the orders depend on what else is set.
    def schema(self, values: dict[str, str]) -> list[FilterField]:
        kind, anime = _tmdb_kind(values)
        genres = [
            g for g in tmdb.genres(kind) if not (anime and str(g["id"]) == _ANIMATION)
        ]
        common = (_ANIME_GENRES if anime else _TMDB_COMMON_GENRES)[kind]
        languages = _ANIME_LANGUAGES if anime else _TMDB_LANGUAGES
        last = self._last_year()
        offered = {g["id"] for g in genres}
        top_votes = (
            _SCORE_MIN_VOTES
            if _recent_months(values.get("years", ""))
            else _RATING_SORT_MIN_VOTES
        )
        # How several genres combine is only a question once there are several, and
        # not for anime: TMDB can't ask for animation and any of the others.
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
            if len(split(values.get("genres", ""))) > 1 and not anime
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
                    {"value": "anime-tv", "label": "Anime series"},
                    {"value": "anime-movie", "label": "Anime films"},
                ],
                default="movie",
                reload=True,
                lead="switch",
                shelves=True,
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
                    for v, label in self._sorts(values)
                ],
                default="popularity.desc",
                reload=True,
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
                common=[str(g) for g in common if g in offered],
                hint="Titles in all the genres you pick." if anime else "",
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
                [{"value": v, "label": label} for v, label in languages],
                common=[v for v, _ in languages[:7]],
                hint="The language it was made in.",
                reload=True,
            ),
            FilterField(
                "score",
                "Score",
                "select",
                [{"value": "0,10", "label": "Any"}]
                + [{"value": f"{n},10", "label": f"{n}+"} for n in range(6, 10)],
                default="0,10",
                hint=f"A minimum also asks for {_SCORE_MIN_VOTES}+ votes.",
                reload=True,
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
                reload=True,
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
                {
                    "search": {
                        "term": r["title"],
                        "year": r["year"],
                        "film": r["kind"] == "movie",
                    }
                },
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

    def _request(self, sort: str, values: dict[str, str]) -> tuple[dict[str, Any], str]:
        """What the filters ask of `tmdb.discover`, page aside, and a line on what
        that leaves out."""
        kind, anime = _tmdb_kind(values)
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
        language = values.get("language", "")
        if language not in dict(_ANIME_LANGUAGES if anime else _TMDB_LANGUAGES):
            language = ""
        without_genres = without_keywords = note = ""
        if anime:
            if kind == "tv" and _KIDS not in genres:
                without_genres = _KIDS
                note = "Kids' series are left out. Pick the Kids genre to see them."
            genres = [_ANIMATION, *(g for g in genres if g != _ANIMATION)]
            language = language or _ANIME_ORIGINS
        elif (
            kind == "tv"
            and (
                sort == "popularity.desc"
                or _GOOD_AND_RECENT == {"years": years, "score": score}
            )
            and not set(genres) & set(_TMDB_DAILY_GENRES)
        ):
            without_genres = "|".join(_TMDB_DAILY_GENRES)
            note = (
                "News, talk shows and soaps are left out. Pick their genre to see them."
            )
        # Animation made in Japanese, asked for in so many words, is anime.
        if (
            not anime
            and _ANIMATION in genres
            and language not in dict(_ANIME_LANGUAGES[1:])
        ):
            without_keywords = _ANIME_KEYWORD
            note = f"{note} Anime has its own type, beside Series.".strip()
        return {
            "kind": kind,
            "sort_by": _tmdb_sort(kind, sort),
            "genres": ("," if anime or values.get("match") == "all" else "|").join(
                genres
            ),
            "min_score": float(min_score),
            "min_votes": min_votes,
            "from_date": from_date,
            "to_date": to_date,
            "original_language": language,
            "without_genres": without_genres,
            "without_keywords": without_keywords,
        }, note

    def discover(self, values: dict[str, str], page: int) -> dict[str, Any]:
        kind, _ = _tmdb_kind(values)
        sort = values.get("sort", "")
        if sort not in dict(self._sorts(values)):  # one an old link still carries
            sort = "popularity.desc"
        if sort == "trending":
            res = tmdb.trending(kind, page)
            return {
                "cards": self._cards(res["results"]),
                "page": res["page"],
                "has_more": res["page"] < res["total_pages"],
                "note": "",
            }
        upcoming = values.get("release") == "upcoming"
        # Coming soon takes the most awaited, whatever order it shows them in.
        request, note = self._request("popularity.desc" if upcoming else sort, values)
        if upcoming:
            return {**self._upcoming(request, sort), "note": note}
        res = tmdb.discover(**request, page=page)
        return {
            "cards": self._cards(res["results"]),
            "page": res["page"],
            "has_more": res["page"] < res["total_pages"],
            "total": res["total"],
            "total_label": _count(kind, res["total"]),
            "note": note,
        }

    def _upcoming(self, request: dict[str, Any], sort: str) -> dict[str, Any]:
        """The most awaited titles that match, soonest first, on one page."""
        pages = parallel(
            [
                lambda n=n: tmdb.discover(**request, page=n)
                for n in range(1, _UPCOMING_COUNT // _TMDB_PAGE + 1)
            ]
        )
        if None in pages:
            raise tmdb.TmdbUnavailable("TMDB didn't answer")
        # A title can move from one page to the next between two requests.
        found = {r["tmdb_id"]: r for p in pages for r in p["results"]}
        total = min(pages[0]["total"], _UPCOMING_COUNT)
        return {
            "cards": self._cards(
                sorted(
                    found.values(),
                    key=lambda r: (
                        r["title"].casefold()
                        if sort == "title.asc"
                        else r["release_date"]
                    ),
                )
            ),
            "page": 1,
            "has_more": False,
            "total": total,
            "total_label": f"{total} most awaited"
            if pages[0]["total"] > _UPCOMING_COUNT
            else _count(request["kind"], total),
        }

    def shelves(self, values: dict[str, str] | None = None) -> list[dict[str, Any]]:
        values = values or {}
        if not values.get("landing"):
            return self._shelves.get("trending", self._trending_shelf)
        kind, anime = _tmdb_kind(values)
        chosen = f"anime-{kind}" if anime else kind
        return self._shelves.get(chosen, lambda: self._fetch_shelves(chosen))

    def _trending_shelf(self) -> list[dict[str, Any]]:
        """Films and series together, for a row outside Discover."""
        cards = self._cards(tmdb.catalog())
        if not cards:
            raise tmdb.TmdbUnavailable("TMDB didn't answer")
        return [
            {
                "id": "trending",
                "title": "Trending this week",
                "cards": cards,
                "values": {"sort": "trending"},
            }
        ]

    def _fetch_shelves(self, chosen: str) -> list[dict[str, Any]]:
        kind, anime = _tmdb_kind({"kind": chosen})
        names = {g["id"]: g["name"] for g in tmdb.genres(kind)}
        rows: list[tuple[str, str, dict[str, str]]] = [
            ("good-recent", "Good and recent", _GOOD_AND_RECENT),
            # TMDB cannot tell which trending titles are anime.
            ("new", "New in the last 3 months", {"years": "last:3"})
            if anime
            else ("trending", "Trending this week", {"sort": "trending"}),
            ("upcoming", "Coming soon", {"release": "upcoming"}),
        ]
        if anime:
            # Japanese titles fill the top of every mixed list.
            rows += [
                ("chinese", "Chinese anime", {"language": "zh"}),
                ("korean", "Korean anime", {"language": "ko"}),
            ]
        rows += [
            (f"genre-{g}", names[g], {"genres": str(g)})
            for g in (_ANIME_GENRES if anime else _TMDB_SHELF_GENRES)[kind]
            if g in names
        ]
        # Each one is the first of the list "See all" opens.
        pages = parallel(
            [
                lambda values=values: self.discover({"kind": chosen, **values}, 1)
                for _, _, values in rows
            ]
        )
        found = [
            {
                "id": id_,
                "title": title,
                "cards": page["cards"][:_SHELF_SIZE],
                "values": {"kind": chosen, **values},
            }
            for (id_, title, values), page in zip(rows, pages)
            if page and page["cards"]
        ]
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
