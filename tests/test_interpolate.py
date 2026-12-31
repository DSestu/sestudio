"""Which frames AI draws, and where, when the frame rate goes up.

The model itself is faked: what matters here is the timing — which output
frames are the source's own, which are drawn and at what point between two —
and that a cut is never drawn across.
"""

from __future__ import annotations

import subprocess
from pathlib import Path

import httpx
import numpy as np
import pytest

from sestudio import downloaded, interpolate
from sestudio import hls_encode
from sestudio.config import AppConfig


def _frames(values: list[int]) -> list[np.ndarray]:
    return [np.full((4, 4, 3), v, dtype=np.uint8) for v in values]


@pytest.fixture()
def drawn(monkeypatch) -> list[tuple[int, int, float]]:
    """Each call to the model, as (left value, right value, time point)."""
    calls: list[tuple[int, int, float]] = []

    def fake(a, b, t):
        calls.append((int(a[0, 0, 0]), int(b[0, 0, 0]), round(t, 3)))
        return np.full_like(a, 255)

    monkeypatch.setattr(interpolate, "interpolate", fake)
    return calls


def test_doubling_draws_one_frame_halfway_between_each_pair(drawn):
    out = list(interpolate.frames_at(iter(_frames([10, 20, 30])), 24, 48, 4))

    assert [int(f[0, 0, 0]) for f in out] == [10, 255, 20, 255]
    assert drawn == [(10, 20, 0.5), (20, 30, 0.5)]


def test_24_to_60_draws_at_two_fifths_steps(drawn):
    out = list(interpolate.frames_at(iter(_frames([0, 10, 20, 30])), 24, 60, 5))

    assert len(out) == 5
    # Output k sits at k * 24/60 = 0.4 k on the source's clock.
    assert drawn == [(0, 10, 0.4), (0, 10, 0.8), (10, 20, 0.2), (10, 20, 0.6)]


def test_a_cut_repeats_the_frame_before_it_instead_of_a_ghost(drawn):
    out = list(interpolate.frames_at(iter(_frames([0, 200])), 24, 48, 2))

    assert [int(f[0, 0, 0]) for f in out] == [0, 0]
    assert drawn == []


def test_a_cut_between_similar_shots_is_caught_by_its_jump(drawn):
    """Under the absolute threshold, but ten times the motion just before."""
    out = list(interpolate.frames_at(iter(_frames([0, 2, 4, 6, 26])), 24, 48, 8))

    assert [int(f[0, 0, 0]) for f in out][-2:] == [6, 6]
    assert (6, 26, 0.5) not in drawn


def test_fast_motion_is_still_drawn_across(drawn):
    list(interpolate.frames_at(iter(_frames([0, 20, 40, 60, 80])), 24, 48, 8))

    assert len(drawn) == 4


def test_the_last_frame_repeats_when_the_source_runs_out(drawn):
    out = list(interpolate.frames_at(iter(_frames([10, 20])), 24, 48, 4))

    assert [int(f[0, 0, 0]) for f in out] == [10, 255, 20, 20]


def test_output_ends_with_the_source_however_many_were_asked_for(drawn):
    """A TV stream asks for frames without end; it must still finish."""
    out = list(interpolate.frames_at(iter(_frames([10, 20])), 24, 48, 10**9))

    assert len(out) == 4


def test_a_drawing_held_on_twos_is_drawn_across_as_one(drawn):
    """Anime: each drawing shown twice (and close enough not to be a cut). With a hold of 2 the in-betweens span
    both frames, instead of repeating the drawing then jumping."""
    out = list(interpolate.frames_at(iter(_frames([0, 0, 30, 30, 31])), 24, 48, 8, 2))

    assert len(out) == 8
    assert drawn == [(0, 30, 0.25), (0, 30, 0.5), (0, 30, 0.75)] + [
        (30, 31, t) for t in (0.25, 0.5, 0.75)
    ]


def test_without_a_hold_repeats_stay_as_they_were(drawn):
    out = list(interpolate.frames_at(iter(_frames([0, 0, 10])), 24, 48, 4))

    assert [int(f[0, 0, 0]) for f in out] == [0, 0, 0, 255]
    assert drawn == [(0, 10, 0.5)]


def test_a_still_picture_is_repeated_not_redrawn(drawn):
    """RIFE between two copies of a picture draws it softer: the lines would
    pulse with each source frame. Compression noise (under _STILL) is a copy."""
    frames = _frames([50, 50, 50])
    frames[1][0, 0, 0] = 51
    out = list(interpolate.frames_at(iter(frames), 24, 120, 10))

    assert drawn == []
    assert all(f is frames[0] for f in out[:5])


def _dot(values: list[int], still: int = 50) -> list[np.ndarray]:
    """Frames of which only a square of 16 px changes, in 256."""
    frames = [np.full((256, 256, 3), still, dtype=np.uint8) for _ in values]
    for frame, value in zip(frames, values, strict=True):
        frame[64:80, 64:80] = value
    return frames


@pytest.mark.parametrize("hold", [0, 4])
def test_a_small_movement_is_drawn_not_held(drawn, hold):
    """Held, each frame would freeze and then jump, which shows once the video is
    slowed down."""
    frames = _dot([50 + 30 * k for k in range(7)])
    assert interpolate._differ(frames[0], frames[1]) < interpolate._HELD
    out = list(interpolate.frames_at(iter(frames), 60, 600, 60, hold))

    assert len(out) == 60
    assert len(drawn) == 54  # all but the source's own six


def test_a_small_movement_shown_twice_is_drawn_across_as_one(drawn):
    frames = _dot([50, 80, 110, 110, 140, 170])
    out = list(interpolate.frames_at(iter(frames), 60, 120, 10, 4))

    assert len(out) == 10
    assert len(drawn) == 6  # one between each pair, three across the one held


def test_a_noisy_copy_after_a_large_change_is_still_a_copy(drawn):
    """A badly compressed copy differs somewhere, but little beside the drawings."""
    frames = _frames([0, 0, 30, 30, 60, 60, 90])
    frames = [np.repeat(np.repeat(f, 64, 0), 64, 1) for f in frames]
    frames[3][64:80, 64:80] += 30
    assert not interpolate._still(frames[2], frames[3])
    list(interpolate.frames_at(iter(frames), 24, 48, 12, 4))

    assert len(drawn) == 9  # three across each pair


def test_a_pause_longer_than_the_hold_stays_still(drawn):
    """Held four frames with a hold of 2: a pause, kept still, then moving
    from its last frame as without a hold."""
    out = list(interpolate.frames_at(iter(_frames([0, 0, 0, 0, 10])), 24, 48, 8, 2))

    assert len(out) == 8
    assert drawn == [(0, 10, 0.5)]


@pytest.mark.parametrize("hold, still", [(4, True), (8, False)])
def test_a_drawing_held_for_eight_frames_moves_only_with_a_hold_of_8(
    drawn, hold, still
):
    frames = _frames([0] * 8 + [30] * 2)
    out = list(interpolate.frames_at(iter(frames), 24, 48, 14, hold))

    assert len(out) == 14
    assert (drawn == []) is still


def test_a_drawing_started_before_the_segment_is_drawn_from_there(drawn):
    """The segment opens on the second frame of a drawing: the in-betweens
    carry on from where the last segment left off, not from the start."""
    out = list(
        interpolate.frames_at(iter(_frames([0, 30, 30])), 24, 48, 2, 2, _frames([0]))
    )

    assert len(out) == 2
    assert drawn == [(0, 30, 0.5), (0, 30, 0.75)]


def test_a_held_drawing_still_runs_to_the_end_of_the_source(drawn):
    out = list(interpolate.frames_at(iter(_frames([0, 0, 0])), 24, 48, 10**9, 3))

    assert len(out) == 6


def test_a_higher_rate_segment_is_drawn_from_the_source_rate_s_on_disk(
    tmp_path: Path, monkeypatch
):
    """Scaled down first, then drawn: from the segments at the source's rate,
    already at the quality sent, rather than from the source over again."""
    file = tmp_path / "film.mkv"
    file.write_bytes(b"x")
    tracks = downloaded.MediaTracks(
        audio=[], subtitles=[], video_width=1920, video_height=1080, video_fps=24.0
    )
    monkeypatch.setattr(downloaded, "tracks_of", lambda _f: tracks)
    monkeypatch.setattr(downloaded, "duration_of", lambda _f: 600.0)
    monkeypatch.setattr(hls_encode, "_hls_dir", lambda: tmp_path / "hls")
    monkeypatch.setattr(hls_encode, "ffmpeg_binary", lambda: "ffmpeg")
    monkeypatch.setattr(hls_encode, "_drops_packets", lambda: False)
    monkeypatch.setattr(hls_encode, "h264_encoder", lambda: "libx264")
    monkeypatch.setattr(interpolate, "status", lambda: {"gpu": True})
    monkeypatch.setattr(hls_encode, "load_config", lambda: AppConfig(ai_max_hold=0))
    asked: list[tuple[int, int, int]] = []

    def raw(_f, _r, index, audio=0, rung=0, fps=0):
        asked.append((index, rung, fps))
        path = tmp_path / f"raw{index}.ts"
        path.write_bytes(b"ts")
        return path

    monkeypatch.setattr(hls_encode, "hls_segment", raw)
    seen: dict = {}

    def fake_pipeline(
        decode, encode, width, height, src_fps, out_fps, count, timeout, **held
    ):
        seen.update(decode=decode, encode=encode, size=(width, height), count=count)
        seen.update(held)
        Path(encode[-1]).write_bytes(b"segment")
        return True

    monkeypatch.setattr(interpolate, "run_pipeline", fake_pipeline)
    # A film with non-square pixels, as its segments carry them.
    monkeypatch.setattr(hls_encode, "_sar_of", lambda _segment: "159/160")

    assert hls_encode.hls_drawn(file, "film.mkv", 2, audio=1, rung=720, fps=60)

    # This segment and the next, at 720p and the source's rate.
    assert asked == [(2, 720, 0), (3, 720, 0)]
    decode, encode = seen["decode"], seen["encode"]
    assert decode[decode.index("-i") + 1] == (
        f"concat:{tmp_path / 'raw2.ts'}|{tmp_path / 'raw3.ts'}"
    )
    assert seen["size"] == (1280, 720)
    # Two frames past the end, so the last ones have a right-hand side.
    assert decode[decode.index("-t") + 1] == f"{6 + 2 / 24:.3f}"
    assert seen["count"] == 360
    assert encode[encode.index("-framerate") + 1] == "60"
    # Their shape put back: raw frames carry none, and the picture would widen.
    assert encode[encode.index("-vf") + 1].endswith(",setsar=159/160")
    # The audio already made, copied.
    assert encode[encode.index("-c:a") + 1] == "copy"
    # At its place in the film, where that audio already is.
    assert "-copyts" in encode
    assert encode[encode.index("-itsoffset") + 1] == "12.000000"
    # Priced up for the extra frames: 2500k at sqrt(60/24).
    assert encode[encode.index("-maxrate") + 1] == "3952k"


def test_with_a_hold_the_segment_before_says_where_a_drawing_started(
    tmp_path: Path, monkeypatch
):
    """Anime mode: the last frames of the segment before are read, the next
    one is read further, and the result is cached apart from the plain one."""
    file = tmp_path / "film.mkv"
    file.write_bytes(b"x")
    tracks = downloaded.MediaTracks(
        audio=[], subtitles=[], video_width=1920, video_height=1080, video_fps=24.0
    )
    monkeypatch.setattr(downloaded, "tracks_of", lambda _f: tracks)
    monkeypatch.setattr(downloaded, "duration_of", lambda _f: 600.0)
    monkeypatch.setattr(hls_encode, "_hls_dir", lambda: tmp_path / "hls")
    monkeypatch.setattr(hls_encode, "ffmpeg_binary", lambda: "ffmpeg")
    monkeypatch.setattr(hls_encode, "_drops_packets", lambda: False)
    monkeypatch.setattr(hls_encode, "h264_encoder", lambda: "libx264")
    monkeypatch.setattr(hls_encode, "_sar_of", lambda _segment: None)
    monkeypatch.setattr(interpolate, "status", lambda: {"gpu": True})
    monkeypatch.setattr(hls_encode, "load_config", lambda: AppConfig(ai_max_hold=3))
    asked: list[int] = []

    def raw(_f, _r, index, audio=0, rung=0, fps=0):
        asked.append(index)
        path = tmp_path / f"raw{index}.ts"
        path.write_bytes(b"ts")
        return path

    monkeypatch.setattr(hls_encode, "hls_segment", raw)
    tails: list[tuple[Path, int]] = []

    def last_frames(segment, _size, count, _fps):
        tails.append((segment, count))
        return ["tail"]

    monkeypatch.setattr(hls_encode, "_last_frames", last_frames)
    seen: dict = {}

    def fake_pipeline(decode, encode, *_args, **held):
        seen.update(decode=decode, encode=encode, **held)
        Path(encode[-1]).write_bytes(b"segment")
        return True

    monkeypatch.setattr(interpolate, "run_pipeline", fake_pipeline)

    out = hls_encode.hls_drawn(file, "film.mkv", 2, rung=720, fps=60)

    assert out is not None and out.name.endswith("-f60-h3.ts")
    assert sorted(asked) == [1, 2, 3]
    assert tails == [(tmp_path / "raw1.ts", 3)]
    assert seen["hold"] == 3 and seen["before"] == ["tail"]
    # Three frames more past the end: a drawing held there ends within them.
    assert seen["decode"][seen["decode"].index("-t") + 1] == f"{6 + 5 / 24:.3f}"


def test_without_a_gpu_the_source_rate_is_sent(tmp_path: Path, monkeypatch):
    """A rate saved on another machine must not set the CPU drawing frames it
    cannot keep up with."""
    file = tmp_path / "film.mkv"
    file.write_bytes(b"x")
    tracks = downloaded.MediaTracks(
        audio=[], subtitles=[], video_width=1920, video_height=1080, video_fps=24.0
    )
    monkeypatch.setattr(downloaded, "tracks_of", lambda _f: tracks)
    monkeypatch.setattr(downloaded, "duration_of", lambda _f: 600.0)
    monkeypatch.setattr(hls_encode, "_hls_dir", lambda: tmp_path / "hls")
    monkeypatch.setattr(hls_encode, "ffmpeg_binary", lambda: "ffmpeg")
    monkeypatch.setattr(hls_encode, "_drops_packets", lambda: False)
    monkeypatch.setattr(hls_encode, "h264_encoder", lambda: "libx264")
    monkeypatch.setattr(interpolate, "status", lambda: {"gpu": False})
    monkeypatch.setattr(
        interpolate, "run_pipeline", lambda *a, **k: pytest.fail("drew on the CPU")
    )
    commands: list[list[str]] = []

    def fake_run(command, **_kwargs):
        commands.append(command)
        Path(command[-1]).write_bytes(b"segment")
        return subprocess.CompletedProcess(command, 0)

    monkeypatch.setattr(downloaded.subprocess, "run", fake_run)

    assert hls_encode.hls_drawn(file, "film.mkv", 2, fps=60) is None
    assert hls_encode.hls_segment(file, "film.mkv", 2, fps=60)
    assert "-vf" not in commands[0]


def test_a_lower_rate_only_drops_frames(tmp_path: Path, monkeypatch):
    file = tmp_path / "film.mkv"
    file.write_bytes(b"x")
    tracks = downloaded.MediaTracks(
        audio=[], subtitles=[], video_width=1920, video_height=1080, video_fps=60.0
    )
    monkeypatch.setattr(downloaded, "tracks_of", lambda _f: tracks)
    monkeypatch.setattr(downloaded, "duration_of", lambda _f: 600.0)
    monkeypatch.setattr(hls_encode, "_hls_dir", lambda: tmp_path / "hls")
    monkeypatch.setattr(hls_encode, "ffmpeg_binary", lambda: "ffmpeg")
    monkeypatch.setattr(hls_encode, "_drops_packets", lambda: False)
    monkeypatch.setattr(hls_encode, "h264_encoder", lambda: "libx264")
    monkeypatch.setattr(
        interpolate, "run_pipeline", lambda *a, **k: pytest.fail("drew frames")
    )
    commands: list[list[str]] = []

    def fake_run(command, **_kwargs):
        commands.append(command)
        Path(command[-1]).write_bytes(b"segment")
        return subprocess.CompletedProcess(command, 0)

    monkeypatch.setattr(downloaded.subprocess, "run", fake_run)

    assert hls_encode.hls_segment(file, "film.mkv", 2, fps=30)
    assert commands[0][commands[0].index("-vf") + 1] == "fps=30"


def test_the_model_is_fetched_once_and_unpacked_into_place(
    tmp_path: Path, monkeypatch, httpx_mock
):
    py7zr = pytest.importorskip("py7zr")
    member = tmp_path / "src" / "rife_v2" / "rife_v4.26.onnx"
    member.parent.mkdir(parents=True)
    member.write_bytes(b"onnx")
    archive = tmp_path / "m.7z"
    with py7zr.SevenZipFile(archive, "w") as z:
        z.write(member, "rife_v2/rife_v4.26.onnx")
    httpx_mock.add_response(url=interpolate.MODEL_URL, content=archive.read_bytes())
    monkeypatch.setattr(interpolate, "config_dir", lambda: tmp_path / "cfg")

    out = interpolate.ensure_model()

    assert out == tmp_path / "cfg" / "models" / "rife_v4.26.onnx"
    assert out.read_bytes() == b"onnx"
    # Nothing left behind but the model itself.
    assert [p.name for p in out.parent.iterdir()] == ["rife_v4.26.onnx"]
    # On disk now: no second download (httpx_mock fails on an unexpected one).
    assert interpolate.ensure_model() == out


def test_no_model_offline_means_no_interpolation(
    tmp_path: Path, monkeypatch, httpx_mock
):
    httpx_mock.add_exception(httpx.ConnectError("offline"), url=interpolate.MODEL_URL)
    monkeypatch.setattr(interpolate, "config_dir", lambda: tmp_path / "cfg")

    assert interpolate.ensure_model() is None
    assert not list((tmp_path / "cfg" / "models").iterdir())


def test_a_rate_is_sustained_when_drawing_it_fits_the_measured_speed(monkeypatch):
    # At 1080p: 2 ms to encode a frame, 5 ms to draw an in-between.
    monkeypatch.setattr(interpolate, "costs", lambda: (0.002, 0.005))

    # 24 → 120 at 1080p: 24 encoded and 96 drawn a second, 0.528 s of work,
    # within 75% of each second.
    assert interpolate.sustains(120, 24, 1920, 1080)
    # 24 → 240 is 0.048 + 1.08 s: past the budget.
    assert not interpolate.sustains(240, 24, 1920, 1080)
    # And at 4K, four times the area, 24 → 120 is too.
    assert not interpolate.sustains(120, 24, 3840, 2160)
    # Played at a quarter of the speed, it has four times as long to.
    assert interpolate.sustains(240, 24, 1920, 1080, 0.25)
    # And nothing is sustained where nothing can be drawn.
    monkeypatch.setattr(interpolate, "costs", lambda: None)
    assert not interpolate.sustains(30, 24, 640, 360)


def test_the_speed_shown_is_doubling_at_1080p(monkeypatch):
    monkeypatch.setattr(interpolate, "costs", lambda: (0.002, 0.008))
    assert interpolate.speed() == pytest.approx(100.0)


# --- RIFE split around its encoder ------------------------------------------ #


def _rife_like():
    """A stand-in shaped as RIFE v4 is around its encoder: the padded 7-channel
    input split into the frame pair and the time plane, the pair encoded as a
    batch of two, and the features joined back with both."""
    onnx = pytest.importorskip("onnx")
    from onnx import TensorProto
    from onnx import helper as h

    rng = np.random.default_rng(5)

    def weight(name, *dims):
        return h.make_tensor(
            name, TensorProto.FLOAT, dims, rng.normal(size=dims).ravel()
        )

    def ints(name, values):
        return h.make_tensor(name, TensorProto.INT64, [len(values)], values)

    nodes = [
        h.make_node("Split", ["input", "sizes"], ["pair6", "time"], axis=1),
        h.make_node("Reshape", ["pair6", "as_pair"], ["pair"]),
        h.make_node("Conv", ["pair", "enc_w"], ["feat"], name="/encode/cnn0/Conv"),
        h.make_node("Reshape", ["feat", "as_one"], ["feat4"]),
        h.make_node("Concat", ["pair6", "feat4", "time"], ["joined"], axis=1),
        h.make_node("Conv", ["joined", "blk_w"], ["output"], name="/block0/Conv"),
    ]
    graph = h.make_graph(
        nodes,
        "rife_like",
        [h.make_tensor_value_info("input", TensorProto.FLOAT, [1, 7, "h", "w"])],
        [h.make_tensor_value_info("output", TensorProto.FLOAT, [1, 3, "h", "w"])],
        [
            ints("sizes", [6, 1]),
            ints("as_pair", [2, 3, 0, 0]),
            ints("as_one", [1, 4, 0, 0]),
            weight("enc_w", 2, 3, 1, 1),
            weight("blk_w", 3, 11, 1, 1),
        ],
    )
    model = h.make_model(graph, opset_imports=[h.make_opsetid("", 16)], ir_version=8)
    onnx.checker.check_model(model)
    return model


def test_rife_split_around_its_encoder_draws_what_the_whole_does(tmp_path):
    onnx = pytest.importorskip("onnx")
    ort = pytest.importorskip("onnxruntime")
    wrapped = tmp_path / "rife_u8.onnx"
    onnx.save(interpolate.wrap(_rife_like()), str(wrapped))

    halves = interpolate._halves(wrapped)

    assert halves is not None
    encode_at, draw_at = halves
    assert encode_at.is_file() and draw_at.is_file()
    # Built once: read back from disk the next time.
    assert interpolate._halves(wrapped) == halves
    cpu = ["CPUExecutionProvider"]
    whole = ort.InferenceSession(str(wrapped), providers=cpu)
    split = interpolate._SplitSession(
        ort.InferenceSession(str(encode_at), providers=cpu),
        ort.InferenceSession(str(draw_at), providers=cpu),
        "cpu",
    )
    rng = np.random.default_rng(6)
    a, b = (rng.integers(0, 256, (9, 13, 3), dtype=np.uint8) for _ in range(2))
    feed = {"a": a, "b": b, "t": np.array([0.25], np.float32)}
    assert np.array_equal(split.run(None, feed)[0], whole.run(None, feed)[0])


def test_a_frame_is_encoded_once_however_many_in_betweens_it_is_in(tmp_path):
    onnx = pytest.importorskip("onnx")
    ort = pytest.importorskip("onnxruntime")
    wrapped = tmp_path / "rife_u8.onnx"
    onnx.save(interpolate.wrap(_rife_like()), str(wrapped))
    encode_at, draw_at = interpolate._halves(wrapped)
    cpu = ["CPUExecutionProvider"]
    encode = ort.InferenceSession(str(encode_at), providers=cpu)
    encoded: list[bool] = []

    class Counting:
        def io_binding(self):
            return encode.io_binding()

        def run_with_iobinding(self, io):
            encoded.append(True)
            encode.run_with_iobinding(io)

    split = interpolate._SplitSession(
        Counting(), ort.InferenceSession(str(draw_at), providers=cpu), "cpu"
    )
    frames = [np.full((8, 8, 3), v, np.uint8) for v in (0, 50, 100)]
    for left, right in zip(frames, frames[1:]):
        for t in (0.2, 0.4, 0.6, 0.8):
            split.run(None, {"a": left, "b": right, "t": np.array([t], np.float32)})

    # Three frames, eight in-betweens: three encodes, not sixteen.
    assert len(encoded) == 3


def test_a_graph_without_rife_s_encoder_is_not_split():
    pytest.importorskip("onnx")
    from onnx import TensorProto
    from onnx import helper as h

    plain = h.make_model(
        h.make_graph(
            [h.make_node("Identity", ["x"], ["y"])],
            "plain",
            [h.make_tensor_value_info("x", TensorProto.FLOAT, [1])],
            [h.make_tensor_value_info("y", TensorProto.FLOAT, [1])],
        )
    )
    assert interpolate.split(plain) is None


def test_tensorrt_draws_in_half_precision_not_8_bit(tmp_path, monkeypatch):
    """INT8 made edges tremble at 120 fps: half precision only."""
    ort = pytest.importorskip("onnxruntime")
    made: list[dict] = []
    monkeypatch.setattr(interpolate.sys, "platform", "win32")
    monkeypatch.setattr(interpolate, "ensure_runtime", lambda: True)
    monkeypatch.setattr(interpolate, "ensure_model", lambda: tmp_path / "rife.onnx")
    monkeypatch.setattr(interpolate, "_wrapped", lambda m: tmp_path / "rife_u8.onnx")
    monkeypatch.setattr(interpolate, "_setup", dict(interpolate._setup))
    monkeypatch.setattr(
        ort,
        "get_available_providers",
        lambda: ["TensorrtExecutionProvider", "CPUExecutionProvider"],
    )

    def session(_path, _options, providers):
        made.append(
            next(p[1] for p in providers if p[0] == "TensorrtExecutionProvider")
        )

    monkeypatch.setattr(ort, "InferenceSession", session)

    interpolate._new_session()

    assert made and all(m["trt_fp16_enable"] for m in made)
    assert not any(k.startswith("trt_int8") for m in made for k in m)


# --- each stage in a thread of its own --------------------------------------- #


def test_ahead_keeps_the_order_and_raises_what_went_wrong():
    assert list(interpolate.ahead(iter(range(50)), depth=3)) == list(range(50))

    def failing():
        yield 1
        raise RuntimeError("decoder died")

    taken = interpolate.ahead(failing())
    assert next(taken) == 1
    with pytest.raises(RuntimeError, match="decoder died"):
        next(taken)


def test_closing_ahead_stops_making_items():
    import threading
    import time

    made: list[int] = []
    finished = threading.Event()

    def endless():
        try:
            for i in range(10**9):
                made.append(i)
                yield i
        finally:
            finished.set()

    taken = interpolate.ahead(endless(), depth=2)
    assert next(taken) == 0
    taken.close()

    assert finished.wait(2)
    count = len(made)
    time.sleep(0.3)
    assert len(made) == count


# --- the runtime, installed on first need ---------------------------------- #


@pytest.fixture()
def no_runtime(tmp_path: Path, monkeypatch):
    """ONNX Runtime importable only from its cache folder, as in a `uvx`
    environment; uv on the path."""
    monkeypatch.setattr(interpolate, "config_dir", lambda: tmp_path / "cfg")
    monkeypatch.setattr(interpolate.sys, "path", list(interpolate.sys.path))
    monkeypatch.setattr(
        interpolate,
        "_importable",
        lambda: str(interpolate.runtime_dir()) in interpolate.sys.path,
    )
    monkeypatch.setattr(interpolate.shutil, "which", lambda name: "/usr/bin/uv")
    monkeypatch.setattr(interpolate, "_nvidia", lambda: False)


def test_the_runtime_is_installed_once_into_the_config_dir(no_runtime, monkeypatch):
    import sysconfig

    commands: list[list[str]] = []

    def fake_run(command, **_kwargs):
        commands.append(command)
        Path(command[command.index("--target") + 1]).mkdir(parents=True)
        return subprocess.CompletedProcess(command, 0, "", "")

    monkeypatch.setattr(interpolate.subprocess, "run", fake_run)

    assert interpolate.ensure_runtime()

    command = commands[0]
    # uv, as a uvx environment has no pip, for the interpreter running this.
    assert command[:3] == ["/usr/bin/uv", "pip", "install"]
    assert command[command.index("--python") + 1] == interpolate.sys.executable
    target = interpolate.runtime_dir()
    # One folder per Python and platform: the wheels differ between them.
    version = interpolate.sys.version_info
    assert target.name == f"py{version.major}{version.minor}-{sysconfig.get_platform()}"
    assert (target / ".complete").is_file()

    # A later launch starts without it on the path, and installs nothing.
    interpolate.sys.path.remove(str(target))
    monkeypatch.setattr(
        interpolate.subprocess, "run", lambda *a, **k: pytest.fail("reinstalled")
    )
    assert interpolate.ensure_runtime()
    assert len(commands) == 1


def test_a_failed_install_leaves_nothing_taken_for_finished(no_runtime, monkeypatch):
    def fake_run(command, **_kwargs):
        Path(command[command.index("--target") + 1]).mkdir(parents=True)
        return subprocess.CompletedProcess(command, 1, "", "no network")

    monkeypatch.setattr(interpolate.subprocess, "run", fake_run)

    assert not interpolate.ensure_runtime()
    runtime = interpolate.runtime_dir()
    assert not runtime.exists()
    assert not runtime.with_name(f"{runtime.name}.part").exists()


def test_a_python_without_wheels_says_how_to_start_on_another(no_runtime, monkeypatch):
    # uv 0.13's words, cut from a real failure on Python 3.15.
    said = "onnxruntime>=1.20.0 has no wheels with a matching Python ABI tag"
    monkeypatch.setattr(
        interpolate.subprocess,
        "run",
        lambda command, **_kwargs: subprocess.CompletedProcess(command, 1, "", said),
    )
    state: dict = {}

    assert not interpolate.ensure_runtime(state)
    assert "uvx --python 3.13 sestudio" in state["error"]


def test_status_never_waits_and_prepares_only_once(monkeypatch):
    started: list[bool] = []
    monkeypatch.setattr(
        interpolate, "load_config", lambda: AppConfig(frame_interpolation=True)
    )
    monkeypatch.setattr(interpolate, "_session_cache", [])
    monkeypatch.setattr(interpolate, "_prepared_at", [])
    monkeypatch.setattr(interpolate, "_prepare", lambda: started.append(True))

    first = interpolate.status()
    second = interpolate.status()

    assert first == second == {"available": False, "provider": None, "preparing": True}
    assert started == [True]


def test_the_wrapped_model_takes_and_gives_8_bit_frames():
    """The conversions run inside the model: frames in as they are decoded, the
    frame out as it is encoded — here around a stand-in that answers frame A."""
    pytest.importorskip("onnx")
    ort = pytest.importorskip("onnxruntime")
    from onnx import TensorProto
    from onnx import helper as h

    # input 1x7xHxW -> its first three channels, as RIFE's output is shaped.
    stand_in = h.make_model(
        h.make_graph(
            [h.make_node("Slice", ["input", "s", "e", "ax"], ["output"])],
            "stand_in",
            [h.make_tensor_value_info("input", TensorProto.FLOAT, [1, 7, "h", "w"])],
            [h.make_tensor_value_info("output", TensorProto.FLOAT, [1, 3, "h", "w"])],
            [
                h.make_tensor("s", TensorProto.INT64, [1], [0]),
                h.make_tensor("e", TensorProto.INT64, [1], [3]),
                h.make_tensor("ax", TensorProto.INT64, [1], [1]),
            ],
        ),
        opset_imports=[h.make_opsetid("", 16)],
        # RIFE's own: a newer default is more than onnxruntime reads.
        ir_version=8,
    )
    wrapped = interpolate.wrap(stand_in)
    session = ort.InferenceSession(
        wrapped.SerializeToString(), providers=["CPUExecutionProvider"]
    )
    rng = np.random.default_rng(3)
    a = rng.integers(0, 256, (5, 7, 3), dtype=np.uint8)
    b = rng.integers(0, 256, (5, 7, 3), dtype=np.uint8)

    (frame,) = session.run(None, {"a": a, "b": b, "t": np.array([0.4], np.float32)})

    assert frame.dtype == np.uint8 and frame.shape == (5, 7, 3)
    # Through 0..1 floats and back, unchanged.
    assert np.array_equal(frame, a)


def test_an_nvidia_gpu_gets_nvidia_s_runtime_first_and_the_plain_one_failing_that(
    no_runtime, monkeypatch
):
    monkeypatch.setattr(interpolate, "_nvidia", lambda: True)
    monkeypatch.setattr(interpolate.sys, "platform", "win32")
    tried: list[list[str]] = []

    def fake_run(command, **_kwargs):
        packages = command[command.index("--target") + 2 :]
        tried.append(packages)
        Path(command[command.index("--target") + 1]).mkdir(parents=True)
        failed = any(p.startswith("onnxruntime-gpu") for p in packages)
        return subprocess.CompletedProcess(command, 1 if failed else 0, "", "")

    monkeypatch.setattr(interpolate.subprocess, "run", fake_run)

    assert interpolate.ensure_runtime()

    assert tried[0][:2] == ["onnxruntime-gpu[cuda,cudnn]>=1.20", "tensorrt-cu12-libs"]
    assert tried[1][0] == "onnxruntime-directml>=1.20"
    # Kept apart, so the plain one installed after is never taken for NVIDIA's.
    assert not interpolate.runtime_dir("-nvidia").exists()
    assert (interpolate.runtime_dir() / ".complete").is_file()


# --- a Mac: ncnn on Vulkan first, ONNX on CoreML failing that -------------- #


def test_a_mac_draws_on_ncnn_without_fetching_onnx(monkeypatch):
    calls: list[tuple[int, int, float]] = []

    class FakeRife:
        def process_cv2(self, a, b, t):
            calls.append((int(a[0, 0, 0]), int(b[0, 0, 0]), t))
            return np.full_like(a, 7)

    ncnn = interpolate._NcnnSession(FakeRife())
    monkeypatch.setattr(interpolate.sys, "platform", "darwin")
    monkeypatch.setattr(interpolate, "_ncnn_session", lambda: ncnn)
    monkeypatch.setattr(
        interpolate, "ensure_runtime", lambda: pytest.fail("fetched ONNX Runtime")
    )
    monkeypatch.setattr(interpolate, "_session_cache", [])

    assert interpolate._session() is ncnn
    a, b = _frames([1, 2])
    # The feed the ONNX session takes, with the time point as a 1-element array.
    assert interpolate.interpolate(a, b, 0.25)[0, 0, 0] == 7
    assert calls == [(1, 2, 0.25)]
    assert ncnn.get_providers()[0] != "CPUExecutionProvider"


def test_a_mac_without_ncnn_runs_coreml_as_an_ml_program(tmp_path, monkeypatch):
    import types

    given: list[list] = []
    fake_ort = types.SimpleNamespace(
        get_available_providers=lambda: [
            "CoreMLExecutionProvider",
            "CPUExecutionProvider",
        ],
        SessionOptions=lambda: types.SimpleNamespace(),
        InferenceSession=lambda _model, _options, providers: given.append(providers),
    )
    monkeypatch.setitem(interpolate.sys.modules, "onnxruntime", fake_ort)
    monkeypatch.setattr(interpolate.sys, "platform", "darwin")
    monkeypatch.setattr(interpolate, "_ncnn_session", lambda: None)
    monkeypatch.setattr(interpolate, "ensure_runtime", lambda: True)
    monkeypatch.setattr(interpolate, "ensure_model", lambda: tmp_path / "m.onnx")
    monkeypatch.setattr(interpolate, "_wrapped", lambda model: model)
    monkeypatch.setitem(interpolate._setup, "error", "ncnn interpolation unavailable")

    interpolate._new_session()

    coreml, cpu = given[0]
    assert coreml == (
        "CoreMLExecutionProvider",
        {"ModelFormat": "MLProgram", "MLComputeUnits": "ALL"},
    )
    assert cpu == "CPUExecutionProvider"
    # The fallback worked: ncnn's failure is not shown as the setup's.
    assert interpolate._setup["error"] is None


def test_the_ncnn_model_is_unpacked_into_its_v4_26_folder(tmp_path, monkeypatch):
    import io
    import tarfile

    monkeypatch.setattr(interpolate, "config_dir", lambda: tmp_path / "cfg")
    packed = io.BytesIO()
    with tarfile.open(fileobj=packed, mode="w:gz") as tar:
        for name in ("flownet.bin", "flownet.param"):
            info = tarfile.TarInfo(f"rife-v4.26/{name}")
            info.size = 3
            tar.addfile(info, io.BytesIO(b"abc"))
    monkeypatch.setattr(
        interpolate, "_download", lambda _url, to: to.write_bytes(packed.getvalue())
    )

    folder = interpolate._ncnn_model()

    # The wrapper reads the version, and so the padding, from the folder's name.
    assert folder == tmp_path / "cfg" / "models" / "rife-v4.26"
    assert (folder / "flownet.bin").read_bytes() == b"abc"
    assert not list(folder.parent.glob("*.part"))
    # Kept: a later start downloads nothing.
    monkeypatch.setattr(interpolate, "_download", lambda *_: pytest.fail("refetched"))
    assert interpolate._ncnn_model() == folder


def test_turned_off_it_is_never_available_and_fetches_nothing(tmp_path, monkeypatch):
    from sestudio.config import AppConfig, save_config

    monkeypatch.setenv("SESTUDIO_CONFIG", str(tmp_path / "config.json"))
    save_config(AppConfig(frame_interpolation=False))
    started: list[bool] = []
    monkeypatch.setattr(interpolate, "_prepared_at", [])
    monkeypatch.setattr(interpolate, "_prepare", lambda: started.append(True))

    assert interpolate.status()["available"] is False
    assert interpolate.status()["disabled"] is True
    assert started == []


def test_the_setup_reports_ready_or_why_it_failed(monkeypatch):
    monkeypatch.setattr(interpolate, "_setup", dict(interpolate._setup, step="idle"))
    monkeypatch.setattr(interpolate, "speed", lambda: 42.0)
    interpolate._prepare()
    assert interpolate._setup["step"] == "ready"
    assert interpolate._setup["error"] is None

    def offline() -> None:
        interpolate._failed("Could not fetch the interpolation model", "no network")

    monkeypatch.setattr(interpolate, "speed", offline)
    interpolate._prepare()
    assert interpolate._setup["step"] == "failed"
    assert "no network" in interpolate._setup["error"]


def test_a_setup_already_running_is_not_started_twice(monkeypatch):
    monkeypatch.setattr(interpolate, "_setup", dict(interpolate._setup, step="model"))
    monkeypatch.setattr(interpolate, "speed", lambda: pytest.fail("started twice"))
    interpolate._prepare()
    assert interpolate._setup["step"] == "model"
