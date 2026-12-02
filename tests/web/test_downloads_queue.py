from __future__ import annotations

import asyncio

from fastapi.testclient import TestClient

from sestudio.web.app import create_app
from sestudio.web.download_service import QueueResult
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
