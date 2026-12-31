"""The Activity feed's items: events joined into the things they are about.

A stream is reported twice (it starts, then its recording lands) and once per
followed channel that took part. The feed shows it once (docs/SPEC-activity.md §1).
"""

from __future__ import annotations

from typing import Any

from sestudio.watchers import store

STREAM_WINDOW = 36 * 3600

Event = dict[str, Any]


def _join(events: list[Event]) -> list[list[Event]]:
    """Events (oldest first) as items, each a list of events, oldest first."""
    items: list[list[Event]] = []
    streams: dict[str, list[Event]] = {}
    for event in events:
        data = event["data"]
        title = " ".join(event["title"].casefold().split())
        if (
            event["watcher_kind"] != "channel"
            or data.get("source") != "twitch"
            or not title
        ):
            items.append([event])
            continue
        copy = (data.get("channel_url"), data.get("kind"))
        item = streams.get(title)
        if (
            item is None
            or event["created_at"] - item[0]["created_at"] > STREAM_WINDOW
            or any(
                (e["data"].get("channel_url"), e["data"].get("kind")) == copy
                for e in item
            )
        ):
            item = streams[title] = []
            items.append(item)
        item.append(event)
    return items


def _unread(item: list[Event]) -> bool:
    return any(e["read_at"] is None for e in item)


def _shows(item: list[Event], show: str) -> bool:
    if show == "all":
        return True
    if show in ("titles", "channels"):
        return (item[0]["watcher_kind"] == "channel") == (show == "channels")
    return any(str(e["watcher_id"]) == show for e in item)


def _items() -> list[list[Event]]:
    # shortcut: the whole timeline is joined on each read (it is capped at 5000
    # rows); store the item on the event if that cap ever grows.
    return _join(store.watcher_event_list(limit=5000, content_only=True)[::-1])


def _counts(items: list[list[Event]]) -> dict[str, Any]:
    unread = [i for i in items if _unread(i)]
    watchers: dict[str, int] = {}
    for item in unread:
        for wid in {e["watcher_id"] for e in item if e["watcher_id"] is not None}:
            watchers[str(wid)] = watchers.get(str(wid), 0) + 1
    return {
        "all": len(unread),
        "titles": sum(_shows(i, "titles") for i in unread),
        "channels": sum(_shows(i, "channels") for i in unread),
        "watchers": watchers,
    }


def counts() -> dict[str, Any]:
    """Unread items: in all, per category and per watcher."""
    return _counts(_items())


def page(
    show: str = "all",
    *,
    unread_only: bool = False,
    before: int | None = None,
    limit: int = 50,
) -> dict[str, Any]:
    """One page of items, newest first. *before* is the last item's id."""
    items = _items()
    found = sorted(
        (
            i
            for i in items
            if _shows(i, show)
            and (not unread_only or _unread(i))
            and (before is None or i[-1]["id"] < before)
        ),
        key=lambda i: i[-1]["id"],
        reverse=True,
    )
    return {
        "items": [
            # The key is stable while the item grows; the id is where it sorts.
            {"id": i[-1]["id"], "key": i[0]["id"], "events": i[::-1]}
            for i in found[:limit]
        ],
        "counts": _counts(items),
        "more": len(found) > limit,
    }


def mark_read(show: str) -> list[int]:
    """Mark every item *show* covers read. Returns the event ids that changed."""
    return store.watcher_mark_read(
        [
            e["id"]
            for i in _items()
            if _shows(i, show)
            for e in i
            if e["read_at"] is None
        ]
    )
