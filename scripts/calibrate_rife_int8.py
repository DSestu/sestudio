"""Build ``src/sestudio/rife_v4.26_int8.flatbuffers``: RIFE's INT8 calibration.

TensorRT draws RIFE in 8-bit integers where that is faster, from the range each
tensor takes on real pictures. That range is the model's, not the GPU's, so it
is measured once here and shipped; each NVIDIA machine builds its own engine
from it. Pairs are taken at 1080p and upscaled to 4K too, as motion (and so the
flow RIFE estimates) is larger in pixels the larger the picture.

Needs onnxruntime (onnxruntime-gpu runs it in minutes rather than hours), onnx,
and the wrapped model (``rife_v4.26_u8.onnx``, made beside the model in the
config directory on first use). Run again only if the model changes:

    uv run python scripts/calibrate_rife_int8.py MODEL_U8 VIDEO [VIDEO ...]
"""

from __future__ import annotations

import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

import imageio_ffmpeg
import numpy as np
import onnxruntime as ort
from onnxruntime.quantization import (
    CalibrationDataReader,
    CalibrationMethod,
    create_calibrator,
    write_calibration_table,
)

OUT = Path(__file__).resolve().parent.parent / "src" / "sestudio"
OUT /= "rife_v4.26_int8.flatbuffers"
#: Seconds into each video pairs are taken at: episodes are 40 minutes or more.
AT = (240, 700, 1150, 1600, 2050)
SIZES = ((1920, 1080), (3840, 2160))


def pair(video: str, at: int, size: tuple[int, int]) -> dict[str, np.ndarray] | None:
    """Frames *at* and two after (*size*, RGB) and the in-between's time."""
    width, height = size
    raw = subprocess.run(
        [
            imageio_ffmpeg.get_ffmpeg_exe(),
            "-v",
            "error",
            "-ss",
            str(at),
            "-i",
            video,
            "-frames:v",
            "3",
            "-vf",
            f"scale={width}:{height}:flags=lanczos,format=rgb24",
            "-f",
            "rawvideo",
            "pipe:1",
        ],
        capture_output=True,
        check=False,
    ).stdout
    if len(raw) < 3 * width * height * 3:
        return None
    frames = np.frombuffer(raw, np.uint8).reshape(3, height, width, 3)
    return {"a": frames[0], "b": frames[2], "t": np.array([0.5], np.float32)}


class _One(CalibrationDataReader):
    def __init__(self, feed: dict[str, np.ndarray]) -> None:
        self._feed: dict[str, np.ndarray] | None = feed

    def get_next(self) -> dict[str, np.ndarray] | None:
        feed, self._feed = self._feed, None
        return feed


def main(model: str, *videos: str) -> None:
    if hasattr(ort, "preload_dlls"):
        ort.preload_dlls()
    providers = [
        p for p in ("CUDAExecutionProvider",) if p in ort.get_available_providers()
    ]
    with tempfile.TemporaryDirectory() as work:
        calibrator = create_calibrator(
            model,
            None,
            augmented_model_path=str(Path(work) / "augmented.onnx"),
            calibrate_method=CalibrationMethod.MinMax,
            providers=providers or None,
        )
        taken = 0
        for video in videos:
            for at in AT:
                for size in SIZES:
                    if (feed := pair(video, at, size)) is None:
                        continue
                    # One pair a call: ranges merge across calls, and only one
                    # run's activations are held at a time (at 4K, gigabytes).
                    calibrator.collect_data(_One(feed))
                    taken += 1
                    print(
                        f"{taken}: {Path(video).name} at {at}s, {size[1]}p", flush=True
                    )
        if not taken:
            sys.exit("No frames could be read from those videos.")
        write_calibration_table(calibrator.compute_data(), dir=work)
        shutil.copyfile(Path(work) / "calibration.flatbuffers", OUT)
    print(f"Wrote {OUT} from {taken} pairs.")


if __name__ == "__main__":
    if len(sys.argv) < 3:
        sys.exit(__doc__)
    main(*sys.argv[1:])
