from __future__ import annotations

import asyncio

from fastapi.testclient import TestClient

from sestudio.models import StreamSource
from sestudio.web import worker
from sestudio.web.app import create_app
from sestudio.web.download_service import DownloadSpec, QueueResult
from sestudio.web.routes import downloads


def _item(name: str, **kw) -> dict:
    return {
        "embed_url": "https://x/e",
        "provider": "p",
        "episode_name": name,
        "series_name": "Show",
        "season": 1,
        "lang": "vf",
        **kw,
    }


def test_identical_items_queue_once_and_resolve_in_parallel(tmp_path, monkeypatch):
    monkeypatch.setenv("SESTUDIO_CONFIG", str(tmp_path / "config.json"))
    seen: list[str] = []
    running = peak = 0

    async def fake_queue(spec, **_kw):
        nonlocal running, peak
        seen.append(spec.episode_name)
        running += 1
        peak = max(peak, running)
        await asyncio.sleep(0.05)
        running -= 1
        return QueueResult(spec.episode_name, "skipped")

    monkeypatch.setattr(downloads, "queue_download", fake_queue)
    items = [_item("E1"), _item("E1"), *(_item(f"E{n}") for n in range(2, 8))]
    r = TestClient(create_app()).post("/api/downloads", json=items)
    assert r.status_code == 200
    assert [x["episode_name"] for x in r.json()] == [i["episode_name"] for i in items]
    assert sorted(seen) == [f"E{n}" for n in range(1, 8)]  # the repeat resolved once
    assert 1 < peak <= 4


def test_a_failed_download_is_asked_again_and_replaced(tmp_path, monkeypatch):
    monkeypatch.setenv("SESTUDIO_CONFIG", str(tmp_path / "config.json"))
    client = TestClient(create_app())
    store = client.app.state.job_store
    source = StreamSource(url="u", referer="r", provider="p")
    monkeypatch.setattr(store, "_run", lambda job_id: None)
    spec = DownloadSpec(episode_name="E1.mp4", series_name="Show", lang="vf")

    def job(status):
        made = store.submit(source, tmp_path / "E1.mp4", "E1.mp4")
        made.spec, made.status, made.kept_in = spec, status, "nas:Show/"
        return made

    failed, running = job("failed"), job("downloading")
    said = QueueResult("E1.mp4", "error", error="The site stopped answering")

    async def fake_queue(asked, **_kw):
        assert asked is spec
        return said

    monkeypatch.setattr(downloads, "queue_download", fake_queue)
    retry = f"/api/downloads/{failed.id}/retry"
    assert client.post(f"/api/downloads/{running.id}/retry").status_code == 409
    assert client.post("/api/downloads/none/retry").status_code == 404

    # Still not there: the row stays, and the reason is given.
    r = client.post(retry)
    assert (r.status_code, r.json()["detail"]) == (502, "The site stopped answering")
    assert store.get(failed.id) is failed

    again = job("queued")
    said = QueueResult("E1.mp4", "queued", job=again)
    r = client.post(retry)
    assert (r.json()["id"], r.json()["file"]) == (again.id, "nas:Show/E1.mp4")
    assert store.get(failed.id) is None and store.get(running.id) is running


def test_a_private_download_is_not_retried_without_a_session(tmp_path, monkeypatch):
    monkeypatch.setenv("SESTUDIO_CONFIG", str(tmp_path / "config.json"))
    client = TestClient(create_app())
    store = client.app.state.job_store
    monkeypatch.setattr(store, "_run", lambda job_id: None)
    monkeypatch.setattr(worker.private, "ids", lambda: {"vault"})
    job = store.submit(
        StreamSource(url="u", referer="r", provider="p"),
        tmp_path / "E1.mp4",
        "E1.mp4",
        storage_id="vault",
    )
    job.spec, job.status = DownloadSpec(episode_name="E1.mp4"), "failed"
    assert client.post(f"/api/downloads/{job.id}/retry").status_code == 404
