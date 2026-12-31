"""Frame interpolation: more frames per second than the source has, made up by AI.

RIFE (Real-Time Intermediate Flow Estimation) draws the frame between two real
ones at any point in time. It runs through ONNX Runtime, which reaches the GPU
on every machine this serves from: DirectML on Windows (NVIDIA, AMD and Intel
alike), CoreML on a Mac, CUDA where onnxruntime-gpu is installed. Without a GPU
it falls back to the CPU, which is far too slow to keep up with playback — the
caller decides from :func:`status` whether to offer it at all.

A Mac tries ncnn first: RIFE on Vulkan, which MoltenVK (inside the wheel) runs
on Metal. CoreML cannot take all of RIFE, so ONNX Runtime there draws much of
it on the CPU. ONNX stays the fallback where ncnn has no wheel or fails.

The model is the RIFE v4.26 export vs-mlrt publishes, its "v2" form: one input
of seven channels (frame A as RGB, frame B as RGB, then a plane holding the time
point between them, all 0..1) at any size, padded inside the model, and one RGB
frame out.

Neither the model nor ONNX Runtime ships with sestudio: tens of megabytes most
installs never use. Both are fetched on first need into the config directory,
which outlives any `uvx` environment, and reused by every launch after. That
first fetch runs in the background (see :func:`status`), so nothing waits on it.
"""

from __future__ import annotations

import contextlib
import importlib
import itertools
import logging
import os
import shutil
import subprocess
import sys
import sysconfig
import tarfile
import threading
import time
from collections import deque
from collections.abc import Callable, Iterator, Sequence
from pathlib import Path
from typing import Any

import httpx

from sestudio.config import config_dir, load_config

logger = logging.getLogger(__name__)

MODEL_URL = (
    "https://github.com/AmusementClub/vs-mlrt/releases/download/"
    "external-models/rife_v4.26.7z"
)
#: The member of that archive taken: the v2 export, which pads internally.
_MODEL_MEMBER = "rife_v2/rife_v4.26.onnx"

#: The same RIFE v4.26 for ncnn, as REAL-Video-Enhancer publishes it.
NCNN_MODEL_URL = (
    "https://github.com/TNTwise/real-video-enhancer-models/releases/download/"
    "models/rife-v4.26.tar.gz"
)
#: The wrapper imports cv2 without declaring it. Wheels on a Mac start at 3.12.
_NCNN_PACKAGES = ["rife-ncnn-vulkan-python-tntwise>=1.4.5", "opencv-python-headless"]

#: Providers tried in order; the first this onnxruntime build has wins.
_PROVIDERS = (
    "TensorrtExecutionProvider",
    "CUDAExecutionProvider",
    "DmlExecutionProvider",
    "CoreMLExecutionProvider",
    "ROCMExecutionProvider",
    "MIGraphXExecutionProvider",
    "OpenVINOExecutionProvider",
    "CPUExecutionProvider",
)

#: Mean absolute difference (0..255) between two frames past which they are
#: taken for a cut. RIFE across a cut draws a ghost of both shots, so the frames
#: in between repeat the earlier one instead.
_SCENE_CUT = 40.0
#: Most cuts sit well under that: a reverse shot in the same room, or one dark
#: shot to another. What gives them away is the jump: a pair past _SPIKE_FLOOR
#: and _SPIKE times the largest of the _SPIKE_WINDOW pairs before it is a cut
#: too. Fast motion climbs to its difference over several pairs, so it is not.
# shortcut: hand-picked, not measured on real cuts; tune if cuts still morph
# or fast action stutters.
_SPIKE = 3.0
_SPIKE_FLOOR = 12.0
_SPIKE_WINDOW = 4
#: And below which the second is the first again, if small beside the change that
#: brought the first too (_HELD_SHARE of it): anime holds each drawing for two or
#: three frames, and compression noise keeps the copies from being equal.
#: Measured on an episode: copies sit near 0.1, new drawings above 1. Not alone:
#: a slow pan or a mouth changes the picture by 0.05 to 0.9 a frame.
_HELD = 1.0
_HELD_SHARE = 0.35
#: Below which it is the first again whatever moved before: the difference of the
#: _STILL_BLOCK square of compared pixels that changed most. Measured on a
#: YouTube video: copies sit under 0.2, the smallest movements above 0.4.
_STILL = 0.5
_STILL_BLOCK = 8

_model_lock = threading.Lock()

#: Where the first-use setup is, for the web UI: ``step`` is "idle" before it
#: ever ran, one of :data:`_BUSY` while it runs, then "ready" or "failed";
#: ``progress`` is 0..1 where a step can tell (the model download), else None.
_setup: dict[str, Any] = {
    "step": "idle",
    "progress": None,
    "error": None,
}
_BUSY = ("starting", "runtime", "model", "measure")


def _failed(what: str, exc: object, state: dict[str, Any] | None = None) -> None:
    """Log a setup failure and keep it for the web UI (in *state*: the music
    analysis keeps its own, so its failures stay out of the AI panel)."""
    logger.warning("%s: %s", what, exc)
    (_setup if state is None else state)["error"] = f"{what}: {exc}"


def runtime_dir(flavour: str = "") -> Path:
    """Where ONNX Runtime is installed: one folder per Python version and
    platform, as its wheels are built for each — a `uvx` on another Python
    gets its own rather than one that will not import — and per *flavour*
    (see :func:`_flavours`)."""
    tag = f"py{sys.version_info.major}{sys.version_info.minor}"
    return config_dir() / "runtime" / f"{tag}-{sysconfig.get_platform()}{flavour}"


def nvidia_smi() -> str | None:
    """`nvidia-smi`, which an NVIDIA driver installs, or None without one."""
    if found := shutil.which("nvidia-smi"):
        return found
    smi = Path(
        os.environ.get("SystemRoot", r"C:\Windows"), "System32", "nvidia-smi.exe"
    )
    return str(smi) if sys.platform == "win32" and smi.is_file() else None


def _nvidia() -> bool:
    """Whether an NVIDIA GPU is here."""
    return nvidia_smi() is not None


def _flavours() -> list[tuple[str, list[str]]]:
    """The runtimes to install, best first, as (folder suffix, packages).

    An NVIDIA GPU gets NVIDIA's own: TensorRT runs RIFE several times faster on
    it than DirectML does, at the price of a few gigabytes of CUDA, cuDNN and
    TensorRT libraries, fetched once. Everything else, and an NVIDIA install
    that fails, gets the plain one: DirectML on Windows reaches NVIDIA, AMD and
    Intel alike; the plain wheel carries CoreML on a Mac and the CPU on Linux.
    `onnx` builds the model's 8-bit wrapper; py7zr unpacks the model.
    """
    common = ["onnx>=1.16", "py7zr>=0.22"]
    plain = "onnxruntime-directml" if sys.platform == "win32" else "onnxruntime"
    flavours = [("", [f"{plain}>=1.20", *common])]
    if sys.platform in ("win32", "linux") and _nvidia():
        nvidia = ["onnxruntime-gpu[cuda,cudnn]>=1.20", "tensorrt-cu12-libs", *common]
        flavours.insert(0, ("-nvidia", nvidia))
    return flavours


def _importable() -> bool:
    try:
        import onnx  # noqa: F401
        import onnxruntime  # noqa: F401
        import py7zr  # noqa: F401
    except ImportError:
        return False
    return True


def _ort_importable() -> bool:
    try:
        import onnxruntime  # noqa: F401
    except ImportError:
        return False
    return True


def ensure_runtime(
    state: dict[str, Any] | None = None, *, shared: bool = False
) -> bool:
    """Whether ONNX Runtime imports, installed into :func:`runtime_dir` first
    if it is not already importable (it is in a dev checkout).

    *shared* is for a caller that only needs onnxruntime and no GPU (the music
    genre model): it takes whatever flavour is already installed, the NVIDIA
    one of the AI frames included, and installs only the plain flavour when
    there is none. Its progress and errors go to *state*, not to the AI setup's.
    """
    st = _setup if state is None else state
    ok = _ort_importable if shared else _importable
    if ok():
        return True
    flavours = _flavours()
    if shared:
        flavours = [f for f in flavours if (runtime_dir(f[0]) / ".complete").is_file()]
        flavours = flavours or _flavours()[-1:]
    for flavour, packages in flavours:
        target = runtime_dir(flavour)
        if not (target / ".complete").is_file():
            st.update(step="runtime", progress=None)
            if not _install_runtime(target, packages, st):
                continue
        # Last, so the environment's own packages (numpy among them) still win.
        if str(target) not in sys.path:
            sys.path.append(str(target))
            importlib.invalidate_caches()
        if ok():
            return True
        sys.path.remove(str(target))
    return False


def _install_runtime(
    target: Path, packages: list[str], state: dict[str, Any] | None = None
) -> bool:
    """Install the runtime into *target*. With uv where it is on the path — a
    `uvx` environment has no pip — else with this interpreter's pip. Built
    beside *target* and moved in only once complete, so an interrupted install
    is never taken for a finished one."""
    building = target.with_name(f"{target.name}.part")
    shutil.rmtree(building, ignore_errors=True)
    if uv := shutil.which("uv"):
        command = [uv, "pip", "install", "--quiet", "--python", sys.executable]
    else:
        command = [sys.executable, "-m", "pip", "install", "--quiet"]
    logger.info("Installing the frame interpolation runtime into %s", target)
    try:
        result = subprocess.run(
            [*command, "--target", str(building), *packages],
            timeout=900,
            check=False,
            capture_output=True,
            text=True,
        )
    except (OSError, subprocess.SubprocessError) as exc:
        _failed("Could not install the interpolation runtime", exc, state)
        return False
    if result.returncode != 0:
        error = result.stderr.strip()[-500:]
        # uv's words for "no wheel for this Python": uvx takes the newest one.
        if "Python ABI tag" in result.stderr:
            error = (
                f"it has no build for Python {sys.version_info.major}."
                f"{sys.version_info.minor}. On a computer, start sestudio with "
                "`uvx --python 3.13 sestudio`; on Android, update the app."
            )
        _failed("Could not install the interpolation runtime", error, state)
        shutil.rmtree(building, ignore_errors=True)
        return False
    (building / ".complete").write_text(" ".join(packages), encoding="utf-8")
    shutil.rmtree(target, ignore_errors=True)
    building.rename(target)
    return True


def model_path() -> Path:
    return config_dir() / "models" / "rife_v4.26.onnx"


def ensure_model() -> Path | None:
    """The model on disk, downloaded and unpacked first if it is not. None if
    that failed (offline, say), so the caller offers no interpolation."""
    out = model_path()
    if out.is_file():
        return out
    with _model_lock:
        if out.is_file():
            return out
        try:
            import py7zr
        except ImportError:
            return None
        out.parent.mkdir(parents=True, exist_ok=True)
        archive = out.with_suffix(".7z.part")
        try:
            _download(MODEL_URL, archive)
            with py7zr.SevenZipFile(archive) as z:
                z.extract(path=out.parent, targets=[_MODEL_MEMBER])
            unpacked = out.parent / _MODEL_MEMBER
            unpacked.replace(out)
            unpacked.parent.rmdir()  # the archive's folder, now empty
            return out
        except Exception as exc:  # noqa: BLE001 — any failure means "not available"
            _failed("Could not fetch the interpolation model", exc)
            return None
        finally:
            archive.unlink(missing_ok=True)


def _download(url: str, to: Path, state: dict[str, Any] | None = None) -> None:
    """*url* into *to*, its progress shown as the setup's model step."""
    st = _setup if state is None else state
    st.update(step="model", progress=0.0)
    with httpx.stream("GET", url, follow_redirects=True, timeout=60) as r:
        r.raise_for_status()
        total = int(r.headers.get("content-length") or 0)
        with to.open("wb") as f:
            for chunk in r.iter_bytes():
                f.write(chunk)
                if total:
                    st["progress"] = min(1.0, f.tell() / total)


def ncnn_model_path() -> Path:
    # The folder's name tells the wrapper it is v4.26, which pads to 64.
    return model_path().parent / "rife-v4.26"


def _ncnn_model() -> Path | None:
    """The ncnn model folder, downloaded and unpacked first if it is not."""
    out = ncnn_model_path()
    # flownet.param is the archive's last member: there, the folder is whole.
    if (out / "flownet.param").is_file():
        return out
    out.parent.mkdir(parents=True, exist_ok=True)
    archive = out.with_name(f"{out.name}.tar.gz.part")
    try:
        _download(NCNN_MODEL_URL, archive)
        with tarfile.open(archive) as tar:
            tar.extractall(out.parent, filter="data")
        return out
    except Exception as exc:  # noqa: BLE001 — any failure means "not available"
        _failed("Could not fetch the ncnn interpolation model", exc)
        return None
    finally:
        archive.unlink(missing_ok=True)


class _NcnnSession:
    """RIFE on ncnn, answering as the ONNX Runtime session does."""

    def __init__(self, rife: Any) -> None:
        self._rife = rife

    def get_providers(self) -> list[str]:
        return ["VulkanExecutionProvider"]

    def run(self, _outputs: Any, feed: dict[str, Any]) -> list[Any]:
        return [self._rife.process_cv2(feed["a"], feed["b"], float(feed["t"][0]))]


def _ncnn_session() -> _NcnnSession | None:
    """RIFE on the GPU through ncnn and Vulkan; None where it cannot run."""
    if sys.version_info < (3, 12):
        return None  # no Mac wheel before
    target = runtime_dir("-ncnn")
    if not (target / ".complete").is_file():
        _setup.update(step="runtime", progress=None)
        if not _install_runtime(target, _NCNN_PACKAGES):
            return None
    if str(target) not in sys.path:
        sys.path.append(str(target))
        importlib.invalidate_caches()
    try:
        from rife_ncnn_vulkan_python import Rife, wrapped

        if wrapped.get_gpu_count() < 1:
            logger.info("ncnn found no Vulkan GPU")
            return None
        if (model := _ncnn_model()) is None:
            return None
        _setup.update(step="measure", progress=None)
        return _NcnnSession(Rife(gpuid=0, model=str(model)))
    except Exception as exc:  # noqa: BLE001 — a wheel that will not load
        _failed("ncnn interpolation unavailable", exc)
        return None


_session_cache: list[Any] = []
_session_lock = threading.Lock()
#: The providers of a session let go of (see :func:`release`).
_released: list[str] = []
#: When a frame was last drawn.
_drew_at = [0.0]


def release() -> None:
    """Give back the GPU memory of a session nothing has used for a while; the
    next frame drawn makes it again. AI voices need the room."""
    if _session_cache and time.monotonic() - _drew_at[0] > 30:
        with _session_lock, _run_lock:
            _released[:] = _session_cache[0].get_providers()
            _session_cache.clear()


def _session() -> Any | None:
    """The ONNX Runtime session, on the best provider this machine has.

    Kept once made; a failure is not, so a model that could not be fetched
    offline is fetched on a later ask."""
    if _session_cache:
        return _session_cache[0]
    with _session_lock:
        if not _session_cache and (session := _new_session()) is not None:
            _session_cache.append(session)
            _released.clear()
    return _session_cache[0] if _session_cache else None


def wrap(model: Any) -> Any:
    """RIFE taking two HxWx3 8-bit frames (``a``, ``b``) and a time point
    (``t``), giving the HxWx3 8-bit frame between (``frame``).

    The conversions either side of the model — to its 0..1 floats in channels
    first with the time as a seventh plane, and back — then run on the GPU with
    it. On the CPU they took twice as long as the model, and moving floats to
    the GPU and back is four times the bytes of the 8-bit frames.
    """
    from onnx import TensorProto, checker
    from onnx import helper as h

    graph = model.graph
    inner_in, inner_out = graph.input[0].name, graph.output[0].name

    def const(name: str, value: Any, dtype: int = TensorProto.FLOAT) -> Any:
        values = value if isinstance(value, list) else [value]
        return h.make_tensor(
            name, dtype, [len(values)] if isinstance(value, list) else [], values
        )

    before = [
        h.make_node("Cast", ["a"], ["w_af"], to=TensorProto.FLOAT),
        h.make_node("Cast", ["b"], ["w_bf"], to=TensorProto.FLOAT),
        h.make_node("Concat", ["w_af", "w_bf"], ["w_ab"], axis=2),
        h.make_node("Mul", ["w_ab", "w_in"], ["w_ab01"]),
        h.make_node("Shape", ["a"], ["w_shape"]),
        h.make_node("Slice", ["w_shape", "w_zero", "w_two"], ["w_hw"]),
        h.make_node("Concat", ["w_hw", "w_one"], ["w_hw1"], axis=0),
        h.make_node("Expand", ["t", "w_hw1"], ["w_plane"]),
        h.make_node("Concat", ["w_ab01", "w_plane"], ["w_hwc"], axis=2),
        h.make_node("Transpose", ["w_hwc"], ["w_chw"], perm=[2, 0, 1]),
        h.make_node("Unsqueeze", ["w_chw", "w_zero"], [inner_in]),
    ]
    after = [
        h.make_node("Squeeze", [inner_out, "w_zero"], ["w_y"]),
        h.make_node("Transpose", ["w_y"], ["w_yhwc"], perm=[1, 2, 0]),
        h.make_node("Mul", ["w_yhwc", "w_out"], ["w_y255"]),
        h.make_node("Add", ["w_y255", "w_half"], ["w_yr"]),
        h.make_node("Clip", ["w_yr", "w_lo", "w_hi"], ["w_yc"]),
        h.make_node("Cast", ["w_yc"], ["frame"], to=TensorProto.UINT8),
    ]
    nodes = [*before, *graph.node, *after]
    del graph.node[:]
    graph.node.extend(nodes)
    graph.initializer.extend(
        [
            const("w_in", 1 / 255),
            const("w_out", 255.0),
            const("w_half", 0.5),
            const("w_lo", 0.0),
            const("w_hi", 255.0),
            const("w_zero", [0], TensorProto.INT64),
            const("w_two", [2], TensorProto.INT64),
            const("w_one", [1], TensorProto.INT64),
        ]
    )
    frame = ["height", "width", 3]
    del graph.input[:]
    graph.input.extend(
        [
            h.make_tensor_value_info("a", TensorProto.UINT8, frame),
            h.make_tensor_value_info("b", TensorProto.UINT8, frame),
            h.make_tensor_value_info("t", TensorProto.FLOAT, [1]),
        ]
    )
    del graph.output[:]
    graph.output.extend([h.make_tensor_value_info("frame", TensorProto.UINT8, frame)])
    checker.check_model(model)
    return model


def _wrapped(model: Path) -> Path:
    """*model* wrapped (see :func:`wrap`), built beside it once."""
    import onnx

    out = model.with_name(f"{model.stem}_u8.onnx")
    if not out.is_file():
        building = out.with_suffix(".part")
        onnx.save(wrap(onnx.load(str(model))), str(building))
        building.replace(out)
    return out


def _prune(graph: Any, outputs: Sequence[str]) -> None:
    """Drop from *graph* every node and weight *outputs* do not need."""
    need = set(outputs)
    keep = []
    for node in reversed(graph.node):
        if any(o in need for o in node.output):
            keep.append(node)
            need.update(i for i in node.input if i)
    del graph.node[:]
    graph.node.extend(reversed(keep))
    weights = [w for w in graph.initializer if w.name in need]
    del graph.initializer[:]
    graph.initializer.extend(weights)


def split(model: Any) -> tuple[Any, Any] | None:
    """*model*, wrapped (see :func:`wrap`), cut in two around RIFE's encoder.

    The encoder turns both frames into features at full size: half of each
    call's work on CUDA or DirectML, and the same whatever the time point.
    Going 24 to 120 frames a second, each frame is in eight in-betweens, so
    whole, RIFE encodes it eight times. Cut out, it is encoded once:

    * ``encode`` takes a frame (``a``) and gives its ``features``;
    * ``draw`` takes ``a``, ``b``, ``t`` as before, and ``fa``, ``fb``, the two
      frames' features, in place of encoding them.

    None when the graph is not shaped as RIFE v4's is: one encoder
    (``/encode/``) over the pair of frames as a batch.
    """
    import copy

    import numpy as np
    from onnx import TensorProto, checker, numpy_helper
    from onnx import helper as h

    graph = model.graph
    head = [n for n in graph.node if n.name.startswith("/encode/")]
    names = {n.name for n in head}
    made = {o for n in head for o in n.output}
    weights = {w.name for w in graph.initializer}
    feeds = {i for n in head for i in n.input if i and i not in made | weights}
    after = {i for n in graph.node if n.name not in names for i in n.input}
    outs = made & after
    if len(feeds) != 1 or len(outs) != 1:
        return None
    (pair,), (features,) = feeds, outs
    shape = [1, "channels", "padded_height", "padded_width"]

    draw = copy.deepcopy(model)
    g = draw.graph
    rest = [n for n in g.node if n.name not in names]
    del g.node[:]
    # The pair is a batch of two, frame A first.
    g.node.extend([h.make_node("Concat", ["fa", "fb"], [features], axis=0), *rest])
    g.input.extend(
        h.make_tensor_value_info(n, TensorProto.FLOAT, shape) for n in ("fa", "fb")
    )
    _prune(g, [o.name for o in g.output])
    checker.check_model(draw)

    encode = copy.deepcopy(model)
    g = encode.graph
    # Frame A twice, at time 0: the encoder sees the frame as it would in a
    # pair, padded the same way, and only frame A's half is kept.
    for node in g.node:
        for k, name in enumerate(node.input):
            if name == "b":
                node.input[k] = "a"
    frame = next(i for i in g.input if i.name == "a")
    del g.input[:]
    g.input.append(frame)
    g.initializer.append(numpy_helper.from_array(np.zeros(1, np.float32), "t"))
    g.initializer.extend(
        numpy_helper.from_array(np.array([v], np.int64), f"e_{v}") for v in (0, 1)
    )
    g.node.append(h.make_node("Slice", [pair, "e_0", "e_1", "e_0"], ["e_first"]))
    rename = {pair: "e_first", features: "features"}
    for node in head:
        copied = copy.deepcopy(node)
        copied.name = f"e{node.name}"
        for k, name in enumerate(copied.input):
            if name in made or name == pair:
                copied.input[k] = rename.get(name, f"e{name}")
        for k, name in enumerate(copied.output):
            copied.output[k] = rename.get(name, f"e{name}")
        g.node.append(copied)
    del g.output[:]
    g.output.append(h.make_tensor_value_info("features", TensorProto.FLOAT, shape))
    _prune(g, ["features"])
    checker.check_model(encode)
    return encode, draw


def _halves(wrapped: Path) -> tuple[Path, Path] | None:
    """*wrapped* cut in two (see :func:`split`), built beside it once and
    checked first: on the CPU, the halves must draw what the whole does. None
    where they cannot, and RIFE then runs whole."""
    import numpy as np
    import onnx
    import onnxruntime as ort

    encode_at = wrapped.with_name(f"{wrapped.stem}_encode.onnx")
    draw_at = wrapped.with_name(f"{wrapped.stem}_draw.onnx")
    if encode_at.is_file() and draw_at.is_file():
        return encode_at, draw_at
    parts = split(onnx.load(str(wrapped)))
    if parts is None:
        logger.info("RIFE runs whole: its encoder is not where it was looked for")
        return None
    encode, draw = parts
    cpu = ["CPUExecutionProvider"]

    def on_cpu(model: Any) -> Any:
        return ort.InferenceSession(model.SerializeToString(), providers=cpu)

    whole = ort.InferenceSession(str(wrapped), providers=cpu)
    halves = on_cpu(encode), on_cpu(draw)
    rng = np.random.default_rng(0)
    # Sizes no multiple of the padding, so it is checked too.
    a, b = (rng.integers(0, 256, (70, 90, 3), dtype=np.uint8) for _ in range(2))
    t = np.array([0.3], np.float32)
    (expected,) = whole.run(None, {"a": a, "b": b, "t": t})
    (fa,) = halves[0].run(None, {"a": a})
    (fb,) = halves[0].run(None, {"a": b})
    (got,) = halves[1].run(None, {"a": a, "b": b, "t": t, "fa": fa, "fb": fb})
    if np.abs(got.astype(np.int16) - expected).max() > 1:
        logger.warning("RIFE runs whole: its halves draw another frame")
        return None
    for model, at in ((encode, encode_at), (draw, draw_at)):
        building = at.with_suffix(".part")
        onnx.save(model, str(building))
        building.replace(at)
    return encode_at, draw_at


#: Where each provider keeps tensors between calls: the frames and features a
#: split RIFE (see :class:`_SplitSession`) reuses. Any other provider runs
#: RIFE whole, handed each frame: moving the features through the CPU costs
#: more than it saves. TensorRT gains nothing from the split, nor from frames
#: kept on the GPU (7.4 ms an in-between at 1080p whole on an RTX 4090, 7.4
#: split, 8.0 kept: its encoder is cheap already, and the cut costs it
#: fusions), where CUDA alone draws in 22 ms split rather than 30 whole.
_DEVICES = {
    "CUDAExecutionProvider": "cuda",
    "DmlExecutionProvider": "dml",
    "CPUExecutionProvider": "cpu",
}
#: Frames a split RIFE keeps encoded, per thread: the pair being drawn between
#: and the next, with room for a held drawing's first.
_KEPT = 4


class _SplitSession:
    """RIFE in two halves (see :func:`split`), answering as the ONNX Runtime
    session does. A frame is uploaded and encoded on its first use, then kept
    on the device, features and all, for the in-betweens it is in after."""

    def __init__(self, encode: Any, draw: Any, device: str) -> None:
        self._encode = encode
        self._draw = draw
        self._device = device
        # Per thread, as each draws from frames of its own.
        self._kept = threading.local()

    def get_providers(self) -> list[str]:
        return self._draw.get_providers()

    def on_device(self, frame: Any) -> tuple[Any, Any]:
        """*frame* and its features, where the model runs: kept from an earlier
        call when *frame* is the same array, else uploaded and encoded now."""
        import onnxruntime as ort

        kept = getattr(self._kept, "frames", [])
        for known, value, features in kept:
            if known is frame:
                return value, features
        value = ort.OrtValue.ortvalue_from_numpy(frame, self._device, 0)
        io = self._encode.io_binding()
        io.bind_ortvalue_input("a", value)
        io.bind_output("features", self._device)
        self._encode.run_with_iobinding(io)
        features = io.get_outputs()[0]
        # The array is kept with them: its identity is what finds them again.
        self._kept.frames = [*kept[1 - _KEPT :], (frame, value, features)]
        return value, features

    def run(self, _outputs: Any, feed: dict[str, Any]) -> list[Any]:
        a, fa = self.on_device(feed["a"])
        b, fb = self.on_device(feed["b"])
        io = self._draw.io_binding()
        for name, value in (("a", a), ("b", b), ("fa", fa), ("fb", fb)):
            io.bind_ortvalue_input(name, value)
        io.bind_cpu_input("t", feed["t"])
        io.bind_output("frame")
        self._draw.run_with_iobinding(io)
        return io.copy_outputs_to_cpu()


#: TensorRT, in half precision: one engine for every frame size from 144p to
#: 4K, compiled once — minutes — and kept beside the model. The floor sits well
#: below 144x256: a 144p rung of a narrower picture (254 wide, or 192 at 4:3)
#: falls outside a 256-wide profile and TensorRT refuses it.
_TENSORRT_SHAPES = {
    "trt_profile_min_shapes": "a:64x64x3,b:64x64x3,t:1",
    "trt_profile_opt_shapes": "a:1080x1920x3,b:1080x1920x3,t:1",
    "trt_profile_max_shapes": "a:2160x5120x3,b:2160x5120x3,t:1",
}

# Not in 8-bit integers: calibrated INT8 was 8% faster on an RTX 4090 but five
# times as far from full precision as half (mean error 2.0 against 0.4 at
# 1080p), differently in each frame drawn, so edges trembled at 120 fps.


def _new_session() -> Any | None:
    if sys.platform == "darwin":
        if (ncnn := _ncnn_session()) is not None:
            return ncnn
        # ONNX below is the fallback: its own failure is the one to show.
        _setup["error"] = None
    if not ensure_runtime():
        return None
    import numpy as np
    import onnxruntime as ort

    model = ensure_model()
    if model is None:
        return None
    # Building the session, then the first run (where TensorRT compiles its
    # engine — minutes, once) and the timing: one step to the user.
    _setup.update(step="measure", progress=None)
    available = set(ort.get_available_providers())
    chosen = [p for p in _PROVIDERS if p in available]
    if "CUDAExecutionProvider" in available and hasattr(ort, "preload_dlls"):
        # NVIDIA's libraries come as pip packages beside onnxruntime-gpu, which
        # Windows does not search for DLLs until told to.
        ort.preload_dlls()
    try:
        wrapped = _wrapped(model)
    except Exception as exc:  # noqa: BLE001 — onnx missing, or a model it rejects
        _failed("Interpolation unavailable", exc)
        return None

    cache = model.parent / "tensorrt"
    provider_options = {
        "TensorrtExecutionProvider": {
            "trt_fp16_enable": True,
            "trt_engine_cache_enable": True,
            "trt_engine_cache_path": str(cache),
            "trt_timing_cache_enable": True,
            **_TENSORRT_SHAPES,
        },
        # The default NeuralNetwork format lacks ops RIFE needs (GridSample),
        # which then run on the CPU; ML Program has them.
        "CoreMLExecutionProvider": {
            "ModelFormat": "MLProgram",
            "MLComputeUnits": "ALL",
        },
    }
    providers = [
        (name, provider_options[name]) if name in provider_options else name
        for name in chosen
    ]

    options = ort.SessionOptions()
    if "DmlExecutionProvider" in chosen:
        # DirectML requires both off: it cannot reuse memory patterns across
        # the varying shapes, nor run nodes in parallel.
        options.enable_mem_pattern = False
        options.execution_mode = ort.ExecutionMode.ORT_SEQUENTIAL
    if (device := _DEVICES.get(chosen[0])) is not None:
        try:
            if (halves := _halves(wrapped)) is not None:
                encode_at, draw_at = halves
                encode = ort.InferenceSession(
                    str(encode_at), options, providers=providers
                )
                draw = ort.InferenceSession(str(draw_at), options, providers=providers)
                session = _SplitSession(encode, draw, device)
                # A device this runtime cannot keep tensors on fails here.
                probe = np.zeros((64, 64, 3), np.uint8)
                t = np.array([0.5], np.float32)
                session.run(None, {"a": probe, "b": probe.copy(), "t": t})
                return session
        except Exception as exc:  # noqa: BLE001 — whole, then, as before
            logger.warning("RIFE runs whole: %s", exc)
    try:
        return ort.InferenceSession(str(wrapped), options, providers=providers)
    except Exception as exc:  # noqa: BLE001 — a provider that will not load
        _failed("Interpolation unavailable", exc)
        return None


#: When the background preparation last started, so a failed one (offline)
#: is tried again a while later rather than on every ask.
_prepared_at: list[float] = []
_prepare_lock = threading.Lock()
_RETRY_AFTER = 600.0


def _prepare() -> None:
    """Everything a first use needs: the runtime, the model, a session, and
    the speed this machine draws at. Once at a time."""
    with _setup_lock:
        if _setup["step"] in _BUSY:
            return
        _setup.update(step="starting", progress=None, error=None)
    try:
        ready = speed() is not None
    except Exception as exc:  # noqa: BLE001 — shown in the UI, not raised in a thread
        _failed("Interpolation setup failed", exc)
        ready = False
    _setup.update(step="ready" if ready else "failed", progress=None)


_setup_lock = threading.Lock()


def setup() -> None:
    """Run the setup again now, from scratch: the model, its TensorRT engine and
    the speed are fetched, built and measured anew. The runtime too, unless
    this process has already loaded it — its libraries are in use then (and
    locked on Windows), so it is kept until the next start."""
    if _setup["step"] in _BUSY:
        return
    _session_cache.clear()
    _released.clear()
    _costs.clear()
    if "onnxruntime" not in sys.modules:
        for folder in (config_dir() / "runtime").glob(f"{runtime_dir().name}*"):
            shutil.rmtree(folder, ignore_errors=True)
    # Only RIFE's files, and what is built from them (wrapped, split): the
    # music genre model lives beside them.
    for built in (config_dir() / "models").glob("rife_*.onnx"):
        built.unlink(missing_ok=True)
    shutil.rmtree(ncnn_model_path(), ignore_errors=True)
    with _prepare_lock:
        _prepared_at[:] = [time.monotonic()]
    threading.Thread(target=_prepare, daemon=True).start()


def _gpu_name() -> str | None:
    """The NVIDIA GPU's name, as its driver reports it; None without one."""
    if not _nvidia():
        return None
    system = Path(os.environ.get("SystemRoot", r"C:\Windows"), "System32")
    smi = shutil.which("nvidia-smi") or str(system / "nvidia-smi.exe")
    try:
        out = subprocess.run(
            [smi, "--query-gpu=name", "--format=csv,noheader"],
            capture_output=True,
            text=True,
            timeout=5,
            check=False,
        ).stdout.strip()
    except (OSError, subprocess.SubprocessError):
        return None
    return out.splitlines()[0] if out else None


def info() -> dict[str, Any]:
    """Everything the settings page shows: whether it is on, where the setup
    is, and what it found. Never starts the setup."""
    session = _session_cache[0] if _session_cache else None
    ort = sys.modules.get("onnxruntime")
    if isinstance(session, _NcnnSession):
        runtime: str | None = "ncnn"
    else:
        runtime = f"onnxruntime {ort.__version__}" if ort else None
    return {
        "enabled": load_config().frame_interpolation,
        **_setup,
        "nvidia_gpu": _gpu_name(),
        "runtime": runtime,
        "providers": session.get_providers() if session else [],
        "speed": speed() if _costs else None,
    }


def status() -> dict[str, Any]:
    """Whether interpolation can run here, and on what. Never waits: until the
    runtime and model are on disk and measured, this starts fetching them in
    the background and answers "not available" — the frame rates drawn by AI
    are offered from the next ask once it is done. Turned off in the settings,
    it is never available and fetches nothing."""
    if not load_config().frame_interpolation:
        return {"available": False, "provider": None, "disabled": True}
    session = _session_cache[0] if _session_cache and _costs else None
    if session is None and _released and _costs:
        # Let go of, not gone: it is made again when a frame is drawn.
        return {
            "available": True,
            "provider": _released[0],
            "gpu": _released[0] != "CPUExecutionProvider",
        }
    if session is None:
        with _prepare_lock:
            now = time.monotonic()
            if not _prepared_at or now - _prepared_at[0] > _RETRY_AFTER:
                _prepared_at[:] = [now]
                threading.Thread(target=_prepare, daemon=True).start()
        return {"available": False, "provider": None, "preparing": True}
    provider = session.get_providers()[0]
    return {
        "available": True,
        "provider": provider,
        "gpu": provider != "CPUExecutionProvider",
    }


# One model call at a time: DirectML takes the whole process down when two
# threads run the same session at once, and the server builds three segments
# in parallel. The GPU would run them one after another anyway; the CPU work
# around each call still overlaps another thread's.
_run_lock = threading.Lock()


def interpolate(a: Any, b: Any, t: float) -> Any:
    """The frame at *t* (0..1) between *a* and *b*, each HxWx3 uint8 RGB."""
    import numpy as np

    session = _session()
    assert session is not None, "interpolation is not available"
    feed = {"a": a, "b": b, "t": np.array([t], dtype=np.float32)}
    _drew_at[0] = time.monotonic()
    with _run_lock:
        return session.run(None, feed)[0]


def _differ(a: Any, b: Any) -> float:
    """Mean absolute difference (0..255) of two frames, over a pixel in 8 each way."""
    import numpy as np

    return float(np.abs(a[::8, ::8].astype(np.int16) - b[::8, ::8]).mean())


def _still(a: Any, b: Any) -> bool:
    """Whether *b* is *a* again, everywhere: no part of the picture moved."""
    import numpy as np

    moved = np.abs(a[::8, ::8].astype(np.int16) - b[::8, ::8]).mean(axis=2)
    # The strips past the last whole block count with it: a block has to be
    # large enough for noise to even out.
    rows, columns = (
        np.arange(max(1, size // _STILL_BLOCK)) * _STILL_BLOCK for size in moved.shape
    )

    def blocks(of: Any) -> Any:
        return np.add.reduceat(np.add.reduceat(of, rows, axis=0), columns, axis=1)

    return bool((blocks(moved) / blocks(np.ones_like(moved))).max() < _STILL)


def _drawings(
    source: Iterator[Any], hold: int, before: Sequence[Any] = ()
) -> Iterator[tuple[int, Any]]:
    """The frames of *source* the in-betweens are drawn from, each with its number.

    Every frame, unless *hold*: then one repeating the drawing before it is
    skipped, so the in-betweens span the whole drawing (anime draws on twos and
    threes), unless the drawing is held longer than *hold* frames: a pause,
    which stays still. One that slowly changed meanwhile is no pause: it goes on
    from there. *before* are the frames just ahead of *source*: a drawing
    started there is drawn from where it started, not from the first frame.
    """
    drawing: Any = None
    step = 0.0  # how much the picture changed when it came
    start = last = -len(before) - 1  # the drawing's number, and the last sent's
    i, frame = last, None
    for i, frame in enumerate(itertools.chain(before, source), -len(before)):
        if drawing is None or not hold:
            start, drawing = i, frame
        else:
            diff, still = _differ(drawing, frame), _still(drawing, frame)
            held = still or diff < min(_HELD, _HELD_SHARE * step)
            if held and i - start < hold:
                if i == 0:
                    last = start
                    yield start, drawing
                continue
            if not still:
                start, drawing, step = i, frame, diff
        if i >= 0:
            last = i
            yield i, frame
    # Held to the end: still to its last frame, the next drawing unknown.
    if last < i and i >= 0:
        yield i, frame


def frames_at(
    source: Iterator[Any],
    src_fps: float,
    out_fps: float,
    count: int,
    hold: int = 0,
    before: Sequence[Any] = (),
) -> Iterator[Any]:
    """*count* frames at *out_fps* from *source* frames at *src_fps*.

    Each output frame sits at its own time on the source's clock; one that lands
    on a source frame is that frame, one between two is drawn by RIFE, and one
    across a cut repeats the frame before it. *source* must run at least one
    frame past the last output time, so the final in-between has its right side.
    Between two frames of the same picture (a still shot, a pause) it repeats
    the first too: RIFE redraws a still picture a little softer, so lines would
    pulse sharp and soft with each source frame.
    With *hold*, drawings repeated for up to that many frames are drawn between
    as one: see :func:`_drawings`, and *before* there.
    """
    drawings = _drawings(source, hold, before)
    left = next(drawings, None)
    right = next(drawings, None)
    recent: deque[float] = deque(maxlen=_SPIKE_WINDOW)

    def not_drawn() -> bool:
        """Whether *left* and *right* are across a cut, or the same picture."""
        if left is None or right is None:
            return False
        diff = _differ(left[1], right[1])
        spike = bool(recent) and diff > max(_SPIKE_FLOOR, _SPIKE * max(recent))
        recent.append(diff)
        return diff > _SCENE_CUT or spike or _still(left[1], right[1])

    repeat = not_drawn()
    for k in range(count):
        position = k * src_fps / out_fps
        while right is not None and position >= right[0]:
            left, right = right, next(drawings, None)
            repeat = not_drawn()
        # Past the source's last frame: the end, however many were asked for.
        if left is None or (right is None and position >= left[0] + 1):
            return
        if right is None:
            yield left[1]
            continue
        t = (position - left[0]) / (right[0] - left[0])
        if t < 1e-3:
            yield left[1]
            continue
        yield left[1] if repeat else interpolate(left[1], right[1], t)


def ahead(items: Iterator[Any], depth: int = 4) -> Iterator[Any]:
    """*items*, made in a thread of their own up to *depth* ahead of the one
    taken. Reading the decoder, drawing and writing to the encoder then run at
    once, rather than each waiting on the others in turn. An error making them
    is raised here; closing this stops making them."""
    import queue

    made: queue.Queue[tuple[Any, BaseException | None, bool]] = queue.Queue(depth)
    done = threading.Event()

    def put(entry: tuple[Any, BaseException | None, bool]) -> bool:
        while not done.is_set():
            try:
                made.put(entry, timeout=0.1)
                return True
            except queue.Full:
                continue
        return False

    def make() -> None:
        try:
            for item in items:
                if not put((item, None, False)):
                    return
            put((None, None, True))
        except BaseException as exc:  # noqa: BLE001 — raised again in the taker
            put((None, exc, True))
        finally:
            # In this thread, where *items* runs: so it ends, a pipe it reads
            # closed with it.
            close = getattr(items, "close", None)
            if close is not None:
                close()

    threading.Thread(target=make, daemon=True).start()
    try:
        while True:
            item, exc, end = made.get()
            if exc is not None:
                raise exc
            if end:
                return
            yield item
    finally:
        done.set()


def read_frames(stdout: Any, width: int, height: int) -> Iterator[Any]:
    """Raw RGB frames off an ffmpeg pipe, as HxWx3 uint8 arrays."""
    import numpy as np

    size = width * height * 3
    while True:
        raw = stdout.read(size)
        if len(raw) < size:
            return
        yield np.frombuffer(raw, dtype=np.uint8).reshape(height, width, 3)


#: The frame size drawing is timed at: the one 120 frames a second is wanted at.
_BENCH_SIZE = (1920, 1080)
# shortcut: one flat 25% margin for decoding, encoding and the segments built
# while one is drawn; measure the whole pipeline if offered rates still stutter.
HEADROOM = 0.75

#: Seconds to encode a frame and to draw one in-between at :data:`_BENCH_SIZE`:
#: a split RIFE (see :func:`split`) does the first once per frame, the second
#: per in-between. Whole, encoding is part of each drawing, and costs 0 alone.
_costs: list[tuple[float, float]] = []
_costs_lock = threading.Lock()


def costs() -> tuple[float, float] | None:
    """(encode, draw) seconds a frame at 1080p; None when this machine cannot
    draw at all. Measured once, on first ask: the first run is not timed, as
    that is where a provider compiles for the shape."""
    if _costs:
        return _costs[0]
    with _costs_lock:
        if not _costs and _session() is not None:
            _costs.append(_measure())
    return _costs[0] if _costs else None


def speed() -> float | None:
    """In-betweens drawn a second at 1080p doubling the rate, each from a new
    frame: what the settings show. None when this machine cannot draw at all."""
    found = costs()
    return None if found is None else 1 / sum(found)


def _measure(pairs: int = 6, rounds: int = 3) -> tuple[float, float]:
    """(encode, draw) seconds a frame, timed as a segment draws: four
    in-betweens between each pair of frames, as 24 to 120 frames a second does.

    The fastest of *rounds*: what this machine draws at, rather than what it
    did while something else had the GPU a moment (one burst of another
    program's work once took a round from 5.8 to 10.7 ms a frame)."""
    import numpy as np

    width, height = _BENCH_SIZE
    rng = np.random.default_rng(0)

    def frames(count: int) -> list[Any]:
        return [
            rng.integers(0, 255, (height, width, 3), dtype=np.uint8)
            for _ in range(count)
        ]

    # Shape compiled for, outside the timing.
    warm = frames(2)
    interpolate(warm[0], warm[1], 0.5)
    session = _session()
    split = isinstance(session, _SplitSession)
    steps = (0.2, 0.4, 0.6, 0.8)
    encode = draw = float("inf")
    for _ in range(rounds):
        source = frames(2)
        if split:
            # Uploading and encoding: once a frame. New frames each round, as
            # the ones encoded already are kept.
            fresh = frames(pairs)
            start = time.perf_counter()
            for frame in fresh:
                with _run_lock:
                    session.on_device(frame)
            encode = min(encode, (time.perf_counter() - start) / pairs)
            # Drawn from the frames just encoded, still kept: drawing alone.
            source = fresh[-2:]
        start = time.perf_counter()
        for _ in range(pairs):
            for t in steps:
                interpolate(source[0], source[1], t)
        draw = min(draw, (time.perf_counter() - start) / (pairs * len(steps)))
    return (encode if split else 0.0), draw


def sustains(
    fps: float, source_fps: float, width: int, height: int, speed: float = 1
) -> bool:
    """Whether drawing *source_fps* up to *fps* at *width* x *height* keeps up
    with playback at *speed* here. Each second of video needs about *source_fps* frames
    encoded and *fps* − *source_fps* drawn, at a cost that grows with the
    picture's area."""
    found = realtime(fps, source_fps, width, height)
    return found is not None and found >= speed / HEADROOM


def offered(
    fps: int, source_fps: float, width: int, height: int, speed: float = 1
) -> int:
    """*fps* if a video of *source_fps* can be played at it at *speed*, else 0:
    the source's own rate. Both are per second of film (`hls_encode.film_rate`).
    Dropping frames always can; drawing them needs a GPU that keeps up at
    *width* x *height*."""
    if not fps or not source_fps or abs(fps - source_fps) <= 0.5:
        return 0
    if fps < source_fps:
        return fps
    draws = status().get("gpu") and sustains(fps, source_fps, width, height, speed)
    return fps if draws else 0


def realtime(fps: float, source_fps: float, width: int, height: int) -> float | None:
    """How many times faster than playback this machine draws *source_fps* up
    to *fps* at *width* x *height*, as measured once; None when it cannot draw."""
    found = costs()
    if found is None:
        return None
    encode, draw = found
    area = (width * height) / (_BENCH_SIZE[0] * _BENCH_SIZE[1])
    busy = area * (source_fps * encode + (fps - source_fps) * draw)
    return float("inf") if busy <= 0 else 1 / busy


_stop = threading.local()


def cancellable(stop: threading.Event, build: Callable[[], Any]) -> Any:
    """*build*, run with *stop* as its way out: None at once if *stop* is set
    before it starts, and any drawing it does ends at the next frame once
    *stop* is set. For a segment no player wants any more."""
    if stop.is_set():
        return None
    _stop.event, _stop.drew = stop, False
    try:
        return build()
    finally:
        _stop.event = None


def called_off() -> bool:
    """Whether the build running on this thread is not wanted any more."""
    stop = getattr(_stop, "event", None)
    return stop is not None and stop.is_set()


def drew() -> bool:
    """Whether the build running on this thread drew its frames, rather than
    finding them already on disk: only then does its time say how fast this
    machine draws."""
    return getattr(_stop, "drew", False)


#: Seconds after the last picture made for a screen before a whole file goes on
#: being improved: a player asks for its next segment well within them.
_LIVE_GRACE = 10.0
_live_lock = threading.Lock()
_live = {"running": 0, "ended": float("-inf")}


@contextlib.contextmanager
def live() -> Iterator[None]:
    """Around work done for a screen someone watches: it goes first, and a file
    being improved waits meanwhile (see :func:`watched`)."""
    with _live_lock:
        _live["running"] += 1
    try:
        yield
    finally:
        with _live_lock:
            _live["running"] -= 1
            _live["ended"] = time.monotonic()


def watched() -> bool:
    """Whether the server is drawing or encoding for a screen, or just was."""
    return bool(_live["running"]) or time.monotonic() - _live["ended"] < _LIVE_GRACE


def run_pipeline(
    decode: list[str],
    encode: list[str],
    width: int,
    height: int,
    src_fps: float,
    out_fps: float,
    count: int,
    timeout: float,
    hold: int = 0,
    before: Sequence[Any] = (),
    step: Callable[[int], bool] | None = None,
) -> bool:
    """Decode with one ffmpeg, interpolate, and feed another that encodes.

    True when the encoder finished cleanly. Both are killed past *timeout*, as
    a plain segment encode would be. *hold* and *before* as :func:`frames_at`.

    *step* is for a whole file, which has no time limit of its own: called ahead
    of each frame with how many are written, it may block for as long as it
    likes, and False stops the run. *timeout* is then how long the run may make
    no frame outside of it.
    """
    _stop.drew = True
    dec = subprocess.Popen(decode, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL)
    enc = subprocess.Popen(encode, stdin=subprocess.PIPE, stderr=subprocess.DEVNULL)

    give_up = time.monotonic() + timeout
    over = threading.Event()

    def watch() -> None:
        while not over.wait(min(1.0, timeout)):
            if time.monotonic() > give_up:
                dec.kill()
                enc.kill()
                return

    threading.Thread(target=watch, daemon=True).start()
    drawn: Iterator[Any] | None = None
    try:
        assert dec.stdout is not None and enc.stdin is not None
        frames = ahead(read_frames(dec.stdout, width, height))
        drawn = ahead(frames_at(frames, src_fps, out_fps, count, hold, before))
        stop = getattr(_stop, "event", None)
        for written, frame in enumerate(drawn):
            if stop is not None and stop.is_set():
                return False
            if step is not None:
                give_up = float("inf")
                if not step(written):
                    return False
                give_up = time.monotonic() + timeout
            enc.stdin.write(frame.tobytes())
        enc.stdin.close()
        return enc.wait() == 0
    except (OSError, ValueError):  # a pipe closed by the watchdog or a crash
        return False
    finally:
        if drawn is not None:
            drawn.close()
        over.set()
        dec.kill()
        dec.wait()
        if enc.poll() is None:
            enc.kill()
            enc.wait()
