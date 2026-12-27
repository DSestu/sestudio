from __future__ import annotations

import asyncio
import logging
from typing import Any

import httpx
from fastapi import APIRouter, HTTPException

from sestudio import identify, private, tmdb
from sestudio.catalogs import TtlCache

logger = logging.getLogger(__name__)

router = APIRouter()

_stills_cache = TtlCache(6 * 3600)


@router.get("/tmdb/enrich")
async def enrich(
    title: str, year: int = 0, is_film: bool = False
) -> dict[str, Any] | None:
    """Metadata for a title, or null when TMDB has no match.

    Null (rather than a 404) keeps the client simple: enrichment is optional
    polish, so "no match" and "matched" take the same code path.
    """
    try:
        return await asyncio.to_thread(tmdb.enrich, title, year, is_film)
    except tmdb.TmdbDisabled as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc


@router.get("/tmdb/genres")
async def genre_list(kind: str = "movie") -> list[dict[str, Any]]:
    """Genre ids and names, for the discover filter chips."""
    try:
        return await asyncio.to_thread(tmdb.genres, kind)
    except tmdb.TmdbDisabled as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc
    except tmdb.TmdbUnavailable as exc:
        raise HTTPException(status_code=502, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc


@router.get("/tmdb/people")
async def people(q: str) -> list[dict[str, Any]]:
    """People matching a name, for the search view's People section."""
    if private.is_passphrase_search(q):
        return []
    try:
        return await asyncio.to_thread(tmdb.search_people, q)
    except tmdb.TmdbDisabled as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc
    except httpx.HTTPError as exc:
        raise HTTPException(status_code=502, detail="TMDB didn't answer") from exc


@router.get("/tmdb/titles")
async def titles(q: str) -> list[dict[str, Any]]:
    """Films and shows of that name, to say which one some files are."""
    if not q.strip() or private.is_passphrase_search(q):
        return []
    try:
        return await asyncio.to_thread(identify.search, q.strip())
    except tmdb.TmdbDisabled as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc
    except (httpx.HTTPError, tmdb.TmdbUnavailable) as exc:
        raise HTTPException(status_code=502, detail="TMDB didn't answer") from exc


@router.get("/tmdb/person/{person_id}")
async def person(person_id: int) -> dict[str, Any] | None:
    """A person's profile and filmography, or null when TMDB has no match."""
    try:
        return await asyncio.to_thread(tmdb.person, person_id)
    except tmdb.TmdbDisabled as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc


@router.get("/tmdb/tv/{tv_id}/season/{season}/stills")
async def season_stills(tv_id: int, season: int) -> dict[int, str]:
    """A season's episode pictures by episode number, for the episode list
    (docs/SPEC-episode-frames.md §4)."""
    try:
        return await asyncio.to_thread(
            _stills_cache.get,
            f"{tv_id}/{season}",
            lambda: tmdb.season_stills(tv_id, season),
        )
    except tmdb.TmdbDisabled as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc
    except httpx.HTTPError as exc:
        raise HTTPException(status_code=502, detail="TMDB didn't answer") from exc


@router.get("/tmdb/suggest")
async def suggest(q: str) -> dict[str, Any] | None:
    """The title a mistyped search most likely meant ("dnue" → Dune), or null."""
    if private.is_passphrase_search(q):
        return None
    try:
        return await asyncio.to_thread(tmdb.suggest, q)
    except tmdb.TmdbDisabled as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc
