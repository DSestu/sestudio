"""BFlix (bflix.gd): films and series by TMDB id, streamed through vidnest.

BFlix is only a TMDB front end: its player iframes third-party embeds keyed
by TMDB id. Of those, vidnest (vidnest.fun) is the one that resolves without a
browser, so titles come from TMDB and streams from vidnest's own API:
``GET <api>/<server>/movie/<id>`` (or ``/tv/<id>/<s>/<e>``) with a random
``_n`` nonce answers ``{"v": 2, "n", "d"}``, where ``d`` is AES-GCM under
SHA-256(n + "|" + a constant from vidnest's JS bundle). The bundle names the
API host next to that constant; _read_bundle() re-reads both, so a redeploy that
rotates the constant or moves the API heals on its own.

Every server carries the original audio only (English for most titles), so the
site is VOSTFR at best: French subtitles come from vdrk, and some titles have
none.

Its catalogue lists TMDB's titles, but its cards open on BFlix itself and only
titles already out are listed.
"""

from __future__ import annotations

import base64
import hashlib
import json
import logging
import os
import re
from datetime import date
from typing import Any
from urllib.parse import parse_qs, urlsplit

import httpx
from cryptography.exceptions import InvalidTag
from cryptography.hazmat.primitives.ciphers.aead import AESGCM

from sestudio import tmdb
from sestudio.catalogs import (
    _FIRST_YEAR,
    _RATING_SORT_MIN_VOTES,
    _TMDB_SORTS,
    FilterField,
    TmdbCatalog,
    _tmdb_sort,
    parallel,
    parse_range,
    split,
)
from sestudio.config import tmdb_key
from sestudio.http_client import BROWSER_UA, new_client
from sestudio.models import Episode, SeasonCard, StreamSource, Subtitle
from sestudio.providers.base import StreamProvider
from sestudio.media import is_hls
from sestudio.sites.base import ContentSite, PageResult, SiteError, StreamCandidate

logger = logging.getLogger(__name__)

# Where the site lived when last checked; refresh() follows a move.
WEB = "https://bflix.gd"
# Its former domain, which now sends every page to WEB's front page. Titles stay
# keyed by it, so what was saved before the move still matches.
BASE = "https://bflixs.cx"
VIDNEST = "https://vidnest.fun"
# The API host its bundle named when last checked; _read_bundle() follows a move.
API = "https://promox.vidnest.fun"
TMDB = "https://api.themoviedb.org/3"
_SORTS = [*_TMDB_SORTS[:2], ("vote_average.asc", "Lowest rated"), *_TMDB_SORTS[2:]]
_SHELF_GENRES = [28, 35, 878, 27, 16, 18]
_VOTES = ["0", "50", "100", "200", "500", "1000"]
# The constant vidnest's bundle shipped when this was written; _read_bundle() keeps it current.
DEFAULT_SECRET = "K3p8vQ2mX9rL5wZ0fN7bG1sH4tJ6dC9_y8S3wM1nQ5pL2"
# vidnest's backends that play without a browser, best first: flixhq goes up
# to 2160p, primesrc 720p (VOE's copy), allmovies to 1080p (its English stream,
# listed after Hindi and Tamil dubs), yflix 720p. ophim is last: HEVC, and its relays answer 429 in
# bursts. Left out: Hindi-first MKV (vidzee), and backends that answered 502
# when tested (nextgencloudfabric, rpmvid, onehd, klikxxi, vidlink; rogflix
# for episodes).
SERVERS = ("flixhq", "primesrc", "allmovies", "yflix", "ophim")
# Masters the browser plays as they are, picking among their own qualities:
# H.264 at every height. ophim's HEVC goes through the server's re-encode. See
# routes/stream.py.
SOURCE_QUALITIES = ("flixhq", "allmovies", "yflix")
# The stream to take when a backend lists several dubs: the original audio.
_ORIGINAL = (None, "English", "Original Audio", "Original")
# shortcut: only French and English subtitles are kept; widen if another
# language is ever wanted.
_SUB_LANGS = {"fr": "Français", "en": "English"}
_VDRK_LANGS = {"French": "fr", "English": "en"}
# "French", "French2", "French 2", "French - French [SDH]", "French Hi2".
_VDRK_LABEL = re.compile(r"(French|English)(?![a-z])")
# Hearing-impaired and Canadian tracks, taken when there is no other.
_VDRK_LAST = re.compile(r"SDH|\bHi\d*\b|Canad")
_SEARCH_SERIES = 8
_SEARCH_MOVIES = 10
_SECRET_RE = re.compile(r'"([A-Za-z0-9_-]{32,})",\w+="(https://[\w.-]+\.vidnest\.fun)"')
_CHUNK_RE = re.compile(r"/_next/static/chunks/[\w.-]+\.js")


def _check_master(provider: str, url: str, referer: str) -> None:
    """Raise unless *url* is a playlist the app can play, so the next server is
    tried: vidnest hands out dead masters (yflix's master.txt answered 404),
    and a player given one shows nothing."""
    if not is_hls(url):
        raise SiteError(f"{provider}: master is not a playlist ({url})")
    try:
        with new_client(
            headers={"User-Agent": BROWSER_UA, "Referer": referer}, timeout=8
        ) as client:
            resp = client.get(url)
    except httpx.HTTPError as exc:
        raise SiteError(f"{provider}: master unreachable: {exc}") from exc
    if not resp.is_success or not resp.text.lstrip().startswith("#EXTM3U"):
        raise SiteError(f"{provider}: dead master (HTTP {resp.status_code})")


def _nonce() -> str:
    return base64.urlsafe_b64encode(os.urandom(16)).decode().rstrip("=")


def _b64(text: str) -> bytes:
    return base64.urlsafe_b64decode(text + "=" * (-len(text) % 4))


def decrypt(payload: dict[str, Any], secret: str) -> Any:
    """The plaintext of a v2 vidnest answer; any other answer is already plain."""
    if payload.get("v") != 2 or not payload.get("d"):
        return payload
    blob = _b64(payload["d"])
    key = hashlib.sha256(f"{payload['n']}|{secret}".encode()).digest()
    text = AESGCM(key).decrypt(blob[:12], blob[12:], None).decode()
    try:
        return json.loads(text)
    except ValueError:
        return text


def _year(day: str | None) -> int:
    return int(day[:4]) if day and day[:4].isdigit() else 0


def _aired(day: str | None) -> bool:
    return bool(day) and day <= date.today().isoformat()


def _poster(path: str | None) -> str:
    return f"https://image.tmdb.org/t/p/w342{path}" if path else ""


def title_url(tmdb_id: int | str, kind: str, season: int = 0) -> str:
    url = f"{BASE}/details.html?id={tmdb_id}&type={kind}"
    return f"{url}&season={season}" if season else url


class BflixSite(ContentSite, TmdbCatalog):
    id = "bflix"
    display_name = "BFlix"
    home_url = f"{WEB}/home"
    label = "BFlix"
    description = "Films & series · original audio, French subtitles"
    source_qualities = SOURCE_QUALITIES

    def __init__(self) -> None:
        super().__init__()
        self._secret = DEFAULT_SECRET
        self._api = API
        self._web = WEB

    # --- Catalog --------------------------------------------------------------

    # Its own filters rather than TMDB's (docs/SPEC-tmdb-discovery.md 3.8).

    def schema(self, values: dict[str, str]) -> list[FilterField]:
        kind = values.get("kind") if values.get("kind") in ("movie", "tv") else "movie"
        genres = tmdb.genres(kind)
        last = self._last_year()
        # How several genres combine is only a question once there are several.
        match = (
            [
                FilterField(
                    "match",
                    "Match",
                    "select",
                    [
                        {"value": "any", "label": "Any picked genre"},
                        {"value": "all", "label": "All picked genres"},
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
                [{"value": v, "label": label} for v, label in _SORTS],
                default="popularity.desc",
                lead="menu",
            ),
            FilterField(
                "genres",
                "Genres",
                "multi",
                [{"value": str(g["id"]), "label": g["name"]} for g in genres],
                quick=True,
                reload=True,
            ),
            *match,
            FilterField(
                "years",
                "Years",
                "range",
                default=f"{_FIRST_YEAR},{last}",
                min=_FIRST_YEAR,
                max=last,
            ),
            FilterField("score", "Score", "range", default="0,10", min=0, max=10),
            FilterField(
                "votes",
                "Votes",
                "select",
                [{"value": v, "label": "Any" if v == "0" else f"{v}+"} for v in _VOTES],
                default="0",
            ),
        ]

    def discover(self, values: dict[str, str], page: int) -> dict[str, Any]:
        kind = values.get("kind") if values.get("kind") in ("movie", "tv") else "movie"
        last = self._last_year()
        lo, hi = parse_range(values.get("years", ""), _FIRST_YEAR, last)
        from_date = f"{lo}-01-01" if lo > _FIRST_YEAR else ""
        to_date = f"{hi}-12-31" if hi < last else ""
        # Nothing unreleased plays.
        today = date.today().isoformat()
        to_date = min(to_date or today, today)
        min_score, max_score = parse_range(values.get("score", ""), 0, 10)
        sort = values.get("sort", "popularity.desc")
        votes = values.get("votes", "0")
        min_votes = int(votes) if votes.isdigit() else 0
        note = ""
        if not min_votes and sort.startswith("vote_average."):
            min_votes = _RATING_SORT_MIN_VOTES
            note = f"Rating sorts only list titles with {min_votes}+ votes."
        joiner = "," if values.get("match") == "all" else "|"
        res = tmdb.discover(
            kind,
            _tmdb_sort(kind, sort),
            joiner.join(split(values.get("genres", ""))),
            float(min_score),
            float(max_score),
            min_votes,
            from_date,
            to_date,
            page,
        )
        return {
            "cards": self._cards(res["results"]),
            "page": res["page"],
            "has_more": res["page"] < res["total_pages"],
            "note": note,
        }

    def shelves(self, values: dict[str, str] | None = None) -> list[dict[str, Any]]:
        return self._shelves.get("all", self._fetch_shelves)

    def _fetch_shelves(self) -> list[dict[str, Any]]:
        names = {g["id"]: g["name"] for g in tmdb.genres("movie")}
        picked = [g for g in _SHELF_GENRES if g in names]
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

    def _cards(self, results: list[dict[str, Any]]) -> list[dict[str, Any]]:
        out = [r for r in results if _aired(r["release_date"])]
        cards = super()._cards(out)
        for c, r in zip(cards, out):
            film = r["kind"] == "movie"
            season = 0 if film else 1
            c["open"] = {
                "card": vars(
                    SeasonCard(
                        newsid=f"m{r['tmdb_id']}" if film else f"t{r['tmdb_id']}-1",
                        title=r["title"],
                        series_name=r["title"],
                        season_number=season,
                        poster_url=r["poster_url"],
                        page_url=title_url(r["tmdb_id"], r["kind"], season),
                        is_film=film,
                        year=r["year"],
                        source=self.id,
                    )
                )
            }
        return cards

    # --- HTTP ---------------------------------------------------------------

    def _tmdb(self, path: str, **params: Any) -> dict[str, Any]:
        if not tmdb_key():
            raise SiteError(
                "BFlix lists titles from TMDB: set a TMDB API key in Settings"
            )
        try:
            with httpx.Client(timeout=10) as client:
                resp = client.get(
                    f"{TMDB}/{path}",
                    params={"api_key": tmdb_key(), "language": "fr-FR", **params},
                )
                resp.raise_for_status()
                return resp.json()
        except (httpx.HTTPError, ValueError) as exc:
            raise SiteError(f"bflix tmdb {path}: {exc}") from exc

    def _vidnest_get(self, path: str) -> httpx.Response | None:
        """vidnest's answer, or None when its API host gave none: unreachable,
        or Cloudflare's 52x for an origin that is gone."""
        headers = {
            "User-Agent": BROWSER_UA,
            "Referer": f"{VIDNEST}/",
            "Origin": VIDNEST,
        }
        try:
            with new_client(headers=headers, timeout=25) as client:
                resp = client.get(f"{self._api}/{path}", params={"_n": _nonce()})
        except httpx.TransportError:
            return None
        return None if 520 <= resp.status_code <= 527 else resp

    def _vidnest(self, path: str) -> Any:
        try:
            resp = self._vidnest_get(path)
            if resp is None:
                # The API host is gone: vidnest moved it, so look it up again.
                old = self._api
                self._read_bundle()
                resp = self._vidnest_get(path) if self._api != old else None
                if resp is None:
                    raise SiteError(f"vidnest {path}: API {self._api} unreachable")
            resp.raise_for_status()
            payload = resp.json()
        except (httpx.HTTPError, ValueError) as exc:
            raise SiteError(f"vidnest {path}: {exc}") from exc
        try:
            return decrypt(payload, self._secret)
        except InvalidTag:
            # The bundle's constant rotated: pick up the new one and retry once.
            self._read_bundle()
            try:
                return decrypt(payload, self._secret)
            except InvalidTag as exc:
                raise SiteError(f"vidnest {path}: cannot decrypt") from exc

    def refresh(self) -> None:
        self._follow_site()
        self._read_bundle()

    def _follow_site(self) -> None:
        """Move to where the site lives now: a domain it leaves redirects there."""
        with new_client(headers={"User-Agent": BROWSER_UA}, timeout=8) as client:
            for start in (self._web, BASE):
                try:
                    url = urlsplit(str(client.get(start).url))
                    live = f"{url.scheme}://{url.netloc}"
                    home = client.get(f"{live}/home")
                except httpx.HTTPError:
                    continue
                # A parked domain answers too, but lists no TMDB titles.
                if home.is_success and "tmdb" in home.text.lower():
                    if live != self._web:
                        logger.warning("BFlix moved from %s to %s", self._web, live)
                    self._web, self.home_url = live, f"{live}/home"
                    return
        logger.warning("BFlix: no live domain found, keeping %s", self._web)

    def _read_bundle(self) -> None:
        with new_client(headers={"User-Agent": BROWSER_UA}) as client:
            page = client.get(f"{VIDNEST}/movie/550").text
            for chunk in dict.fromkeys(_CHUNK_RE.findall(page)):
                found = _SECRET_RE.search(client.get(f"{VIDNEST}{chunk}").text)
                if found:
                    self._secret, self._api = found.groups()
                    return
        raise SiteError("vidnest: decryption constant not found in its bundle")

    # --- ContentSite ----------------------------------------------------------

    def provider_order(self) -> tuple[str, ...]:
        return SERVERS

    def owns_url(self, url: str) -> bool:
        return urlsplit(url).hostname in {
            urlsplit(b).hostname for b in (BASE, WEB, self._web)
        }

    def web_url(self, url: str) -> str:
        query = parse_qs(urlsplit(url).query)
        url = title_url(query.get("id", [""])[0], query.get("type", ["movie"])[0])
        return url.replace(BASE, self._web, 1)

    def _movie_card(self, r: dict[str, Any]) -> SeasonCard:
        title = r.get("title") or r.get("original_title") or ""
        return SeasonCard(
            newsid=f"m{r['id']}",
            title=title,
            series_name=title,
            season_number=0,
            poster_url=_poster(r.get("poster_path")),
            page_url=title_url(r["id"], "movie"),
            is_film=True,
            year=_year(r.get("release_date")),
            source=self.id,
        )

    def _season_cards(self, show: dict[str, Any]) -> list[SeasonCard]:
        name = show.get("name") or show.get("original_name") or ""
        seasons = [
            s
            for s in show.get("seasons") or []
            if s.get("season_number")
            and s.get("episode_count")
            and _aired(s.get("air_date"))
        ]
        return [
            SeasonCard(
                newsid=f"t{show['id']}-{s['season_number']}",
                title=name
                if len(seasons) == 1
                else f"{name} - Saison {s['season_number']}",
                series_name=name,
                season_number=s["season_number"],
                poster_url=_poster(s.get("poster_path") or show.get("poster_path")),
                page_url=title_url(show["id"], "tv", s["season_number"]),
                year=_year(show.get("first_air_date")),
                source=self.id,
            )
            for s in seasons
        ]

    def search(self, query: str) -> list[SeasonCard]:
        results = self._tmdb("search/multi", query=query).get("results") or []
        movies = [r for r in results if r.get("media_type") == "movie"][:_SEARCH_MOVIES]
        shows = [r for r in results if r.get("media_type") == "tv"][:_SEARCH_SERIES]
        # A show's seasons are only in its detail; TMDB's relevance order is kept.
        details = parallel([lambda i=s["id"]: self._tmdb(f"tv/{i}") for s in shows])
        seasons = {s["id"]: d for s, d in zip(shows, details) if d}
        cards: list[SeasonCard] = []
        for r in results:
            if r in movies and _aired(r.get("release_date")):
                cards.append(self._movie_card(r))
            elif r.get("id") in seasons and r.get("media_type") == "tv":
                cards += self._season_cards(seasons[r["id"]])
        return cards

    def fetch_page(self, url: str, lang: str = "vf") -> PageResult:
        query = parse_qs(urlsplit(url).query)
        tmdb_id = query.get("id", [""])[0]
        kind = query.get("type", [""])[0]
        if not tmdb_id.isdigit() or kind not in ("movie", "tv"):
            raise SiteError(f"Not a BFlix title URL: {url}")
        if kind == "movie":
            detail = self._tmdb(f"movie/{tmdb_id}")
            episode = Episode(
                number=1,
                title=detail.get("title") or tmdb_id,
                season=0,
                embed_urls={s: f"movie/{tmdb_id}" for s in SERVERS},
                # One version: the original audio, with French subtitles when found.
                langs=["vostfr"],
            )
            return PageResult(
                season=0, episodes=[episode], is_film=True, available_langs=["vostfr"]
            )
        season = int(query.get("season", ["1"])[0])
        listed = self._tmdb(f"tv/{tmdb_id}/season/{season}").get("episodes") or []
        episodes = [
            Episode(
                number=ep["episode_number"],
                title=ep.get("name") or f"Episode {ep['episode_number']}",
                season=season,
                embed_urls={
                    s: f"tv/{tmdb_id}/{season}/{ep['episode_number']}" for s in SERVERS
                },
                langs=["vostfr"],
            )
            for ep in listed
            if _aired(ep.get("air_date"))
        ]
        return PageResult(
            season=season, episodes=episodes, is_film=False, available_langs=["vostfr"]
        )

    def resolve_candidate(
        self,
        candidate: StreamCandidate,
        host_resolvers: dict[str, StreamProvider],
    ) -> StreamSource:
        if candidate.provider not in SERVERS:
            raise SiteError(f"No resolver for provider {candidate.provider!r}")
        got = self._vidnest(f"{candidate.provider}/{candidate.embed_url}")
        if not isinstance(got, dict):
            raise SiteError(f"{candidate.provider}: unexpected answer")
        streams = got.get("streams") if isinstance(got.get("streams"), list) else [got]
        # Relative URLs point back at vidnest's own proxy, which wants a nonce per request.
        stream = next(
            (
                s
                for s in streams
                if str(s.get("url") or "").startswith("http")
                and s.get("language") in _ORIGINAL
            ),
            None,
        )
        if stream is None:
            raise SiteError(
                f"{candidate.provider}: no stream for {candidate.embed_url}"
            )
        headers = stream.get("headers") or got.get("headers") or {}
        referer = headers.get("Referer") or f"{VIDNEST}/"
        _check_master(candidate.provider, stream["url"], referer)
        return StreamSource(
            url=stream["url"],
            referer=referer,
            provider=candidate.provider,
            # Not waited for: vdrk took 6 to 19 s to list them, and the video,
            # ready in one, lost to every other source.
            subtitles_from=(self.id, candidate.embed_url),
        )

    def subtitles(self, path: str) -> list[Subtitle]:
        """French then English WebVTT sidecars, from vdrk's v2 list, then its v1
        for a language v2 lacks. Best effort: none is not an error."""

        def listed(version: str) -> list[Subtitle]:
            with new_client(headers={"User-Agent": BROWSER_UA}, timeout=30) as client:
                url = f"https://sub.vdrk.site/{version}/{path}"
                resp = client.get(url)
                if resp.is_server_error:  # a 522 now and then, for lists it has
                    resp = client.get(url)
                found = resp.json()
            labelled = [
                (s["label"], lang[1], s["file"])
                for s in found
                if s.get("file") and (lang := _VDRK_LABEL.match(s.get("label") or ""))
            ]
            labelled.sort(key=lambda s: bool(_VDRK_LAST.search(s[0])))
            return [
                Subtitle(url=url, lang=code, label=_SUB_LANGS[code])
                for label, name, url in labelled
                if "Forced" not in label  # only the signs, not the dialogue
                for code in [_VDRK_LANGS[name]]
            ]

        lists = parallel([lambda: listed("v2"), lambda: listed("v1")])
        found = [s for got in lists for s in got or []]
        kept = list({s.lang: s for s in reversed(found)}.values())  # first per language
        kept.sort(key=lambda s: s.lang != "fr")
        for sub in kept:
            # The original audio needs the French track on.
            sub.default = sub.lang == "fr"
        return kept
