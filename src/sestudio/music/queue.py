"""The music queue: one per station, kept on the server so that the phone, the
desktop and the TV see the same one.

It holds references to tracks (library + track id), never paths. The whole
queue is one JSON document in ``music_queue``; every change bumps ``rev``,
saves, and is pushed to subscribers as an event naming the op, so a client can
animate it instead of reloading. A client that sends the revision it last saw
gets ``StaleRev`` when someone else changed the queue first.
"""

from __future__ import annotations

import asyncio
import hashlib
import json
import re
import threading
import time
from collections.abc import Callable
from typing import Any

from sestudio import errors, library

STATION = "main"
MIX_MODES = ("fade", "sync")
MIX_BARS = (4, 8, 16, 32)
MAX_NUDGE_MS = 500
#: The languages a track's speech may be dubbed in; "" for as it is.
DUBS = ("", "fr", "en")

DEFAULT_MIX_SETTINGS: dict[str, Any] = {
    "mode": "sync",
    "bars": 8,
    "tempo": True,
    "swap": True,
    "nudge": 0,
}

Sub = tuple[asyncio.AbstractEventLoop, "asyncio.Queue[dict[str, Any]]"]


class StaleRev(Exception):
    """The client's revision is not the current one."""


class Invalid(errors.Invalid):
    """The request names something that is not in the queue."""


def _empty() -> dict[str, Any]:
    return {
        "items": [],
        "current_item": None,
        "position": 0.0,
        "updated_at": time.time(),
        "playing": False,
        "repeat": False,
        "default_mix": "sync",
        "mix": {},
        "next_item": 1,
        "source": None,
        "voices": "",
    }


def _load(conn: Any) -> tuple[int, dict[str, Any]]:
    row = conn.execute(
        "SELECT rev, data FROM music_queue WHERE station = ?", (STATION,)
    ).fetchone()
    if row is None:
        return 0, _empty()
    return int(row["rev"]), json.loads(row["data"])


def _index(doc: dict[str, Any]) -> int:
    for i, item in enumerate(doc["items"]):
        if item["item_id"] == doc["current_item"]:
            return i
    return -1


def _view(rev: int, doc: dict[str, Any]) -> dict[str, Any]:
    digest = hashlib.sha1(json.dumps(doc, sort_keys=True).encode()).hexdigest()[:8]
    return {
        "rev": rev,
        "hash": digest,
        "items": doc["items"],
        "current": _index(doc),
        "position": doc["position"],
        "updated_at": doc["updated_at"],
        "server_time": time.time(),
        "playing": doc["playing"],
        "repeat": doc["repeat"],
        "default_mix": doc["default_mix"],
        "mix": doc["mix"],
        # The flow or mix the queue plays (SPEC-music-flows §7), None for a hand-made queue.
        "source": doc.get("source"),
        # The last tracks left by Next, True when it was well before their end (a branch condition, §5).
        "skips": doc.get("skips", []),
        # What AI makes of the songs: "<balance>,<lyrics>" (:func:`ask_of`), "" for nothing.
        "voices": doc.get("voices", ""),
        "station": _station_clock,
        "volume": _volume,
    }


def get_state() -> dict[str, Any]:
    with library.read() as conn:
        return _view(*_load(conn))


def _position_now(doc: dict[str, Any]) -> float:
    if not doc["playing"]:
        return doc["position"]
    return doc["position"] + max(0.0, time.time() - doc["updated_at"])


def _set_position(doc: dict[str, Any], position: float) -> None:
    doc["position"] = max(0.0, position)
    doc["updated_at"] = time.time()


# --- push -------------------------------------------------------------------

_subs: set[Sub] = set()
_subs_lock = threading.Lock()


def subscribe() -> Sub:
    sub: Sub = (asyncio.get_running_loop(), asyncio.Queue())
    with _subs_lock:
        _subs.add(sub)
    return sub


def unsubscribe(sub: Sub) -> None:
    with _subs_lock:
        _subs.discard(sub)


_listeners: list[Callable[[dict[str, Any]], None]] = []
_station_clock: dict[str, Any] | None = None
#: The TV's volume while casting (``level`` 0..1, ``muted``), None when not casting.
_volume: dict[str, Any] | None = None


def listen(fn: Callable[[dict[str, Any]], None]) -> Callable[[], None]:
    """Call *fn* with every change event, in the thread that made it (the
    station's mixer follows the queue this way). Returns the way to stop."""
    _listeners.append(fn)
    return lambda: _listeners.remove(fn) if fn in _listeners else None


def publish_station(clock: dict[str, Any] | None) -> None:
    """Push the station's playback clock (``item_id``, ``position``, ``playing``,
    ``at``), or None when the station stopped. It has no revision of its own:
    the TV page follows it instead of the queue's client clock."""
    global _station_clock, _volume
    _station_clock = clock
    if clock is None:
        _volume = None
    _publish({"rev": 0, "op": "station", **(clock or {"item_id": None})})


def publish_volume(level: float, muted: bool) -> None:
    """Tell every page the TV's volume changed (the TV page shows its pill).
    A signal like the station clock, with no revision."""
    global _volume
    _volume = {"level": max(0.0, min(1.0, level)), "muted": muted}
    _publish({"rev": 0, "op": "volume", **_volume, "at": time.time()})


def _publish(event: dict[str, Any]) -> None:
    if event["op"] not in ("station", "volume"):
        for fn in list(_listeners):
            fn(event)
    with _subs_lock:
        subs = list(_subs)
    for sub in subs:
        loop, q = sub
        try:
            loop.call_soon_threadsafe(q.put_nowait, event)
        except RuntimeError:  # that loop is closed: its client is gone
            unsubscribe(sub)


# --- mutations --------------------------------------------------------------


def _mutate(
    op: str, if_rev: int | None, change: Callable[[dict[str, Any]], dict[str, Any]]
) -> dict[str, Any]:
    """Run *change* on the queue, save it as the next revision and push the op.

    Returns the new state. *change* returns the op's own fields for the event;
    it raises ``Invalid`` before touching anything it cannot finish.
    """
    with library.tx() as conn:
        rev, doc = _load(conn)
        if if_rev is not None and if_rev != rev:
            raise StaleRev(rev)
        detail = change(doc)
        rev += 1
        for item in doc["items"] if doc["playing"] else ():
            if item["item_id"] == doc["current_item"]:
                conn.execute(
                    "INSERT OR IGNORE INTO music_plays (track_id, played_at) "
                    "VALUES (?, ?)",
                    (item["track_id"], int(time.time())),
                )
        conn.execute(
            "INSERT INTO music_queue (station, rev, data) VALUES (?, ?, ?) "
            "ON CONFLICT(station) DO UPDATE SET rev = excluded.rev, data = excluded.data",
            (STATION, rev, json.dumps(doc)),
        )
        state = _view(rev, doc)
    _publish({"rev": rev, "op": op, "hash": state["hash"], **detail})
    return state


def _find(doc: dict[str, Any], item_id: str) -> int:
    for i, item in enumerate(doc["items"]):
        if item["item_id"] == item_id:
            return i
    raise Invalid(f"unknown item {item_id}")


def _go(doc: dict[str, Any], item_id: str | None, position: float = 0.0) -> None:
    doc["current_item"] = item_id
    _set_position(doc, position)


def add(
    tracks: list[dict[str, Any]],
    index: int | None = None,
    play_now: bool = False,
    replace: bool = False,
    if_rev: int | None = None,
    start: int = 0,
    source: dict[str, Any] | None = None,
) -> dict[str, Any]:
    """Insert *tracks* (``{library, track_id}``) at *index* (default: the end).

    ``replace`` swaps the whole queue for them (play all of a folder) and
    starts at the first (or at *start*); it plays *source* (a flow or a mix),
    or nothing in particular when that is None;
    ``play_now`` jumps to the first inserted one.
    """
    if not tracks:
        raise Invalid("no tracks")

    def change(doc: dict[str, Any]) -> dict[str, Any]:
        new = []
        for t in tracks:
            new.append({**t, "item_id": f"q{doc['next_item']}"})
            doc["next_item"] += 1
        if replace:
            doc["items"] = new
            doc["source"] = source
            at = max(0, min(start, len(new) - 1))
            _go(doc, new[at]["item_id"])
            doc["playing"] = True
            return {"items": new, "start": at, "source": source}
        at = (
            len(doc["items"])
            if index is None
            else max(0, min(index, len(doc["items"])))
        )
        doc["items"][at:at] = new
        detail: dict[str, Any] = {"index": at, "items": new}
        if play_now:
            _go(doc, new[0]["item_id"])
            doc["playing"] = True
            detail["play"] = True
        elif doc["current_item"] is None:
            doc["current_item"] = new[0]["item_id"]
        return detail

    return _mutate("set" if replace else "ins", if_rev, change)


def future(
    tracks: list[dict[str, Any]], source: dict[str, Any], if_rev: int | None = None
) -> dict[str, Any]:
    """Replace what comes after the current item with *tracks* (a re-rendered flow).

    The played part and the current item stay, so playback does not move; the
    queue now plays *source*.
    """

    def change(doc: dict[str, Any]) -> dict[str, Any]:
        keep = _index(doc) + 1
        new = []
        for t in tracks:
            new.append({**t, "item_id": f"q{doc['next_item']}"})
            doc["next_item"] += 1
        doc["items"] = doc["items"][:keep] + new
        doc["source"] = source
        if doc["current_item"] is None and new:
            doc["current_item"] = new[0]["item_id"]
        return {"keep": keep, "items": new, "source": source}

    return _mutate("fut", if_rev, change)


def remove(item_id: str, if_rev: int | None = None) -> dict[str, Any]:
    def change(doc: dict[str, Any]) -> dict[str, Any]:
        i = _find(doc, item_id)
        del doc["items"][i]
        if doc["current_item"] == item_id:
            # The next row slides into the removed one's place.
            items = doc["items"]
            nxt = items[min(i, len(items) - 1)]["item_id"] if items else None
            _go(doc, nxt)
            if nxt is None:
                doc["playing"] = False
        return {"item_id": item_id, "index": i}

    return _mutate("rm", if_rev, change)


def move(item_id: str, to: int, if_rev: int | None = None) -> dict[str, Any]:
    def change(doc: dict[str, Any]) -> dict[str, Any]:
        i = _find(doc, item_id)
        dest = max(0, min(to, len(doc["items"]) - 1))
        doc["items"].insert(dest, doc["items"].pop(i))
        return {"item_id": item_id, "from": i, "to": dest}

    return _mutate("mv", if_rev, change)


def order(item_ids: list[str], if_rev: int | None = None) -> dict[str, Any]:
    """Put the whole queue in *item_ids* order at once (an auto-order of what is
    next): one change and one event, instead of a move per row."""

    def change(doc: dict[str, Any]) -> dict[str, Any]:
        by_id = {i["item_id"]: i for i in doc["items"]}
        if sorted(item_ids) != sorted(by_id):
            raise Invalid("the order must list every queue item once")
        doc["items"] = [by_id[i] for i in item_ids]
        return {"order": item_ids}

    return _mutate("ord", if_rev, change)


def clear(if_rev: int | None = None) -> dict[str, Any]:
    """Empty the queue but for the playing item, which plays on undisturbed."""

    def change(doc: dict[str, Any]) -> dict[str, Any]:
        doc["items"] = [i for i in doc["items"] if i["item_id"] == doc["current_item"]]
        doc["source"] = None
        return {"item_id": doc["current_item"] if doc["items"] else None}

    return _mutate("clr", if_rev, change)


def play(
    item_id: str, position: float | None = None, if_rev: int | None = None
) -> dict[str, Any]:
    """Go to *item_id* and play it. With a *position* (a scrub or a jump on the
    timeline) it lands there and stays playing or paused as it was."""

    def change(doc: dict[str, Any]) -> dict[str, Any]:
        i = _find(doc, item_id)
        _go(doc, item_id, position or 0.0)
        detail: dict[str, Any] = {"item_id": item_id, "index": i}
        if position is None:
            doc["playing"] = True
        else:
            detail.update(position=doc["position"], keep=True)
        return detail

    return _mutate("go", if_rev, change)


def transport(
    action: str,
    position: float | None = None,
    repeat: bool | None = None,
    if_rev: int | None = None,
) -> dict[str, Any]:
    """play / pause / seek / next / prev / repeat.

    *position* is the client's own position, so a pause or a seek lands where
    the listener is. next and prev change the current item, so they are pushed
    as ``go``; the rest as ``transport``.
    """
    if action not in ("play", "pause", "seek", "next", "prev", "repeat"):
        raise Invalid(f"unknown action {action}")
    if action == "seek" and position is None:
        raise Invalid("seek needs a position")
    if action == "repeat" and repeat is None:
        raise Invalid("repeat needs a value")

    def step(doc: dict[str, Any]) -> dict[str, Any]:
        items = doc["items"]
        if not items:
            raise Invalid("the queue is empty")
        if action == "next" and doc["current_item"]:
            doc["skips"] = [*doc.get("skips", []), _skipped(doc)][-SKIPS_KEPT:]
        j = _index(doc) + 1 if action == "next" else max(_index(doc) - 1, 0)
        doc["playing"] = True
        if j >= len(items):
            if doc["repeat"]:
                j = 0
            else:  # end of the queue: stay on the last track, stopped
                j, doc["playing"] = len(items) - 1, False
        _go(doc, items[j]["item_id"])
        return {"item_id": items[j]["item_id"], "index": j, "playing": doc["playing"]}

    def change(doc: dict[str, Any]) -> dict[str, Any]:
        if action in ("next", "prev"):
            return step(doc)
        if action == "repeat":
            doc["repeat"] = bool(repeat)
        else:
            _set_position(doc, _position_now(doc) if position is None else position)
            if action != "seek":
                if action == "play" and doc["current_item"] is None and doc["items"]:
                    doc["current_item"] = doc["items"][0]["item_id"]
                doc["playing"] = action == "play"
        return {
            "action": action,
            "playing": doc["playing"],
            "position": doc["position"],
            "repeat": doc["repeat"],
            "updated_at": doc["updated_at"],
        }

    return _mutate("go" if action in ("next", "prev") else "transport", if_rev, change)


#: How many recent Next presses are remembered, and how close to its end a track may be left without counting as skipped.
SKIPS_KEPT = 10
SKIP_MARGIN = 30.0


def _skipped(doc: dict[str, Any]) -> bool:
    """Next pressed well before the current track's end (a fade's own Next comes in its last seconds)."""
    item = doc["items"][_index(doc)]
    row = (
        library._connect()
        .execute(
            "SELECT duration FROM music_analysis WHERE track_id = ?",
            (item["track_id"],),
        )
        .fetchone()
    )
    duration = row["duration"] if row else item.get("duration")
    return bool(duration) and _position_now(doc) < duration - SKIP_MARGIN


def clean_mix(raw: dict[str, Any]) -> dict[str, Any]:
    """A pair's settings, with every field present and in range."""
    s = {**DEFAULT_MIX_SETTINGS, **raw}
    if s["mode"] not in MIX_MODES:
        raise Invalid("mode must be fade or sync")
    if s["bars"] not in MIX_BARS:
        raise Invalid("bars must be 4, 8, 16 or 32")
    return {
        "mode": s["mode"],
        "bars": s["bars"],
        "tempo": bool(s["tempo"]),
        "swap": bool(s["swap"]),
        "nudge": max(-MAX_NUDGE_MS, min(MAX_NUDGE_MS, int(s["nudge"]))),
    }


def set_mix(
    from_id: str, to_id: str, settings: dict[str, Any], if_rev: int | None = None
) -> dict[str, Any]:
    """Store a pair's mix settings, keyed ``"<from track id>><to track id>"``."""
    clean = clean_mix(settings)

    def change(doc: dict[str, Any]) -> dict[str, Any]:
        doc["mix"][f"{from_id}>{to_id}"] = clean
        return {"from": from_id, "to": to_id, "settings": clean}

    return _mutate("mix", if_rev, change)


def ask_of(state: dict[str, Any], item: dict[str, Any]) -> str:
    """What AI voices are asked of *item*, as ``voices/sound.py`` `Ask` reads it."""
    return f"{item.get('dub', '')},{state.get('voices') or '0,'}"


def set_voices(
    voices: str, dub: str, item_ids: list[str], if_rev: int | None = None
) -> dict[str, Any]:
    """Ask AI for *voices* of every track, and the speech of *item_ids* in *dub*
    ("" for as it is): a song is not to be spoken because a show was."""
    if not re.fullmatch(r"|-?\d{1,3},(|src|fr|en)", voices) or dub not in DUBS:
        raise Invalid("not a way to play voices")

    def change(doc: dict[str, Any]) -> dict[str, Any]:
        doc["voices"] = voices
        for item in doc["items"]:
            if item["item_id"] in item_ids:
                item["dub"] = dub
        return {"voices": voices, "dub": dub, "item_ids": item_ids}

    return _mutate("voices", if_rev, change)


def set_default_mix(mode: str, if_rev: int | None = None) -> dict[str, Any]:
    if mode not in MIX_MODES:
        raise Invalid("mode must be fade or sync")

    def change(doc: dict[str, Any]) -> dict[str, Any]:
        doc["default_mix"] = mode
        return {"mode": mode}

    return _mutate("mixd", if_rev, change)
