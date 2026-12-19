"""Downloads sent to an FTP, SFTP or SMB storage: written to `local`, then moved there."""

from __future__ import annotations

import asyncio
import time

import fsspec
import pytest

from sestudio import library, remotefs, storage, transfers
from sestudio.config import load_config, save_config
from sestudio.web.download_service import DownloadSpec, queue_download
from sestudio.web.worker import JobStore

from .test_watchers import ScriptedSite

REL = "Show/Season 01/VF/S01E01.mp4"


@pytest.fixture()
def server(tmp_path, monkeypatch):
    monkeypatch.setenv("SESTUDIO_CONFIG", str(tmp_path / "config.json"))
    monkeypatch.setenv("SESTUDIO_DB", str(tmp_path / "library.db"))
    library.reset_connection()
    storage._state.clear()
    storage._lists.clear()
    transfers._jobs.clear()
    cfg = load_config()
    cfg.output_root = str(tmp_path / "out")
    save_config(cfg)
    fs = fsspec.filesystem("memory", skip_instance_cache=True)
    fs.store.clear()
    fs.pseudo_dirs.clear()
    fs.mkdir("/films")
    monkeypatch.setattr(remotefs, "_open", lambda s, secret=None: fs)
    remotefs._cache.clear()
    s = storage.add(
        "sftp", ["video"], "Freebox", path="/films", network={"host": "fbx"}
    )
    storage.set_download(s["id"])

    def fake_download(source, output_path, **kwargs):
        output_path.write_bytes(b"video")
        return True

    monkeypatch.setattr("sestudio.web.worker.download", fake_download)
    yield fs, tmp_path / "out"
    library.reset_connection()


def _queue(spec: DownloadSpec, store: JobStore):
    site = ScriptedSite()
    return asyncio.run(
        queue_download(spec, store=store, sites={site.id: site}, cfg=load_config())
    )


SPEC = DownloadSpec(
    "S01E01.mp4", "Show", 1, "https://scripted.example/e1", "direct", "vf",
    source="scripted", poster_url="p",
)  # fmt: skip


def test_a_download_lands_on_the_server_and_leaves_local(server):
    fs, out = server
    store = JobStore(max_workers=1)
    result = _queue(SPEC, store)
    assert result.status == "queued", result.error
    for _ in range(200):
        if fs.exists(f"/films/{REL}") and not (out / REL).exists():
            break
        time.sleep(0.02)
    assert fs.cat(f"/films/{REL}") == b"video"
    assert not (out / REL).exists()
    assert result.job.detail == "Moving to Freebox"
    target = storage.download_target()["id"]
    assert library.downloaded_files()[f"{target}:{REL}"]["series_name"] == "Show"


def test_a_file_already_on_the_server_is_skipped(server):
    fs, _ = server
    fs.pipe(f"/films/{REL}", b"old")
    assert _queue(SPEC, JobStore(max_workers=1)).status == "skipped"
