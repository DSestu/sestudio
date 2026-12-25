"""Restarting the server from its settings page."""

from __future__ import annotations

import subprocess
import sys

from fastapi.testclient import TestClient
import pytest

from sestudio import restart
from sestudio.web.app import create_app


def test_a_restart_runs_the_uv_command_it_was_started_with(monkeypatch, tmp_path):
    """`uvx --python 3.12 --with-editable . sestudio` from its folder, its own
    options kept: not a `uv run` that builds an environment of its own."""

    class Proc:
        def __init__(self, name, cmdline=(), cwd=""):
            self._name, self._cmdline, self._cwd = name, list(cmdline), cwd

        def name(self):
            return self._name

        def cmdline(self):
            return self._cmdline

        def cwd(self):
            return self._cwd

    uvx = ["uvx", "--python", "3.12", "--with-editable", ".", "sestudio", "serve"]
    chain = [
        Proc("python.exe"),
        Proc("sestudio.exe"),
        Proc("uv.exe", ["uv", "tool", "uvx", "..."], "D:/x"),
        Proc("uvx.exe", uvx, "D:/sestudio"),
        Proc("pwsh.exe", ["pwsh"], "C:/"),
    ]
    monkeypatch.setattr(
        restart.psutil,
        "Process",
        lambda: type("P", (), {"parents": lambda self: chain})(),
    )
    assert restart.command() == (uvx, "launcher", "D:/sestudio")

    # Not started by uv: an installed copy restarts on the latest release.
    monkeypatch.setattr(restart, "launcher", lambda: None)
    monkeypatch.setattr(restart.sys, "argv", ["sestudio", "--http_port", "9000"])
    monkeypatch.setattr(restart, "checkout", lambda: None)
    monkeypatch.setattr(restart.shutil, "which", lambda name: "/bin/uvx")
    assert restart.command() == (
        ["/bin/uvx", "--python", "3.13", "sestudio@latest", "--http_port", "9000"],
        "uvx",
        None,
    )  # fmt: skip
    # A checkout: the same Python, on the code now in it.
    monkeypatch.setattr(restart, "checkout", lambda: tmp_path)
    argv, how, _cwd = restart.command()
    assert (argv[1:], how) == (["-m", "sestudio", "--http_port", "9000"], "python")
    # The Android app's start script wins over everything: it installs, cleans, runs.
    monkeypatch.setenv("SESTUDIO_RESTART", "/root/start-sestudio.sh")
    assert restart.command() == (
        ["/bin/sh", "/root/start-sestudio.sh"], "launcher", None,
    )  # fmt: skip


@pytest.mark.parametrize(
    ("version", "found", "probe", "again", "source"),
    [
        ((3, 15), (["uvx", "sestudio"], "launcher"), 0, True, None),
        (
            (3, 15),
            (["uv", "tool", "run", "sestudio@latest"], "launcher"),
            0,
            True,
            None,
        ),
        (
            (3, 15),
            (["/bin/uvx", "--python", "3.13", "sestudio@latest"], "uvx"),
            0,
            True,
            None,
        ),
        # From git: PyPI's release is other code, uv's own command is not.
        ((3, 15), (["uvx", "sestudio@latest"], "uvx"), 0, False, "{}"),
        ((3, 15), (["uvx", "--from", "git+x", "sestudio"], "launcher"), 0, True, "{}"),
        # 3.13 cannot be had: this Python serves.
        ((3, 15), (["uvx", "sestudio"], "launcher"), 1, False, None),
        ((3, 13), (["uvx", "sestudio"], "launcher"), 0, False, None),
        # Not uv's choice of Python, or not sestudio's own command.
        ((3, 15), (["uv", "run", "sestudio"], "launcher"), 0, False, None),
        (
            (3, 15),
            (["uvx", "--python", "3.15", "sestudio"], "launcher"),
            0,
            False,
            None,
        ),
        ((3, 15), (["uvx", "other-tool"], "launcher"), 0, False, None),
        ((3, 15), (["python", "-m", "sestudio"], "python"), 0, False, None),
    ],
)
def test_a_too_new_python_starts_it_again_on_the_pinned_one(
    monkeypatch, version, found, probe, again, source
):
    tool, how = found
    options = ["--http_port", "9000"]
    ran: list[tuple[list[str], str]] = []
    installed = type("D", (), {"read_text": lambda self, _name: source})()
    monkeypatch.setattr(restart.metadata, "distribution", lambda _name: installed)
    monkeypatch.delenv("UV_PYTHON", raising=False)
    monkeypatch.setattr(restart.sys, "version_info", version)
    monkeypatch.setattr(restart.sys, "platform", "linux")
    monkeypatch.setattr(restart.sys, "argv", ["sestudio", *options])
    monkeypatch.setattr(restart, "command", lambda: ([*tool, *options], how, None))
    monkeypatch.setattr(
        restart.subprocess,
        "run",
        lambda argv, **_kwargs: restart.subprocess.CompletedProcess(argv, probe),
    )
    monkeypatch.setattr(
        restart.os,
        "execvpe",
        lambda _file, argv, env: ran.append((argv, env["UV_PYTHON"])),
    )
    # The real one never returns from execvpe.
    monkeypatch.setattr(restart.signal, "signal", lambda *_args: None)
    monkeypatch.setattr(restart.subprocess, "call", lambda *_args, **_kwargs: 0)
    if again:
        with pytest.raises(SystemExit):
            restart.onto_pinned_python()
    else:
        restart.onto_pinned_python()

    assert ran == ([([*tool, *options], "3.13")] if again else [])

    # The one started finds UV_PYTHON set, and goes no further.
    monkeypatch.setenv("UV_PYTHON", "3.13")
    ran.clear()
    restart.onto_pinned_python()
    assert ran == []


def test_the_next_server_is_started_waiting_for_this_one_and_this_one_stops(
    monkeypatch,
):
    import os

    started: list[list[str]] = []
    monkeypatch.setattr(
        restart.subprocess,
        "Popen",
        lambda argv, cwd=None, env=None: started.append(
            (argv, cwd, env[restart.RESTARTED])
        ),
    )
    monkeypatch.setattr(
        restart, "command", lambda: (["sestudio", "-v"], "launcher", "/x")
    )
    monkeypatch.setattr(
        "sestudio.web.routes.settings.threading.Timer",
        lambda *a: type("T", (), {"start": lambda self: None})(),
    )
    client = TestClient(create_app(live_domain="https://x"))

    assert client.post("/api/server/restart").status_code == 409
    client.app.state.servers = [type("S", (), {"should_exit": False})()]
    assert client.post("/api/server/restart").json() == {"restart": "launcher"}
    waiter = [restart.sys.executable, "-c", restart.WAITER, str(os.getpid())]
    assert started == [([*waiter, "sestudio", "-v"], "/x", "1")]


def test_the_waiter_runs_the_next_server_once_the_old_one_is_gone(tmp_path):
    """Run for real: a process that has exited, then the command."""
    gone = subprocess.Popen([sys.executable, "-c", "pass"])
    gone.wait()
    marker = tmp_path / "started"
    code = subprocess.call(
        [
            sys.executable, "-c", restart.WAITER, str(gone.pid),
            sys.executable, "-c", f"open({str(marker)!r}, 'w').write('ok')",
        ],
        timeout=30,
    )  # fmt: skip
    assert code == 0
    assert marker.read_text() == "ok"


def test_the_lan_answer_says_whether_the_browser_is_on_this_machine():
    client = TestClient(create_app(live_domain="https://x"))
    client.app.state.lan = {"ip": "192.168.1.5", "problem": "firewall"}
    # TestClient's peer is "testclient": not this machine.
    assert client.get("/api/server/lan").json() == {
        "lan": {"ip": "192.168.1.5", "problem": "firewall"},
        "here": False,
    }


def test_check_again_runs_the_lan_check_anew():
    client = TestClient(create_app(live_domain="https://x"))
    client.app.state.lan = {"ip": "192.168.1.5", "problem": "firewall"}
    client.app.state.lan_check = lambda: {"ip": "192.168.1.5", "problem": None}
    assert client.get("/api/server/lan").json()["lan"]["problem"] == "firewall"
    assert client.get("/api/server/lan?recheck=1").json()["lan"]["problem"] is None
