from __future__ import annotations

import subprocess
import sys
import types

import sestudio.media as media


def test_prefers_system_ffmpeg(monkeypatch):
    """A system ffmpeg on PATH → None (let yt-dlp use it, no --ffmpeg-location)."""
    monkeypatch.setattr(media.shutil, "which", lambda name: "/usr/bin/ffmpeg")
    assert media.ffmpeg_location() is None


def test_falls_back_to_bundled(monkeypatch):
    """No system ffmpeg → the imageio-ffmpeg bundled binary itself."""
    monkeypatch.setattr(media.shutil, "which", lambda name: None)
    fake = types.SimpleNamespace(
        get_ffmpeg_exe=lambda: "/bundle/bin/ffmpeg-linux-x86_64"
    )
    monkeypatch.setitem(sys.modules, "imageio_ffmpeg", fake)
    assert media.ffmpeg_location() == "/bundle/bin/ffmpeg-linux-x86_64"


def test_no_ffmpeg_anywhere(monkeypatch):
    """No system ffmpeg and imageio-ffmpeg absent → None (yt-dlp reports its own error)."""
    monkeypatch.setattr(media.shutil, "which", lambda name: None)
    monkeypatch.delitem(sys.modules, "imageio_ffmpeg", raising=False)
    orig_import = __import__

    def _no_imageio(name, *args, **kwargs):
        if name == "imageio_ffmpeg":
            raise ImportError("stubbed missing")
        return orig_import(name, *args, **kwargs)

    monkeypatch.setattr("builtins.__import__", _no_imageio)
    assert media.ffmpeg_location() is None


def test_a_ts_with_a_plain_service_name_is_read(tmp_path):
    """The bundled ffmpeg crashed on it under Ubuntu 26.04, which CI runs on."""
    ffmpeg, ts = media.ffmpeg_binary(), str(tmp_path / "a.ts")
    make = ["-f", "lavfi", "-i", "color=red:s=64x36:d=1", "-metadata"]
    subprocess.run(
        [ffmpeg, "-v", "error", *make, "service_name=Service01", ts], check=True
    )
    done = subprocess.run([ffmpeg, "-v", "error", "-i", ts, "-f", "null", "-"])
    assert done.returncode == 0
