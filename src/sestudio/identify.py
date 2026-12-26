"""Which film or show each public title on disk is (docs/SPEC-media.md §4).

TMDB is asked once per title, in the background, and only a sure match counts: the
same name, and a year that agrees. The answers are kept in ``library.db``, misses
included, so a visit to Media asks TMDB nothing. A private title never comes here.
"""

from __future__ import annotations

import json
import logging
import re
import threading
import time
from collections.abc import Iterable
from typing import Any, NamedTuple

import httpx

from sestudio import library, tmdb
from sestudio.config import tmdb_key
from sestudio.media_names import fold

logger = logging.getLogger(__name__)

WORKERS = 4
#: A title TMDB did not know is asked again after this long: it may know it now.
_MISS_KEPT = 30 * 86400.0
#: How long to leave TMDB alone after it failed to answer.
_REST = 60.0
#: Two titles of one name: the better known is the one meant, if it is by this much.
_FAR_MORE = 8
#: Without a year to check, a title hardly anyone rated is more likely a namesake.
_LEAST_VOTES = 25


class Asked(NamedTuple):
    """A title as its files name it."""

    #: "movie" or "tv", as TMDB says it.
    kind: str
    name: str
    year: int = 0

    @property
    def key(self) -> str:
        return f"{self.kind}|{fold(self.name)}|{self.year or ''}"


_wake = threading.Condition()
_queue: dict[str, Asked] = {}
_asking: set[str] = set()
_workers: list[threading.Thread] = []
_not_before = 0.0


def known() -> dict[str, dict[str, Any] | None]:
    """Every answer kept, by `Asked.key`: None for a title TMDB does not know."""
    with library.read() as conn:
        rows = conn.execute("SELECT key, meta FROM media_titles").fetchall()
    return {row["key"]: json.loads(row["meta"]) for row in rows}


def fill(titles: Iterable[Asked]) -> None:
    """Ask TMDB about those with no answer yet, in the background."""
    if not tmdb_key():
        return
    with library.read() as conn:
        rows = conn.execute("SELECT key, meta, asked FROM media_titles").fetchall()
    stale = time.time() - _MISS_KEPT
    kept = {r["key"] for r in rows if r["meta"] != "null" or r["asked"] > stale}
    with _wake:
        _queue.clear()
        for title in titles:
            if title.key not in kept and title.key not in _asking and fold(title.name):
                _queue[title.key] = title
        _workers[:] = [w for w in _workers if w.is_alive()]
        while len(_workers) < min(WORKERS, len(_queue)):
            worker = threading.Thread(target=_work, daemon=True, name="identify")
            _workers.append(worker)
            worker.start()


def pending() -> int:
    """How many titles are still to be asked about."""
    with _wake:
        return len(_queue) + len(_asking)


def _work() -> None:
    global _not_before
    with tmdb.client() as client:
        while True:
            with _wake:
                if not _queue or time.monotonic() < _not_before:
                    # Asked again by the next listing, once TMDB has had its rest.
                    _queue.clear()
                    _workers.remove(threading.current_thread())
                    return
                key = next(iter(_queue))
                title = _queue.pop(key)
                _asking.add(key)
            try:
                found = look_up(client, title)
                if key in _asking:  # not forgotten meanwhile
                    keep(key, found)
            except httpx.HTTPError as exc:
                # Not the message: it holds the request's URL, and the key with it.
                logger.warning("TMDB did not answer: %s", type(exc).__name__)
                with _wake:
                    _not_before = time.monotonic() + _REST
            except Exception:  # one odd answer must not end the pass
                logger.exception("Could not identify a title")
                keep(key, None)
            finally:
                with _wake:
                    _asking.discard(key)


def keep(key: str, meta: dict[str, Any] | None) -> None:
    with library.tx() as conn:
        conn.execute(
            "INSERT OR REPLACE INTO media_titles (key, asked, meta) VALUES (?, ?, ?)",
            (key, time.time(), json.dumps(meta, ensure_ascii=False)),
        )


def forget(names: Iterable[str]) -> None:
    """Drop every answer about these titles: their storage has just become private.
    One that is on a public storage too is asked again."""
    gone = {fold(name) for name in names}
    with _wake:
        for keys in (_queue, _asking):
            for key in [k for k in keys if k.split("|")[1] in gone]:
                keys.pop(key) if isinstance(keys, dict) else keys.discard(key)
    with library.tx() as conn:
        keys = [r["key"] for r in conn.execute("SELECT key FROM media_titles")]
        conn.executemany(
            "DELETE FROM media_titles WHERE key = ?",
            [(k,) for k in keys if k.split("|")[1] in gone],
        )


def look_up(client: httpx.Client, title: Asked) -> dict[str, Any] | None:
    """*title* on TMDB, or None without a sure match. In French first; the English
    names are only asked for when that finds nothing, as few files need them."""
    for name in _spellings(title.name):
        for language in ("fr-FR", "en-US"):
            results = tmdb.search_page(client, title.kind, name, language)
            if found := best(results, name, title.year):
                return _meta(client, title.kind, found)
    return None


def search(query: str) -> list[dict[str, Any]]:
    """The films and shows TMDB has under *query*, for the user to say which one it
    is: those of that very name first, then the best known."""
    if not tmdb_key():
        raise tmdb.TmdbDisabled("No TMDB API key configured")
    wanted = fold(query)
    with tmdb.client() as client:
        found = [
            (wanted not in _names(r), -_votes(r), _meta(client, kind, r))
            for kind in ("tv", "movie")
            for r in tmdb.search_page(client, kind, query, "fr-FR")
        ]
    found.sort(key=lambda one: one[:2])
    return [meta for *_, meta in found[:10]]


def by_id(kind: str, tmdb_id: int) -> dict[str, Any] | None:
    """One title by TMDB's number, or None when it has none. Raises on HTTP errors."""
    if not tmdb_key():
        raise tmdb.TmdbDisabled("No TMDB API key configured")
    with tmdb.client() as client:
        found = tmdb.title(client, kind, tmdb_id, "fr-FR")
        return found and _meta(client, kind, found)


def _spellings(name: str) -> list[str]:
    """*name*, then without the number someone gave it ("Harry Potter 5 et l'Ordre
    du Phénix", "Rocky 1"), then without the series it is part of ("Jason Bourne 2 -
    La mort dans la peau")."""
    bare = re.sub(r"(?<=\w) (?:\d(?= \w)|1$)", "", name)
    parts = [p.strip() for p in name.replace("~", " - ").split(" - ")]
    # A single word is too common a title to stand on its own.
    parts = [p for p in reversed(parts) if len(parts) > 1 and " " in p]
    return list(dict.fromkeys([name, bare, *parts]))


def best(
    results: list[dict[str, Any]], name: str, year: int = 0
) -> dict[str, Any] | None:
    """The result that is *name*, or None when none surely is."""
    wanted = fold(name)
    same = [r for r in results if wanted in _names(r)]
    if year:
        same = [r for r in same if _year(r) and abs(_year(r) - year) <= 1]
        same.sort(key=lambda r: (abs(_year(r) - year), -_votes(r)))
        return same[0] if same else None
    same.sort(key=lambda r: -_votes(r))
    if not same or _votes(same[0]) < _LEAST_VOTES:
        return None
    if len(same) > 1 and _votes(same[0]) < _votes(same[1]) * _FAR_MORE:
        return None
    return same[0]


def _names(result: dict[str, Any]) -> set[str]:
    """What *result* goes by, folded. "Transformers 2 : La Revanche" goes by
    "Transformers 2" too: the number leaves no other."""
    names = set()
    for field in ("title", "name", "original_title", "original_name"):
        full = result.get(field) or ""
        main = fold(full.split(":")[0])
        names |= {fold(full)} | ({main} if main[-1:].isdigit() else set())
    return names


def _votes(result: dict[str, Any]) -> int:
    return int(result.get("vote_count") or 0)


def _year(result: dict[str, Any]) -> int:
    date = result.get("release_date") or result.get("first_air_date") or ""
    return int(date[:4]) if date[:4].isdigit() else 0


def _meta(client: httpx.Client, kind: str, found: dict[str, Any]) -> dict[str, Any]:
    names = {g["id"]: g["name"] for g in tmdb.genres(kind)}
    return {
        "id": found["id"],
        "kind": kind,
        "title": found.get("title") or found.get("name") or "",
        "original": found.get("original_title") or found.get("original_name") or "",
        "year": _year(found),
        "poster": tmdb.image(found.get("poster_path"), "w342"),
        "rating": round(float(found.get("vote_average") or 0), 1),
        "genres": [names[g] for g in found.get("genre_ids") or [] if g in names],
    }
