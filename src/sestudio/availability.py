"""Which of the user's sites list a title, by the one rule everything here uses."""

from __future__ import annotations

import asyncio
import logging
from concurrent.futures import ThreadPoolExecutor
from time import monotonic
from typing import Any

from sestudio.models import SeasonCard
from sestudio.sites.base import ContentSite

logger = logging.getLogger(__name__)

# How long one site may take. One that doesn't answer in time, or at all, is
# left out of the next checks for a while, so it doesn't slow every poster.
SITE_TIMEOUT_S = 4.0
_SILENT_S = 600
_FOUND_S = 24 * 3600
_NOT_FOUND_S = 6 * 3600
_CACHE_MAX = 5000

# One question at a time per site, this far apart. Unpaced, a screen of posters
# made FStream and French-Manga answer 429, which also blocks normal searches
# (seen 2026-12-25 after some 25 titles in 7 seconds).
_SPACING_S = 1.0

# Its own threads: the shared ones can all be busy (a slow drive being listed),
# and a site would then look silent for want of a thread. One per site is
# enough, plus some for the ones that hang.
_pool = ThreadPoolExecutor(max_workers=16, thread_name_prefix="source-check")

# All only touched from the event loop.
_answers: dict[tuple[str, str, int, bool], tuple[bool, float]] = {}
_silent_until: dict[str, float] = {}
_turns: dict[str, asyncio.Lock] = {}
_next_at: dict[str, float] = {}


def _normalise(name: str) -> str:
    """Loose title identity: case, accents-as-written and punctuation dropped."""
    return "".join(ch for ch in name.casefold() if ch.isalnum())


def same_title(card: SeasonCard, title: str, year: int) -> bool:
    """Whether a site's listing is this title: the same normalised name, and the
    same year give or take one when both sides state it. The site's own text is
    all there is to go on, since no site exposes a TMDB id."""
    wanted = _normalise(title)
    if not wanted or wanted not in (
        _normalise(card.series_name),
        _normalise(card.title),
    ):
        return False
    return not (year and card.year and abs(card.year - year) > 1)


def _lists(site: ContentSite, title: str, year: int, is_film: bool) -> bool:
    return any(
        same_title(card, title, year)
        # Without a year, a film and a series of the same name look alike.
        and (bool(card.year) or card.is_film == is_film)
        for card in site.search(title)
    )


async def _check(
    site: ContentSite, title: str, year: int, is_film: bool
) -> bool | None:
    """Whether the site lists the title; None when it didn't answer."""
    key = (site.id, _normalise(title), year, is_film)
    now = monotonic()
    found, expires = _answers.get(key, (False, 0.0))
    if now < expires:
        return found
    if now < _silent_until.get(site.id, 0.0):
        return None
    turn = _turns.setdefault(site.id, asyncio.Lock())
    try:
        await asyncio.wait_for(turn.acquire(), SITE_TIMEOUT_S)
    except TimeoutError:  # alive, but too slow for this many titles
        return None
    try:
        if monotonic() < _silent_until.get(site.id, 0.0):
            return None
        await asyncio.sleep(max(0.0, _next_at.get(site.id, 0.0) - monotonic()))
        _next_at[site.id] = monotonic() + _SPACING_S
        found = await asyncio.wait_for(
            asyncio.get_running_loop().run_in_executor(
                _pool, _lists, site, title, year, is_film
            ),
            SITE_TIMEOUT_S,
        )
    except Exception as exc:
        logger.warning("Source check: no answer from %s: %r", site.id, exc)
        _silent_until[site.id] = monotonic() + _SILENT_S
        return None
    finally:
        turn.release()
    if len(_answers) >= _CACHE_MAX:
        _answers.clear()
    _answers[key] = (found, now + (_FOUND_S if found else _NOT_FOUND_S))
    return found


async def check(
    sites: list[ContentSite], title: str, year: int, is_film: bool
) -> dict[str, Any]:
    """The sites that list the title, and the ones that didn't answer."""
    answers = await asyncio.gather(*(_check(s, title, year, is_film) for s in sites))

    def named(answer: bool | None) -> list[dict[str, str]]:
        return [
            {"id": s.id, "name": s.display_name}
            for s, a in zip(sites, answers)
            if a is answer
        ]

    return {"found": named(True), "silent": named(None), "checked": len(sites)}
