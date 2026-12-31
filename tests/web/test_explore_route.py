"""The rows of Discover, a channel and a video (docs/SPEC-youtube-explore.md)."""

from __future__ import annotations

import pytest
from fastapi.testclient import TestClient

from sestudio import library
from sestudio.catalogs import StaleCache
from sestudio.sites import creators
from sestudio.sites import explore as lists
from sestudio.sites.base import SiteError
from sestudio.watchers import store as watcher_store
from sestudio.web.app import create_app
from sestudio.web.routes import explore

CHANNEL = "https://www.youtube.com/channel/"


@pytest.fixture
def client(monkeypatch, tmp_path):
    monkeypatch.setenv("SESTUDIO_CONFIG", str(tmp_path / "config.json"))
    monkeypatch.setenv("SESTUDIO_DB", str(tmp_path / "library.db"))
    library.reset_connection()
    monkeypatch.setattr(explore, "_lists", StaleCache(60))
    monkeypatch.setattr(explore, "_suggestions", StaleCache(60))
    monkeypatch.setattr(lists, "original_titles", lambda videos: videos)
    yield TestClient(create_app(live_domain="https://fs03.lol"))
    library.reset_connection()


def follow(channel_id: str) -> None:
    watcher_store.watcher_create(
        "channel",
        {
            "channel_url": CHANNEL + channel_id,
            "source": "youtube",
            "name": channel_id,
        },
    )


def feed(channel_id: str, playlist: str) -> list[dict]:
    video_id = (playlist + channel_id).ljust(11, "_")
    return [
        {
            "id": video_id,
            "page_url": f"https://www.youtube.com/watch?v={video_id}",
            "title": playlist,
            "timestamp": 1,
            "thumbnail": "",
        }
    ]


def test_channels_like_yours_are_those_two_follows_lead_to(client, monkeypatch):
    follow("UC1")
    follow("UC2")
    monkeypatch.setattr(explore, "youtube_feed", feed)

    def related(url: str) -> list[dict]:
        def video(name: str) -> dict:
            return {
                "channel_url": CHANNEL + name,
                "page_url": f"{name} from {url}",
                "title": name,
            }

        # UC9 comes up for both follows, UC8 twice but for one of them only.
        return [video("UC9"), video("UC2"), *([video("UC8")] if "UC1" in url else [])]

    monkeypatch.setattr(explore, "_related_to", related)

    found = client.get("/api/creators/similar").json()
    assert {v["title"] for v in found} == {"UC9"}

    follow("UC9")
    assert client.get("/api/creators/similar").json() == []


def test_classics_take_turns_between_channels(client, monkeypatch):
    assert client.get("/api/creators/classics").json() == []
    follow("UC1")
    follow("UC2")
    monkeypatch.setattr(explore, "youtube_feed", feed)

    found = client.get("/api/creators/classics").json()

    # The newest follow comes first.
    assert [(v["title"], v["channel"]) for v in found] == [
        ("UULP", "UC2"),
        ("UULP", "UC1"),
    ]


def test_topic_puts_followed_channels_first(client, monkeypatch):
    follow("UC1")
    monkeypatch.setattr(
        lists,
        "topic_search",
        lambda q: [
            {"channel_url": CHANNEL + "UC5", "title": "theirs"},
            {"channel_url": CHANNEL + "UC1", "title": "mine"},
        ],
    )
    monkeypatch.setattr(
        lists,
        "youtube_channel_search",
        lambda cid, q: [{"title": f"{cid} {q}", "timestamp": 1}],
    )

    everyone = client.get("/api/topics/videos", params={"q": "GTA  6"}).json()
    mine = client.get("/api/topics/videos", params={"q": "GTA 6", "whose": "mine"})

    assert [v["title"] for v in everyone] == ["mine", "theirs"]
    assert mine.json() == [{"title": "UC1 GTA 6", "timestamp": 1, "channel": "UC1"}]


def test_rows_take_only_youtube_addresses_and_say_when_it_fails(client, monkeypatch):
    for path, url in [
        ("channel/games", "https://www.twitch.tv/someone"),
        ("channel/playlists", "https://evil.example/channel/UC1"),
        ("channel/similar", "nothing"),
        ("playlist", "https://www.youtube.com/watch?v=abc"),
    ]:
        assert client.get(f"/api/{path}", params={"url": url}).status_code == 400

    def refused(*_args, **_kw):
        raise SiteError("rate-limited")

    monkeypatch.setattr(creators, "ytdlp_json", refused)
    answer = client.get("/api/channel/games", params={"url": CHANNEL + "UC1"})
    assert answer.status_code == 502
