"""Which of the user's sites list a title, by the one rule everything here uses."""

from __future__ import annotations

import asyncio
import logging
from collections import deque
from concurrent.futures import ThreadPoolExecutor
from time import monotonic
from typing import Any, Literal

from sestudio.models import SeasonCard
from sestudio.sites.base import ContentSite, SiteBusy, same_name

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
# When each site with a budget was last asked, as many times as it allows.
_asked: dict[str, deque[float]] = {}

# Not silent, but its turn is further off than a poster should wait for.
_WAITING: Literal["waiting"] = "waiting"


def same_title(card: SeasonCard, title: str, year: int) -> bool:
    """Whether a site's listing is this title: the same normalised name, and the
    same year give or take one when both sides state it. The site's own text is
    all there is to go on, since no site exposes a TMDB id."""
    return same_name(card, title) and not (
        year and card.year and abs(card.year - year) > 1
    )


def _lists(site: ContentSite, title: str, year: int, is_film: bool) -> bool:
    return any(
        same_title(card, title, year)
        # Without a year, a film and a series of the same name look alike.
        and (bool(card.year) or card.is_film == is_film)
        for card in site.lookup(title)
    )


def _turn_in(site: ContentSite) -> float:
    """Seconds until the site may be asked: a gap after its last question, and
    no more questions a minute than it allows."""
    now = monotonic()
    free = _next_at.get(site.id, 0.0)
    asked = _asked.get(site.id)
    if asked and len(asked) == asked.maxlen:
        free = max(free, asked[0] + 60)
    return max(0.0, free - now)


async def _check(
    site: ContentSite, title: str, year: int, is_film: bool
) -> bool | Literal["waiting"] | None:
    """Whether the site lists the title; None when it didn't answer, "waiting"
    when it is worth asking again soon."""
    key = (site.id, title.casefold(), year, is_film)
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
        return _WAITING
    try:
        if monotonic() < _silent_until.get(site.id, 0.0):
            return None
        wait = _turn_in(site)
        if wait > _SPACING_S:
            return _WAITING
        await asyncio.sleep(wait)
        _next_at[site.id] = monotonic() + _SPACING_S
        if site.checks_a_minute:
            _asked.setdefault(site.id, deque(maxlen=site.checks_a_minute)).append(
                monotonic()
            )
        found = await asyncio.wait_for(
            asyncio.get_running_loop().run_in_executor(
                _pool, _lists, site, title, year, is_film
            ),
            SITE_TIMEOUT_S,
        )
    except SiteBusy as exc:
        _next_at[site.id] = monotonic() + exc.wait
        return _WAITING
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
    """The sites that list the title, the ones that didn't answer, and the ones
    to ask again in a while, since they only take so many questions."""
    answers = await asyncio.gather(*(_check(s, title, year, is_film) for s in sites))

    def named(answer: bool | str | None) -> list[dict[str, str]]:
        return [
            {"id": s.id, "name": s.display_name}
            for s, a in zip(sites, answers)
            if a is answer
        ]

    return {
        "found": named(True),
        "silent": named(None),
        "waiting": named(_WAITING),
        "checked": len(sites),
    }
