from __future__ import annotations

import atexit
import json
import logging
import re
import threading
import unicodedata
from collections import ChainMap
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from typing import Any

import httpx

from sestudio import private
from sestudio.config import _config_path, tmdb_key
from sestudio.util import write_json_atomic

logger = logging.getLogger(__name__)

_API = "https://api.themoviedb.org/3"
_IMG = "https://image.tmdb.org/t/p"
# Content here is French (VF/VOSTFR), so prefer French metadata; TMDB falls
# back to the original language per-field when a translation is missing.
_LANG = "fr-FR"
# Where that original language is written in another script, the title can be
# neither read nor found on the sites: the English one replaces it.
_FALLBACK_LANG = "en-US"
_OTHER_SCRIPT = re.compile(r"[\u0370-\u1dff\u2e80-\ud7ff\uf900-\ufaff]")
_TIMEOUT = 10
# The only date shape TMDB's discover filters accept.
_ISO_DATE = re.compile(r"\d{4}-\d{2}-\d{2}")
# A cache key that belongs to one version of the cache.
_VERSIONED = re.compile(r"v\d+:")
_CAST_LIMIT = 8
_RECOMMENDATION_LIMIT = 12
# Bumped whenever _normalise gains fields, so stale disk-cache entries
# (missing the new fields) are refetched instead of served. Also when a title
# may now match another entry.
_CACHE_VERSION = 6

# Up to this many letters, a title is in too many others for TMDB's first hit to
# be trusted on its own: "Up" finds "Keeping Up with the Kardashians".
_SHORT_TITLE = 4

# The sort orders the TMDB website itself offers on its discover pages.
_MOVIE_SORTS = frozenset(
    {
        "popularity.desc",
        "popularity.asc",
        "vote_average.desc",
        "vote_average.asc",
        "primary_release_date.desc",
        "primary_release_date.asc",
        "title.asc",
        "title.desc",
    }
)
_TV_SORTS = frozenset(
    {
        "popularity.desc",
        "popularity.asc",
        "vote_average.desc",
        "vote_average.asc",
        "first_air_date.desc",
        "first_air_date.asc",
        "name.asc",
        "name.desc",
    }
)


class TmdbDisabled(RuntimeError):
    """No API key configured — enrichment is opt-in."""


class TmdbUnavailable(RuntimeError):
    """TMDB failed to answer. Raised instead of the httpx error, whose message
    carries the request URL and so the API key."""


def _cache_path() -> Path:
    return _config_path().with_name("tmdb_cache.json")


_lock = threading.Lock()
_memory: dict[str, Any] | None = None


# Lookups made while a private session is live stay here and never reach the file
# (SPEC-private-mode §3.2). shortcut: any live session counts, even for a public
# title, and nothing here is bounded; it dies with the process.
_scratch: dict[str, Any] = {}


def _load_cache() -> dict[str, Any]:
    cache = _load_disk_cache()
    return ChainMap(_scratch, cache) if private.live() else cache  # type: ignore[return-value]


def _load_disk_cache() -> dict[str, Any]:
    global _memory
    cached = _memory
    if cached is not None:
        return cached
    path = _cache_path()
    try:
        loaded = json.loads(path.read_text(encoding="utf-8")) if path.exists() else {}
    except Exception as exc:  # noqa: BLE001 — a corrupt cache must not break search
        logger.warning("Ignoring unreadable TMDB cache at %s: %s", path, exc)
        loaded = {}
    # No later version reads these, and the whole file is rewritten on each save.
    current = f"v{_CACHE_VERSION}:"
    _memory = {
        key: value
        for key, value in loaded.items()
        if key.startswith(current) or not _VERSIONED.match(key)
    }
    return _memory


_FLUSH_EVERY = 5.0  # seconds: a burst of lookups writes the cache file once
_dirty = False
_timer: threading.Timer | None = None


def _save_cache(cache: dict[str, Any]) -> None:
    """Mark the cache (always ``_memory``) dirty; a timer writes it soon.

    Called with ``_lock`` held. The file is rewritten whole, so writing it per
    lookup made a page of search results rewrite it dozens of times.
    """
    global _dirty, _timer
    if cache is not _memory:  # a private session's lookups are not kept
        return
    _dirty = True
    if _timer is None:
        _timer = threading.Timer(_FLUSH_EVERY, flush_cache)
        _timer.daemon = True
        _timer.start()


def flush_cache() -> None:
    """Write the cache now if it changed since the last write."""
    global _dirty, _timer
    with _lock:
        _timer = None
        if not _dirty or _memory is None:
            return
        _dirty = False
        try:
            write_json_atomic(_cache_path(), _memory)
        except OSError as exc:  # pragma: no cover — cache is best-effort
            logger.debug("Could not write TMDB cache: %s", exc)


atexit.register(flush_cache)


def clear_cache() -> None:
    """Drop the in-memory caches (used by tests)."""
    global _memory, _dirty, _timer
    with _lock:
        _memory = None
        _scratch.clear()
        _dirty = False
        if _timer is not None:
            _timer.cancel()
            _timer = None
        _genre_cache.clear()


def _client() -> httpx.Client:
    """A TLS-verifying client — unlike the scraper's, this one carries a key."""
    return httpx.Client(timeout=_TIMEOUT, follow_redirects=True)


def _image(path: str | None, size: str) -> str:
    return f"{_IMG}/{size}{path}" if path else ""


def client() -> httpx.Client:
    return _client()


def image(path: str | None, size: str) -> str:
    return _image(path, size)


def search_page(
    client: httpx.Client, kind: str, query: str, language: str
) -> list[dict[str, Any]]:
    """The first page of what TMDB has under *query*, as it answers it. Nothing is
    kept. Raises on HTTP errors."""
    resp = client.get(
        f"{_API}/search/{kind}",
        params={"api_key": tmdb_key(), "query": query, "language": language},
    )
    resp.raise_for_status()
    return resp.json().get("results") or []


def title(
    client: httpx.Client, kind: str, tmdb_id: int, language: str
) -> dict[str, Any] | None:
    """One title as a search answers it, or None. Raises on other HTTP errors."""
    resp = client.get(
        f"{_API}/{kind}/{tmdb_id}", params={"api_key": tmdb_key(), "language": language}
    )
    if resp.status_code == 404:
        return None
    resp.raise_for_status()
    found = resp.json()
    return {**found, "genre_ids": [g["id"] for g in found.get("genres") or []]}


def _title_page(client: httpx.Client, path: str, params: dict[str, Any]) -> Any:
    """One page of titles, named in French, or in English where TMDB only has
    the original name in another script. Raises on HTTP errors."""
    resp = client.get(f"{_API}/{path}", params={**params, "language": _LANG})
    resp.raise_for_status()
    payload = resp.json()
    unread = [
        r
        for r in payload.get("results") or []
        if _OTHER_SCRIPT.search(r.get("title") or r.get("name") or "")
    ]
    if not unread:
        return payload
    try:
        resp = client.get(
            f"{_API}/{path}", params={**params, "language": _FALLBACK_LANG}
        )
        resp.raise_for_status()
        english = {r.get("id"): r for r in resp.json().get("results") or []}
    except httpx.HTTPError as exc:
        # Not the message: it holds the request's URL, and the key with it.
        logger.warning("TMDB English titles failed: %s", type(exc).__name__)
        return payload
    for r in unread:
        other = english.get(r.get("id")) or {}
        for name in ("title", "name"):
            r[name] = other.get(name) or r.get(name)
        r["overview"] = r.get("overview") or other.get("overview")
    return payload


def _light_card(r: dict[str, Any], kind: str) -> dict[str, Any]:
    """A poster card: the shape shared by trending, discover and credits.

    The overview and genre ids ride along because the browse list can be read as
    detail rows, and every search/discover response already contains them —
    carrying them costs no extra request. Genre *names* are not resolved here:
    the client already holds the id→name list for its filter chips.
    """
    date = r.get("release_date") or r.get("first_air_date") or ""
    return {
        "tmdb_id": r.get("id"),
        "kind": kind,
        "title": r.get("title") or r.get("name") or "",
        "year": int(date[:4]) if date[:4].isdigit() else 0,
        # The full date as well as the year: a discover page mixes released and
        # unreleased titles, and only the day tells them apart. "" when TMDB
        # has no date at all, which reads as "undated", not "upcoming".
        "release_date": date,
        "rating": round(float(r.get("vote_average") or 0), 1),
        "poster_url": _image(r.get("poster_path"), "w342"),
        "overview": r.get("overview") or "",
        "genre_ids": [g for g in r.get("genre_ids") or [] if isinstance(g, int)],
    }


def _directors(detail: dict[str, Any], kind: str) -> list[dict[str, Any]]:
    """Film directors, or a series' creators — the equivalent credit for TV."""
    if kind == "tv":
        people = detail.get("created_by") or []
    else:
        crew = (detail.get("credits") or {}).get("crew") or []
        people = [c for c in crew if c.get("job") == "Director"]
    return [
        {"id": p.get("id"), "name": p.get("name", "")} for p in people if p.get("name")
    ]


#: TMDB has no anime category: here it is animation made in one of these, Cantonese
#: ("cn") under a code of its own. By country it would hold cartoons drawn in Asia.
ANIME_LANGUAGES = ("ja", "zh", "ko", "th", "cn")
ANIMATION = 16


def _normalise(detail: dict[str, Any], kind: str) -> dict[str, Any]:
    """Reduce a TMDB payload to the fields the UI actually renders."""
    date = detail.get("release_date") or detail.get("first_air_date") or ""
    credits = detail.get("credits") or {}
    videos = (detail.get("videos") or {}).get("results") or []
    recommendations = (detail.get("recommendations") or {}).get("results") or []
    trailer = next(
        (
            v.get("key")
            for v in videos
            if v.get("site") == "YouTube" and v.get("type") == "Trailer"
        ),
        "",
    )
    return {
        "tmdb_id": detail.get("id"),
        "kind": kind,
        "title": detail.get("title") or detail.get("name") or "",
        "overview": detail.get("overview") or "",
        "year": int(date[:4]) if date[:4].isdigit() else 0,
        "rating": round(float(detail.get("vote_average") or 0), 1),
        "vote_count": int(detail.get("vote_count") or 0),
        "poster_url": _image(detail.get("poster_path"), "w342"),
        "backdrop_url": _image(detail.get("backdrop_path"), "w1280"),
        "genres": [g["name"] for g in detail.get("genres") or [] if g.get("name")],
        "anime": detail.get("original_language") in ANIME_LANGUAGES
        and any(g.get("id") == ANIMATION for g in detail.get("genres") or []),
        "cast": [
            {
                "id": c.get("id"),
                "name": c.get("name", ""),
                "character": c.get("character", ""),
                "profile_url": _image(c.get("profile_path"), "w185"),
            }
            for c in (credits.get("cast") or [])[:_CAST_LIMIT]
        ],
        "directors": _directors(detail, kind),
        "recommendations": [
            # Home's For you keeps only titles enough people rated to be findable.
            {
                **_light_card(r, r.get("media_type") or kind),
                "vote_count": int(r.get("vote_count") or 0),
            }
            for r in recommendations[:_RECOMMENDATION_LIMIT]
        ],
        "trailer_key": trailer,
    }


def _best_match(title: str, results: list[dict[str, Any]]) -> dict[str, Any] | None:
    """The search result that is *title*, or None when none can be trusted.

    TMDB sorts by popularity as much as by name ("H" finds "M*A*S*H" first), so
    a result named exactly *title*, in French or originally, beats its first hit.
    """
    names = [
        [
            _fold(r.get(field) or "")
            for field in ("title", "name", "original_title", "original_name")
        ]
        for r in results
    ]
    wanted = _fold(title)
    letters = wanted.replace(" ", "")
    for result, known in zip(results, names, strict=True):
        if letters in (name.replace(" ", "") for name in known if name):
            return result
    if not results:
        return None
    if len(letters) <= _SHORT_TITLE and not any(
        name.startswith(f"{wanted} ") for name in names[0]
    ):
        return None
    return results[0]


def enrich(title: str, year: int = 0, is_film: bool = False) -> dict[str, Any] | None:
    """Look up *title* on TMDB and return normalised metadata, or None.

    Results (including misses) are cached in memory and on disk, so repeated
    searches cost nothing. Raises TmdbDisabled when no API key is configured.
    """
    key = tmdb_key()
    if not key:
        raise TmdbDisabled("No TMDB API key configured")

    kind = "movie" if is_film else "tv"
    cache_key = f"v{_CACHE_VERSION}:{kind}:{title.casefold()}:{year}"
    with _lock:
        cache = _load_cache()
        if cache_key in cache:
            return cache[cache_key]

    try:
        with _client() as client:
            params: dict[str, Any] = {
                "api_key": key,
                "query": title,
                "language": _LANG,
            }
            # TMDB names the year filter differently per media type.
            if year:
                params["year" if kind == "movie" else "first_air_date_year"] = year
            found = client.get(f"{_API}/search/{kind}", params=params)
            found.raise_for_status()
            results = found.json().get("results") or []
            if not results and year:
                # The year is scraped from a title and can be wrong — retry without.
                params.pop("year", None)
                params.pop("first_air_date_year", None)
                found = client.get(f"{_API}/search/{kind}", params=params)
                found.raise_for_status()
                results = found.json().get("results") or []
            match = _best_match(title, results)
            if match is None:
                result: dict[str, Any] | None = None
            else:
                detail = client.get(
                    f"{_API}/{kind}/{match['id']}",
                    params={
                        "api_key": key,
                        "language": _LANG,
                        "append_to_response": "credits,videos,recommendations",
                    },
                )
                detail.raise_for_status()
                result = _normalise(detail.json(), kind)
    except httpx.HTTPError as exc:
        # Network/API trouble must never break search — just skip enrichment.
        logger.warning("TMDB lookup failed for %r: %s", title, exc)
        return None

    with _lock:
        cache = _load_cache()
        cache[cache_key] = result
        _save_cache(cache)
    return result


def season_stills(tv_id: int, season: int) -> dict[int, str]:
    """The picture TMDB has of each episode of a season, by episode number; the
    episodes without one are left out. Empty when it has no such season."""
    key = tmdb_key()
    if not key:
        raise TmdbDisabled("No TMDB API key configured")
    with _client() as client:
        resp = client.get(
            f"{_API}/tv/{tv_id}/season/{season}",
            params={"api_key": key, "language": _LANG},
        )
    if resp.status_code == 404:
        return {}
    resp.raise_for_status()
    return {
        ep["episode_number"]: f"{_IMG}/w500{ep['still_path']}"
        for ep in resp.json().get("episodes") or []
        if ep.get("still_path")
    }


def tv_airing(title: str, seasons: list[int] | None = None) -> dict[str, Any] | None:
    """A series' airing status and next episode, or None without a confident match.

    Confident means a search result whose French or original name is *title*
    once folded: unlike enrich, a wrong first hit here would put another show's
    episodes on the agenda. The title → id match is cached like enrich's; the
    status is not, as it changes week to week. *seasons* also fetches those
    seasons' episode air dates, in the same request. Raises on HTTP errors so a
    caller can tell "TMDB didn't answer" from "no such series".
    """
    key = tmdb_key()
    if not key:
        raise TmdbDisabled("No TMDB API key configured")
    folded = _fold(title)
    cache_key = f"tvid:{folded}"
    with _lock:
        cache = _load_cache()
        cached = cache.get(cache_key, "miss")
    try:
        with _client() as client:
            if cached == "miss":
                resp = client.get(
                    f"{_API}/search/tv",
                    params={"api_key": key, "query": title, "language": _LANG},
                )
                resp.raise_for_status()
                cached = next(
                    (
                        r.get("id")
                        for r in resp.json().get("results") or []
                        if folded
                        in (
                            _fold(r.get("name") or ""),
                            _fold(r.get("original_name") or ""),
                        )
                    ),
                    None,
                )
                with _lock:
                    cache = _load_cache()
                    cache[cache_key] = cached
                    _save_cache(cache)
            if cached is None:
                return None
            params: dict[str, Any] = {"api_key": key, "language": _LANG}
            if seasons:
                # TMDB appends at most 20 sub-requests; the latest seasons matter.
                params["append_to_response"] = ",".join(
                    f"season/{n}" for n in sorted(set(seasons))[-20:]
                )
            resp = client.get(f"{_API}/tv/{cached}", params=params)
            resp.raise_for_status()
            detail = resp.json()
    except httpx.HTTPError as exc:
        logger.warning("TMDB airing lookup failed for %r: %s", title, exc)
        raise

    air_dates = {
        (n, ep.get("episode_number")): ep.get("air_date") or ""
        for n in seasons or []
        for ep in (detail.get(f"season/{n}") or {}).get("episodes") or []
    }
    return {
        "tmdb_id": detail.get("id") or cached,
        "status": detail.get("status") or "",
        "poster_url": _image(detail.get("poster_path"), "w342"),
        "next_episode": detail.get("next_episode_to_air"),
        "air_dates": air_dates,
    }


def catalog() -> list[dict[str, Any]]:
    """A browsable list of poster cards (trending this week)."""
    key = tmdb_key()
    if not key:
        raise TmdbDisabled("No TMDB API key configured")
    try:
        with _client() as client:
            resp = client.get(
                f"{_API}/trending/all/week",
                params={"api_key": key, "language": _LANG},
            )
            resp.raise_for_status()
            results = resp.json().get("results") or []
    except httpx.HTTPError as exc:
        logger.warning("TMDB catalog fetch failed: %s", exc)
        return []

    return [
        _light_card(r, r["media_type"])
        for r in results
        if r.get("media_type") in ("movie", "tv")
    ]


def trending(kind: str, page: int = 1) -> dict[str, Any]:
    """One page of the films or series trending this week, as `discover` gives."""
    key = tmdb_key()
    if not key:
        raise TmdbDisabled("No TMDB API key configured")
    if kind not in ("movie", "tv"):
        raise ValueError(f"Unknown kind {kind!r}")
    try:
        with _client() as client:
            payload = _title_page(
                client,
                f"trending/{kind}/week",
                {"api_key": key, "page": max(1, page)},
            )
    except httpx.HTTPError as exc:
        # Not the message: it holds the request's URL, and the key with it.
        logger.warning("TMDB trending failed: %s", type(exc).__name__)
        raise TmdbUnavailable("TMDB didn't answer") from None
    return {
        "page": payload.get("page") or 1,
        "total_pages": payload.get("total_pages") or 1,
        "results": [_light_card(r, kind) for r in payload.get("results") or []],
    }


_PEOPLE_LIMIT = 12


def search_people(query: str) -> list[dict[str, Any]]:
    """People matching *query*, most prominent first.

    Each carries the titles TMDB considers them known for, so a result is
    identifiable when several people share a name.
    """
    key = tmdb_key()
    if not key:
        raise TmdbDisabled("No TMDB API key configured")
    if not query.strip():
        return []
    try:
        with _client() as client:
            resp = client.get(
                f"{_API}/search/person",
                params={"api_key": key, "language": _LANG, "query": query},
            )
            resp.raise_for_status()
            results = resp.json().get("results") or []
    except httpx.HTTPError as exc:
        # Raised, not swallowed: "TMDB didn't answer" isn't "nobody has that name".
        logger.warning("TMDB person search failed for %r: %s", query, exc)
        raise

    people: list[dict[str, Any]] = []
    for r in results[:_PEOPLE_LIMIT]:
        known_for = [
            t.get("title") or t.get("name") or ""
            for t in r.get("known_for") or []
            if t.get("media_type") in ("movie", "tv")
        ]
        people.append(
            {
                "id": r.get("id"),
                "name": r.get("name") or "",
                "known_for_department": r.get("known_for_department") or "",
                "profile_url": _image(r.get("profile_path"), "w185"),
                "known_for": [t for t in known_for if t][:3],
            }
        )
    return people


# How many spellings a suggestion tries at most: a typo search fans out one
# TMDB request per spelling, so a long query is cut off rather than flooding it.
_SUGGEST_MAX_VARIANTS = 24


def _fold(text: str) -> str:
    """Lower-cased, accents and punctuation gone: "Dune : Part Two" → "dune part two"."""
    plain = unicodedata.normalize("NFD", text)
    plain = "".join(c for c in plain if not unicodedata.combining(c)).lower()
    return " ".join(re.sub(r"[^\w]+", " ", plain).split())


def _one_edit_spellings(query: str) -> list[str]:
    """*query* with two neighbouring letters swapped, or one letter dropped —
    the typos fast typing makes ("dnue", "south prak", "dunne")."""
    q = _fold(query)
    swaps = [
        q[:i] + q[i + 1] + q[i] + q[i + 2 :]
        for i in range(len(q) - 1)
        if q[i] != q[i + 1]
    ]
    drops = [q[:i] + q[i + 1 :] for i in range(len(q))]
    seen = {q}
    out = []
    for v in swaps + drops:
        v = " ".join(v.split())
        if len(v) >= 2 and v not in seen:
            seen.add(v)
            out.append(v)
    return out[:_SUGGEST_MAX_VARIANTS]


def suggest(query: str) -> dict[str, Any] | None:
    """The title a mistyped search most likely meant, or None.

    TMDB's search does no fuzzy matching ("dnue" finds nothing), so this tries
    the query's one-typo-away spellings and keeps one only when it is exactly a
    real title; among those, the most popular wins. Called only when a search
    came back empty, so the fan-out is rare.
    """
    key = tmdb_key()
    if not key:
        raise TmdbDisabled("No TMDB API key configured")
    spellings = _one_edit_spellings(query)
    if not spellings:
        return None

    def search(client: httpx.Client, spelling: str) -> list[dict[str, Any]]:
        try:
            resp = client.get(
                f"{_API}/search/multi",
                params={"api_key": key, "language": _LANG, "query": spelling},
            )
            resp.raise_for_status()
            return resp.json().get("results") or []
        except httpx.HTTPError as exc:
            logger.warning("TMDB suggest search failed for %r: %s", spelling, exc)
            return []

    best: tuple[float, dict[str, Any]] | None = None
    with _client() as client, ThreadPoolExecutor(max_workers=8) as pool:
        for spelling, results in zip(
            spellings, pool.map(lambda s: search(client, s), spellings)
        ):
            for r in results:
                kind = r.get("media_type")
                title = r.get("title") or r.get("name") or ""
                original = r.get("original_title") or r.get("original_name") or ""
                if kind not in ("movie", "tv") or spelling not in (
                    _fold(title),
                    _fold(original),
                ):
                    continue
                popularity = float(r.get("popularity") or 0)
                if best is None or popularity > best[0]:
                    best = (popularity, {**_light_card(r, kind), "title": title})
    return best[1] if best else None


def discover(
    kind: str = "movie",
    sort_by: str = "popularity.desc",
    genres: str = "",
    min_score: float = 0.0,
    max_score: float = 10.0,
    min_votes: int = 0,
    from_date: str = "",
    to_date: str = "",
    page: int = 1,
    original_language: str = "",
    without_genres: str = "",
    without_keywords: str = "",
) -> dict[str, Any]:
    """Browse the TMDB catalogue with the filters the TMDB site itself offers.

    `genres` is a list of TMDB genre ids: comma-separated for titles in all of
    them, pipe-separated for titles in any; `without_genres` leaves out titles
    in any of its own, `without_keywords` titles with any of its keyword ids.
    `original_language` takes several, pipe-separated. `from_date`/`to_date`
    bound the release date as ``YYYY-MM-DD``, "" meaning "open". Not cached:
    discover pages are cheap, paginated and change with every filter tweak.
    """
    key = tmdb_key()
    if not key:
        raise TmdbDisabled("No TMDB API key configured")
    if kind not in ("movie", "tv"):
        raise ValueError(f"Unknown kind {kind!r}")
    if sort_by not in (_MOVIE_SORTS if kind == "movie" else _TV_SORTS):
        raise ValueError(f"Unknown sort {sort_by!r} for {kind}")

    params: dict[str, Any] = {
        "api_key": key,
        "sort_by": sort_by,
        "page": max(1, min(page, 500)),  # TMDB caps discover at 500 pages
    }
    if genres:
        params["with_genres"] = genres
    if without_genres:
        params["without_genres"] = without_genres
    if without_keywords:
        params["without_keywords"] = without_keywords
    if original_language:
        params["with_original_language"] = original_language
    if min_score > 0:
        params["vote_average.gte"] = min_score
    if max_score < 10:
        params["vote_average.lte"] = max_score
    if min_votes > 0:
        params["vote_count.gte"] = min_votes
    # TMDB names the release-date field per media type. Anything that isn't a
    # plain YYYY-MM-DD is dropped rather than passed on: TMDB answers a
    # malformed date with an unfiltered page, which would silently look like a
    # filter that does nothing.
    date_field = "primary_release_date" if kind == "movie" else "first_air_date"
    if _ISO_DATE.fullmatch(from_date):
        params[f"{date_field}.gte"] = from_date
    if _ISO_DATE.fullmatch(to_date):
        params[f"{date_field}.lte"] = to_date
    try:
        with _client() as client:
            payload = _title_page(client, f"discover/{kind}", params)
    except httpx.HTTPError as exc:
        logger.warning("TMDB discover failed: %s", exc)
        raise TmdbUnavailable("TMDB didn't answer") from None

    return {
        "page": payload.get("page") or 1,
        "total_pages": payload.get("total_pages") or 1,
        "total": payload.get("total_results") or 0,
        "results": [_light_card(r, kind) for r in payload.get("results") or []],
    }


# Genre lists are tiny and immutable in practice — one fetch per kind per process.
_genre_cache: dict[str, list[dict[str, Any]]] = {}


def genres(kind: str = "movie") -> list[dict[str, Any]]:
    """The TMDB genre list (id + name) for movies or TV."""
    key = tmdb_key()
    if not key:
        raise TmdbDisabled("No TMDB API key configured")
    if kind not in ("movie", "tv"):
        raise ValueError(f"Unknown kind {kind!r}")
    cached = _genre_cache.get(kind)
    if cached is not None:
        return cached
    try:
        with _client() as client:
            resp = client.get(
                f"{_API}/genre/{kind}/list",
                params={"api_key": key, "language": _LANG},
            )
            resp.raise_for_status()
            found = [
                {"id": g["id"], "name": g["name"]}
                for g in resp.json().get("genres") or []
                if g.get("id") and g.get("name")
            ]
    except httpx.HTTPError as exc:
        logger.warning("TMDB genre list failed: %s", exc)
        raise TmdbUnavailable("TMDB didn't answer") from None
    _genre_cache[kind] = found
    return found


def person(person_id: int) -> dict[str, Any] | None:
    """A person's profile and filmography (acting + directing), or None."""
    key = tmdb_key()
    if not key:
        raise TmdbDisabled("No TMDB API key configured")
    try:
        with _client() as client:
            resp = client.get(
                f"{_API}/person/{person_id}",
                params={
                    "api_key": key,
                    "language": _LANG,
                    "append_to_response": "combined_credits",
                },
            )
            resp.raise_for_status()
            detail = resp.json()
    except httpx.HTTPError as exc:
        logger.warning("TMDB person %s lookup failed: %s", person_id, exc)
        return None

    combined = detail.get("combined_credits") or {}
    cast = combined.get("cast") or []
    crew = [
        c
        for c in combined.get("crew") or []
        if c.get("job") in ("Director", "Creator") or c.get("department") == "Directing"
    ]
    # One card per title: an actor-director appears once, with both roles noted.
    seen: dict[tuple[str, Any], dict[str, Any]] = {}
    for c in cast + crew:
        media = c.get("media_type")
        if media not in ("movie", "tv"):
            continue
        # Talk-show and documentary appearances as "Self" aren't filmography.
        character = (c.get("character") or "").casefold()
        if character.startswith(("self", "himself", "herself", "themselves")):
            continue
        dedupe_key = (media, c.get("id"))
        card = seen.get(dedupe_key)
        if card is None:
            card = {
                **_light_card(c, media),
                "role": "",
                "popularity": float(c.get("popularity") or 0),
            }
            seen[dedupe_key] = card
        role = c.get("character") or c.get("job") or ""
        if role and role not in card["role"]:
            card["role"] = f"{card['role']} · {role}" if card["role"] else role
    credits = sorted(seen.values(), key=lambda c: c["popularity"], reverse=True)
    for c in credits:
        del c["popularity"]

    return {
        "id": detail.get("id"),
        "name": detail.get("name") or "",
        "biography": detail.get("biography") or "",
        "known_for_department": detail.get("known_for_department") or "",
        "profile_url": _image(detail.get("profile_path"), "w342"),
        "birthday": detail.get("birthday") or "",
        "credits": credits,
    }
