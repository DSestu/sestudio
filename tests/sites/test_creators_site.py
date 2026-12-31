"""YouTube and Twitch through yt-dlp: which URL plays, and which site owns a link."""

from __future__ import annotations

import pytest

from sestudio.config import AppConfig
from sestudio.sites import creators
from sestudio.sites.base import SiteError, StreamCandidate
from sestudio.sites.creators import TwitchSite, YouTubeSite, stream_url


def test_hls_master_wins_so_the_player_can_switch_quality():
    """Twitch lists one format per rendition, all from the same master."""
    info = {
        "formats": [
            {
                "url": "https://cdn/480.m3u8",
                "protocol": "m3u8_native",
                "manifest_url": "https://usher/master.m3u8",
            },
            {
                "url": "https://cdn/1080.m3u8",
                "protocol": "m3u8_native",
                "manifest_url": "https://usher/master.m3u8",
            },
        ]
    }
    assert stream_url(info) == "https://usher/master.m3u8"


def test_youtube_plays_the_file_with_both_picture_and_sound():
    """Above 360p YouTube splits video and audio; a lone video-only file is mute."""
    info = {
        "formats": [
            {
                "url": "https://gv/18",
                "protocol": "https",
                "height": 360,
                "vcodec": "avc1",
                "acodec": "mp4a",
            },
            {
                "url": "https://gv/299",
                "protocol": "https",
                "height": 1080,
                "vcodec": "avc1",
                "acodec": "none",
            },
            {
                "url": "https://gv/140",
                "protocol": "https",
                "vcodec": "none",
                "acodec": "mp4a",
            },
        ]
    }
    assert stream_url(info) == "https://gv/18"


def test_no_playable_format_is_a_site_error():
    with pytest.raises(SiteError):
        stream_url({"formats": [{"url": "x", "protocol": "https", "acodec": "none"}]})


@pytest.mark.parametrize(
    ("url", "site"),
    [
        ("https://www.youtube.com/watch?v=abc", "youtube"),
        ("https://youtu.be/abc", "youtube"),
        ("https://m.youtube.com/watch?v=abc", "youtube"),
        ("https://www.twitch.tv/videos/123", "twitch"),
        ("https://clips.twitch.tv/Abc", "twitch"),
    ],
)
def test_links_route_to_their_site(url, site):
    owners = [s.id for s in (YouTubeSite(), TwitchSite()) if s.owns_url(url)]
    assert owners == [site]


def test_lookalike_hosts_are_not_owned():
    assert not YouTubeSite().owns_url("https://notyoutube.com/watch?v=abc")


def test_a_video_is_one_original_language_episode(monkeypatch):
    monkeypatch.setattr(creators, "ytdlp_json", lambda *a, **k: {"title": "Clip"})
    page = YouTubeSite().fetch_page("https://youtu.be/abc")

    assert page.is_film and page.available_langs == ["vo"]
    assert page.episodes[0].title == "Clip"
    assert page.episodes[0].embed_urls == {"youtube": "https://youtu.be/abc"}


def test_downloads_extract_the_page_and_live_is_never_cached(monkeypatch):
    calls: list[str] = []

    def fake(*args, **_kw):
        calls.append(args[-1])
        return {
            "is_live": True,
            "webpage_url": "https://www.twitch.tv/someone",
            "formats": [{"url": "u", "protocol": "m3u8", "manifest_url": "m"}],
        }

    monkeypatch.setattr(creators, "ytdlp_json", fake)
    site = TwitchSite()
    cand = StreamCandidate("twitch", "https://www.twitch.tv/someone")
    src = site.resolve_candidate(cand, {})
    site.resolve_candidate(cand, {})

    assert src.url == "m"
    assert src.extract_url == "https://www.twitch.tv/someone"
    # One cached lookup, then a fresh one for each resolve of a live stream.
    assert len(calls) == 3


def test_a_video_s_captions_are_those_of_the_language_it_is_spoken_in():
    def track(name, ext="vtt"):
        return {"ext": ext, "url": f"https://yt/{name}.{ext}", "name": name}

    info = {
        "language": "fr-FR",
        "subtitles": {
            "en": [track("English")],
            "fr-CA": [track("Canadian")],
            "fr": [track("French", "json3"), track("French")],
            "fr-FR": [track("France")],
        },
        "automatic_captions": {"fr-orig": [track("auto")]},
    }
    assert [s.url for s in creators.spoken_captions(info)] == ["https://yt/France.vtt"]
    del info["subtitles"]["fr-FR"], info["subtitles"]["fr-CA"]
    (found,) = creators.spoken_captions(info)
    assert (found.url, found.lang, found.label) == (
        "https://yt/French.vtt",
        "fr",
        "French",
    )
    del info["subtitles"]["fr"]
    assert creators.spoken_captions(info) == []
    assert creators.spoken_captions({"subtitles": {"en": [track("English")]}}) == []


def test_youtube_master_keeps_only_h264_variants():
    """Chromecast and TVs pick a variant by bandwidth and can't decode VP9/AV1."""
    master = (
        b"#EXTM3U\n"
        b'#EXT-X-MEDIA:URI="a.m3u8",TYPE=AUDIO,GROUP-ID="234"\n'
        b'#EXT-X-STREAM-INF:BANDWIDTH=7417746,CODECS="avc1.64002A,mp4a.40.2"\n'
        b"https://gv/h264.m3u8\n"
        b'#EXT-X-STREAM-INF:BANDWIDTH=27987109,CODECS="vp09.00.51.08,mp4a.40.2"\n'
        b"https://gv/vp9.m3u8\n"
    )
    out = creators.h264_only(master).decode()

    assert "h264.m3u8" in out and 'URI="a.m3u8"' in out
    assert "vp09" not in out and "vp9.m3u8" not in out
    assert YouTubeSite().proxy_fix("https://manifest.googlevideo.com/x/hls_variant/y")
    assert (
        YouTubeSite().proxy_fix("https://manifest.googlevideo.com/hls_playlist/")
        is None
    )


def test_youtube_channel_lists_its_videos_dated_by_the_feed(monkeypatch):
    """yt-dlp's flat listing has no dates and translates titles; the channel's
    RSS feed has both."""
    calls: list[tuple] = []

    def fake(*args, **_kw):
        calls.append(args)
        return {
            "channel": "Blender",
            "channel_id": "UC1",
            "channel_url": "https://www.youtube.com/channel/UC1",
            "thumbnails": [{"id": "avatar_uncropped", "url": "https://yt/avatar"}],
            "entries": [
                {"id": "a", "url": "https://www.youtube.com/watch?v=a", "title": "A"},
                {"id": "b", "url": "https://www.youtube.com/watch?v=b", "title": "B"},
            ],
        }

    monkeypatch.setattr(creators, "ytdlp_json", fake)
    feeds: list[str] = []
    monkeypatch.setattr(
        creators,
        "youtube_feed_recent",
        lambda cid, playlist: feeds.append(playlist)
        or {"a": {"timestamp": 1700000000, "title": "Le A"}},
    )
    monkeypatch.setattr(
        creators,
        "youtube_feed",
        lambda cid, playlist: [
            {
                "id": "p",
                "page_url": "https://www.youtube.com/watch?v=p",
                "title": f"{playlist} {cid}",
                "timestamp": 1500000000,
                "thumbnail": "https://yt/p.jpg",
            }
        ],
    )
    channel = YouTubeSite().channel("https://www.youtube.com/@BlenderOfficial/videos")

    assert calls[0][-1] == "https://www.youtube.com/@BlenderOfficial/videos"
    assert (channel["name"], channel["url"], channel["avatar"]) == (
        "Blender",
        "https://www.youtube.com/channel/UC1",
        "https://yt/avatar",
    )
    assert [(v["title"], v["timestamp"]) for v in channel["videos"]] == [
        ("Le A", 1700000000),
        ("B", 0),
    ]
    assert channel["videos"][0]["channel"] == "Blender"
    assert channel["tab"] == "videos" and feeds == ["UULF"]
    [popular] = channel["popular"]
    assert popular["title"] == "UULP UC1" and popular["channel"] == "Blender"
    assert popular["page_url"] == "https://www.youtube.com/watch?v=p"

    streams = YouTubeSite().channel(
        "https://www.youtube.com/@BlenderOfficial", "streams"
    )
    assert calls[-1][-1] == "https://www.youtube.com/@BlenderOfficial/streams"
    assert streams["tab"] == "streams" and feeds[-1] == "UULV"
    assert streams["popular"] == []
    assert [t["id"] for t in streams["tabs"]] == ["videos", "streams"]


def test_twitch_channel_from_graphql_has_its_live_stream_and_vods():
    channel = creators.twitch_channel(
        {
            "login": "someone",
            "displayName": "SomeOne",
            "profileImageURL": "https://tw/avatar",
            "stream": {
                "title": "Run",
                "viewersCount": 8200,
                "createdAt": "2026-11-01T18:00:00Z",
            },
            "videos": {
                "edges": [
                    {
                        "node": {
                            "id": "42",
                            "title": "VOD",
                            "lengthSeconds": 60,
                            "publishedAt": "2026-10-30T10:00:00Z",
                        }
                    }
                ]
            },
        }
    )

    assert channel["url"] == "https://www.twitch.tv/someone"
    assert channel["live"]["is_live"] and channel["live"]["view_count"] == 8200
    assert channel["live"]["page_url"] == "https://www.twitch.tv/someone"
    vod = channel["videos"][0]
    assert vod["page_url"] == "https://www.twitch.tv/videos/42"
    assert vod["timestamp"] == 1793354400 and vod["duration"] == 60


def test_twitch_channel_refuses_non_channel_links():
    with pytest.raises(SiteError):
        TwitchSite().channel("https://www.twitch.tv/videos/123")


def test_youtube_search_lists_videos(monkeypatch):
    seen: list[tuple] = []

    def fake(*args, **_kw):
        seen.append(args)
        return {
            "entries": [
                {
                    "url": "https://www.youtube.com/watch?v=a",
                    "title": "A",
                    "channel": "C",
                }
            ]
        }

    monkeypatch.setattr(creators, "ytdlp_json", fake)
    site = YouTubeSite()
    videos = site.search_videos("dune trailer")
    site.search_videos("dune trailer")

    assert seen == [("--flat-playlist", "ytsearch20:dune trailer")]
    assert [(v["title"], v["channel"], v["source"]) for v in videos] == [
        ("A", "C", "youtube")
    ]


def test_twitch_channel_search_from_graphql(monkeypatch):
    monkeypatch.setattr(
        creators,
        "twitch_gql",
        lambda q, v: {
            "searchUsers": {
                "edges": [
                    {
                        "node": {
                            "login": "zerator",
                            "displayName": "ZeratoR",
                            "followers": {"totalCount": 1658477},
                            "stream": None,
                        }
                    },
                    {
                        "node": {
                            "login": "zerator_247",
                            "displayName": "ZeratoR_247",
                            "followers": {"totalCount": 53776},
                            "stream": {"game": {"name": "Just Chatting"}},
                        }
                    },
                ]
            }
        },
    )
    found = TwitchSite().search_channels("zerator")

    assert [(c["url"], c["followers"], c["live"], c["game"]) for c in found] == [
        ("https://www.twitch.tv/zerator", 1658477, False, ""),
        ("https://www.twitch.tv/zerator_247", 53776, True, "Just Chatting"),
    ]


def test_youtube_rate_limit_stops_further_lookups_for_a_while(monkeypatch):
    """Asking YouTube again during its ban only extends it."""
    calls: list[str] = []

    def limited(opts, url):
        calls.append(url)
        raise SiteError(
            "[youtube] x: The current session has been rate-limited by YouTube"
        )

    monkeypatch.setattr(creators, "_extract", limited)
    monkeypatch.setattr(creators, "_youtube_blocked_until", 0.0)
    with pytest.raises(SiteError):
        creators.ytdlp_json("--no-playlist", "https://www.youtube.com/watch?v=a")
    with pytest.raises(SiteError, match="try again in"):
        creators.ytdlp_json("--no-playlist", "https://www.youtube.com/watch?v=b")
    # Twitch is a different site and stays reachable.
    with pytest.raises(SiteError):
        creators.ytdlp_json("--no-playlist", "https://www.twitch.tv/videos/1")

    assert calls == [
        "https://www.youtube.com/watch?v=a",
        "https://www.twitch.tv/videos/1",
    ]


def test_youtube_channel_search_keys_channels_by_their_channel_address(monkeypatch):
    seen: list[tuple] = []

    def fake(*args, **_kw):
        seen.append(args)
        return {
            "entries": [
                {
                    "channel_id": "UCWeg",
                    "title": "SQUEEZIE",
                    "channel_follower_count": 20200000,
                    "thumbnails": [{"url": "//yt3.googleusercontent.com/a"}],
                },
                {"title": "a video, not a channel"},
            ]
        }

    monkeypatch.setattr(creators, "ytdlp_json", fake)
    hits = YouTubeSite().search_channels("squeezie")

    assert "sp=EgIQAg%3D%3D" in seen[0][-1] and "search_query=squeezie" in seen[0][-1]
    assert hits == [
        {
            "source": "youtube",
            "name": "SQUEEZIE",
            "url": "https://www.youtube.com/channel/UCWeg",
            "avatar": "https://yt3.googleusercontent.com/a",
            "followers": 20200000,
            "live": False,
            "game": "",
        }
    ]


def test_ytdlp_errors_raise_instead_of_returning_nothing(monkeypatch):
    """yt-dlp's default only reports an extraction error; in-process that came
    back as an empty result, hiding subscriber-only videos and YouTube's rate
    limit behind "no playable format"."""
    seen: list[dict] = []
    monkeypatch.setattr(creators, "_extract", lambda opts, url: seen.append(opts) or {})
    creators.ytdlp_json("--no-playlist", "https://www.twitch.tv/videos/1")

    assert seen[0]["ignoreerrors"] is False
    # Its messages are shown in the app, where colour codes read as junk.
    assert seen[0]["color"]["stderr"] == "never"


def test_youtube_original_audio_becomes_the_default_ahead_of_ai_dubs():
    """YouTube marks no track default, so players picked a dub."""
    master = "\n".join(
        [
            "#EXTM3U",
            '#EXT-X-MEDIA:URI="ar.m3u8",TYPE=AUDIO,GROUP-ID="234",LANGUAGE="ar",NAME="Arabic - dubbed",DEFAULT=NO,AUTOSELECT=YES',
            '#EXT-X-MEDIA:URI="fr.m3u8",TYPE=AUDIO,GROUP-ID="234",LANGUAGE="fr",NAME="Français - dubbed",DEFAULT=NO,AUTOSELECT=YES',
            '#EXT-X-MEDIA:URI="en.m3u8",TYPE=AUDIO,GROUP-ID="234",LANGUAGE="en-US",NAME="American English - original",DEFAULT=NO,AUTOSELECT=YES',
            '#EXT-X-STREAM-INF:BANDWIDTH=1,CODECS="avc1.4D401E,mp4a.40.2",AUDIO="234"',
            "v.m3u8",
        ]
    ).encode()
    audio = [
        line
        for line in creators.original_audio_first(master).decode().splitlines()
        if "TYPE=AUDIO" in line
    ]

    assert 'URI="en.m3u8"' in audio[0] and "DEFAULT=YES" in audio[0]
    assert all("DEFAULT=NO" in line for line in audio[1:]) and len(audio) == 3
    single = b'#EXTM3U\n#EXT-X-MEDIA:URI="a.m3u8",TYPE=AUDIO,GROUP-ID="1",NAME="English",DEFAULT=NO\n'
    assert creators.original_audio_first(single) == single


def test_a_failed_video_lookup_is_remembered_and_its_page_still_loads(monkeypatch):
    """A locked video was looked up again by every route and every retry."""
    calls: list[str] = []

    def locked(*args, **_kw):
        calls.append(args[-1])
        raise SiteError(
            "Subscribers only: Twitch keeps this broadcast for the channel's subscribers"
        )

    monkeypatch.setattr(creators, "ytdlp_json", locked)
    site = TwitchSite()
    url = "https://www.twitch.tv/videos/1"

    page = site.fetch_page(url)
    with pytest.raises(SiteError, match="Subscribers only"):
        site.resolve_candidate(StreamCandidate("twitch", url), {})

    assert page.episodes[0].embed_urls == {"twitch": url}
    assert calls == [url]


def test_related_videos_parse_youtube_next_answer():
    import json
    from pathlib import Path

    body = json.loads(
        (Path(__file__).parent.parent / "fixtures" / "youtube_next.json").read_text()
    )
    videos = creators.parse_related(body, now=1_000_000_000)

    assert [v["page_url"] for v in videos] == [
        "https://www.youtube.com/watch?v=gjI2W_LkWkI",
        "https://www.youtube.com/watch?v=o3-SV8j4MIM",
    ]
    first = videos[0]
    assert first["channel"] == "Locklear Replays & VODs"
    assert first["channel_url"].startswith("https://www.youtube.com/channel/UC")
    assert first["duration"] > 3600
    assert first["view_count"] == 5000
    assert first["timestamp"] == 1_000_000_000 - 4 * 3600
    assert creators.parse_related({"contents": {}}) == []


@pytest.mark.parametrize(
    "url, vid",
    [
        ("https://www.youtube.com/watch?v=pFsg3IHo_gM&t=3", "pFsg3IHo_gM"),
        ("https://youtu.be/pFsg3IHo_gM", "pFsg3IHo_gM"),
        ("https://www.twitch.tv/videos/123", ""),
    ],
)
def test_youtube_video_id(url, vid):
    assert creators.youtube_video_id(url) == vid


def test_a_subscriber_only_failure_marks_the_vod(monkeypatch, tmp_path):
    monkeypatch.setenv("SESTUDIO_CONFIG", str(tmp_path / "config.json"))

    def refuse(*a, **k):
        raise creators.SiteError(
            "Subscribers only: Twitch keeps this broadcast for the channel's subscribers"
        )

    monkeypatch.setattr(creators, "ytdlp_json", refuse)
    url = "https://www.twitch.tv/videos/42"
    with pytest.raises(creators.SiteError):
        creators.TwitchSite().info(url)

    assert creators.restricted_urls() == {url}


@pytest.mark.parametrize(
    ("token", "says"), [("", "add your Twitch token"), ("tok", "isn't subscribed")]
)
def test_twitch_sends_the_saved_token_and_says_what_a_locked_vod_needs(
    monkeypatch, token, says
):
    """Sub-only VODs play with the account's `auth-token` cookie; without one,
    the error points at Settings."""
    monkeypatch.setattr(
        creators, "load_config", lambda: AppConfig(twitch_auth_token=token)
    )
    sent: list[str | None] = []

    class Ydl:
        def __init__(self, opts):
            self.cookiejar = __import__("http.cookiejar").cookiejar.CookieJar()

        def __enter__(self):
            return self

        def __exit__(self, *exc):
            return False

        sanitize_info = staticmethod(lambda info: info)

        def extract_info(self, url, download):
            sent.append(next((c.value for c in self.cookiejar), None))
            raise creators.yt_dlp.utils.DownloadError(
                "This video is only available for subscriber-only"
            )

    monkeypatch.setattr(creators.yt_dlp, "YoutubeDL", Ydl)
    with pytest.raises(SiteError, match=says):
        creators._extract({}, "https://www.twitch.tv/videos/1")
    with pytest.raises(SiteError):
        creators._extract({}, "https://www.youtube.com/watch?v=x")

    assert sent == [token or None, None]
