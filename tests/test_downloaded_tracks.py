"""Reading a stored file's audio and subtitle tracks.

The parser reads ffmpeg's human-readable report (there is no ffprobe beside the
bundled binary), so its input is fixed here as literal output: a change in that
format is exactly the thing that would silently empty every track menu.
"""

from __future__ import annotations

import subprocess
from pathlib import Path

import pytest

from tests.conftest import encode
from sestudio import downloaded
from sestudio import hls_encode
from sestudio import tv_encode

_PROBE = hls_encode.h264_encoder.__wrapped__


@pytest.fixture(autouse=True)
def _cpu_encoder(monkeypatch):
    # No GPU probe in tests: it would run, or fake, a real ffmpeg.
    monkeypatch.setattr(hls_encode, "h264_encoder", lambda: "libx264")


# An MKV as ffmpeg describes one: named tracks, two languages, forced subtitles.
# This is the shape a multi-audio release actually arrives in.
_MKV_REPORT = """\
Input #0, matroska,webm, from 'ep.mkv':
  Metadata:
    title           : Some Release Name
  Duration: 00:23:40.10, start: 0.000000, bitrate: 2937 kb/s
  Stream #0:0: Video: h264 (High), yuv420p(progressive), 1920x1080, 23.98 fps
    Metadata:
      title           : Video Track
  Stream #0:1(fre): Audio: aac (LC), 48000 Hz, stereo, fltp (default)
    Metadata:
      title           : Français VF
  Stream #0:2(jpn): Audio: ac3, 48000 Hz, 5.1, fltp
    Metadata:
      title           : Japonais VO
  Stream #0:3(fre): Subtitle: subrip (default)
    Metadata:
      title           : Complet
  Stream #0:4(fre): Subtitle: hdmv_pgs_subtitle
    Metadata:
      title           : Forcés
"""


def _tracks():
    return downloaded._parse_streams(_MKV_REPORT)


def test_audio_tracks_are_indexed_for_ffmpeg_not_by_stream_number():
    """`-map 0:a:N` counts audio streams only; the video stream must not shift it."""
    audio = _tracks().audio

    assert [a.index for a in audio] == [0, 1]
    assert [a.codec for a in audio] == ["aac", "ac3"]


def test_track_names_and_languages_are_read():
    audio = _tracks().audio

    assert [a.lang for a in audio] == ["fre", "jpn"]
    assert [a.label for a in audio] == ["Français VF", "Japonais VO"]
    # Exactly one default, and it is the one ffmpeg marked.
    assert [a.default for a in audio] == [True, False]


def test_the_containers_own_title_is_not_taken_for_a_track():
    """A file-level `title` precedes every stream; attributing it to the first
    track would name the French audio after the release."""
    assert _tracks().audio[0].label != "Some Release Name"


def test_a_video_tracks_title_does_not_leak_onto_the_first_audio_track():
    """Titles follow the stream they belong to, so the parser has to close one
    stream before the next — otherwise every label is off by one."""
    assert _tracks().audio[0].label == "Français VF"


def test_picture_subtitles_are_reported_but_marked_untranslatable():
    """PGS is an image. It is listed so the reason is knowable, and flagged so
    nothing offers a WebVTT that could never be produced."""
    subs = _tracks().subtitles

    assert [s.codec for s in subs] == ["subrip", "hdmv_pgs_subtitle"]
    assert [s.text for s in subs] == [True, False]


def test_missing_language_is_empty_rather_than_und():
    """`und` is a muxer saying it does not know; offering it as a language would
    put "UND" in a menu."""
    report = "  Stream #0:1(und): Audio: aac (LC), 48000 Hz, stereo\n"

    track = downloaded._parse_streams(report).audio[0]

    assert track.lang == ""
    # With no language and no title, the position is all that is left to show.
    assert track.label == "Track 1"


def test_a_file_with_one_audio_track_and_no_subtitles_reports_just_that():
    report = (
        "  Stream #0:0: Video: h264 (High), yuv420p, 864x488\n"
        "  Stream #0:1: Audio: aac (LC), 44100 Hz, stereo (default)\n"
    )

    tracks = downloaded._parse_streams(report)

    assert len(tracks.audio) == 1
    assert tracks.subtitles == []


def test_sidecar_subtitles_are_found_by_the_video_they_belong_to(tmp_path: Path):
    """The scan ignores subtitle files, so they are found from the video's stem —
    which is also what makes `<stem>.<lang>.vtt` the right thing to write."""
    video = tmp_path / "S01E04 - Accomplissement.mp4"
    video.write_bytes(b"x")
    (tmp_path / "S01E04 - Accomplissement.fr.vtt").write_text("WEBVTT\n")
    (tmp_path / "S01E04 - Accomplissement.en.vtt").write_text("WEBVTT\n")
    # Belongs to a different episode, and to no episode at all.
    (tmp_path / "S01E05 - Fuite.fr.vtt").write_text("WEBVTT\n")
    (tmp_path / "notes.txt").write_text("hello")

    found = downloaded.sidecar_subtitles(video)

    assert [lang for lang, _ in found] == ["en", "fr"]


def test_the_default_audio_track_builds_nothing(tmp_path: Path, monkeypatch):
    """Track 0 is the original file. Copying it would spend a minute and a
    gigabyte to produce something already on disk."""
    video = tmp_path / "ep.mkv"
    video.write_bytes(b"x")
    monkeypatch.setattr(
        downloaded,
        "tracks_of",
        lambda _f: downloaded.MediaTracks(
            audio=[
                downloaded.Track(0, "aac", "fra", "VF", True),
                downloaded.Track(1, "ac3", "jpn", "VO", False),
            ],
            subtitles=[],
        ),
    )
    # Would raise if it ever reached ffmpeg: nothing should be run for these.
    monkeypatch.setattr(
        downloaded.subprocess, "run", lambda *a, **k: pytest.fail("ran ffmpeg")
    )

    assert downloaded.alternate_audio(video, "ep.mkv", 0) is None
    assert downloaded.alternate_audio(video, "ep.mkv", 2) is None
    assert downloaded.alternate_audio(video, "ep.mkv", -1) is None


# --- what a browser will and will not open --------------------------------- #

# Real `ffmpeg -i` video lines, one per shape the parser has to survive: a bare
# codec, one with a profile, one with a profile and a tag, and a 10-bit encode.
VIDEO_LINES = {
    "xvid": "  Stream #0:0: Video: mpeg4 (Advanced Simple Profile) "
    "(XVID / 0x44495658), yuv420p, 720x408 [SAR 1:1 DAR 30:17], 1165 kb/s, 23.98 fps",
    "h264": "  Stream #0:0: Video: h264 (High), yuv420p(tv, bt709, progressive), "
    "1920x1036 [SAR 1:1 DAR 480:259], 25 fps, 25 tbr, 1k tbn (default)",
    "h264_tagged": "  Stream #0:0[0x1](und): Video: h264 (High) "
    "(avc1 / 0x31637661), yuv420p(tv, bt709, progressive), 864x488, 1058 kb/s",
    "hevc10": "  Stream #0:0: Video: hevc (Main 10), yuv420p10le(tv), 1920x1080, "
    "SAR 1:1 DAR 16:9, 23.98 fps, 23.98 tbr, 1k tbn (default)",
}


@pytest.mark.parametrize(
    ("line", "codec", "pix_fmt"),
    [
        (VIDEO_LINES["xvid"], "mpeg4", "yuv420p"),
        (VIDEO_LINES["h264"], "h264", "yuv420p"),
        (VIDEO_LINES["h264_tagged"], "h264", "yuv420p"),
        (VIDEO_LINES["hevc10"], "hevc", "yuv420p10le"),
    ],
)
def test_the_video_stream_is_read_with_its_pixel_format(line, codec, pix_fmt):
    """The pixel format matters as much as the codec: a 10-bit encode reports
    `h264` like any other and plays in no browser."""
    tracks = downloaded._parse_streams(line)

    assert (tracks.video, tracks.video_pix_fmt) == (codec, pix_fmt)


@pytest.mark.parametrize(
    ("name", "video", "audio", "playable"),
    [
        ("film.mp4", VIDEO_LINES["h264"], "aac", True),
        ("film.mkv", VIDEO_LINES["h264"], "aac", True),
        # The container alone is enough to rule it out: Chrome will not open an
        # AVI whatever is inside it.
        ("film.avi", VIDEO_LINES["h264"], "aac", False),
        ("film.ts", VIDEO_LINES["h264"], "aac", False),
        # Right container, wrong stream.
        ("film.mp4", VIDEO_LINES["xvid"], "aac", False),
        ("film.mp4", VIDEO_LINES["hevc10"], "aac", False),
        ("film.mp4", VIDEO_LINES["h264"], "ac3", False),
    ],
)
def test_browser_can_play_reads_container_and_streams(
    tmp_path: Path, monkeypatch, name, video, audio, playable
):
    file = tmp_path / name
    file.write_bytes(b"x")
    report = f"{video}\n  Stream #0:1(fre): Audio: {audio}, 48000 Hz, stereo\n"
    monkeypatch.setattr(
        downloaded, "tracks_of", lambda _f: downloaded._parse_streams(report)
    )

    assert downloaded.browser_can_play(file) is playable


def test_a_file_with_no_audio_is_still_playable(tmp_path: Path, monkeypatch):
    """A silent rip has no audio track to disqualify it, and `tracks.audio[0]`
    would raise on the way to finding that out."""
    file = tmp_path / "silent.mp4"
    file.write_bytes(b"x")
    monkeypatch.setattr(
        downloaded,
        "tracks_of",
        lambda _f: downloaded._parse_streams(VIDEO_LINES["h264"]),
    )

    assert downloaded.browser_can_play(file) is True


# --- transcoded on the way out --------------------------------------------- #


def test_the_playlist_covers_the_whole_film(tmp_path: Path, monkeypatch):
    """Every segment is listed up front, which is what lets the player seek
    anywhere before a frame of it has been encoded."""
    file = tmp_path / "film.avi"
    file.write_bytes(b"x")
    monkeypatch.setattr(downloaded, "duration_of", lambda _f: 9006.99)

    durations = hls_encode.hls_segment_durations(file)

    assert durations is not None
    assert len(durations) == 1502
    assert durations[0] == hls_encode.HLS_SEGMENT_SECONDS
    # The remainder, not a full segment padded out past the end of the film.
    assert round(durations[-1], 2) == 0.99
    assert round(sum(durations), 2) == 9006.99


def test_no_playlist_without_a_duration(tmp_path: Path, monkeypatch):
    """Nothing can be listed for a file whose length is unknown, and claiming a
    length would put a scrub bar over a film that ends somewhere else."""
    file = tmp_path / "film.avi"
    file.write_bytes(b"x")
    monkeypatch.setattr(downloaded, "duration_of", lambda _f: None)

    assert hls_encode.hls_segment_durations(file) is None


def test_a_segment_is_encoded_for_its_own_place_in_the_film(
    tmp_path: Path, monkeypatch
):
    file = tmp_path / "film.avi"
    file.write_bytes(b"x")
    monkeypatch.setattr(downloaded, "duration_of", lambda _f: 600.0)
    monkeypatch.setattr(hls_encode, "_hls_dir", lambda: tmp_path / "hls")
    monkeypatch.setattr(
        downloaded, "tracks_of", lambda _f: downloaded.MediaTracks([], [])
    )
    monkeypatch.setattr(hls_encode, "_drops_packets", lambda: False)
    monkeypatch.setattr(hls_encode, "ffmpeg_binary", lambda: "ffmpeg")
    commands: list[list[str]] = []

    def fake_run(command, **_kwargs):
        commands.append(command)
        Path(command[-1]).write_bytes(b"segment")
        return subprocess.CompletedProcess(command, 0)

    monkeypatch.setattr(downloaded.subprocess, "run", fake_run)

    out = hls_encode.hls_segment(file, "film.avi", 10, audio=1)

    assert out is not None and out.read_bytes() == b"segment"
    command = commands[0]
    # Seeks to its own start, runs one segment long, and is stamped with where
    # it sits so the player stitches the segments into one timeline.
    assert command[command.index("-ss") + 1] == "60.000"
    assert command[command.index("-t") + 1] == "6.000"
    assert command[command.index("-output_ts_offset") + 1] == "60.000"
    # The wanted audio track, optional so a file without one still yields video.
    assert "0:a:1?" in command
    # Output a browser will take: 8-bit, no B-frames, stereo.
    assert command[command.index("-pix_fmt") + 1] == "yuv420p"
    assert command[command.index("-bf") + 1] == "0"
    assert command[command.index("-ac") + 1] == "2"

    # Built once; asking again is served from disk without running ffmpeg.
    assert hls_encode.hls_segment(file, "film.avi", 10, audio=1) == out
    assert len(commands) == 1


def test_the_frame_size_is_read_from_the_video_line():
    """The ladder is cut below the source, so it has to know how big that is."""
    tracks = _tracks()

    assert (tracks.video_width, tracks.video_height) == (1920, 1080)


def test_a_lighter_rung_is_scaled_and_capped(tmp_path: Path, monkeypatch):
    file = tmp_path / "film.mkv"
    file.write_bytes(b"x")
    monkeypatch.setattr(downloaded, "duration_of", lambda _f: 600.0)
    monkeypatch.setattr(downloaded, "tracks_of", lambda _f: _tracks())
    monkeypatch.setattr(hls_encode, "_hls_dir", lambda: tmp_path / "hls")
    monkeypatch.setattr(hls_encode, "_drops_packets", lambda: False)
    monkeypatch.setattr(hls_encode, "ffmpeg_binary", lambda: "ffmpeg")
    commands: list[list[str]] = []

    def fake_run(command, **_kwargs):
        commands.append(command)
        Path(command[-1]).write_bytes(b"segment")
        return subprocess.CompletedProcess(command, 0)

    monkeypatch.setattr(downloaded.subprocess, "run", fake_run)

    light = hls_encode.hls_segment(file, "film.mkv", 10, rung=360)
    source = hls_encode.hls_segment(file, "film.mkv", 10)

    command = commands[0]
    assert command[command.index("-vf") + 1] == "scale=-2:360"
    # The cap is what holds on a slow link; quality alone would not.
    assert command[command.index("-maxrate") + 1] == "700k"
    assert command[command.index("-b:a") + 1] == "96k"
    # The source rung is the encode there was before rungs existed.
    assert "-vf" not in commands[1] and "-maxrate" not in commands[1]
    # Cached apart, so one rung never answers for another.
    assert light != source


def test_no_rung_scales_the_picture_up(tmp_path: Path, monkeypatch):
    file = tmp_path / "film.mkv"
    file.write_bytes(b"x")
    monkeypatch.setattr(downloaded, "duration_of", lambda _f: 600.0)
    monkeypatch.setattr(downloaded, "tracks_of", lambda _f: _tracks())
    monkeypatch.setattr(
        downloaded.subprocess, "run", lambda *a, **k: pytest.fail("ran ffmpeg")
    )

    assert hls_encode.hls_segment(file, "film.mkv", 0, rung=1440) is None
    assert hls_encode.hls_segment(file, "film.mkv", 0, rung=1080) is None
    assert hls_encode.hls_segment(file, "film.mkv", 0, rung=555) is None


def test_qsv_caps_in_its_bitrate_mode():
    """QSV's constant-quality mode ignores a cap, so a capped rung leaves it."""
    args = hls_encode._h264_args("h264_qsv", 23, 2500)

    assert "-global_quality" not in args
    assert args[args.index("-b:v") + 1] == "2500k"


def test_nvenc_looks_ahead_so_segments_join_without_a_jump():
    args = hls_encode._h264_args("h264_nvenc", 23, 2500)

    assert args[args.index("-rc-lookahead") + 1] == "8"
    assert args[args.index("-maxrate") + 1] == "2500k"


def test_a_tv_rung_is_a_smaller_frame_at_its_bitrate():
    command = tv_encode.tv_stream_command(Path("film.mkv"), 0.0, 0, None, False, 480)

    graph = command[command.index("-filter_complex") + 1]
    assert "scale=854:480:" in graph and "pad=854:480:" in graph
    assert command[command.index("-maxrate") + 1] == "1200k"
    # Without a rung a TV gets 1080p, uncapped, whatever the source is.
    best = tv_encode.tv_stream_command(Path("film.mkv"), 0.0, 0, None, False)
    assert "pad=1920:1080:" in best[best.index("-filter_complex") + 1]
    assert "-maxrate" not in best
    # A rung above that is its own frame, for a source that big.
    big = tv_encode.tv_stream_command(Path("film.mkv"), 0.0, 0, None, False, 1440)
    assert "pad=2560:1440:" in big[big.index("-filter_complex") + 1]
    assert big[big.index("-maxrate") + 1] == "9000k"


def test_there_is_no_segment_past_the_end(tmp_path: Path, monkeypatch):
    file = tmp_path / "film.avi"
    file.write_bytes(b"x")
    monkeypatch.setattr(downloaded, "duration_of", lambda _f: 60.0)
    monkeypatch.setattr(
        downloaded.subprocess, "run", lambda *a, **k: pytest.fail("ran ffmpeg")
    )

    assert hls_encode.hls_segment(file, "film.avi", 10) is None
    assert hls_encode.hls_segment(file, "film.avi", -1) is None


def test_a_first_track_no_browser_plays_is_rebuilt(tmp_path: Path, monkeypatch):
    """A rip whose only audio is AC-3 played picture and no sound: track 0 was
    always "the original file". It is re-encoded like any other track now."""
    video = tmp_path / "film.mkv"
    video.write_bytes(b"x")
    monkeypatch.setattr(
        downloaded,
        "tracks_of",
        lambda _f: downloaded.MediaTracks(
            audio=[downloaded.Track(0, "ac3", "fra", "", True)], subtitles=[]
        ),
    )
    monkeypatch.setattr(downloaded, "_audio_dir", lambda: tmp_path / "audio")
    monkeypatch.setattr(downloaded, "ffmpeg_binary", lambda: "ffmpeg")
    commands: list[list[str]] = []

    def fake_run(command, **_kwargs):
        commands.append(command)
        Path(command[-1]).write_bytes(b"mp4")
        return subprocess.CompletedProcess(command, 0)

    monkeypatch.setattr(downloaded.subprocess, "run", fake_run)

    out = downloaded.alternate_audio(video, "film.mkv", 0)

    assert out is not None and out.read_bytes() == b"mp4"
    assert commands[0][commands[0].index("-c:a") + 1] == "aac"
    # Made once: from here on it is served from the cache.
    assert downloaded.alternate_audio(video, "film.mkv", 0) == out
    assert len(commands) == 1


def test_a_stem_with_glob_characters_is_matched_literally(tmp_path: Path):
    """Titles contain brackets. Unescaped, `[HD]` is a character class and the
    file's own subtitles stop being found."""
    video = tmp_path / "Ep [HD] (1080p).mp4"
    video.write_bytes(b"x")
    (tmp_path / "Ep [HD] (1080p).fr.vtt").write_text("WEBVTT\n")

    assert [lang for lang, _ in downloaded.sidecar_subtitles(video)] == ["fr"]


def test_a_pq_transfer_reads_as_hdr():
    report = (
        "  Stream #0:0: Video: hevc (Main 10), yuv420p10le(tv, bt2020nc/bt2020/"
        "smpte2084), 3840x2144, 59.94 fps\n"
    )
    assert downloaded._parse_streams(report).video_hdr
    assert not downloaded._parse_streams(_MKV_REPORT).video_hdr


def test_filter_value_survives_both_unescapes():
    # Graph level, then option level: `\\:` → `\:` → `:`.
    assert tv_encode._filter_value("R:/Films/L'x[1].mkv") == (
        "R\\\\:/Films/L\\\\\\'x\\[1\\].mkv"
    )


def test_tv_stream_overlays_a_picture_subtitle_from_a_second_read(monkeypatch):
    monkeypatch.setattr(tv_encode, "ffmpeg_binary", lambda: "ffmpeg")
    pgs = downloaded.Track(
        index=5,
        codec="hdmv_pgs_subtitle",
        lang="fre",
        title="",
        default=False,
        text=False,
    )
    command = tv_encode.tv_stream_command(Path("film.mkv"), 600.0, 1, pgs, hdr=True)
    assert command.count("-i") == 2
    graph = command[command.index("-filter_complex") + 1]
    assert "[1:s:5]" in graph and "overlay" in graph and "tonemap" in graph
    assert command[command.index("-output_ts_offset") + 1] == "600.000"
    assert "0:a:1?" in command


def test_tv_stream_renders_a_text_subtitle_on_the_films_clock(monkeypatch):
    monkeypatch.setattr(tv_encode, "ffmpeg_binary", lambda: "ffmpeg")
    srt = downloaded.Track(index=2, codec="subrip", lang="fre", title="", default=False)
    command = tv_encode.tv_stream_command(Path("film.mkv"), 90.0, 0, srt, hdr=False)
    graph = command[command.index("-filter_complex") + 1]
    assert command.count("-i") == 1
    assert "setpts=PTS+90.000/TB" in graph and ":si=2" in graph
    assert "tonemap" not in graph


def test_the_first_gpu_encoder_that_encodes_is_used(monkeypatch):
    monkeypatch.setattr(hls_encode, "ffmpeg_binary", lambda: "ffmpeg")
    tried: list[str] = []

    def fake_run(command, **_kwargs):
        encoder = command[command.index("-c:v") + 1]
        tried.append(encoder)
        # NVENC is listed but there is no NVIDIA card; Intel QSV works.
        return subprocess.CompletedProcess(command, encoder != "h264_qsv")

    monkeypatch.setattr(downloaded.subprocess, "run", fake_run)
    assert _PROBE() == "h264_qsv"
    assert tried == ["h264_nvenc", "h264_qsv"]


def test_no_working_gpu_encoder_falls_back_to_libx264(monkeypatch):
    monkeypatch.setattr(hls_encode, "ffmpeg_binary", lambda: "ffmpeg")

    def fake_run(command, **_kwargs):
        raise OSError("no device")

    monkeypatch.setattr(downloaded.subprocess, "run", fake_run)
    assert _PROBE() == "libx264"


def test_the_tv_stream_encodes_with_the_detected_gpu(monkeypatch):
    monkeypatch.setattr(tv_encode, "ffmpeg_binary", lambda: "ffmpeg")
    monkeypatch.setattr(hls_encode, "h264_encoder", lambda: "h264_nvenc")
    command = tv_encode.tv_stream_command(Path("film.mkv"), 0.0, 0, None, hdr=False)
    assert command[command.index("-c:v") + 1] == "h264_nvenc"
    assert command[command.index("-cq") + 1] == "21"


# An HLS master as ffmpeg reports it: one program per variant, the smallest
# listed first, each with its own audio.
_MASTER_REPORT = """\
Input #0, hls, from 'http://127.0.0.1:8080/api/stream/proxy?token=x':
  Duration: 00:42:10.50, start: 1.400000, bitrate: 0 kb/s
  Program 0
    Metadata:
      variant_bitrate : 800000
  Stream #0:0: Video: h264 (Main) ([27][0][0][0] / 0x001B), yuv420p(tv, bt709), 640x360, 25 fps
  Stream #0:1: Audio: aac (LC) ([15][0][0][0] / 0x000F), 48000 Hz, stereo, fltp
  Program 1
    Metadata:
      variant_bitrate : 5000000
  Stream #0:2: Video: h264 (High) ([27][0][0][0] / 0x001B), yuv420p(tv, bt709), 1920x1080, 25 fps
  Stream #0:3: Audio: aac (LC) ([15][0][0][0] / 0x000F), 48000 Hz, stereo, fltp
"""


def test_a_stream_is_read_at_its_best_variant():
    """The first variant is often the smallest; encoding from it would send the
    browser 360p as the "source"."""
    probe = downloaded._parse_stream_probe(_MASTER_REPORT, hls=True)

    assert probe is not None
    assert (probe.width, probe.height) == (1920, 1080)
    assert round(probe.duration, 1) == 2530.5
    # Its own audio, not the small variant's, so only one variant is fetched.
    assert (probe.video, probe.audio) == (1, 1)


def test_a_live_stream_is_read_with_no_length():
    """ffmpeg has no duration for a live stream: a TV still gets it."""
    probe = downloaded._parse_stream_probe(
        _MASTER_REPORT.replace("Duration: 00:42:10.50", "Duration: N/A"), hls=True
    )

    assert probe is not None
    assert probe.duration == 0
    assert probe.height == 1080


def test_a_stream_segment_reads_through_the_proxy_at_the_best_variant(
    tmp_path: Path, monkeypatch
):
    probe = downloaded._parse_stream_probe(_MASTER_REPORT, hls=True)
    monkeypatch.setattr(downloaded, "probe_stream", lambda url, hls: probe)
    monkeypatch.setattr(downloaded, "_extension_picky", lambda: True)
    monkeypatch.setattr(hls_encode, "_hls_dir", lambda: tmp_path / "hls")
    monkeypatch.setattr(hls_encode, "_drops_packets", lambda: False)
    monkeypatch.setattr(hls_encode, "ffmpeg_binary", lambda: "ffmpeg")
    monkeypatch.setattr(hls_encode, "_near", lambda *_: None)  # not fragmented MP4
    commands: list[list[str]] = []

    def fake_run(command, **_kwargs):
        commands.append(command)
        Path(command[-1]).write_bytes(b"segment")
        return subprocess.CompletedProcess(command, 0)

    monkeypatch.setattr(downloaded.subprocess, "run", fake_run)

    url = "http://127.0.0.1:8080/api/stream/proxy?token=x"
    assert hls_encode.stream_segment(url, 3, 480, hls=True) is not None

    command = commands[0]
    opened = command.index("-i")
    assert command[opened + 1] == url
    # Read from 10 s before and cut at 18 s after decoding: sought straight to
    # 18 s, ffmpeg opens the stream at the provider's next keyframe, seconds
    # late, and the TV jumps over the hole.
    assert command[command.index("-ss") + 1] == "8.000"
    assert command.index("-ss") < opened
    assert command[opened + 2 : opened + 4] == ["-ss", "10.000"]
    # Proxied segment URLs carry no file extension for ffmpeg 7.1+ to check.
    assert command[command.index("-extension_picky") + 1] == "0"
    assert ["-map", "0:v:1", "-map", "0:a:1?"] == command[
        command.index("-map") : command.index("-map") + 4
    ]
    # The first is read from the start, not sought to 0: on a stream whose clock
    # starts past zero that seek throws its video and audio seconds apart.
    hls_encode.stream_segment(url, 0, 0, hls=True)
    assert "-ss" not in commands[1]
    # One sought inside the lead reads from the start and cuts at its time.
    hls_encode.stream_segment(url, 1, 0, hls=True)
    assert commands[2][commands[2].index("-ss") + 1] == "6.000"
    assert commands[2].index("-ss") > commands[2].index("-i")
    # An mp4 seeks to the keyframe before, exactly: sought straight there.
    hls_encode.stream_segment(url, 3, 0, hls=False)
    assert commands[3][commands[3].index("-ss") + 1] == "18.000"
    assert commands[3].count("-ss") == 1
    assert hls_encode.stream_segment(url, 999, 0, hls=True) is None
    assert hls_encode.stream_segment(url, 0, 1080, hls=True) is None


def _serve(monkeypatch, pages: dict[str, str]) -> None:
    client = hls_encode.httpx.Client
    answer = hls_encode.httpx.MockTransport(
        lambda request: hls_encode.httpx.Response(200, text=pages[request.url.path])
    )
    monkeypatch.setattr(
        hls_encode.httpx, "Client", lambda **_: client(transport=answer)
    )


def _media(seconds: float, count: int, name: str, head: str = "") -> str:
    pieces = "".join(f"#EXTINF:{seconds},\n{name}{i}\n" for i in range(count))
    return f"#EXTM3U\n{head}{pieces}#EXT-X-ENDLIST\n"


def test_fragmented_mp4_is_cut_from_its_own_pieces_not_sought(tmp_path, monkeypatch):
    """ffmpeg never finds where it seeks to in these (Twitch, YouTube) and reads
    the whole video: no AI frames, and nothing else built meanwhile."""
    head = '#EXT-X-MAP:URI="init"\n'
    _serve(
        monkeypatch,
        {
            "/m": "#EXTM3U\n"
            '#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="a",NAME="fr",URI="/a"\n'
            '#EXT-X-STREAM-INF:BANDWIDTH=1,AUDIO="a"\n/v\n',
            "/v": _media(10, 20, "v", head),
            "/a": _media(4, 50, "a"),  # as YouTube's, not fragmented
        },
    )

    near = hls_encode._near("http://host/m", 24.0, 6.0, tmp_path)

    # Picture from 20 s, sound from 20 s (a second kept on each side).
    assert near == (tmp_path / "master.m3u8", 4.0)
    assert near[0].read_text().splitlines()[1:] == [
        '#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="a",NAME="fr",URI="0.m3u8"',
        '#EXT-X-STREAM-INF:BANDWIDTH=1,AUDIO="a"',
        "1.m3u8",
    ]
    picture = (tmp_path / "1.m3u8").read_text()
    assert [x for x in picture.splitlines() if x.startswith("http")] == [
        "http://host/v2",
        "http://host/v3",
    ]
    assert picture.count('#EXT-X-MAP:URI="http://host/init"') == 1

    monkeypatch.undo()
    _serve(monkeypatch, {"/v": _media(10, 20, "v")})
    assert hls_encode._near("http://host/v", 24.0, 6.0, tmp_path) is None


def test_segments_and_audio_copies_share_one_budget_and_the_new_file_stays(
    monkeypatch, tmp_path
):
    """Oldest go first across both folders, down to 90%; the file just made is
    kept even when it alone is over budget. Clearing empties both."""
    import os

    monkeypatch.setattr(hls_encode, "_hls_dir", lambda: tmp_path / "hls")
    monkeypatch.setattr(downloaded, "_audio_dir", lambda: tmp_path / "audio")
    monkeypatch.setattr(hls_encode, "_video_cache_bytes", lambda: 100)
    (tmp_path / "hls").mkdir()
    (tmp_path / "audio").mkdir()
    files = [
        tmp_path / "hls" / "old.ts",
        tmp_path / "audio" / "mid.mp4",
        tmp_path / "hls" / "new.ts",
    ]
    for age, f in enumerate(files):
        f.write_bytes(b"x" * 40)
        os.utime(f, (age, age))
    hls_encode._prune_video_cache(keep=files[2])
    assert [f.exists() for f in files] == [False, True, True]  # 120 -> 80

    huge = tmp_path / "audio" / "film.mp4"
    huge.write_bytes(b"x" * 500)
    hls_encode._prune_video_cache(keep=huge)
    assert huge.exists() and not files[1].exists() and not files[2].exists()

    assert hls_encode.video_cache_size() == 500
    assert hls_encode.clear_video_cache() == 500
    assert hls_encode.video_cache_size() == 0


def test_a_wav_is_never_cast_as_it_is(tmp_path: Path):
    """Few TVs take a raw wav, so casting one goes through the encode to MPEG-TS."""
    file = tmp_path / "take.wav"
    file.write_bytes(b"x")
    assert downloaded.browser_can_play(file) is False


@pytest.mark.slow
def test_segments_encoded_apart_join_without_too_much_or_too_little_sound(
    tmp_path: Path, monkeypatch
):
    """Each had 37 ms too much: a player joining them end to end fell behind."""
    film = tmp_path / "film.mkv"
    sine = "sine=440:r=44100:d=15"
    encode(
        film,
        *("-f", "lavfi", "-i", "color=red:s=64x36:r=25:d=15"),
        *("-f", "lavfi", "-i", sine, "-c:a", "flac"),
    )
    monkeypatch.setattr(hls_encode, "_hls_dir", lambda: tmp_path / "hls")
    end = 0.0
    for index, seconds in enumerate((6, 6, 3)):
        piece = hls_encode.hls_segment(film, "film.mkv", index)
        assert piece is not None
        sound = downloaded._packet_times([], str(piece), "0:a:0")
        picture = downloaded._packet_times([], str(piece), "0:v:0")
        assert sound[0] == pytest.approx(end, abs=0.001)
        assert picture[0] == pytest.approx(index * 6, abs=0.001)
        # The last is where the last frame ends.
        assert len(picture) - 1 == seconds * 25
        end = sound[0] + (len(sound) - 1) * 1024 / 48000
    assert end == pytest.approx(15, abs=0.03)


def test_a_video_without_sound_still_makes_a_segment(tmp_path: Path, monkeypatch):
    film = tmp_path / "film.mkv"
    encode(film, "-f", "lavfi", "-i", "color=red:s=64x36:r=5:d=7")
    monkeypatch.setattr(hls_encode, "_hls_dir", lambda: tmp_path / "hls")
    assert hls_encode.hls_segment(film, "film.mkv", 1) is not None
