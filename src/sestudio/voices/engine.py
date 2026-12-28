"""The process behind AI voices: installed on first use, started when a video
needs it, stopped when none has for a while.

Like the runtime of AI frames (:mod:`sestudio.interpolate`), nothing of it ships
with sestudio: it is fetched once into the config directory, on being switched on
in the settings. Unlike it, it runs apart (see ``worker.py``), on a Python and
packages of its own: PyTorch, pinned to versions known to work together.
"""

from __future__ import annotations

import atexit
import contextlib
import json
import logging
import os
import shutil
import subprocess
import sys
import tarfile
import threading
import time
import zipfile
from collections.abc import Callable
from pathlib import Path
from typing import Any

import httpx

from sestudio.config import AppConfig, config_dir, load_config
from sestudio.interpolate import nvidia_smi

logger = logging.getLogger(__name__)

_PYTHON = "3.12"
#: torch 2.12 and up drop `torch.jit.script` as VoxCPM uses it; qwen-asr wants
#: this transformers.
_PACKAGES = [
    "torch==2.11.0",
    "torchaudio==2.11.0",
    "voxcpm==2.0.3",
    "qwen-asr==0.0.6",
    "transformers==4.57.6",
    "demucs==4.1.0",
    "silero-vad==6.3",
    "speechbrain==1.1.2",
    "soundfile==0.14.0",
    "imageio-ffmpeg==0.8.2",
]
_LLAMA_BUILD = "b13721"
_LLAMA = f"https://github.com/ggml-org/llama.cpp/releases/download/{_LLAMA_BUILD}/"
_LLAMA_FILES = {
    "win32": [
        f"llama-{_LLAMA_BUILD}-bin-win-cuda-12.4-x64.zip",
        "cudart-llama-bin-win-cuda-12.4-x64.zip",
    ],
    "linux": [
        f"llama-{_LLAMA_BUILD}-bin-ubuntu-cuda-12.8-x64.tar.gz",
        f"cudart-llama-{_LLAMA_BUILD}-bin-ubuntu-cuda-12.8-x64.tar.gz",
    ],
}
#: Where each model comes from, pinned: (folder, repository, revision, files).
#: No files: all of them.
_MODELS: list[tuple[str, str, str, tuple[str, ...]]] = [
    (
        "ecapa",
        "speechbrain/spkrec-ecapa-voxceleb",
        "0f99f2d0ebe89ac095bcc5903c4dd8f72b367286",
        (
            "hyperparams.yaml",
            "embedding_model.ckpt",
            "mean_var_norm_emb.ckpt",
            "classifier.ckpt",
            "label_encoder.txt",
        ),
    ),
    ("align", "Qwen/Qwen3-ForcedAligner-0.6B", "c7cbfc2048c462b0d63a45797104fc9db3ad62b7", ()),
    ("asr", "Qwen/Qwen3-ASR-1.7B", "7278e1e70fe206f11671096ffdd38061171dd6e5", ()),
    ("vox", "openbmb/VoxCPM2", "7936080b41163874f38610f46f438e2c0757f9fd", ()),
    (
        "mt",
        "tencent/Hy-MT3-7B-GGUF",
        "4447cb3fa166b0a9b7219fe942a7fa979ac46423",
        ("Hy-MT3-7B-Q4_K_M.gguf",),
    ),
]  # fmt: skip
#: What all of it takes on disk, for the settings to say before it is fetched.
SIZE_GB = 25
#: GPU memory a card must have: the voice and the listener alone hold 13 GB.
NEEDS_GB = 15
#: And what must be free for the voices to be loaded without anybody waiting.
ROOM_GB = 13.5
#: Seconds unused after which the process is stopped, or its models moved to the
#: computer's memory (``ai_voices_ready``), and the card's given back to games
#: and AI frames.
IDLE = 300.0
#: Seconds between two times it is stopped in the middle of its lines: two who play
#: one video in two places would have none ever said.
STOP_EVERY = 10.0

WORKER = Path(__file__).with_name("worker.py")
#: All of its models, in the order a video needs them.
PARTS = ["separate", "listen", "translate", "speak"]

_BUSY = ("runtime", "models", "test")
#: As ``interpolate._setup``: "idle", one of :data:`_BUSY`, "ready" or "failed".
_setup: dict[str, Any] = {"step": "idle", "progress": None, "error": None}
_setup_lock = threading.Lock()


def home() -> Path:
    return config_dir() / "voices"


def _env_python() -> Path:
    bin_ = "Scripts/python.exe" if sys.platform == "win32" else "bin/python"
    return home() / "env" / bin_


def _llama() -> Path | None:
    name = "llama-server.exe" if sys.platform == "win32" else "llama-server"
    return next((home() / "llama").rglob(name), None)


def wanted(cfg: AppConfig | None = None) -> bool:
    """Whether any of the three is switched on."""
    cfg = cfg or load_config()
    return cfg.ai_dubbing or cfg.ai_subtitles or cfg.ai_balance


_card: list[tuple[str, float]] = []


def card() -> tuple[str, float] | None:
    """The NVIDIA card's name and memory in GB; None without one."""
    if not _card and (smi := nvidia_smi()):
        with contextlib.suppress(OSError, subprocess.SubprocessError, ValueError):
            out = subprocess.run(
                [smi, "--query-gpu=name,memory.total", "--format=csv,noheader,nounits"],
                capture_output=True, text=True, timeout=10, check=True,
            ).stdout  # fmt: skip
            name, total = out.splitlines()[0].rsplit(",", 1)
            _card.append((name.strip(), int(total) / 1024))
    return _card[0] if _card else None


def free() -> float | None:
    """The card's memory nothing holds now, in GB; None when it does not say."""
    if smi := nvidia_smi():
        with contextlib.suppress(OSError, subprocess.SubprocessError, ValueError):
            out = subprocess.run(
                [smi, "--query-gpu=memory.free", "--format=csv,noheader,nounits"],
                capture_output=True, text=True, timeout=10, check=True,
            ).stdout  # fmt: skip
            return int(out.splitlines()[0]) / 1024
    return None


def refused() -> str | None:
    """Why this machine cannot run it, in words for the settings; None if it can."""
    if sys.platform not in _LLAMA_FILES:
        return "It needs a Windows or Linux computer with an NVIDIA graphics card."
    found = card()
    if found is None:
        return "It needs an NVIDIA graphics card, and there is none here."
    if found[1] < NEEDS_GB:
        return (
            f"It needs a graphics card with {NEEDS_GB + 1} GB of memory. "
            f"This one has {found[1]:.0f} GB."
        )
    return None


def installed() -> bool:
    return (home() / ".complete").is_file()


def kept_ready() -> bool:
    """Whether its models are never dropped, only moved off the card."""
    cfg = load_config()
    return cfg.ai_voices_ready and wanted(cfg)


_readying = threading.Lock()


def keep_ready() -> None:
    """Load the models in the background and park them, now and whenever the
    process is gone, for as long as the settings say so."""

    def work() -> None:
        if not _readying.acquire(False):
            return
        try:
            while kept_ready():
                wait = 60.0
                # Never at the cost of a game: it is tried again later.
                if not ENGINE.running() and available() and (free() or 0) >= ROOM_GB:
                    try:
                        ENGINE.ask("warm", parts=PARTS)
                        ENGINE.loading = False
                        ENGINE.let_go()
                    except EngineError as exc:
                        logger.warning("AI voices could not be made ready: %s", exc)
                        wait = 900.0
                time.sleep(wait)
        finally:
            _readying.release()

    if kept_ready():
        threading.Thread(target=work, name="voices-ready", daemon=True).start()


def info() -> dict[str, Any]:
    """What the settings show. Never starts anything."""
    found = card()
    step = _setup["step"]
    if step == "idle" and installed():
        step = "ready"
    return {
        **_setup,
        "enabled": wanted(),
        "step": step,
        "refused": refused(),
        "gpu": found[0] if found else None,
        "size_gb": SIZE_GB,
        "running": ENGINE.running(),
        "crowded": ENGINE.crowded,
    }


def available() -> bool:
    """Whether it can be asked now; never waits, nor starts the setup."""
    return wanted() and installed() and refused() is None


# --- the setup ------------------------------------------------------------------


def _fetch(url: str, to: Path, tell: Any) -> None:
    """*url* into *to*, going on from what an earlier try left."""
    if to.is_file():
        return
    part = to.with_name(to.name + ".part")
    to.parent.mkdir(parents=True, exist_ok=True)
    have = part.stat().st_size if part.is_file() else 0
    headers = {"Range": f"bytes={have}-"} if have else {}
    with httpx.stream(
        "GET", url, headers=headers, follow_redirects=True, timeout=60
    ) as r:
        if r.status_code == 416:  # it was whole
            part.replace(to)
            return
        r.raise_for_status()
        fresh = r.status_code != 206
        with part.open("wb" if fresh else "ab") as f:
            for chunk in r.iter_bytes(1 << 20):
                f.write(chunk)
                tell(len(chunk))
    part.replace(to)


def _model_files() -> list[tuple[str, Path, int]]:
    """Every file of every model: (address, where it goes, bytes)."""
    found = []
    for folder, repo, revision, only in _MODELS:
        r = httpx.get(
            f"https://huggingface.co/api/models/{repo}/tree/{revision}?recursive=1",
            follow_redirects=True,
            timeout=60,
        )
        r.raise_for_status()
        for item in r.json():
            path = item["path"]
            if item["type"] != "file" or (only and path not in only):
                continue
            if not only and Path(path).suffix in (
                ".md",
                ".png",
                ".jpg",
                ".wav",
                ".mp4",
            ):
                continue
            # A name from the network, joined to a folder here.
            if ".." in Path(path).parts or Path(path).is_absolute():
                raise ValueError(f"unexpected file {path!r} in {repo}")
            url = f"https://huggingface.co/{repo}/resolve/{revision}/{path}"
            # Where speechbrain looks for it, under the name it looks for.
            name = "label_encoder.ckpt" if path == "label_encoder.txt" else path
            found.append((url, home() / "models" / folder / name, item["size"]))
    return found


def _install_env() -> None:
    uv = os.environ.get("UV") or shutil.which("uv")
    if not uv:
        raise RuntimeError("uv is not on the path: start sestudio with uvx")
    env = home() / "env"
    if (env / ".complete").is_file():
        return
    shutil.rmtree(env, ignore_errors=True)
    packages = list(_PACKAGES)
    if sys.platform == "win32":
        packages.append("triton-windows")  # Linux has it with torch
    for command in (
        [uv, "venv", "--quiet", "--python", _PYTHON, str(env)],
        [uv, "pip", "install", "--quiet", "--python", str(_env_python())]
        + ["--torch-backend", "cu128", *packages],
    ):
        done = subprocess.run(
            command, capture_output=True, text=True, timeout=3600, check=False
        )
        if done.returncode:
            raise RuntimeError(done.stderr.strip()[-400:] or "uv failed")
    (env / ".complete").write_text(" ".join(packages), encoding="utf-8")


def _install_llama() -> None:
    folder = home() / "llama"
    if (folder / ".complete").is_file():
        return
    shutil.rmtree(folder, ignore_errors=True)
    for name in _LLAMA_FILES[sys.platform]:
        archive = home() / name
        _fetch(_LLAMA + name, archive, lambda _n: None)
        if name.endswith(".zip"):
            with zipfile.ZipFile(archive) as z:
                z.extractall(folder)
        else:
            with tarfile.open(archive) as t:
                t.extractall(folder, filter="data")
        archive.unlink()
    (folder / ".complete").write_text(_LLAMA_BUILD, encoding="utf-8")


def _install() -> None:
    try:
        _setup.update(step="runtime", progress=None, error=None)
        home().mkdir(parents=True, exist_ok=True)
        _install_env()
        _install_llama()
        _setup.update(step="models", progress=0.0)
        files = _model_files()
        total = sum(size for *_, size in files) or 1
        done = [0]

        def tell(n: int) -> None:
            done[0] += n
            _setup["progress"] = min(1.0, done[0] / total)

        for url, to, size in files:
            if to.is_file() or (part := to.with_name(to.name + ".part")).is_file():
                tell(size if to.is_file() else part.stat().st_size)
            _fetch(url, to, tell)
        # A first run fetches the separator's weights, compiles the voice and
        # says whether any of it works here.
        _setup.update(step="test", progress=None)
        ENGINE.ask("warm", parts=PARTS)
        (home() / ".complete").write_text("", encoding="utf-8")
        _setup.update(step="ready", progress=None)
    except Exception as exc:  # noqa: BLE001 — shown in the settings, not raised in a thread
        logger.warning("AI voices setup failed: %s", exc)
        _setup.update(step="failed", progress=None, error=str(exc)[-400:])


def setup(again: bool = False) -> None:
    """Install in the background what is missing; *again*: all but the models."""
    if (why := refused()) is not None:
        _setup.update(step="failed", error=why)
        return
    with _setup_lock:
        if _setup["step"] in _BUSY:
            return
        _setup["step"] = "runtime"
    if again:
        ENGINE.stop()
        for name in (".complete", "env/.complete", "llama/.complete"):
            (home() / name).unlink(missing_ok=True)
    threading.Thread(target=_install, name="voices-setup", daemon=True).start()


def setup_if_needed() -> None:
    """Install it if it is not, or its last try failed."""
    if not installed():
        setup()


# --- the process ----------------------------------------------------------------


class EngineError(RuntimeError):
    """The process answered that it could not, or is gone."""


class Stopped(EngineError):
    """It was told to leave that for something wanted sooner."""


class Broken(EngineError):
    """The graphics card refused all it is asked since an error, for as long as
    that process lives: another is started next time."""


class Engine:
    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._proc: subprocess.Popen[bytes] | None = None
        self._used = 0.0
        #: Whether the graphics card had no room for all of it.
        self.crowded = False
        #: Whether its models wait in the computer's memory, off the card.
        self.parked = False
        #: Whether they are loaded for the first time, which takes a minute.
        self.loading = False
        #: Whether it has said nothing yet since its models came back to the card.
        self._back = False
        self._waking = threading.Lock()
        #: Held to write to it: a request, or a word that stops one.
        self._pipe = threading.Lock()
        #: How many requests it had, what it was asked to say when it is at that,
        #: and when it was last stopped.
        self._asked = 0
        self._saying: dict[str, Any] | None = None
        self._cut = float("-inf")
        atexit.register(self.stop)

    def running(self) -> bool:
        return self._proc is not None and self._proc.poll() is None

    def _start(self) -> subprocess.Popen[bytes]:
        llama = _llama()
        if llama is None or not _env_python().is_file():
            raise EngineError("AI voices are not installed")
        from sestudio import interpolate

        # Its session holds gigabytes, and is made again when next asked for.
        interpolate.release()
        self.parked, self.loading, self._asked = False, True, 0
        work = home() / "work"
        work.mkdir(parents=True, exist_ok=True)
        # The one before says how long it all took, or why it is no more.
        with contextlib.suppress(OSError):
            (home() / "worker.log").replace(home() / "worker.log.old")
        log = (home() / "worker.log").open("wb")
        try:
            self._proc = subprocess.Popen(
                [str(_env_python()), "-u", str(WORKER)]
                + ["--models", str(home() / "models"), "--llama", str(llama)]
                + ["--work", str(work)],
                stdin=subprocess.PIPE,
                stdout=subprocess.PIPE,
                stderr=log,
                env={**os.environ, "PYTHONUTF8": "1", "HF_HUB_OFFLINE": "1"},
                # No window of its own on Windows.
                creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
            )
        finally:
            log.close()
        threading.Thread(target=self._reap, args=(self._proc,), daemon=True).start()
        return self._proc

    def _reap(self, proc: subprocess.Popen[bytes]) -> None:
        """Have *proc* leave the card once nobody has asked anything of it for
        :data:`IDLE`."""
        while proc.poll() is None:
            time.sleep(5)
            if time.monotonic() - self._used > IDLE and self._proc is proc:
                self.let_go()

    def let_go(self) -> None:
        """Give the card back: the models wait in the computer's memory if they
        are to be kept ready, or go. Not in the middle of a request."""
        if not self._lock.acquire(False):
            return
        try:
            if not kept_ready():
                self._kill()
            elif self.running() and not self.parked:
                self._ask("park")
                self.parked = True
        except EngineError as exc:
            logger.warning("AI voices could not be kept ready: %s", exc)
            self._kill()
        finally:
            self._lock.release()

    def wake(self, parts: list[str]) -> None:
        """Have *parts* of it at work soon: somebody is about to play a video that
        needs them. Returns at once."""

        def work() -> None:
            if not self._waking.acquire(False):
                return
            try:
                if self.running() and not self.parked:
                    return
                for part in parts:
                    self.ask("warm", parts=[part])
                    time.sleep(0.05)  # who waits for a span goes first
                self.loading = False
            except EngineError as exc:  # said to the player when it asks
                logger.warning("AI voices: %s", exc)
            finally:
                self._waking.release()

        threading.Thread(target=work, name="voices-wake", daemon=True).start()

    def ask(self, op: str, **said: Any) -> dict[str, Any]:
        """One request, waited on; requests go one after another."""
        with self._lock:
            if self.parked:
                from sestudio import interpolate

                interpolate.release()
                self.parked, self._back = False, True
            try:
                found = self._ask(op, **said)
            except Stopped:
                raise
            except EngineError:
                if self._back:  # they did not come back well: loaded afresh
                    self._kill()
                raise
            if op == "say":
                self._back = False
        if "crowded" in found:
            self.crowded = found["crowded"]
        if op == "say":  # the last to load
            self.loading = False
        return found

    def _ask(self, op: str, **said: Any) -> dict[str, Any]:
        self._used = time.monotonic() + 3600  # not idle while it works
        try:
            proc = self._proc if self.running() else self._start()
            assert proc is not None and proc.stdin and proc.stdout
            with self._pipe:
                self._asked += 1
                self._saying = said if op == "say" else None
                proc.stdin.write(json.dumps({"op": op, **said}).encode() + b"\n")
                proc.stdin.flush()
            answer = proc.stdout.readline()
            if not answer:
                self._kill()
                raise EngineError("the AI voices process stopped")
            found = json.loads(answer)
        except (OSError, ValueError) as exc:
            self._kill()
            raise EngineError(str(exc)) from exc
        finally:
            self._used, self._saying = time.monotonic(), None
        if "stopped" in found:
            raise Stopped("something else is wanted sooner")
        if "CUDA error" in found.get("error", ""):  # not "CUDA out of memory"
            logger.warning("AI voices start again: %s", found["error"])
            self._kill()
            raise Broken("The graphics card had an error. The voices load again.")
        if "error" in found:
            raise EngineError(found["error"])
        return found["ok"]

    def interrupt(self, needed: Callable[[dict[str, Any]], bool]) -> None:
        """Have it stop saying lines that are not *needed*, told what was asked.
        It does before the next try of a line, and :class:`Stopped` is raised where
        it was asked."""
        with self._pipe:
            proc, said, now = self._proc, self._saying, time.monotonic()
            if said is None or now - self._cut < STOP_EVERY or needed(said):
                return
            if proc is None or proc.stdin is None:
                return
            self._cut = now
            stop = json.dumps({"op": "stop", "n": self._asked})
            with contextlib.suppress(OSError, ValueError):
                proc.stdin.write(stop.encode() + b"\n")
                proc.stdin.flush()

    def _kill(self) -> None:
        proc, self._proc = self._proc, None
        self.parked = self.loading = self._back = False
        if proc is None:
            return
        # Its input closed, it stops the translator it started, then itself.
        with contextlib.suppress(OSError):
            if proc.stdin:
                proc.stdin.close()
        try:
            proc.wait(10)
        except subprocess.TimeoutExpired:
            proc.kill()
            proc.wait()

    def stop(self) -> None:
        with self._lock:
            self._kill()


ENGINE = Engine()
