from __future__ import annotations

import subprocess
import time
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from sestudio import downloaded, library
from sestudio import hls_encode
from sestudio.web.app import create_app
from tests.conftest import make_clip


@pytest.fixture()
def client(tmp_path, monkeypatch):
    monkeypatch.setenv("SESTUDIO_CONFIG", str(tmp_path / "config.json"))
    monkeypatch.setenv("SESTUDIO_DB", str(tmp_path / "library.db"))
    # The module keeps one connection and a scan cache for the process; both must
    # be reset per test or state leaks between them.
    library._conn = None
    downloaded.invalidate()
    app = create_app()
    c = TestClient(app)
    c.put("/api/settings", json={"output_root": str(tmp_path / "out")})
    return c


@pytest.fixture()
def out(tmp_path):
    return tmp_path / "out"


@pytest.fixture(autouse=True)
def no_segments_from_other_tests():
    """Segments are tracked per film name, and every test's film is Film.avi:
    what one test built must not answer for the next."""
    from sestudio.web import hls

    yield
    for builds in (hls.RAW, hls.DRAWN):
        builds.pending.clear()
        builds.built.clear()
        builds.failed.clear()
    hls.PLAYHEAD.clear()
    hls.PAUSED.clear()
    hls.PLAN.clear()


def _write(path, body=b"VIDEO"):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(body)


def _titles(client):
    resp = client.get("/api/downloaded")
    assert resp.status_code == 200
    return resp.json()


def test_empty_root_lists_nothing(client):
    assert _titles(client) == []


def test_groups_episodes_by_series_and_season(client, out):
    _write(out / "My Show" / "Season 01" / "VF" / "S01E01 - Pilot.mp4")
    _write(out / "My Show" / "Season 01" / "VOSTFR" / "S01E02 - Deux.mp4")
    _write(out / "My Show" / "Season 02" / "VF" / "S02E01 - Return.mp4")

    titles = _titles(client)
    assert len(titles) == 2

    first = next(t for t in titles if t["season"] == 1)
    assert first["series"] == "My Show"
    assert first["is_film"] is False
    assert sorted(first["langs"]) == ["vf", "vostfr"]
    assert [(f["number"], f["lang"], f["title"]) for f in first["files"]] == [
        (1, "vf", "Pilot"),
        (2, "vostfr", "Deux"),
    ]


def test_films_are_their_own_titles(client, out):
    _write(out / "sestudio_films" / "VF" / "Some Film.mp4")

    (title,) = _titles(client)
    assert title["is_film"] is True
    assert title["season"] == 0
    assert title["series"] == "Some Film"
    assert title["files"][0]["lang"] == "vf"


def test_ignores_unplayable_files_but_finds_the_rest(client, out):
    _write(out / "My Show" / "Season 01" / "VF" / "S01E01 - Ok.mp4")
    _write(out / "My Show" / "Season 01" / "VF" / "S01E02 - Partial.mp4.part")
    _write(out / "My Show" / "Season 01" / "VF" / "S01E03 - Empty.mp4", b"")
    # Not in a season folder, so not an episode — but still a video the owner
    # has, and the shelf is about what they have.
    _write(out / "My Show" / "Extras" / "behind the scenes.mp4")
    _write(out / "Holiday Photos" / "note.txt")

    titles = _titles(client)
    season = next(t for t in titles if t["season"] == 1)
    assert [f["title"] for f in season["files"]] == ["Ok"]

    # The partial, the empty one and the text file are not on the shelf.
    every_file = [f["title"] for t in titles for f in t["files"]]
    assert "Partial" not in every_file
    assert "Empty" not in every_file
    assert "note" not in every_file
    assert "behind the scenes" in every_file


def test_finds_a_film_loose_in_the_root(client, out):
    # A collection that predates this tool sits wherever it was put.
    _write(out / "Old Film.mkv")
    _write(out / "Movies" / "Another Film.avi")

    titles = _titles(client)
    names = sorted(t["series"] for t in titles)
    assert names == ["Another Film", "Old Film"]
    assert all(t["is_film"] for t in titles)


def test_finds_a_series_without_the_tool_s_layout(client, out):
    # No `Season NN` folder and no language folder — the filename carries it.
    _write(out / "Some Show" / "Some.Show.S02E03.1080p.mkv")
    _write(out / "Some Show" / "Some.Show.S02E04.1080p.mkv")

    (title,) = _titles(client)
    assert title["series"] == "Some Show"
    assert title["season"] == 2
    assert title["is_film"] is False
    assert [f["number"] for f in title["files"]] == [3, 4]


def test_reads_the_1x02_spelling(client, out):
    _write(out / "Other Show" / "Season 01" / "Other Show - 1x02.mp4")

    (title,) = _titles(client)
    assert title["files"][0]["number"] == 2


def test_manifest_supplies_the_unsanitised_name_and_poster(client, out):
    _write(out / "My Show- Origins" / "Season 01" / "VF" / "S01E01 - Pilot.mp4")
    library.set_downloaded_file(
        "My Show- Origins/Season 01/VF/S01E01 - Pilot.mp4",
        {
            "series_name": "My Show: Origins",
            "season": 1,
            "lang": "vf",
            "source": "fstream",
            "poster_url": "https://example.test/p.jpg",
            "page_url": "https://example.test/show",
        },
    )
    downloaded.invalidate()

    (title,) = _titles(client)
    # The folder is lossy (":" became "-"); the manifest restores the real name.
    assert title["series"] == "My Show: Origins"
    assert title["poster_url"] == "https://example.test/p.jpg"
    assert title["page_url"] == "https://example.test/show"
    assert title["source"] == "fstream"


def test_falls_back_to_the_folder_name_without_a_manifest(client, out):
    _write(out / "My Show- Origins" / "Season 01" / "VF" / "S01E01 - Pilot.mp4")

    (title,) = _titles(client)
    assert title["series"] == "My Show- Origins"
    assert title["poster_url"] == ""


# --- serving ---------------------------------------------------------------- #

REL = "My Show/Season 01/VF/S01E01 - Pilot.mp4"


@pytest.fixture()
def served(client, out):
    _write(out / "My Show" / "Season 01" / "VF" / "S01E01 - Pilot.mp4", b"0123456789")
    return client


def test_serves_the_file_inline(served):
    resp = served.get("/api/downloaded/file", params={"path": REL})
    assert resp.status_code == 200
    assert resp.content == b"0123456789"
    assert resp.headers["content-type"] == "video/mp4"
    # Inline, not an attachment: this route is for playing, not saving.
    assert "content-disposition" not in resp.headers
    # The Cast receiver refuses media without these.
    assert resp.headers["access-control-allow-origin"] == "*"


def test_head_advertises_range_support(served):
    resp = served.head("/api/downloaded/file", params={"path": REL})
    assert resp.status_code == 200
    # The DLNA renderer probes with HEAD before playing.
    assert resp.headers["accept-ranges"] == "bytes"


def test_range_request_returns_a_partial_body(served):
    resp = served.get(
        "/api/downloaded/file", params={"path": REL}, headers={"Range": "bytes=2-5"}
    )
    # Seeking in the browser depends on this.
    assert resp.status_code == 206
    assert resp.content == b"2345"
    assert resp.headers["content-range"] == "bytes 2-5/10"


@pytest.mark.parametrize(
    "path",
    [
        "../../../etc/passwd",
        "/etc/passwd",
        "My Show/../../escape.mp4",
    ],
)
def test_traversal_is_refused(served, path):
    assert served.get("/api/downloaded/file", params={"path": path}).status_code == 403


def test_missing_file_is_404(served):
    resp = served.get("/api/downloaded/file", params={"path": "My Show/nope.mp4"})
    assert resp.status_code == 404


def _allow_deletion(client):
    client.put("/api/settings", json={"allow_file_deletion": True})


def test_delete_is_refused_unless_turned_on(served, out):
    resp = served.delete("/api/downloaded/file", params={"path": REL})
    assert resp.status_code == 403
    assert (out / REL).exists()


def test_delete_removes_one_file_and_its_manifest_row(served, out):
    _allow_deletion(served)
    sibling = out / "My Show" / "Season 01" / "VF" / "S01E02 - Deux.mp4"
    _write(sibling)
    library.set_downloaded_file(REL, {"series_name": "My Show"})
    downloaded.invalidate()

    resp = served.delete("/api/downloaded/file", params={"path": REL})
    assert resp.status_code == 200

    assert not (out / REL).exists()
    assert sibling.exists()  # only the one asked for
    assert REL not in library.downloaded_files()


def test_delete_refuses_traversal(served):
    _allow_deletion(served)
    assert (
        served.delete(
            "/api/downloaded/file", params={"path": "../../etc/passwd"}
        ).status_code
        == 403
    )


# --- season (opening a title that exists only on disk) ---------------------- #


def test_season_from_files_matches_the_regular_shape(client, out):
    _write(out / "My Show" / "Season 01" / "VF" / "S01E01 - Pilot.mp4")
    _write(out / "My Show" / "Season 01" / "VOSTFR" / "S01E01 - Le pilote.mp4")
    _write(out / "My Show" / "Season 01" / "VF" / "S01E02 - Deux.mp4")
    downloaded.invalidate()

    body = client.get(
        "/api/downloaded/season", params={"series": "My Show", "season": 1}
    ).json()

    assert body["season"] == 1
    assert body["is_film"] is False
    assert body["source"] == "downloaded"
    assert sorted(body["available_langs"]) == ["vf", "vostfr"]

    # One entry per episode, carrying every language it exists in — the same
    # contract a site's page provides, so the watch view needs no special case.
    assert [e["number"] for e in body["episodes"]] == [1, 2]
    assert sorted(body["episodes"][0]["langs"]) == ["vf", "vostfr"]
    assert body["episodes"][1]["langs"] == ["vf"]
    # No host to resolve: the client pairs each episode with its file.
    assert body["episodes"][0]["embed_urls"] == {}


def test_season_uses_the_manifest_name(client, out):
    _write(out / "My Show- Origins" / "Season 01" / "VF" / "S01E01 - Pilot.mp4")
    library.set_downloaded_file(
        "My Show- Origins/Season 01/VF/S01E01 - Pilot.mp4",
        {"series_name": "My Show: Origins", "season": 1, "lang": "vf"},
    )
    downloaded.invalidate()

    # Opened under the real name, which is what the listing shows.
    assert (
        client.get(
            "/api/downloaded/season", params={"series": "My Show: Origins", "season": 1}
        ).status_code
        == 200
    )


def test_season_404s_for_a_title_not_on_disk(client):
    resp = client.get("/api/downloaded/season", params={"series": "Nope", "season": 1})
    assert resp.status_code == 404


# --- thumbnails (a still for a title TMDB has no poster for) ---------------- #


def _ffmpeg_or_skip():
    from sestudio.media import ffmpeg_binary

    try:
        return ffmpeg_binary()
    except RuntimeError:  # pragma: no cover — depends on the machine
        pytest.skip("no ffmpeg available")


def test_thumbnail_is_generated_and_cached(client, out, tmp_path):
    ff = _ffmpeg_or_skip()
    clip = out / "Old Film.mp4"
    clip.parent.mkdir(parents=True, exist_ok=True)
    make_clip(clip)
    downloaded.invalidate()

    from sestudio.web.routes import downloaded as route

    # A cold still is not waited for: the answer is an immediate 404 and the
    # ffmpeg run happens in the background. Holding the request open instead
    # tied up the browser's few connections and starved playback.
    cold = client.get("/api/downloaded/thumb", params={"path": "Old Film.mp4"})
    assert cold.status_code == 404
    assert cold.headers["retry-after"] == "3"
    # Asking again meanwhile does not queue a second run for the same still.
    client.get("/api/downloaded/thumb", params={"path": "Old Film.mp4"})
    assert len(route._THUMBS_PENDING) == 1
    route._THUMBS_PENDING["Old Film.mp4"].result(timeout=60)

    resp = client.get("/api/downloaded/thumb", params={"path": "Old Film.mp4"})
    assert resp.status_code == 200
    assert resp.headers["content-type"] == "image/jpeg"
    assert resp.content[:3] == b"\xff\xd8\xff"  # a real JPEG, not an empty file
    # One third in, where the clip turns green (SPEC-media §5).
    r, g, b = subprocess.run(
        [ff, "-loglevel", "error", "-i", "-", "-vf", "scale=1:1"]
        + ["-pix_fmt", "rgb24", "-f", "rawvideo", "-"],
        input=resp.content,
        capture_output=True,
        check=True,
    ).stdout
    assert g > 200 > 60 > max(r, b)

    # Served from the cache from then on — same bytes, no second ffmpeg run.
    again = client.get("/api/downloaded/thumb", params={"path": "Old Film.mp4"})
    assert again.content == resp.content


# --- transcoded on the way out, for a file no browser opens ---------------- #


def test_the_playlist_lists_the_whole_film_and_warms_its_start(
    client, out, monkeypatch
):
    """A player has to be able to seek before anything is encoded, so every
    segment is listed up front."""
    from sestudio.web import hls

    _write(out / "Film.avi")
    downloaded.invalidate()
    monkeypatch.setattr(downloaded, "duration_of", lambda _f: 30.0)
    monkeypatch.setattr(downloaded, "tracks_of", lambda _f: _hd_tracks())
    built: list[tuple[int, int]] = []
    monkeypatch.setattr(
        hls_encode,
        "hls_segment",
        lambda _f, _r, i, audio=0, rung=0, fps=0: built.append((i, rung)) or None,
    )

    resp = client.get("/api/downloaded/hls", params={"path": "Film.avi", "rung": 720})

    assert resp.status_code == 200
    assert resp.headers["content-type"].startswith("application/vnd.apple.mpegurl")
    lines = resp.text.splitlines()
    assert lines[0] == "#EXTM3U"
    # VOD and an end marker: together they say the timeline is complete, which
    # is what puts a scrub bar over the whole film rather than a live edge.
    assert "#EXT-X-PLAYLIST-TYPE:VOD" in lines
    assert lines[-1] == "#EXT-X-ENDLIST"
    assert lines.count("#EXTINF:6.000,") == 5
    assert lines[-2] == "segment?path=Film.avi&audio=0&rung=720&index=4"

    # The opening segments start building before anything asks for them: the
    # player's own first attempt at playing gives up if they are not there.
    for future, _stop in list(hls.RAW.pending.values()):
        future.result(timeout=10)
    # Of the rung the player picked, not of every rung the master offers. Built
    # on parallel threads, so in no set order.
    assert sorted(built) == [(0, 720), (1, 720), (2, 720)]
    hls.RAW.pending.clear()


def _hd_tracks():
    return downloaded.MediaTracks(
        audio=[], subtitles=[], video_width=1920, video_height=1080
    )


def test_a_rung_the_file_lacks_falls_to_the_next_one_down(client, out, monkeypatch):
    """A fixed choice made on another title — 1440p, or a height off the
    ladder — still plays, at the best this file has below it."""
    _write(out / "Film.avi")
    downloaded.invalidate()
    monkeypatch.setattr(downloaded, "duration_of", lambda _f: 30.0)
    monkeypatch.setattr(downloaded, "tracks_of", lambda _f: _hd_tracks())
    monkeypatch.setattr(hls_encode, "hls_segment", lambda *_a: None)

    def last_uri(rung: int) -> str:
        resp = client.get(
            "/api/downloaded/hls", params={"path": "Film.avi", "rung": rung}
        )
        return resp.text.splitlines()[-2]

    assert last_uri(1440).endswith("&rung=0&index=4")
    assert last_uri(500).endswith("&rung=480&index=4")


def test_the_master_offers_the_source_and_every_lighter_step(client, out, monkeypatch):
    """The player can only drop to a lighter quality the master lists, and
    nothing is offered above the source: scaling up costs bits and adds nothing."""
    _write(out / "Film.avi")
    downloaded.invalidate()
    monkeypatch.setattr(downloaded, "duration_of", lambda _f: 30.0)
    monkeypatch.setattr(
        downloaded,
        "tracks_of",
        lambda _f: downloaded.MediaTracks(
            audio=[], subtitles=[], video_width=1920, video_height=1080
        ),
    )

    resp = client.get("/api/downloaded/hls", params={"path": "Film.avi", "audio": 1})

    assert resp.status_code == 200
    lines = resp.text.splitlines()
    uris = [line for line in lines if not line.startswith("#")]
    assert uris == [
        f"hls?path=Film.avi&audio=1&rung={rung}"
        for rung in (0, 720, 480, 360, 240, 144)
    ]
    # Sized and priced, which is what the player picks between.
    assert "#EXT-X-STREAM-INF:BANDWIDTH=2660000,RESOLUTION=1280x720" in lines
    assert lines[1].endswith("RESOLUTION=1920x1080")


def test_a_segment_is_served_once_it_is_built(client, out, monkeypatch):
    """Waited on rather than deferred: the player is asking for the next second
    of what it is playing, and that is under a second of work."""
    from sestudio.web import hls

    _write(out / "Film.avi")
    downloaded.invalidate()
    made = out.parent / "seg.ts"
    made.write_bytes(b"MPEGTS")
    monkeypatch.setattr(hls_encode, "hls_segment", lambda *_a: made)

    resp = client.get(
        "/api/downloaded/segment", params={"path": "Film.avi", "index": 3}
    )

    assert resp.status_code == 200
    assert resp.headers["content-type"] == "video/mp2t"
    assert resp.content == b"MPEGTS"
    hls.RAW.pending.clear()


def test_a_segment_that_cannot_be_built_is_a_404(client, out, monkeypatch):
    from sestudio.web import hls

    _write(out / "Film.avi")
    downloaded.invalidate()
    monkeypatch.setattr(hls_encode, "hls_segment", lambda *a, **k: None)

    resp = client.get(
        "/api/downloaded/segment", params={"path": "Film.avi", "index": 9999}
    )

    assert resp.status_code == 404
    hls.RAW.pending.clear()


def test_hls_refuses_traversal(client):
    for route in ("hls", "segment"):
        resp = client.get(
            f"/api/downloaded/{route}", params={"path": "../../etc/passwd", "index": 0}
        )
        assert resp.status_code == 403


def test_stills_of_an_older_rule_are_deleted_and_the_rest_kept(client, tmp_path):
    from sestudio import tv_encode

    kept = tv_encode._still_path("x.mp4", 1.0, 1)
    kept.parent.mkdir(parents=True)
    old = kept.with_name("0123abcd.jpg")
    for f in (kept, old):
        f.write_bytes(b"x")
    tv_encode.drop_old_stills()
    assert list(kept.parent.iterdir()) == [kept]


def test_thumbnail_refuses_traversal(client):
    resp = client.get("/api/downloaded/thumb", params={"path": "../../etc/passwd"})
    assert resp.status_code == 403


def test_serves_mkv_with_its_own_media_type(client, out):
    _write(out / "Old Film.mkv")
    downloaded.invalidate()

    resp = client.get("/api/downloaded/file", params={"path": "Old Film.mkv"})
    assert resp.status_code == 200
    # Not video/mp4: a player that trusts the type would be misled.
    assert resp.headers["content-type"] == "video/x-matroska"


# --- a folder of loose episodes is one show, not a thousand films ---------- #


def test_numbered_run_becomes_one_series_named_by_its_folder(client, out):
    for i in range(1, 12):
        _write(out / "One Piece" / f"One Piece {i:04d}.mkv")
    downloaded.invalidate()

    (title,) = _titles(client)
    # One card, not eleven — and named for the folder, which is a name TMDB can
    # actually answer, unlike "One Piece 0001".
    assert title["series"] == "One Piece"
    assert title["is_film"] is False
    assert len(title["files"]) == 11
    assert [f["number"] for f in title["files"]][:3] == [1, 2, 3]


def test_a_folder_of_distinct_films_stays_one_card_each(client, out):
    for name in ("Inception", "Arrival", "Dune"):
        _write(out / "Movies" / f"{name}.mkv")
    downloaded.invalidate()

    titles = _titles(client)
    assert sorted(t["series"] for t in titles) == ["Arrival", "Dune", "Inception"]
    assert all(t["is_film"] for t in titles)


def test_a_trilogy_is_not_mistaken_for_a_numbered_run(client, out):
    # A long shared prefix, but the difference is a word — not a sequence.
    for name in ("The Matrix", "The Matrix Reloaded", "The Matrix Revolutions"):
        _write(out / "Matrix" / f"{name}.mkv")
    downloaded.invalidate()

    titles = _titles(client)
    assert len(titles) == 3
    assert all(t["is_film"] for t in titles)


def test_structured_content_is_left_alone(client, out):
    _write(out / "My Show" / "Season 02" / "VF" / "S02E01 - One.mp4")
    _write(out / "My Show" / "Season 02" / "VF" / "S02E02 - Two.mp4")
    _write(out / "My Show" / "Season 02" / "VF" / "S02E03 - Three.mp4")
    downloaded.invalidate()

    (title,) = _titles(client)
    assert title["season"] == 2  # not rewritten to 1 by the run heuristic
    assert [f["number"] for f in title["files"]] == [1, 2, 3]


def test_listing_reports_the_folder_that_named_the_title(client, out):
    _write(out / "Anime" / "One Piece" / "Season 01" / "VF" / "S01E01 - Go.mp4")
    _write(out / "Movies" / "Inception.mkv")
    _write(out / "Loose.mkv")
    downloaded.invalidate()

    by_series = {t["series"]: t["folder"] for t in _titles(client)}
    # Season and language folders are stripped: what is left is what named it,
    # and it is a path so two shows called alike under different parents differ.
    assert by_series["One Piece"] == "Anime/One Piece"
    assert by_series["Inception"] == "Movies"
    # Loose in the root: no folder named it at all.
    assert by_series["Loose"] == ""


def test_a_file_without_a_language_folder_gets_one(client, out):
    # Hand-placed, or fetched before the app sorted files by language. It used
    # to end up with no language at all, and the watch view — which pairs an
    # episode with a file by language — could then never play it.
    _write(out / "Loose Show" / "Season 02" / "S02E06 - Le feu.mp4")
    downloaded.invalidate()

    (title,) = _titles(client)
    assert title["langs"] == [downloaded.UNKNOWN_LANG]
    assert title["files"][0]["lang"] == downloaded.UNKNOWN_LANG

    body = client.get(
        "/api/downloaded/season", params={"series": "Loose Show", "season": 2}
    ).json()
    assert body["available_langs"] == [downloaded.UNKNOWN_LANG]
    assert body["episodes"][0]["langs"] == [downloaded.UNKNOWN_LANG]


# --- DLNA seeking (a TV asks in time, not in bytes) ------------------------- #


def _clip(out, name="Old Film.mp4", seconds="8"):
    from sestudio.media import ffmpeg_binary
    import subprocess

    try:
        ff = ffmpeg_binary()
    except RuntimeError:  # pragma: no cover — depends on the machine
        pytest.skip("no ffmpeg available")
    target = out / name
    target.parent.mkdir(parents=True, exist_ok=True)
    subprocess.run(
        [
            ff,
            "-loglevel",
            "error",
            "-f",
            "lavfi",
            "-i",
            "testsrc=size=320x240:rate=10",
            "-t",
            seconds,
            "-pix_fmt",
            "yuv420p",
            str(target),
        ],
        check=True,
    )
    downloaded.invalidate()
    return target


def test_advertises_time_and_byte_seek_when_the_duration_is_known(client, out):
    _clip(out)
    resp = client.head("/api/downloaded/file", params={"path": "Old Film.mp4"})
    assert resp.status_code == 200
    # OP=11: time-seek then byte-seek. Told nothing, a renderer decides for
    # itself and refuses on anything it cannot index.
    assert "DLNA.ORG_OP=11" in resp.headers["contentfeatures.dlna.org"]
    assert resp.headers["accept-ranges"] == "bytes"


def test_time_seek_returns_the_matching_byte_range(client, out):
    clip = _clip(out)
    size = clip.stat().st_size

    resp = client.get(
        "/api/downloaded/file",
        params={"path": "Old Film.mp4"},
        headers={"TimeSeekRange.dlna.org": "npt=4.000-"},
    )
    assert resp.status_code == 206
    # Answered in time as well as bytes, which is what the renderer reads back.
    assert "npt=4.000-" in resp.headers["timeseekrange.dlna.org"]
    assert f"/{size}" in resp.headers["content-range"]
    # Roughly half the file, since the seek was to half of an 8s clip.
    offset = int(resp.headers["content-range"].split()[1].split("-")[0])
    assert 0 < offset < size
    assert len(resp.content) == size - offset


def test_time_seek_accepts_the_clock_spelling(client, out):
    _clip(out)
    resp = client.get(
        "/api/downloaded/file",
        params={"path": "Old Film.mp4"},
        headers={"TimeSeekRange.dlna.org": "npt=00:00:02.000-"},
    )
    assert resp.status_code == 206
    assert "npt=2.000-" in resp.headers["timeseekrange.dlna.org"]


def test_byte_seek_still_works_untouched(client, out):
    _clip(out)
    resp = client.get(
        "/api/downloaded/file",
        params={"path": "Old Film.mp4"},
        headers={"Range": "bytes=0-99"},
    )
    assert resp.status_code == 206
    assert len(resp.content) == 100


def test_tv_stream_advertises_time_seek_only(client, out):
    _clip(out)
    resp = client.head("/api/downloaded/tv", params={"path": "Old Film.mp4"})
    assert resp.status_code == 200
    assert resp.headers["content-type"] == "video/mpeg"
    # Time-seek, no byte-seek: a stream being encoded has no bytes to range over.
    assert "DLNA.ORG_OP=10" in resp.headers["contentfeatures.dlna.org"]


def test_tv_stream_encodes_from_the_asked_time_with_captions_burnt_in(client, out):
    # An apostrophe and brackets in the folder: both are filtergraph syntax.
    clip = _clip(out, name="L'été [x]/Old Film.mp4")
    (clip.parent / "Old Film.fr.vtt").write_text(
        "WEBVTT\n\n00:00:01.000 --> 00:00:07.000\nBonjour\n", encoding="utf-8"
    )
    resp = client.get(
        "/api/downloaded/tv",
        params={"path": "L'été [x]/Old Film.mp4", "lang": "fre"},
        headers={"TimeSeekRange.dlna.org": "npt=4.000-"},
    )
    assert resp.status_code == 200
    assert "npt=4.000-8.000/8.000" in resp.headers["timeseekrange.dlna.org"]
    # MPEG-TS: 188-byte packets, each opening on the 0x47 sync byte.
    assert len(resp.content) > 188 and resp.content[0] == 0x47
    assert resp.content[188] == 0x47


def test_tv_seek_with_a_byte_range_is_answered_partial(client, out):
    # What an LG sends to seek: the time it wants, and a byte offset beside it.
    _clip(out)
    resp = client.get(
        "/api/downloaded/tv",
        params={"path": "Old Film.mp4"},
        headers={
            "TimeSeekRange.dlna.org": "npt=0:00:04.000-",
            "Range": "bytes=5431296-",
        },
    )
    assert resp.status_code == 206
    assert resp.headers["content-range"].startswith("bytes 5431296-")
    assert "npt=4.000-" in resp.headers["timeseekrange.dlna.org"]
    assert resp.content[0] == 0x47


@pytest.mark.slow
def test_tv_stream_follows_a_change_without_the_tv_reconnecting(out):
    """Quality changed mid-cast: the same stream goes on, a new encode at the
    new settings carrying on at the next frame — none twice, none missing.

    Read with the server's own parser, not ffmpeg: the bundled 7.0.2 segfaults
    reading this output back on GitHub's runners (it encodes it fine)."""
    import asyncio

    from sestudio.web import tv

    clip = _clip(out, seconds="20")
    settings = [(0, 0, 0, None, "")]
    real = tv.tv_run_from(clip, False, 10.0)
    runs: list[tuple[float, tv.TvSettings]] = []

    def run_from(start, wanted):
        runs.append((start, wanted))
        return real(start, wanted)

    split = [0]

    async def collect() -> bytes:
        got = b""
        async for chunk in tv._live_piped(0.0, lambda: settings[0], run_from):
            got += chunk
            if len(got) > 300_000 and not split[0]:
                # What comes after this chunk is the new encode's.
                settings[0], split[0] = (360, 0, 0, None, ""), len(got)
        return got

    got = asyncio.run(collect())
    assert split[0] and len(got) > split[0], f"the stream stopped at {len(got)}"
    # One new encode, at the new settings, from part way in.
    assert [wanted for _start, wanted in runs] == [
        (0, 0, 0, None, ""),
        (360, 0, 0, None, ""),
    ]
    assert runs[1][0] > 0
    early = [pts / 90_000 for _at, pts in tv.frame_starts(got[: split[0]])]
    late = [pts / 90_000 for _at, pts in tv.frame_starts(got[split[0] :])]
    # Handed over on a packet boundary; the new encode opens with its stream
    # tables, then its first frame.
    assert split[0] % 188 == 0
    step = early[1] - early[0]
    assert 0 < late[0] - early[-1] <= step + 0.03
    # 20 s at 10 fps, across both encodes.
    assert len(early) + len(late) == 200


def test_a_chromecast_segment_follows_its_cast_s_changed_settings(
    client, out, monkeypatch
):
    """The receiver keeps the playlist it holds; what changes is what each next
    segment is made at."""
    from sestudio.web import hls

    _write(out / "Film.avi")
    downloaded.invalidate()
    monkeypatch.setattr(downloaded, "tracks_of", lambda _f: _hd_tracks())
    made = out.parent / "seg.ts"
    made.write_bytes(b"MPEGTS")
    built: list[tuple[int, int]] = []
    monkeypatch.setattr(
        hls_encode,
        "hls_segment",
        lambda _f, _r, _i, _a=0, rung=0, fps=0: built.append((rung, fps)) or made,
    )
    params = {"path": "Film.avi", "index": 3, "rung": 0, "live": "cc-1"}

    # Never cached: the same URL comes at another rate once changed.
    first = client.get("/api/downloaded/segment", params=params)
    assert first.headers["cache-control"] == "no-store"
    client.app.state.live["cc-1"] = {"rung": 500, "fps": 30}
    client.get("/api/downloaded/segment", params={**params, "index": 4})
    client.app.state.live["cc-1"] = {"rung": None, "fps": 60}
    client.get("/api/downloaded/segment", params={**params, "index": 5})
    # A playlist read now warms its first segments at the changed rate too, so
    # they do not call off the ones being made at it.
    monkeypatch.setattr(downloaded, "duration_of", lambda _f: 30.0)
    client.get(
        "/api/downloaded/hls", params={"path": "Film.avi", "rung": 0, "live": "cc-1"}
    )
    for future, _stop in list(hls.RAW.pending.values()):
        future.result(timeout=10)
    client.app.state.live.clear()
    hls.RAW.pending.clear()

    # As asked; then the nearest rung the film has to 500, at 30; then the
    # receiver's own rung back, at 60, which the warm-up keeps.
    assert built == [(0, 0), (480, 30), (0, 60), (0, 60), (0, 60), (0, 60)]


def test_new_settings_call_off_older_segments_of_the_same_media():
    import threading
    from pathlib import Path

    from sestudio.web import hls

    builds = hls.Builds(1, "test")
    gate = threading.Event()
    running = builds.queue("a", (0, 60), 0, lambda: gate.wait(5) and Path("x"))
    queued = builds.queue("a", (0, 60), 1, lambda: Path("y"))
    other = builds.queue("b", (0, 60), 0, lambda: Path("b"))
    latest = builds.queue("a", (0, 120), 0, lambda: Path("z"))
    gate.set()

    # Queued at the old rate: never built. Another film: untouched.
    assert queued.result(timeout=5) is None
    assert other.result(timeout=5) == Path("b")
    assert latest.result(timeout=5) == Path("z")
    # Back to the old rate: the stopped segment is built afresh, not reused.
    again = builds.queue("a", (0, 60), 0, lambda: Path("x2"))
    assert again is not running
    assert again.result(timeout=5) == Path("x2")


def test_a_segment_a_player_waits_on_survives_a_switch_of_quality(tmp_path):
    """A Chromecast on a slow link asks one segment at 720p, then at 1080p
    before the first is made: the first must still come, not a 404."""
    import asyncio
    import threading

    from sestudio.web import hls

    gate = threading.Event()

    def made(name: str) -> Path:
        gate.wait(5)
        path = tmp_path / name
        path.write_bytes(b"ts")
        return path

    def ask(index: int, rung: int) -> asyncio.Future[Path | None]:
        return asyncio.ensure_future(
            hls.serve_segment(
                "film", 20, index, (0, rung, 0), False,
                lambda i: made(f"{rung}-{i}"), lambda i: None,
            )
        )  # fmt: skip

    async def three() -> list[Path | None]:
        # 1080p's start and its read-ahead take every worker of the pool, so
        # 720p's segment 3 is still queued when 1080p's is asked for.
        start = ask(0, 1080)
        await asyncio.sleep(0.05)
        low = ask(3, 720)
        await asyncio.sleep(0.05)
        high = ask(3, 1080)
        await asyncio.sleep(0.05)
        gate.set()
        return [await start, await low, await high]

    try:
        got = asyncio.run(three())
        assert [p and p.name for p in got] == ["1080-0", "720-3", "1080-3"]
        assert not hls.RAW.awaited
    finally:
        gate.set()
        for future, _stop in list(hls.RAW.pending.values()):
            future.result(timeout=10)
        hls.RAW.pending.clear()
        hls.RAW.built.clear()


def test_ai_frames_are_sent_once_ready_and_the_source_s_rate_until_then(tmp_path):
    """The player never waits on the GPU: a segment not drawn yet goes at the
    source's rate, and drawn ones take over once two in a row are ready."""
    import asyncio

    from sestudio.web import hls

    def made(name: str) -> Path:
        path = tmp_path / name
        path.write_bytes(b"ts")
        return path

    def serve(index: int) -> str:
        found = asyncio.run(
            hls.serve_segment(
                "film", 20, index, (0, 0, 60), True,
                lambda i: made(f"raw{i}"),
                # One the GPU could not draw.
                lambda i: None if i == 5 else made(f"ai{i}"),
            )
        )  # fmt: skip
        return found.name

    def settle() -> None:
        for future, _stop in list(hls.DRAWN.pending.values()):
            future.result(timeout=10)

    try:
        # A start, or a seek: at once, at the source's rate.
        assert serve(0) == "raw0"
        settle()
        # Each drawn by the time it is asked for, as they are a segment ahead.
        for i in (1, 2, 3, 4):
            assert serve(i) == f"ai{i}"
            settle()
        settle()
        # Not drawn: the source's rate rather than a wait. And not straight
        # back to AI on the next alone: only with the one after it ready too.
        assert serve(5) == "raw5"
        settle()
        assert serve(6) == "ai6"
        # Back to the source's own rate: nothing more is drawn.
        asyncio.run(
            hls.serve_segment(
                "film", 20, 7, (0, 0, 0), False, lambda i: made(f"raw{i}"),
                lambda i: pytest.fail("drew at the source's rate"),
            )
        )  # fmt: skip
        assert "film" not in hls.DRAWN.built
    finally:
        hls.RAW.pending.clear()
        hls.RAW.built.clear()
        hls.DRAWN.pending.clear()
        hls.DRAWN.built.clear()


def test_a_playlist_read_while_playing_leaves_what_is_being_made_alone():
    """Players read another quality's playlist as they weigh a switch: warming
    its start would call off the segments being made for where it plays."""
    import threading

    from sestudio.web import hls

    gate = threading.Event()
    try:
        playing = hls.RAW.queue("film", (0, 720, 0), 40, lambda: gate.wait(5))
        hls.warm("film", (0, 360, 120), True, 100, lambda i: pytest.fail("warmed"))
        assert not hls.RAW.pending[("film", (0, 720, 0), 40)][1].is_set()
        gate.set()
        playing.result(timeout=5)
        # Nothing playing: the opening segments, at the source's rate for a
        # rate AI draws, as the segments themselves will be asked for.
        warmed: list[int] = []
        hls.warm("new", (0, 720, 120), True, 100, lambda i: warmed.append(i))
        for future, _stop in list(hls.RAW.pending.values()):
            future.result(timeout=5)
        assert sorted(warmed) == [0, 1, 2]
        assert hls.RAW.built["new"][0] == (0, 720, 0)
    finally:
        gate.set()
        hls.RAW.pending.clear()
        hls.RAW.built.clear()


def test_ai_frames_are_drawn_from_the_playhead_and_swapped_in_once_ready(tmp_path):
    """The player says where it plays: drawing starts just past there, and once
    the next two are ready it is told to fetch them again, as AI frames."""
    import asyncio

    from sestudio.web import hls

    def made(name: str) -> Path:
        path = tmp_path / name
        path.write_bytes(b"ts")
        return path

    drawn: list[int] = []

    def draw(i: int) -> Path:
        drawn.append(i)
        return made(f"ai{i}")

    def serve(index: int) -> str:
        found = asyncio.run(
            hls.serve_segment(
                "film", 20, index, (0, 0, 60), True,
                lambda i: made(f"raw{i}"), draw,
            )
        )  # fmt: skip
        return found.name

    try:
        # Playing in segment 3 with the player's buffer reaching segment 5.
        assert hls.playhead("film", 20.0) == (False, 0.0, False)
        assert serve(5) == "raw5"
        for future, _stop in list(hls.DRAWN.pending.values()):
            future.result(timeout=10)
        # Drawn from just past the playhead, not past the buffer.
        assert sorted(drawn) == [4, 5, 6, 7, 8]
        # Told to swap, with 4 to 8 drawn; fetched again, they come drawn.
        assert hls.playhead("film", 21.0) == (True, 30.0, False)
        assert [serve(4), serve(5)] == ["ai4", "ai5"]
        # Swapped: not asked again, even with the first kept as it was.
        hls.DRAWN.built["film"][2].discard(4)
        assert hls.playhead("film", 22.0) == (False, 30.0, False)
        # Playing segment 5, sent drawn: AI on screen; 4, kept as it was: not.
        assert hls.playhead("film", 31.0)[2] is True
        assert hls.playhead("film", 25.0)[2] is False
    finally:
        hls.PLAYHEAD.clear()
        hls.RAW.pending.clear()
        hls.RAW.built.clear()
        hls.DRAWN.pending.clear()
        hls.DRAWN.built.clear()


def test_paused_the_segment_playing_is_drawn_too_once_what_follows_is(tmp_path):
    """Paused, the player asks for nothing: saying where it is keeps the drawing
    going, on what follows, then on the segment it stopped in."""
    import asyncio

    from sestudio.web import hls

    def made(name: str) -> Path:
        path = tmp_path / name
        path.write_bytes(b"ts")
        return path

    drawn: list[int] = []

    def draw(i: int) -> Path:
        drawn.append(i)
        return made(f"ai{i}")

    def serve(index: int) -> str:
        found = asyncio.run(
            hls.serve_segment(
                "film", 20, index, (0, 0, 60), True,
                lambda i: made(f"raw{i}"), draw,
            )
        )  # fmt: skip
        return found.name

    def finish() -> None:
        while hls.DRAWN.pending:
            for future, _stop in list(hls.DRAWN.pending.values()):
                future.result(timeout=10)

    try:
        assert serve(3) == "raw3"
        finish()
        assert drawn == [4, 5, 6]
        hls.playhead("film", 20.0)
        assert not hls.remade("film", 20.0)
        hls.playhead("film", 20.0, paused=True)
        finish()
        assert drawn == [4, 5, 6, 3]
        assert hls.remade("film", 20.0)
        assert [serve(3), serve(4), serve(5)] == ["ai3", "ai4", "ai5"]
        assert not hls.remade("film", 20.0)  # sent: not asked again
        assert hls.playhead("film", 20.0)[2] is True
        assert "film" not in hls.PAUSED
    finally:
        finish()


def test_slowed_down_the_segment_playing_is_drawn_first_and_put_in(tmp_path):
    """At a tenth of the speed it lasts a minute: too long to wait for the next."""
    import asyncio

    from sestudio.web import hls

    path = tmp_path / "ts"
    path.write_bytes(b"ts")
    drawn: list[int] = []

    def draw(i: int) -> Path:
        drawn.append(i)
        return path

    def serve(index: int) -> None:
        asyncio.run(
            hls.serve_segment(
                "slow", 20, index, (0, 0, 600), True, lambda i: path, draw
            )
        )

    def finish() -> None:
        while hls.DRAWN.pending:
            for future, _stop in list(hls.DRAWN.pending.values()):
                future.result(timeout=10)

    try:
        hls.playhead("slow", 18.5, speed=0.1)
        serve(3)
        finish()
        assert drawn[0] == 3 and drawn[1] == 4
        assert hls.remade_slowly("slow", 18.5)
        # As fast as the picture goes: twice real time is twenty times this one.
        hls.DRAW_SPEED["slow"] = (2.0, time.monotonic(), (0, 0, 600))
        assert hls.draw_speed("slow") == pytest.approx(20.0)
        serve(3)
        assert hls.playhead("slow", 18.6, speed=0.1)[2] is True
        assert not hls.remade_slowly("slow", 18.6)
    finally:
        finish()
        hls.PLAYHEAD.clear()
        hls.DRAW_SPEED.clear()


def test_paused_nothing_is_skipped_and_what_is_begun_is_finished():
    from sestudio.web import hls

    assert hls.to_draw_paused(3, 8, []) == [4, 5, 3, 6, 7, 8]
    assert hls.to_draw_paused(3, 8, [4, 5], drawing=7) == [7, 3, 6, 8]
    assert hls.to_draw_paused(3, 8, [4, 5], drawing=9) == [3, 6, 7, 8]
    assert hls.to_draw_paused(19, 19, []) == [19]  # its last


def test_a_gpu_that_keeps_up_draws_in_order():
    from sestudio.web import hls

    assert hls.to_draw(1.0, 1, 4, 99, [], 5.0) == [1, 2, 3, 4]
    # Asked for before it is ready, but swapped in with the next: not skipped.
    assert hls.to_draw(4.0, 1, 5, 99, [1], 1.6, (2, 0.6))[:3] == [2, 3, 4]
    # Not measured yet: in order too, to learn how fast it is.
    assert hls.to_draw(1.0, 1, 4, 99, [1], None) == [2, 3, 4]
    # The one being drawn is finished for that, though it will be late.
    assert hls.to_draw(5.0, 1, 4, 99, [], None, (1, 3.0)) == [1, 2, 3, 4]


def test_a_gpu_slower_than_playback_draws_only_what_lands_in_time():
    """Nearest first, each would be late and make the next late too: it skips
    to where a whole stretch is ready before the player asks for it."""
    from sestudio.web import hls

    speed, step = 0.7, 6.0
    order = hls.to_draw(0.0, 1, 13, 99, [], speed)
    assert order[0] > 1
    assert order[:4] == list(range(order[0], order[0] + 4))
    for nth, k in enumerate(order[1:4], start=2):
        assert nth * step / speed <= k * step - hls.ASKED_BEFORE
    # One being drawn that is late is dropped, one still in time goes first.
    assert 1 not in hls.to_draw(5.0, 1, 13, 99, [], speed, (1, 1.0))
    assert hls.to_draw(5.0, 1, 13, 99, [], speed, (6, 1.0))[0] == 6
    # Far too slow for any stretch within reach: nothing drawn for nothing.
    assert hls.to_draw(0.0, 1, 13, 99, [], 0.1) == []


def test_a_new_order_is_drawn_in_that_order():
    """What is called off and asked for again takes its new place in line."""
    import threading

    from sestudio.web import hls

    builds, gate, drawn = hls.Builds(1, "test"), threading.Event(), []

    def queue(*indices: int) -> None:
        builds.reorder("film", indices)
        for i in indices:
            builds.queue(
                "film", (0,), i, lambda i=i: (gate.wait(5), drawn.append(i)) and None
            )

    queue(1, 2, 3)
    queue(1, 5, 2)
    assert builds.going("film") == [1, 5, 2]
    gate.set()
    builds.pool.shutdown(wait=True)
    assert drawn == [1, 5, 2]


def test_ai_frames_drawn_behind_what_the_player_holds_are_swapped_in(tmp_path):
    """They piled up drawn and never loaded: with AI on screen, or once swapped
    with only two ready, the player was left with the source's rate."""
    import asyncio
    import time

    from sestudio.web import hls

    path = tmp_path / "ts"
    path.write_bytes(b"ts")
    settings = (0, 0, 60)

    def serve(index: int) -> bool:
        asyncio.run(
            hls.serve_segment(
                "film", 20, index, settings, True, lambda i: path, lambda i: path
            )
        )
        return index in hls.DRAWN.built["film"][2]

    try:
        hls.DRAWN.mark("film", settings)
        _, made, sent = hls.DRAWN.built["film"]
        # AI on screen in 3 and next, but 5 was not drawn when it was asked for.
        made.update({3: path, 4: path, 5: path})
        sent.update({3, 4})
        hls.DRAWN.missed["film"].add(5)
        assert hls.playhead("film", 19.0) == (True, 12.0, True)
        # Fetched again from 5, kept 4 as it was: 6 is still being drawn, but
        # will be there in time, so 5 comes drawn.
        sent.clear()
        hls.DRAW_SPEED["film"] = (3.0, time.monotonic(), settings)
        assert serve(5)
        assert hls.playhead("film", 19.0)[0] is False
    finally:
        for future, _stop in list(hls.DRAWN.pending.values()):
            future.result(timeout=10)
        hls.PLAYHEAD.clear()
        hls.DRAW_SPEED.clear()
        hls.RAW.pending.clear()
        hls.RAW.built.clear()
        hls.DRAWN.pending.clear()
        hls.DRAWN.built.clear()


def test_segments_already_on_disk_do_not_count_as_drawing_speed(tmp_path):
    """Watched again, they come back at once: that is the disk's speed, and the
    panel read "400x real time"."""
    import asyncio
    import sys

    from sestudio import interpolate
    from sestudio.web import hls

    path = tmp_path / "ts"
    path.write_bytes(b"ts")
    nothing = [sys.executable, "-c", ""]

    def pipeline(_i: int) -> Path:
        interpolate.run_pipeline(nothing, nothing, 2, 2, 24, 60, 0, timeout=10)
        return path

    def speed(media: str, draw) -> float | None:
        asyncio.run(
            hls.serve_segment(media, 3, 0, (0, 0, 60), True, lambda _i: path, draw)
        )
        for future, _stop in list(hls.DRAWN.pending.values()):
            future.result(timeout=20)
        return hls.draw_speed(media)

    try:
        assert speed("drawn", pipeline) is not None
        # On the same thread, just after one that did draw.
        assert speed("cached", lambda _i: path) is None
    finally:
        hls.DRAW_SPEED.clear()
        hls.RAW.pending.clear()
        hls.RAW.built.clear()
        hls.DRAWN.pending.clear()
        hls.DRAWN.built.clear()


def test_tracks_say_whether_a_browser_plays_the_file_as_it_is(client, out, monkeypatch):
    """Then the source's own quality is the file itself: nothing to encode."""
    _write(out / "Film.mp4")
    downloaded.invalidate()
    monkeypatch.setattr(downloaded, "tracks_of", lambda _f: _hd_tracks())
    monkeypatch.setattr(downloaded, "sidecar_subtitles", lambda _f: [])
    for playable in (True, False):
        monkeypatch.setattr(downloaded, "browser_can_play", lambda _f, p=playable: p)
        resp = client.get("/api/downloaded/tracks", params={"path": "Film.mp4"})
        assert resp.json()["playable"] is playable


def test_tracks_say_whether_the_hls_playlist_can_be_built(client, out, monkeypatch):
    """Then the player starts without fetching the playlist first to check."""
    _write(out / "Film.mp4")
    downloaded.invalidate()
    monkeypatch.setattr(downloaded, "tracks_of", lambda _f: _hd_tracks())
    monkeypatch.setattr(downloaded, "sidecar_subtitles", lambda _f: [])
    monkeypatch.setattr(downloaded, "browser_can_play", lambda _f: False)
    for duration, hls in ((1200.0, True), (None, False)):
        monkeypatch.setattr(downloaded, "duration_of", lambda _f, d=duration: d)
        resp = client.get("/api/downloaded/tracks", params={"path": "Film.mp4"})
        assert resp.json()["hls"] is hls


def test_a_segment_already_built_is_answered_without_queueing_again(tmp_path):
    """Drawn one at a time, a segment asked for again must not wait in line —
    nor make the one the player needs next wait behind it."""
    import time

    from sestudio.web import hls

    builds = hls.Builds(1, "test")
    made = tmp_path / "ai3.ts"
    made.write_bytes(b"ts")
    calls: list[int] = []
    first = builds.queue("film", (0, 0, 60), 3, lambda: calls.append(3) or made)
    assert first.result(timeout=5) == made
    # Recorded as built just after the result is out.
    for _ in range(100):
        if 3 in builds.built["film"][1]:
            break
        time.sleep(0.01)
    again = builds.queue("film", (0, 0, 60), 3, lambda: pytest.fail("built twice"))
    assert again.done() and again.result() == made
    assert calls == [3]


def test_a_failing_source_is_not_hammered(tmp_path, monkeypatch):
    """A host refusing every segment: each retry of the player, and each
    segment read ahead, would start another refused encode. A failure is kept
    for a while instead, and nothing is read ahead meanwhile."""
    import asyncio
    import time

    from sestudio.web import hls

    tried: list[int] = []

    def refused(i: int) -> None:
        tried.append(i)
        time.sleep(0.1)  # an encode that gets as far as asking the host

    def serve(index: int):
        return asyncio.run(
            hls.serve_segment(
                "film", 20, index, (0, 0, 0), False, refused, lambda i: None
            )
        )

    assert serve(3) is None
    for future, _stop in list(hls.RAW.pending.values()):
        future.result(timeout=5)
    first = sorted(tried)
    assert first == [3, 4, 5, 6, 7, 8]  # the first time, read ahead as usual
    # Retried at once: answered from the failure, nothing started.
    assert serve(3) is None and serve(4) is None
    assert sorted(tried) == first
    # Past the wait, tried again.
    clock = hls.time.monotonic() + hls.RETRY_AFTER + 1
    monkeypatch.setattr(hls.time, "monotonic", lambda: clock)
    assert serve(3) is None
    assert tried.count(3) == 2


# --- storages (SPEC-storage PR 2) ---------------------------------------------


@pytest.fixture()
def nas(served, tmp_path):
    """A second storage holding a file at the same relative path as one in ``local``."""
    from sestudio import storage

    root = tmp_path / "nas"
    _write(root / REL, b"NAS-BYTES")
    return served, storage.add("folder", ["video"], "NAS", str(root))["id"], root


def test_the_same_path_on_two_storages_is_two_files(nas):
    c, nas_id, _ = nas
    local = c.get("/api/downloaded/file", params={"path": REL})
    other = c.get("/api/downloaded/file", params={"path": REL, "storage": nas_id})
    assert (local.content, other.content) == (b"0123456789", b"NAS-BYTES")


@pytest.mark.parametrize("storage", ["nope", "..", "/etc"])
def test_unknown_storage_is_404(served, storage):
    resp = served.get("/api/downloaded/file", params={"path": REL, "storage": storage})
    assert resp.status_code == 404


def test_traversal_is_refused_on_any_storage(nas):
    c, nas_id, _ = nas
    resp = c.get(
        "/api/downloaded/file", params={"path": "../out/" + REL, "storage": nas_id}
    )
    assert resp.status_code == 403


def test_a_music_only_server_is_not_a_file_storage(served):
    from sestudio import storage

    remote = storage.add("remote_sestudio", ["music"], url="https://o", token="t")
    resp = served.get(
        "/api/downloaded/file", params={"path": REL, "storage": remote["id"]}
    )
    assert resp.status_code == 404


def test_keys_keep_local_bare(nas):
    from sestudio.web.routes.downloaded import media_key

    _, nas_id, _ = nas
    assert media_key("local", REL) == REL
    assert media_key(nas_id, REL) == f"{nas_id}:{REL}"


def test_delete_on_a_storage_forgets_its_own_row(nas):
    c, nas_id, root = nas
    _allow_deletion(c)
    library.set_downloaded_file(REL, {"series_name": "local one"})
    library.set_downloaded_file(f"{nas_id}:{REL}", {"series_name": "nas one"})
    resp = c.delete("/api/downloaded/file", params={"path": REL, "storage": nas_id})
    assert resp.status_code == 200
    assert not (root / REL).exists()
    rows = library.downloaded_files()
    assert REL in rows and f"{nas_id}:{REL}" not in rows


def _delete_all(client, *items):
    return client.post(
        "/api/downloaded/delete",
        json={"items": [{"storage": s, "path": p} for s, p in items]},
    )


def test_deleting_several_files_is_refused_unless_turned_on(nas, out):
    c, nas_id, root = nas
    assert _delete_all(c, ("local", REL), (nas_id, REL)).status_code == 403
    assert (out / REL).exists() and (root / REL).exists()


def test_deleting_several_files_goes_on_past_one_that_fails(nas, out):
    c, nas_id, root = nas
    _allow_deletion(c)
    library.set_downloaded_file(REL, {"series_name": "local one"})
    kept = out / "My Show" / "Season 01" / "VF" / "S01E02 - Deux.mp4"
    _write(kept)

    resp = _delete_all(
        c,
        ("local", REL),
        ("local", "Gone.mp4"),
        ("local", "../../etc/passwd"),
        ("nowhere", REL),
        (nas_id, REL),
    )

    assert resp.status_code == 200
    assert [bool(r["error"]) for r in resp.json()] == [False, True, True, True, False]
    assert not (out / REL).exists() and not (root / REL).exists()
    assert kept.exists()
    assert library.downloaded_files() == {}
    listed = [f["path"] for t in _titles(c) for f in t["files"]]
    assert listed == ["My Show/Season 01/VF/S01E02 - Deux.mp4"]


def test_playlists_carry_the_storage_down_to_segments(nas, monkeypatch):
    c, nas_id, root = nas
    _write(root / "Film.avi")
    monkeypatch.setattr(downloaded, "duration_of", lambda _f: 30.0)
    monkeypatch.setattr(
        downloaded,
        "tracks_of",
        lambda _f: downloaded.MediaTracks(
            audio=[], subtitles=[], video_width=1920, video_height=1080
        ),
    )
    master = c.get(
        "/api/downloaded/hls", params={"path": "Film.avi", "storage": nas_id}
    )
    assert f"hls?path=Film.avi&storage={nas_id}&audio=0&rung=0" in master.text
    media = c.get(
        "/api/downloaded/hls", params={"path": "Film.avi", "storage": nas_id, "rung": 0}
    )
    assert f"segment?path=Film.avi&storage={nas_id}&audio=0&rung=0" in media.text


def test_listing_covers_every_video_storage(nas):
    c, nas_id, root = nas
    _write(root / "Only On Nas.mkv")
    _write(root / "Talks" / "One.mp3")
    downloaded.invalidate()
    titles = {t["series"]: t for t in _titles(c)}
    show = titles["My Show"]
    assert show["storages"] == ["local", nas_id]
    paths = {f["storage"]: (f["path"], f["rel"]) for f in show["files"]}
    assert paths == {"local": (REL, REL), nas_id: (f"{nas_id}:{REL}", REL)}
    assert titles["Only On Nas"]["storages"] == [nas_id]
    [talks] = [t for t in titles.values() if t["kind"] == "audio"]
    [one] = talks["files"]
    assert (one["path"], one["kind"]) == (f"{nas_id}:Talks/One.mp3", "audio")
    # Music plays a file by its id: only the download folder's have one here.
    assert "id" not in one


def test_an_audiobook_is_in_media_and_not_in_music(served, out):
    _write(out / "Books" / "Emma.m4b")
    _write(out / "Books" / "Song.mp3")
    downloaded.invalidate()
    files = {
        Path(f["path"]).name: f
        for t in _titles(served)
        if t["kind"] == "audio"
        for f in t["files"]
    }
    assert set(files) == {"Emma.m4b", "Song.mp3"}
    assert "id" in files["Song.mp3"] and "id" not in files["Emma.m4b"]
    assert [f.path for f in downloaded.audio_files(out)] == ["Books/Song.mp3"]
    book = served.get("/api/downloaded/file", params={"path": "Books/Emma.m4b"})
    assert book.headers["content-type"] == "audio/mp4"


def test_a_listed_key_plays_without_a_storage(nas):
    c, nas_id, _ = nas
    resp = c.get("/api/downloaded/file", params={"path": f"{nas_id}:{REL}"})
    assert resp.content == b"NAS-BYTES"
    # an unknown prefix is just part of a path in local
    assert (
        c.get("/api/downloaded/file", params={"path": f"zz:{REL}"}).status_code == 404
    )


def test_a_music_only_folder_is_not_listed(served, tmp_path):
    from sestudio import storage

    music = tmp_path / "music"
    _write(music / "Show" / "Ep.mkv")
    storage.add("folder", ["music"], path=str(music))
    downloaded.invalidate()
    assert all(t["storages"] == ["local"] for t in _titles(served))


def test_storages_are_listed_without_secrets(nas, tmp_path):
    from sestudio import storage

    c, nas_id, root = nas
    storage.add("remote_sestudio", ["music"], url="https://o", token="sst_secret")
    gone = tmp_path / "gone"
    gone.mkdir()
    off = storage.add("folder", ["video"], path=str(gone))
    gone.rmdir()
    resp = c.get("/api/storages")
    assert "sst_secret" not in resp.text
    rows = {s["id"]: s for s in resp.json()}
    assert rows["local"]["download"] and rows[nas_id]["path"] == str(root)
    assert (rows[nas_id]["state"], rows[off["id"]]["state"]) == ("online", "offline")


# --- a storage that is away (SPEC-storage PR 4) ---------------------------------


@pytest.fixture()
def away(nas, monkeypatch):
    """The NAS listed once, then switched off."""
    from sestudio import storage

    c, nas_id, root = nas
    monkeypatch.setattr(storage, "STATE_TTL", 0.0)
    downloaded.invalidate()
    assert any(nas_id in t["storages"] for t in _titles(c))
    hidden = root.with_name("nas-off")
    root.rename(hidden)
    yield c, nas_id, root
    hidden.rename(root)


def test_an_offline_storage_keeps_its_titles_and_says_since_when(away):
    c, nas_id, _ = away
    assert any(nas_id in t["storages"] for t in _titles(c))
    row = next(s for s in c.get("/api/storages").json() if s["id"] == nas_id)
    assert row["state"] == "offline" and row["since"] > 0


def test_its_files_answer_503_at_once(away):
    c, nas_id, _ = away
    resp = c.get("/api/downloaded/file", params={"path": f"{nas_id}:{REL}"})
    assert resp.status_code == 503 and "NAS is offline" in resp.text


def test_its_listing_survives_a_restart(away):
    from sestudio import storage

    c, nas_id, _ = away
    storage._lists.clear()
    storage._state.clear()
    assert any(nas_id in t["storages"] for t in _titles(c))


def test_it_is_picked_up_again_without_a_restart(away):
    c, nas_id, root = away
    root.with_name("nas-off").rename(root)
    row = next(s for s in c.get("/api/storages").json() if s["id"] == nas_id)
    assert row["state"] == "online" and row["since"] is None
    resp = c.get("/api/downloaded/file", params={"path": f"{nas_id}:{REL}"})
    assert resp.content == b"NAS-BYTES"
    root.rename(root.with_name("nas-off"))


def test_a_check_that_hangs_counts_as_offline(monkeypatch):
    import threading
    import time

    from sestudio import storage

    gate = threading.Event()

    class Hanging:
        def __init__(self, _p):
            pass

        def is_dir(self):
            gate.wait(5)
            return True

    monkeypatch.setattr(storage, "Path", Hanging)
    monkeypatch.setattr(storage, "CHECK_TIMEOUT", 0.2)
    s = {"id": "fhang", "kind": "folder", "path": "\\\\off\\share"}
    started = time.monotonic()
    assert storage.state(s)["state"] == "offline"
    assert time.monotonic() - started < 1
    gate.set()


def test_a_local_disk_waking_up_stays_online_until_it_answers(monkeypatch):
    import threading
    import time

    from sestudio import storage

    gate, answer = threading.Event(), [True]

    class Sleepy:
        def __init__(self, _p):
            pass

        def is_dir(self):
            gate.wait(5)
            return answer[0]

    monkeypatch.setattr(storage, "Path", Sleepy)
    monkeypatch.setattr(storage, "CHECK_TIMEOUT", 0.2)
    s = {"id": "fsleepy", "kind": "folder", "path": "R:\\Video"}
    assert storage.state(s)["state"] == "online"  # a sleeping drive is not "away"
    answer[0] = False  # the disk was really unplugged: its late answer counts
    gate.set()
    for _ in range(50):
        if storage._state["fsleepy"]["state"] == "offline":
            break
        time.sleep(0.02)
    assert storage._state["fsleepy"]["state"] == "offline"
    assert storage._state["fsleepy"]["since"]


# --- ten frames in a strip, for a card to go through (SPEC-media §7) -------- #


def _strip_of(client, path, **ask):
    for _ in range(200):
        r = client.get("/api/downloaded/frames", params={"path": path, **ask})
        if r.status_code != 202:
            return r
        time.sleep(0.05)
    raise AssertionError("never made")


def test_frames_are_spread_past_the_logos_and_before_the_credits():
    from sestudio import tv_encode

    times = tv_encode.frame_times(100)
    assert (len(times), round(times[0]), round(times[-1])) == (10, 5, 90)
    # The fourth is the still the card already shows.
    assert times[3] == pytest.approx(100 / 3)


@pytest.mark.parametrize("listed", [10, 3], ids=["the list", "a short list"])
def test_ten_frames_of_a_file_whose_name_has_a_quote(client, out, monkeypatch, listed):
    from sestudio import tv_encode

    ff = _ffmpeg_or_skip()
    # An AVI's sound can end a jump before its picture: the list then gives fewer.
    jumps = tv_encode._jumps
    monkeypatch.setattr(
        tv_encode,
        "_jumps",
        lambda *a: "".join(jumps(*a).splitlines(True)[: 1 + 3 * listed]),
    )
    clip = out / "L'été d'un 'film'.mp4"
    clip.parent.mkdir(parents=True, exist_ok=True)
    make_clip(clip)
    downloaded.invalidate()

    resp = _strip_of(client, clip.name)
    assert resp.status_code == 200
    assert resp.headers["cache-control"] == "public, max-age=86400"
    pixels = subprocess.run(
        [ff, "-loglevel", "error", "-i", "-", "-vf", "crop=3200:180,scale=10:1"]
        + ["-pix_fmt", "rgb24", "-f", "rawvideo", "-"],
        input=resp.content,
        capture_output=True,
        check=True,
    ).stdout
    first, fifth, last = (pixels[3 * k : 3 * k + 3] for k in (0, 4, 9))
    assert [max(range(3), key=c.__getitem__) for c in (first, fifth, last)] == [0, 1, 2]


def test_a_card_scrolled_away_before_its_turn_is_passed_over(monkeypatch):
    from pathlib import Path

    from sestudio import tv_encode
    from sestudio.web.routes import downloaded as route

    made = []
    monkeypatch.setattr(tv_encode, "make_frames", lambda _f, key: made.append(key))
    now = time.monotonic()
    monkeypatch.setattr(
        route, "_FRAMES_ASKED", {"seen": now, "left": now - route._FRAMES_FORGOTTEN - 1}
    )
    for key in ("left", "seen"):
        route._make_frames(Path(key), key)
    assert made == ["seen"]


def test_a_file_without_frames_says_so_and_is_not_tried_again(client, out, monkeypatch):
    from sestudio import lengths, tv_encode

    _write(out / "Broken.mp4")
    downloaded.invalidate()
    monkeypatch.setattr(lengths, "of", lambda *_: 60.0)
    runs = []
    real = tv_encode.subprocess.run
    monkeypatch.setattr(
        tv_encode.subprocess, "run", lambda *a, **k: runs.append(1) or real(*a, **k)
    )
    resp = _strip_of(client, "Broken.mp4")
    assert (resp.status_code, resp.content) == (204, b"")
    tried = len(runs)
    assert _strip_of(client, "Broken.mp4").status_code == 204
    assert len(runs) == tried > 0


def test_frames_are_not_asked_of_a_file_elsewhere_nor_of_a_name_with_a_line_break(
    tmp_path,
):
    from pathlib import PurePosixPath

    from sestudio import tv_encode

    assert tv_encode.no_frames(PurePosixPath("/nas/x.mp4"), "nas:x.mp4")
    assert tv_encode.no_frames(tmp_path / "x\nfile y.mp4", "x\nfile y.mp4")


def test_frames_refuse_traversal(client):
    resp = client.get("/api/downloaded/frames", params={"path": "../../etc/passwd"})
    assert resp.status_code == 403
