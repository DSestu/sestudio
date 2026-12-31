"""Where YouTube leads: games in titles, playlists, channels alike, subjects."""

from __future__ import annotations

import threading

import pytest

from sestudio.catalogs import StaleCache
from sestudio.sites import creators, explore
from sestudio.sites.base import SiteError


@pytest.mark.parametrize(
    ("title", "name"),
    [
        ("UN SOUS-MARIN EN CARTON (Subnautica)", "Subnautica"),
        ("IL EST FURIEUX (CS2) ft. Squeezie", "CS2"),
        ("LA SUITE (Partie 3)", ""),
        ("LE JDR #8 (ft. JDG)", ""),
        ("LES PLUS GRANDS FAILS (Compilation Ratatouille)", ""),
        ("CLIP (Official Video)", ""),
        ("ON A PERDU (2026)", ""),
        ("UN (Zort) TITRE QUI CONTINUE", ""),
        ("SANS RIEN", ""),
    ],
)
def test_game_name(title, name):
    assert explore.game_name(title) == name


def test_games_need_two_videos_and_gather_their_variants():
    titles = [
        "a (Minecraft Hardcore)",
        "b (Subnautica)",
        "c (Minecraft)",
        "d (Path of Exile 2)",
        "e (Path of Exile)",
        "f (Subnautica)",
        "g (Minecraft Crazy Town)",
    ]
    games = explore.by_game([{"title": t} for t in titles])

    assert [(g["name"], len(g["videos"])) for g in games] == [
        ("Minecraft", 3),
        ("Subnautica", 2),
    ]
    # Each keeps its own name: a series is the exact one.
    assert [v["game"] for v in games[0]["videos"]] == [
        "Minecraft Hardcore",
        "Minecraft",
        "Minecraft Crazy Town",
    ]


def _lockup(title: str, count: str, playlist_id: str = "PL1") -> dict:
    return {
        "lockupViewModel": {
            "contentType": "LOCKUP_CONTENT_TYPE_PLAYLIST",
            "contentId": playlist_id,
            "contentImage": {
                "image": {
                    "sources": [{"url": "https://yt/s"}, {"url": "https://yt/l"}]
                },
                "badge": {"thumbnailBadgeViewModel": {"text": count}},
            },
            "metadata": {"title": {"content": title}},
        }
    }


def test_playlists_leave_out_the_one_that_is_the_whole_channel():
    body = {
        "header": {
            "rows": [{"content": "2.7M subscribers"}, {"content": "1.7K videos"}]
        },
        "contents": [
            _lockup("The Witcher 3", "12 videos"),
            _lockup("Everything", "1,237 videos"),
            {"lockupViewModel": {"contentType": "LOCKUP_CONTENT_TYPE_VIDEO"}},
            _lockup("Empty", ""),
        ],
    }
    assert explore.parse_playlists(body) == [
        {
            "title": "The Witcher 3",
            "url": "https://www.youtube.com/playlist?list=PL1",
            "thumbnail": "https://yt/l",
            "count": 12,
        }
    ]
    assert explore.parse_playlists({"contents": "something else"}) == []


def test_channel_search_keeps_the_titles_that_hold_every_word(monkeypatch):
    def video(video_id: str, title: str) -> dict:
        return {
            "videoRenderer": {
                "videoId": video_id,
                "title": {"runs": [{"text": title}]},
                "publishedTimeText": {"simpleText": "Streamed 3 months ago"},
                "lengthText": {"simpleText": "13:15"},
                "viewCountText": {"simpleText": "804,123 views"},
            }
        }

    monkeypatch.setattr(
        creators,
        "innertube",
        lambda endpoint, **ask: [video("a", "Le GTA 6 arrive"), video("b", "GTA 5")],
    )
    [found] = explore.youtube_channel_search("UC1", "gta 6")

    assert found["page_url"].endswith("v=a") and found["duration"] == 795
    assert found["timestamp"] > 0 and found["view_count"] == 804123


def _video(channel: str, n: int) -> dict:
    return {"channel_url": channel, "page_url": f"{channel}{n}", "title": f"{n}"}


def test_led_to_keeps_what_several_lists_agree_on():
    lists = [
        [_video("ego", 1), _video("mine", 1), _video("noise", 1), _video("mcfly", 1)],
        [_video("ego", 2), _video("mcfly", 2), _video("mine", 2)],
        [_video("ego", 1), _video("ego", 3)],
    ]
    found = explore.led_to(lists, {"mine"}, 2)

    # Agreed on most first, one video each before any second one, no repeat.
    assert [v["page_url"] for v in found] == [
        "ego1",
        "mcfly1",
        "ego2",
        "mcfly2",
        "ego3",
    ]


def test_related_lists_fail_only_when_every_one_does():
    def ask(video_id: str):
        if video_id == "bad":
            raise SiteError("no")
        return [{"title": video_id}]

    assert explore.related_lists(["a", "bad", "c"], ask) == [
        [{"title": "a"}],
        [],
        [{"title": "c"}],
    ]
    with pytest.raises(SiteError):
        explore.related_lists(["bad"], ask)


def test_topic_ideas_come_from_titles_then_from_tags_two_channels_share(
    monkeypatch, tmp_path
):
    monkeypatch.setenv("SESTUDIO_CONFIG", str(tmp_path / "config.json"))
    explore.keep_tags({"id": "a" * 11, "channel": "One", "tags": ["Poker", "One fr"]})
    explore.keep_tags({"id": "b" * 11, "channel": "One", "tags": ["One fr", "gaming"]})
    explore.keep_tags({"id": "c" * 11, "channel": "Two", "tags": ["poker", "gaming"]})
    explore.keep_tags({"id": "d" * 11, "channel": "Two"})

    ideas = explore.topic_ideas(
        [
            ("https://www.youtube.com/watch?v=" + "e" * 11, "ON DÉCOUVRE (GTA 6)"),
            ("https://www.youtube.com/watch?v=" + "f" * 11, "Sans jeu"),
        ]
    )
    assert [i["name"] for i in ideas] == ["GTA 6", "poker"]
    assert "e" * 11 in ideas[0]["thumbnail"]


def test_stale_cache_gives_the_old_list_while_it_makes_the_new_one():
    cache = StaleCache(3600)
    made = threading.Event()
    assert cache.get("k", lambda: "old", "v1") == "old"
    assert cache.get("k", lambda: "unused", "v1") == "old"

    def new() -> str:
        made.set()
        return "new"

    assert cache.get("k", new, "v2") == "old"
    assert made.wait(5)
    with cache._locks["k"]:  # released once the new list is in
        pass
    assert cache.get("k", lambda: "unused", "v2") == "new"

    def fails() -> str:
        raise SiteError("no")

    cache.get("k", fails, "v3")
    with cache._locks["k"]:
        pass
    assert cache.get("k", fails, "v3") == "new"
    with pytest.raises(SiteError):
        cache.get("other", fails)
