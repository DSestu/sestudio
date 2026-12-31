"""The Activity feed: a stream's notices are one item, whoever shared it."""

from __future__ import annotations

import pytest

from sestudio import library
from sestudio.watchers import feed, store

HOUR = 3600


@pytest.fixture()
def add():
    """Record a finding *at* hours into the timeline; returns its event id."""
    watchers: dict[str, int] = {}

    def _add(who, kind, title, at=0, source="twitch"):
        channel = source in ("twitch", "youtube")
        if who not in watchers:
            url = f"https://{source}/{who}"
            watchers[who] = store.watcher_create(
                "channel" if channel else "title_lang",
                {"channel_url": url, "source": source}
                if channel
                else {"page_url": url, "source": source},
            )["id"]
        event_id = store.watcher_add_event(
            watcher_id=watchers[who],
            watcher_kind="channel" if channel else "title_lang",
            event_type="new_item",
            item_key=f"{kind}:{title}:{at}",
            title=title,
            data={
                "kind": kind,
                "source": source,
                "channel_url": f"https://{source}/{who}",
            },
        )
        with library.tx() as conn:
            conn.execute(
                "UPDATE watcher_events SET created_at = ? WHERE id = ?",
                (at * HOUR, event_id),
            )
        return event_id

    _add.watchers = watchers
    return _add


def grouped(**kwargs):
    return [[e["id"] for e in i["events"]] for i in feed.page(**kwargs)["items"]]


def test_a_stream_and_its_recording_are_one_item(add):
    live = add("a", "live", "Big  Night")
    other = add("b", "live", "big night", 1)
    video = add("y", "video", "Big night", 2, source="youtube")
    recording = add("a", "video", "Big Night", 6)
    assert grouped() == [[recording, other, live], [video]]
    assert feed.page()["items"][0]["key"] == live


def test_the_same_title_the_next_day_is_another_stream(add):
    first = [add("a", "live", "Chill", 0), add("a", "video", "Chill", 5)]
    second = [add("a", "live", "Chill", 24), add("a", "video", "Chill", 29)]
    late = add("b", "video", "Chill", 24 + 37)
    assert grouped() == [[late], second[::-1], first[::-1]]


def test_counts_and_filters_agree(add):
    add("a", "live", "Shared")
    add("b", "video", "Shared", 1)
    add("a", "video", "Alone", 2)
    add("site", "episode", "Episode 1", 3, source="scripted")
    counts = feed.counts()
    assert counts == {
        "all": 3,
        "titles": 1,
        "channels": 2,
        "watchers": {
            str(add.watchers["a"]): 2,
            str(add.watchers["b"]): 1,
            str(add.watchers["site"]): 1,
        },
    }
    for show in ("all", "titles", "channels"):
        assert len(grouped(show=show)) == counts[show]
    for wid, n in counts["watchers"].items():
        assert len(grouped(show=wid)) == n


def test_marking_a_channel_read_leaves_the_others_and_can_be_undone(add):
    shared = [add("a", "live", "Shared"), add("b", "live", "Shared", 1)]
    alone = add("b", "video", "Alone", 2)
    ids = feed.mark_read(str(add.watchers["a"]))
    # The shared stream was seen, so b's half of it was too.
    assert sorted(ids) == shared
    assert grouped(unread_only=True) == [[alone]]
    store.watcher_mark_unread(ids)
    assert feed.counts()["all"] == 2


def test_paging_survives_marking_read(add):
    ids = [add("a", "video", f"Video {n}", n) for n in range(5)][::-1]
    first = feed.page(unread_only=True, limit=2)
    assert first["more"] is True
    assert [i["id"] for i in first["items"]] == ids[:2]
    store.watcher_mark_read(ids[:2])
    rest = feed.page(unread_only=True, limit=3, before=ids[1])
    assert [i["id"] for i in rest["items"]] == ids[2:]
    assert rest["more"] is False
