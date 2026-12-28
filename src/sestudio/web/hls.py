"""The HLS build scheduler: segments made in pools, read ahead, drawn by AI."""

from __future__ import annotations

import asyncio
import threading
import time
from collections.abc import Callable, Iterable, Sequence
from concurrent.futures import Future, ThreadPoolExecutor
from pathlib import Path
from typing import Any

from sestudio import hls_encode, interpolate


class Builds:
    """Segments being made in one pool, of each video at one setting at a time.

    Coalesced per segment, so a read-ahead, a retry and a playlist's warm-up
    never start the same encode twice. And the first segment asked for at new
    settings (a quality, a frame rate, a voice) calls off what is still being
    made of that video at others: the player has moved on, and AI frames nobody
    will watch would hold the GPU from the ones it is waiting for. Those not
    started yet answer None; one being drawn stops at its next frame.
    """

    def __init__(self, workers: int, name: str) -> None:
        self.pool = ThreadPoolExecutor(max_workers=workers, thread_name_prefix=name)
        #: Each segment being built: its future, and the event that calls it off.
        self.pending: dict[
            tuple[str, tuple[int, ...], int],
            tuple[Future[Path | None], threading.Event],
        ] = {}
        #: Per video: the settings it was last asked at, its segments built at
        #: them, and which of those a player has been sent.
        self.built: dict[str, tuple[tuple[int, ...], dict[int, Path], set[int]]] = {}
        #: Segments that could not be built, and when: not tried again for
        #: ``RETRY_AFTER`` seconds (see ``failing``).
        self.failed: dict[tuple[str, tuple[int, ...], int], float] = {}
        #: Segments a player's request is waiting on, and how many: never called
        #: off. A Chromecast weighing a switch asks the same segment at two
        #: qualities; calling off the first answers it 404, it asks again, and
        #: that calls off the second: playback jumps back and forth.
        self.awaited: dict[tuple[str, tuple[int, ...], int], int] = {}
        #: Per video: the segments last sent at the source's rate instead, not
        #: drawn in time.
        self.missed: dict[str, set[int]] = {}

    def failing(self, media: str) -> bool:
        """Whether a segment of *media* failed lately: a host refusing, or a
        source gone. Then nothing more is read ahead of it, and one that failed
        answers None at once — every retry of a player, and each segment
        queued ahead, would otherwise start an encode the host refuses again."""
        now = time.monotonic()
        return any(
            other == media and now - at < RETRY_AFTER
            for (other, _, _), at in list(self.failed.items())
        )

    def working(self, media: str) -> bool:
        """Whether a segment of *media* is being built, or failed lately: if
        not, no player is waiting on this server."""
        return self.failing(media) or any(
            other == media for other, _, _ in list(self.pending)
        )

    def queue(
        self,
        media: str,
        settings: tuple[int, ...],
        index: int,
        build: Callable[[], Path | None],
    ) -> Future[Path | None]:
        """The running build of segment *index*, started if it is not going."""
        key = (media, settings, index)
        found = self.pending.get(key)
        if found is not None and not found[1].is_set():
            return found[0]
        self.mark(media, settings)
        # Built already: answered at once rather than in line behind the others.
        # Failed lately: answered at once too, as it was.
        path = self.ready(media, settings, index)
        if path is not None or time.monotonic() - self.failed.get(key, 0) < RETRY_AFTER:
            made: Future[Path | None] = Future()
            made.set_result(path)
            return made
        stop = threading.Event()
        entry = (self.pool.submit(interpolate.cancellable, stop, build), stop)
        self.pending[key] = entry

        def forget(done: Future[Path | None]) -> None:
            # Not a later build of the same segment, started after this was stopped.
            if self.pending.get(key) is entry:
                del self.pending[key]
            built = self.built.get(media)
            path = None if done.exception() else done.result()
            if built and built[0] == settings and path:
                built[1][index] = path
            # Called off is not failed: the player moved on.
            if path is None and not stop.is_set():
                self.failed[key] = time.monotonic()
            else:
                self.failed.pop(key, None)

        entry[0].add_done_callback(forget)
        return entry[0]

    async def wait(
        self,
        media: str,
        settings: tuple[int, ...],
        index: int,
        build: Future[Path | None],
    ) -> Path | None:
        """*build* of segment *index*, for a player waiting on it: kept from
        being called off until it is done."""
        key = (media, settings, index)
        self.awaited[key] = self.awaited.get(key, 0) + 1
        try:
            return await asyncio.wrap_future(build)
        finally:
            self.awaited[key] -= 1
            if not self.awaited[key]:
                del self.awaited[key]

    def mark(self, media: str, settings: tuple[int, ...]) -> None:
        """Take *settings* as those *media* is now played at."""
        if self.built.get(media, (None,))[0] == settings:
            return
        for key, (_, stop) in list(self.pending.items()):
            other, was, _ = key
            if other == media and was != settings and key not in self.awaited:
                stop.set()
        self.built[media] = (settings, {}, set())
        self.missed[media] = set()

    def going(self, media: str) -> list[int]:
        """The segments of *media* being made or in line, in that order."""
        return [
            index
            for (other, _, index), (_, stop) in list(self.pending.items())
            if other == media and not stop.is_set()
        ]

    def reorder(self, media: str, wanted: Sequence[int]) -> None:
        """Call off what is being made of *media*, from the first that is not
        next in *wanted*: queued again after this, they are made in its order."""
        going = self.going(media)
        same = 0
        while same < min(len(going), len(wanted)) and going[same] == wanted[same]:
            same += 1
        for key, (_, stop) in list(self.pending.items()):
            if key[0] == media and key[2] in going[same:] and not stop.is_set():
                stop.set()
                # Or, queued again, it would keep its old place in line.
                del self.pending[key]

    def keep(self, media: str, first: int, last: int) -> None:
        """Call off what is being made of *media* outside *first*..*last*: after
        a seek, the read-ahead of where the player was."""
        for key, (_, stop) in list(self.pending.items()):
            other, _, index = key
            if (
                other == media
                and not first <= index <= last
                and key not in self.awaited
            ):
                stop.set()

    def call_off(self, media: str) -> None:
        """Call off everything being made of *media*, and forget what was."""
        self.keep(media, 0, -1)
        self.built.pop(media, None)
        self.missed.pop(media, None)

    def ready(self, media: str, settings: tuple[int, ...], index: int) -> Path | None:
        """Segment *index* of *media* at *settings*, if built and still there."""
        built = self.built.get(media)
        path = built[1].get(index) if built and built[0] == settings else None
        return path if path is not None and path.is_file() else None

    def ahead(self, media: str, position: float) -> float:
        """Seconds of *media* built from *position* on, one segment after another."""
        built = self.built.get(media, ((), {}, set()))[1]
        end = int(position // hls_encode.HLS_SEGMENT_SECONDS)
        while end in built:
            end += 1
        return max(0.0, end * hls_encode.HLS_SEGMENT_SECONDS - position)

    def beyond(self, media: str, position: float) -> float:
        """Seconds of *media* built past *position*, wherever they fall: drawn
        ones lie past what the player has buffered, not right after it."""
        built = self.built.get(media, ((), {}, set()))[1]
        step = hls_encode.HLS_SEGMENT_SECONDS
        return sum(max(0.0, min(step, (i + 1) * step - position)) for i in built)

    def sent_within(self, media: str, start: float, end: float) -> float:
        """Seconds between *start* and *end* sent to the player from here."""
        sent = self.built.get(media, ((), {}, set()))[2]
        step = hls_encode.HLS_SEGMENT_SECONDS
        return sum(
            max(0.0, min(end, (i + 1) * step) - max(start, i * step)) for i in sent
        )


#: Segments at the source's rate, scaled to the quality asked, as the player
#: asks for them and read ahead of it. Not on a GPU's queue: a segment is
#: about a second of work, and three at a time keep one viewer's read-ahead
#: from being serialised without letting two take the machine.
RAW = Builds(3, "hls")
#: The same segments at a rate above the source's, drawn by AI from those —
#: one at a time, nearest first. Drawn side by side they share the GPU and
#: each takes as many times longer: a GPU that keeps up overall still finishes
#: each one after the player has gone past it, and none is ever shown.
DRAWN = Builds(1, "hls-ai")

#: The segment of each media its player asked for last.
ASKED: dict[str, int] = {}
#: How many segments each media has.
COUNT: dict[str, int] = {}

#: Seconds a segment that could not be built is not tried again.
RETRY_AFTER = 10.0

#: Segments made ahead of the one asked for, at the source's rate: the next
#: ones the player asks for answer at once, so its measure of the connection is
#: the connection's and not the encode's, and AI frames have their source at
#: hand. Half a minute, as much as a player buffers.
READ_AHEAD = 5
#: And drawn by AI: as many as the GPU can be asked to make before they are due.
DRAW_AHEAD = 3
#: On a GPU slower than playback, how far past the one playing it may draw: it
#: takes that much of a lead for a stretch to land in time.
SKIP_AHEAD = 12
#: Segments drawn in a row, at least, where some have to be skipped: shorter
#: stretches flick between AI frames and the source's rate more often.
STRETCH = 4
#: Seconds before it plays that a segment is asked for by a player waiting on
#: AI frames: VideoPane's shortest read-ahead.
ASKED_BEFORE = 8.0
#: Seconds before it plays that one sent at the source's rate can still be
#: swapped (see ``playhead``).
SWAPPED_BEFORE = 2.0
#: Seconds to spare for a stretch started far ahead: its source is made first.
SKIP_SPARE = 4.0


#: Per video, how many seconds of it a second its last AI segment was drawn
#: at, when, and at which settings: (speed, monotonic time, settings). One
#: drawn at a time (see DRAWN), so a build's wall time is the GPU's.
DRAW_SPEED: dict[str, tuple[float, float, tuple[int, ...]]] = {}
#: How long a draw speed is believed for once nothing more is drawn.
DRAW_SPEED_FRESH = 60.0


def draw_speed(media: str) -> float | None:
    """How many times faster than playback *media*'s AI frames were last
    drawn, if lately and at the settings it plays at now."""
    found, speed = DRAW_SPEED.get(media), pace(media)
    # Slowed down, the next piece is drawn that much later.
    if found is None or time.monotonic() - found[1] > DRAW_SPEED_FRESH / speed:
        return None
    if DRAWN.built.get(media, (None,))[0] != found[2]:
        return None
    return found[0] / speed


#: The segment of each video AI is drawing now, and since when (monotonic).
#: One at a time (see ``DRAWN``).
DRAWING: dict[str, tuple[int, float]] = {}


def to_draw(
    position: float,
    first: int,
    last: int,
    count: int,
    made: Iterable[int],
    speed: float | None,
    drawing: tuple[int, float] | None = None,
) -> list[int]:
    """The segments to draw next, from *first* to *last* of *count*, with
    playback at *position*.

    In order, but for those a GPU drawing at *speed* times playback cannot have
    ready before they are asked for: drawn all the same, each would be late and
    make the next one late too, and none would ever show. It goes on from what
    is *made* while the next lands in time, and otherwise starts where a whole
    ``STRETCH`` does. *drawing* is the one being drawn and for how long: kept
    unless it is late already. With no *speed* known: in order, and the one
    being drawn is finished whatever it is for, to measure one. All in seconds
    of the video, of which fewer go by when it is slowed down (see ``pace``).
    """
    step = hls_encode.HLS_SEGMENT_SECONDS
    have = set(made)
    index, since = drawing or (None, 0.0)
    if index in have:
        index = None
    if speed is None:
        order = [] if index is None else [index]
        return order + [
            k
            for k in range(first, last + 1)
            if k not in have and k != index and position < k * step - SWAPPED_BEFORE
        ]
    # Not as fast as last measured, if it is still at it.
    each = max(step / speed, since)
    spare = SKIP_SPARE if speed < 1 else 0.0
    order = []
    free = 0.0  # seconds from now the GPU is
    if index is not None and first <= index <= last:
        left = each - since
        if left <= index * step - SWAPPED_BEFORE - position:
            order.append(index)
            have.add(index)
            free = left

    def lands(nth: int, due: float) -> bool:
        return free + (nth + 1) * each <= due - position

    for k in range(first, last + 1):
        if k in have:
            continue
        after = k - 1 in have
        margin = 0.0 if after else spare
        # Before it is asked for, going on from the last. Else swapped in, with
        # the next at least.
        fits = (after and lands(0, k * step - ASKED_BEFORE)) or (
            lands(0, k * step - SWAPPED_BEFORE - margin)
            and all(
                lands(n, (k + n) * step - ASKED_BEFORE - margin)
                for n in range(1, min(2 if after else STRETCH, count - k))
            )
        )
        if fits:
            order.append(k)
            have.add(k)
            free += each
    return order


def to_draw_paused(
    playing: int, last: int, made: Iterable[int], drawing: int | None = None
) -> list[int]:
    """The segments to draw next, up to *last*, while *playing* is paused: none
    can be late. The two that follow it first, for playback to go on with; then
    *playing* itself, which was sent before it could be drawn; then the rest.
    *drawing*, begun already, is finished first."""
    have = set(made)
    after = [*range(playing + 1, last + 1)]
    order = [k for k in [*after[:2], playing, *after[2:]] if k not in have]
    if drawing in order:
        order.remove(drawing)
        order.insert(0, drawing)
    return order


def sent_ahead(media: str, position: float) -> float:
    """Seconds past *position* the player was sent from here: it asks for one
    segment after another, so all up to the last it asked for."""
    index = ASKED.get(media)
    if index is None:
        return 0.0
    ready = any(index in b.built.get(media, ((), {}))[1] for b in (RAW, DRAWN))
    return max(0.0, (index + ready) * hls_encode.HLS_SEGMENT_SECONDS - position)


def ai_pieces(media: str, position: float) -> list[dict[str, Any]]:
    """The segments of *media* drawn by AI or being drawn, from the one before
    *position* on: where each lies in seconds, whether it was ``sent`` to the
    player, and for how many seconds it has been ``drawing``, None once done."""
    built = DRAWN.built.get(media)
    if not built:
        return []
    step = hls_encode.HLS_SEGMENT_SECONDS
    first = int(position // step) - 1
    since: dict[int, float | None] = dict.fromkeys(list(built[1]))
    now = DRAWING.get(media)
    if now is not None and now[0] not in since:
        since[now[0]] = time.monotonic() - now[1]
    return [
        {
            "start": index * step,
            "end": (index + 1) * step,
            "sent": index in built[2],
            "drawing": since[index],
        }
        for index in sorted(since)
        if index >= first
    ]


#: Where each video plays, when that was said and how fast it plays:
#: (position, monotonic time, speed).
PLAYHEAD: dict[str, tuple[float, float, float]] = {}
#: The videos paused where their playhead says.
PAUSED: set[str] = set()
#: What puts in line the segments of each video to draw next: as its player asks
#: for one, and while it is paused, when it asks for none.
PLAN: dict[str, Callable[[], object]] = {}
#: How long a playhead is believed for: the player says it every few seconds
#: while it waits for AI frames, and stops once they are on screen.
PLAYHEAD_FRESH = 5.0


def _said(media: str) -> tuple[float, float, float] | None:
    """What the player last said of *media*, if lately."""
    found = PLAYHEAD.get(media)
    if found is None or time.monotonic() - found[1] > PLAYHEAD_FRESH:
        return None
    return found


def playing_segment(media: str) -> int | None:
    """The segment of *media* the player last said it plays, if lately."""
    found = _said(media)
    return None if found is None else int(found[0] // hls_encode.HLS_SEGMENT_SECONDS)


def pace(media: str) -> float:
    """How fast *media* plays: under 1 when the player said it slowed it down."""
    found = _said(media)
    return 1.0 if found is None else found[2]


def playhead(
    media: str, position: float, paused: bool = False, speed: float = 1
) -> tuple[bool, float, bool]:
    """Note that *media* plays at *position* at *speed*, or is *paused* there.

    Says whether to swap: the two segments after the one playing are drawn by
    AI, and the player was sent either at the source's rate — it is to fetch
    them again, and show AI frames from the next one on. Two, as it may keep
    the first as it was and refetch from the second. Asked with AI frames on
    screen too, or they would stop at what it holds. And says how many
    seconds past the one playing are drawn one after another: as far as the
    player can read ahead without outrunning the GPU. And whether the one
    playing was sent drawn: whether AI frames are on screen.
    """
    PLAYHEAD[media] = (position, time.monotonic(), speed)
    was_paused = media in PAUSED
    (PAUSED.add if paused else PAUSED.discard)(media)
    index = int(position // hls_encode.HLS_SEGMENT_SECONDS)
    built = DRAWN.built.get(media)
    if not built:
        return False, 0.0, False
    settings, _, sent = built
    quiet = paused or was_paused or speed < 1
    if quiet and media in PLAN and not RAW.failing(media):
        # Paused, its player asks for nothing more, and slowed down not for a
        # minute; and just played on, what was drawn for the pause alone gives way.
        PLAN[media]()
    end = index + 1
    while DRAWN.ready(media, settings, end) is not None:
        end += 1
    ready = (end - index - 1) * hls_encode.HLS_SEGMENT_SECONDS
    swap = ready >= 2 * hls_encode.HLS_SEGMENT_SECONDS and bool(
        {index + 1, index + 2} & DRAWN.missed.get(media, set())
    )
    return swap, ready, index in sent


def remade(media: str, position: float) -> bool:
    """Whether the segment *position* is in was sent at the source's rate and is
    now drawn, and the two after it: paused there, its player is to fetch them
    all again. Not before those two, or it would play on at the source's rate."""
    built = DRAWN.built.get(media)
    if not built:
        return False
    index = int(position // hls_encode.HLS_SEGMENT_SECONDS)
    return index in DRAWN.missed.get(media, set()) and all(
        k >= COUNT.get(media, 0) or DRAWN.ready(media, built[0], k) is not None
        for k in range(index, index + 3)
    )


def remade_slowly(media: str, position: float) -> bool:
    """The same for one slowed down, which goes on playing: the segment it is in
    is drawn, and it is not what the player holds. The next is enough on its way,
    as there is time to swap it in too."""
    built = DRAWN.built.get(media)
    if not built:
        return False
    index = int(position // hls_encode.HLS_SEGMENT_SECONDS)
    return (
        index not in built[2]
        and DRAWN.ready(media, built[0], index) is not None
        and (
            index + 1 >= COUNT.get(media, 0)
            or DRAWN.ready(media, built[0], index + 1) is not None
            or index + 1 in DRAWN.going(media)
        )
    )


def warm(
    media: str,
    settings: tuple[int, ...],
    draws: bool,
    count: int,
    raw: Callable[[int], Path | None],
    first: int = 0,
) -> None:
    """Start the opening segments of *media* before they are asked for, at the
    source's rate, from segment *first*: where the player resumes. Not while it
    plays: a playlist read then — another quality's, as the player weighs a
    switch — would call off what is being made for where it plays."""
    if any(other == media for other, _, _ in list(RAW.pending)):
        return
    plain = (*settings[:-1], 0) if draws else settings
    for index in range(max(0, first), min(first + 3, count)):
        RAW.queue(media, plain, index, lambda i=index: raw(i))


def segment_at(durations: Sequence[float], seconds: float) -> int:
    """The segment of a playlist of *durations* that plays at *seconds*."""
    end = 0.0
    for index, length in enumerate(durations):
        end += length
        if seconds < end:
            return index
    return max(0, len(durations) - 1)


async def serve_segment(
    media: str,
    count: int,
    index: int,
    settings: tuple[int, ...],
    draws: bool,
    raw: Callable[[int], Path | None],
    drawn: Callable[[int], Path | None],
) -> Path | None:
    """Segment *index* of *media* (of *count*) for a player, at *settings* —
    whose last is the frame rate.

    With *draws* — a rate above the source's that this machine draws — it is
    the AI one when that is ready, and the source's rate otherwise, at once:
    the player never waits on the GPU, so it never stalls nor reads the wait
    as a slow connection and drops quality. A seek plays at once at the
    source's rate while the frames past it are drawn. The AI one is taken only
    with the next ready too, or on course to be, unless the last was AI already,
    so playback does not flick between the two each segment when the GPU barely
    keeps up. One that does not draws only what lands in time (see ``to_draw``).
    """
    ASKED[media], COUNT[media] = index, count
    last = min(count - 1, index + READ_AHEAD)
    # With the sources of what is drawn further ahead.
    going = DRAWN.going(media)
    RAW.keep(
        media,
        min([index - 1, *(j - 1 for j in going)]),
        max([last, *(j + 1 for j in going)]),
    )
    # Drawn at any rate, from the same segments at the source's: switching
    # between AI rates keeps them.
    plain = (*settings[:-1], 0) if draws else settings

    def raw_build(j: int) -> Future[Path | None]:
        return RAW.queue(media, plain, j, lambda: raw(j))

    asked = raw_build(index)
    if RAW.failing(media):
        # Nothing more asked of a source that is refusing: just this one.
        return await RAW.wait(media, plain, index, asked)
    for j in range(index + 1, last + 1):
        raw_build(j)
    if not draws:
        DRAWN.call_off(media)
        PLAN.pop(media, None)
        return await RAW.wait(media, plain, index, asked)

    def drawn_build(j: int) -> Callable[[], Path | None]:
        # The one before too: a drawing held into this one started there.
        sources = [raw_build(k) for k in (j, j + 1, j - 1) if 0 <= k < count]

        def build() -> Path | None:
            for source in sources:
                source.result()  # on disk, then drawn from there
            if interpolate.called_off():
                return None  # while its source was made
            start = time.monotonic()
            DRAWING[media] = (j, start)
            try:
                path = drawn(j)
            finally:
                DRAWING.pop(media, None)
            took = time.monotonic() - start
            drew = hls_encode.HLS_SEGMENT_SECONDS / took if took > 0 else 0.0
            if path is not None:
                measured = interpolate.drew()
            else:  # called off for being late: no faster than that
                measured = drew / pace(media) < (draw_speed(media) or 0.0)
            if drew and measured:
                DRAW_SPEED[media] = (
                    drew,
                    time.monotonic(),
                    settings,
                )
            return path

        return build

    def plan() -> list[int]:
        """Put in line what to draw next, and say what that is."""
        # From just past what plays, where the player says (see ``playhead``): it
        # swaps what it buffered at the source's rate for these as they are ready.
        # Else, or if it has just jumped, from just past what it asked for.
        DRAWN.mark(media, settings)
        step = hls_encode.HLS_SEGMENT_SECONDS
        playing, rate = playing_segment(media), pace(media)
        near = playing is not None and playing <= index <= playing + READ_AHEAD + 1
        if playing is not None and near:
            said, at, _ = PLAYHEAD[media]
            position = said + (time.monotonic() - at) * rate
            first = playing + 1
        else:
            position = index * step - ASKED_BEFORE
            first = index + 1
        speed = draw_speed(media)
        furthest = index + DRAW_AHEAD
        if speed is not None and speed < 1:
            furthest = first + SKIP_AHEAD
        furthest = min(count - 1, furthest)
        made = [
            j for j in list(DRAWN.built[media][1]) if DRAWN.ready(media, settings, j)
        ]
        now = DRAWING.get(media)
        if playing is not None and near and media in PAUSED:
            order = to_draw_paused(playing, furthest, made, now[0] if now else None)
        else:
            drawing = (now[0], (time.monotonic() - now[1]) * rate) if now else None
            order = to_draw(position, first, furthest, count, made, speed, drawing)
            # Slowed down, the one playing lasts: drawn first and swapped in (see
            # ``remade_slowly``), if most of its drawing's worth is left to show.
            if playing is not None and near and rate < 1 and playing not in made:
                took = step / speed if speed else 0.0
                if drawing and drawing[0] == playing:
                    took = max(0.0, took - drawing[1])
                if position + took + SWAPPED_BEFORE * rate < playing * step + step:
                    begun = drawing is not None and order[:1] == [drawing[0]]
                    order.insert(1 if begun else 0, playing)
        order = order[:READ_AHEAD]
        DRAWN.reorder(media, order)
        for j in order:
            DRAWN.queue(media, settings, j, drawn_build(j))
        return order

    PLAN[media] = plan
    order, speed = plan(), draw_speed(media)
    found = DRAWN.ready(media, settings, index)
    sent = DRAWN.built[media][2]
    if found and (
        index - 1 in sent
        or index + 1 >= count
        or DRAWN.ready(media, settings, index + 1)
        or (speed is not None and index + 1 in order)
    ):
        sent.add(index)
        DRAWN.missed[media].discard(index)
        return found
    sent.discard(index)
    DRAWN.missed[media].add(index)
    return await RAW.wait(media, plain, index, asked)
