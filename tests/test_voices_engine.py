"""The AI voices process: asked, answering, dying, and refused where it cannot run."""

import subprocess
import sys

import httpx
import pytest

from sestudio.voices import engine

FAKE = """
import json, sys
for raw in sys.stdin:
    r = json.loads(raw)
    if r["op"] == "die":
        sys.exit(1)
    if r["op"] == "bad":
        print(json.dumps({"error": "no such line"}), flush=True)
    else:
        print(json.dumps({"ok": {"got": r, "crowded": True}}), flush=True)
"""


@pytest.fixture
def worker(tmp_path, monkeypatch):
    script = tmp_path / "worker.py"
    script.write_text(FAKE)
    monkeypatch.setenv("SESTUDIO_CONFIG", str(tmp_path / "config.json"))
    monkeypatch.setattr(engine, "WORKER", script)
    monkeypatch.setattr(engine, "_env_python", lambda: engine.Path(sys.executable))
    monkeypatch.setattr(engine, "_llama", lambda: tmp_path / "llama-server")
    e = engine.Engine()
    yield e
    e.stop()


def test_it_starts_when_asked_and_answers(worker):
    assert not worker.running()
    assert worker.ask("say", at=1.5)["got"] == {"op": "say", "at": 1.5}
    assert worker.running() and worker.crowded
    worker.stop()
    assert not worker.running()


def test_a_refusal_leaves_it_running_and_a_death_starts_another(worker):
    with pytest.raises(engine.EngineError, match="no such line"):
        worker.ask("bad")
    assert worker.running()
    with pytest.raises(engine.EngineError, match="stopped"):
        worker.ask("die")
    assert worker.ask("say")["got"] == {"op": "say"}


def test_it_stops_after_a_while_unused(worker, monkeypatch):
    monkeypatch.setattr(engine, "IDLE", -1.0)
    monkeypatch.setattr(engine.time, "sleep", lambda _s: None)
    worker.ask("say")
    proc = worker._proc
    if proc is not None:
        proc.wait(10)
    assert not worker.running()


@pytest.mark.parametrize(
    ("card", "why"),
    [(None, "there is none"), (("GTX", 8.0), "This one has 8 GB"), (("RTX", 24.0), None)],
)  # fmt: skip
def test_what_this_machine_lacks_is_said(monkeypatch, card, why):
    monkeypatch.setattr(engine.sys, "platform", "win32")
    monkeypatch.setattr(engine, "card", lambda: card)
    found = engine.refused()
    assert found is None if why is None else why in found


def test_a_download_goes_on_from_where_it_stopped(tmp_path, monkeypatch):
    whole = b"0123456789"
    asked = []

    def serve(request):
        asked.append(request.headers.get("range"))
        at = int(asked[-1][6:-1]) if asked[-1] else 0
        return httpx.Response(206 if at else 200, content=whole[at:])

    client = httpx.Client(transport=httpx.MockTransport(serve))
    monkeypatch.setattr(engine.httpx, "stream", client.stream)
    to = tmp_path / "m" / "weights.bin"
    to.parent.mkdir()
    to.with_name("weights.bin.part").write_bytes(whole[:4])
    seen = []
    engine._fetch("https://example.test/w", to, seen.append)
    assert to.read_bytes() == whole
    assert asked == ["bytes=4-"] and sum(seen) == 6


def test_the_worker_leaves_with_the_server_even_in_the_middle_of_a_job():
    busy = (
        "import os, stat, sys, time; sys.path.insert(0, sys.argv.pop(1));"
        "import worker as w; piped = lambda: stat.S_ISFIFO(os.fstat(0).st_mode);"
        "w.free_memory = lambda: 0;"
        "w.OPS['warm'] = lambda: (print('busy', piped(), file=sys.stderr), time.sleep(60));"
        "w.main()"
    )
    proc = subprocess.Popen(
        [sys.executable, "-u", "-c", busy, str(engine.WORKER.parent)]
        + ["--models", ".", "--llama", ".", "--work", "."],
        stdin=subprocess.PIPE,
        stdout=subprocess.DEVNULL,
        stderr=subprocess.PIPE,
    )
    try:
        assert proc.stdin and proc.stderr
        proc.stdin.write(b'{"op": "warm"}\n')
        proc.stdin.flush()
        said = next(line for line in proc.stderr if b"busy" in line)
        # Its stdin is not what it listens to, or loading a model hangs on Windows.
        assert said.split() == [b"busy", b"False"]
        proc.stdin.close()
        assert proc.wait(10) == 0
    finally:
        proc.kill()
