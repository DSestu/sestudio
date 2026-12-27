import os
import subprocess
import sys
import threading
import time
from collections.abc import Callable, Iterator
from contextlib import contextmanager
from pathlib import Path
from typing import Any

# The suite runs one process per core: a pool of maths threads in each of them only
# fights the others (100 s instead of 9 for the music tests). Before numpy is imported.
for _pool in ("OMP_NUM_THREADS", "OPENBLAS_NUM_THREADS", "MKL_NUM_THREADS"):
    os.environ.setdefault(_pool, "1")

import pytest  # noqa: E402

from sestudio import library, private  # noqa: E402

FIXTURES = Path(__file__).parent / "fixtures"


def pytest_addoption(parser):
    parser.addoption("--slow", action="store_true", help="run the slow tests too")


def _names_a_file(config) -> bool:
    return any(".py" in arg for arg in config.args)


def pytest_xdist_auto_num_workers(config):
    """A file or two is quicker without starting workers."""
    return 0 if _names_a_file(config) else None


def pytest_collection_modifyitems(config, items):
    """`slow` tests run with `--slow` or when their file is named, the ones that need
    this machine when named one by one; `-m` decides alone."""
    if config.option.markexpr or any("::" in arg for arg in config.args):
        return
    left_out = {"exclude_ci"}
    if not (config.option.slow or _names_a_file(config)):
        left_out.add("slow")
    dropped = [item for item in items if left_out & set(item.keywords)]
    config.hook.pytest_deselected(items=dropped)
    items[:] = [item for item in items if item not in dropped]


def load_fixture(name: str) -> str:
    return (FIXTURES / name).read_text(encoding="utf-8")


_encoded: dict[tuple[str, ...], bytes] = {}


@contextmanager
def serving(app: Any) -> Iterator[str]:
    """*app* on a real port of this machine, until the block ends: its address."""
    import uvicorn

    server = uvicorn.Server(uvicorn.Config(app, port=0, log_level="error"))
    thread = threading.Thread(target=server.run, daemon=True)
    thread.start()
    while not server.started:
        assert thread.is_alive(), "the server did not start"
        time.sleep(0.02)
    try:
        yield f"http://127.0.0.1:{server.servers[0].sockets[0].getsockname()[1]}"
    finally:
        server.should_exit = True
        thread.join(10)


def wait_for(check: Callable[[], Any], seconds: float = 60) -> Any:
    """What *check* answers, once it is something. It is long to wait: a storage
    found away, as a busy machine can make it, is only asked again after 15 s."""
    until = time.monotonic() + seconds
    while not (found := check()):
        assert time.monotonic() < until, "it never came"
        time.sleep(0.02)
    return found


def encode(path: Path, *args: str) -> None:
    """What ffmpeg makes of *args*, written to *path*; encoded once per process."""
    from sestudio.media import ffmpeg_binary

    key = (path.suffix, *args)
    if key not in _encoded:
        subprocess.run(
            [ffmpeg_binary(), "-v", "error", "-y", *args, str(path)], check=True
        )
        _encoded[key] = path.read_bytes()
    path.write_bytes(_encoded[key])


def make_clip(path: Path, seconds: int = 9) -> None:
    """A small video: red in its first third, green in its second, blue in its last."""
    third = seconds / 3
    colours = [f"color={c}:s=64x36:r=5:d={third}" for c in ("red", "lime", "blue")]
    encode(
        path,
        *[x for c in colours for x in ("-f", "lavfi", "-i", c)],
        *("-filter_complex", "concat=n=3", "-g", "1", "-pix_fmt", "yuv420p"),
    )


@pytest.fixture(autouse=True)
def _own_files(monkeypatch, tmp_path_factory):
    """Settings and library of its own: never this machine's, nor another test's."""
    folder = tmp_path_factory.mktemp("sestudio")
    monkeypatch.setenv("SESTUDIO_CONFIG", str(folder / "config.json"))
    monkeypatch.setenv("SESTUDIO_DB", str(folder / "library.db"))
    library.reset_connection()
    yield
    library.reset_connection()


@pytest.fixture(autouse=True)
def _quick_passphrases(monkeypatch):
    """Slow on purpose against guessing: a tenth of a second each, thirty times a test."""
    monkeypatch.setitem(private._SCRYPT, "n", 2)


async def _nothing(_app) -> None:
    pass


@pytest.fixture(autouse=True)
def _no_site_refresh(monkeypatch):
    """An app that starts looks up where every site moved to, on the network."""
    if app := sys.modules.get("sestudio.web.app"):
        monkeypatch.setattr(app, "_refresh_sites", _nothing)


@pytest.fixture(autouse=True)
def _nobody_watching(monkeypatch):
    """What an earlier test played counts as watched for 10 s, and holds work back."""
    if interpolate := sys.modules.get("sestudio.interpolate"):
        nobody = {"running": 0, "ended": float("-inf")}
        monkeypatch.setattr(interpolate, "_live", nobody)


@pytest.fixture(autouse=True)
def _no_music_analysis(monkeypatch):
    """Listings kick the background analysis; tests of other things must not run it."""
    monkeypatch.setenv("SESTUDIO_MUSIC_ANALYSIS", "0")


@pytest.fixture(autouse=True)
def _no_genre_model(monkeypatch):
    """The genre model downloads ~18 MB and a runtime; no test may trigger that."""
    monkeypatch.setenv("SESTUDIO_MUSIC_GENRE_MODEL", "0")


@pytest.fixture(autouse=True)
def _no_warp(monkeypatch):
    """The WARP tunnel registers a device and downloads wireproxy; no test may."""
    monkeypatch.setattr("sestudio.warp.proxy_url", lambda: None)


@pytest.fixture(autouse=True)
def _no_length_reading(monkeypatch):
    """Listings read the lengths of the videos in the background; `test_lengths.py` does."""
    monkeypatch.setattr("sestudio.lengths._start", lambda: None)


@pytest.fixture(autouse=True)
def _awake_disk(monkeypatch):
    """A listing waits for its walk: a test that adds a file and lists must see it,
    however busy the machine. `test_listing.py` tests the short wait itself."""
    monkeypatch.setattr("sestudio.storage.GRACE", 10.0)
    monkeypatch.setattr("sestudio.storage.FIRST_WAIT", 20.0)
