from __future__ import annotations

import time
from unittest.mock import patch

import pytest

from sestudio.models import StreamSource
from sestudio.web.worker import JobStore


@pytest.fixture()
def store():
    return JobStore(max_workers=2)


@pytest.fixture()
def source():
    return StreamSource(
        url="https://example.com/v.mp4", referer="https://uqload.is/", provider="uqload"
    )


def test_submit_creates_queued_job(store, source, tmp_path):
    with patch("sestudio.web.worker.download", return_value=True) as mock_dl:
        mock_dl.side_effect = lambda *a, **kw: time.sleep(10)  # block so we can inspect
        job = store.submit(source, tmp_path / "ep.mp4", "S01E01")
    assert job.id
    assert job.status in ("queued", "downloading")
    assert job.episode_name == "S01E01"


def test_job_transitions_to_done(store, source, tmp_path):
    with patch("sestudio.web.worker.download", return_value=True):
        job = store.submit(source, tmp_path / "ep.mp4", "S01E01")
        deadline = time.time() + 3
        while time.time() < deadline:
            j = store.get(job.id)
            if j and j.status == "done":
                break
            time.sleep(0.05)
        assert store.get(job.id).status == "done"


def test_job_transitions_to_failed(store, source, tmp_path):
    with patch("sestudio.web.worker.download", return_value=False):
        job = store.submit(source, tmp_path / "ep.mp4", "S01E01")
        deadline = time.time() + 3
        while time.time() < deadline:
            j = store.get(job.id)
            if j and j.status == "failed":
                break
            time.sleep(0.05)
        assert store.get(job.id).status == "failed"
        assert store.get(job.id).finished_at is not None


def test_all_jobs_returns_list(store, source, tmp_path):
    with patch("sestudio.web.worker.download", return_value=True) as mock_dl:
        mock_dl.side_effect = lambda *a, **kw: True
        store.submit(source, tmp_path / "ep1.mp4", "S01E01")
        store.submit(source, tmp_path / "ep2.mp4", "S01E02")
        deadline = time.time() + 3
        while time.time() < deadline and len(store.all_jobs()) < 2:
            time.sleep(0.05)
    assert len(store.all_jobs()) == 2


def test_a_cancelled_job_stays_cancelled_and_is_timestamped(store, source, tmp_path):
    with patch("sestudio.web.worker.download", return_value=True) as mock_dl:
        mock_dl.side_effect = lambda *a, **kw: time.sleep(10)
        job = store.submit(source, tmp_path / "ep.mp4", "S01E01")
        assert store.cancel(job.id)
    assert store.get(job.id).finished_at is not None
    for late in ("downloading", "done", "failed"):
        store._set_status(job.id, late)  # a worker finishing after the cancel
        assert store.get(job.id).status == "cancelled"


def test_shutdown_cancels_running_jobs(store, source, tmp_path):
    seen = {}

    def slow(src, out, cancel_event=None, **kw):
        seen["event"] = cancel_event
        cancel_event.wait(5)
        return False

    with patch("sestudio.web.worker.download", side_effect=slow):
        store.submit(source, tmp_path / "ep.mp4", "S01E01")
        for _ in range(100):
            if "event" in seen:
                break
            time.sleep(0.02)
        store.shutdown()
    assert seen["event"].is_set()
