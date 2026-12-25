"""Restarting the server on newer code, from its own settings page."""

from __future__ import annotations

import os
import shutil
import signal
import subprocess
import sys
from importlib import metadata
from pathlib import Path

import psutil

#: Set in a restarted server's environment: its page is already open in the
#: browser, so it does not open another.
RESTARTED = "SESTUDIO_RESTARTED"

#: The Python sestudio runs on. uv ignores the upper bound of our requires-python
#: and takes the newest, which onnxruntime may have no wheel for yet.
PYTHON = "3.13"

#: Run by the old server's Python: waits for it (argv[1], a process id) to exit,
#: then runs the rest of argv. Before the new server, not inside it: `uv run`
#: installs what new code needs first, and on Windows a library the old server
#: has loaded cannot be replaced until it is gone. The standard library only,
#: so it loads none of those itself.
WAITER = """
import os, subprocess, sys, time
pid = int(sys.argv[1])
def alive():
    if os.name == "nt":
        import ctypes
        kernel = ctypes.windll.kernel32
        handle = kernel.OpenProcess(0x00100000, False, pid)  # SYNCHRONIZE
        if not handle:
            return False
        try:
            return kernel.WaitForSingleObject(handle, 0) == 0x102  # timed out
        finally:
            kernel.CloseHandle(handle)
    try:
        os.kill(pid, 0)
    except OSError:
        return False
    return True
deadline = time.monotonic() + 60
while alive() and time.monotonic() < deadline:
    time.sleep(0.2)
sys.exit(subprocess.call(sys.argv[2:]))
"""


def launcher() -> tuple[list[str], str] | None:
    """The uv command this server was started with, and the folder it was run
    in: the outermost `uv`/`uvx` among the processes above this one. What a
    restart runs again — `uvx --with-editable . sestudio` on the code now in
    the folder, `uvx sestudio` on its version, `uv run sestudio` in its own
    environment — with its own options (`--python 3.12`) kept."""
    found = None
    try:
        for parent in psutil.Process().parents():
            name = parent.name().lower().removesuffix(".exe")
            if name in ("uv", "uvx"):
                found = parent
            elif found is not None:
                break  # the shell that ran it
        return (found.cmdline(), found.cwd()) if found is not None else None
    except psutil.Error:
        return None


def checkout() -> Path | None:
    """The source checkout sestudio runs from, or None for an installed copy
    (`uvx sestudio`, a wheel)."""
    root = Path(__file__).resolve().parent.parent.parent
    return root if (root / "pyproject.toml").is_file() else None


def command() -> tuple[list[str], str, str | None]:
    """How to start the server again, which way that is, and the folder to run
    it in: "launcher" — the uv command it was started with (see
    :func:`launcher`); else "uvx" — `uvx sestudio@latest`, the newest release,
    with the options it was started with; else "python" — the same Python,
    whose code is the checkout's as it is now, if it runs from one."""
    # The Android app starts the server from a script (install, clean uv's cache, run).
    if script := os.environ.get("SESTUDIO_RESTART"):
        return ["/bin/sh", script], "launcher", None
    if found := launcher():
        return found[0], "launcher", found[1]
    args = sys.argv[1:]
    if checkout() is None and (uvx := shutil.which("uvx")):
        return [uvx, "--python", PYTHON, "sestudio@latest", *args], "uvx", None
    return [sys.executable, "-m", "sestudio", *args], "python", None


def onto_pinned_python() -> None:
    """On a Python newer than sestudio supports, start it again on
    :data:`PYTHON` in this process's place, the way :func:`command` would. Does
    nothing where uv did not choose the Python (a checkout, `uv run`, the
    Android app's script, a `--python` or UV_PYTHON of the user's), or where
    that Python cannot be had (offline): the server then runs on this one,
    without AI frames."""
    if sys.version_info < (3, 14) or "UV_PYTHON" in os.environ:
        return
    argv, how, cwd = command()
    args = sys.argv[1:]
    tool = argv[: len(argv) - len(args)]
    # Only a uv command that runs sestudio itself: the launcher found may be
    # that of another program, which started this one.
    if (
        how == "python"
        or argv[len(tool) :] != args
        or not tool
        or not tool[-1].startswith("sestudio")
        or ("run" in tool and "tool" not in tool)
        or (how == "launcher" and any(a.startswith(("--python", "-p")) for a in tool))
    ):
        return
    # Installed from git or a file: PyPI's release would be other code.
    if how == "uvx" and metadata.distribution("sestudio").read_text("direct_url.json"):
        return
    # Also what stops the new one from doing this again.
    env = {**os.environ, "UV_PYTHON": PYTHON}
    print(f"Starting sestudio on Python {PYTHON}…", file=sys.stderr, flush=True)
    try:
        # Installs it all, and shows that it starts, before giving up this one.
        # `--`: Fire's own help, without its "Showing help" line.
        probe = subprocess.run(
            [*tool, "--", "--help"],
            cwd=cwd,
            env=env,
            stdout=subprocess.DEVNULL,
            check=False,
        )
    except OSError:
        return
    if probe.returncode != 0:
        return
    if sys.platform != "win32":
        os.execvpe(argv[0], argv, env)
    # Windows cannot replace a process: wait, and leave Ctrl+C to the server.
    signal.signal(signal.SIGINT, signal.SIG_IGN)
    sys.exit(subprocess.call(argv, cwd=cwd, env=env))


def spawn() -> str:
    """Start the next server once this one has exited and let go of its ports
    (see :data:`WAITER`). Says which way it is started (see :func:`command`)."""
    argv, how, cwd = command()
    subprocess.Popen(
        [sys.executable, "-c", WAITER, str(os.getpid()), *argv],
        cwd=cwd,
        env={**os.environ, RESTARTED: "1"},
    )
    return how
