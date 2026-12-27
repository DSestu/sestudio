import mimetypes
import os
import shutil
import subprocess

from sestudio.media import ffmpeg_binary
from sestudio.web import stream_frames
from tests.web.test_stream_frames import clips, served  # noqa: F401


def test_diagnose(served, clips, monkeypatch):  # noqa: F811
    real = subprocess.run

    def run(command, **kwargs):
        done = real(command, **kwargs)
        print("RUN", command, "->", done.returncode, len(done.stdout), done.stderr)
        return done

    monkeypatch.setattr(stream_frames.subprocess, "run", run)
    make = stream_frames._make

    def loud(video, n):
        try:
            return make(video, n)
        except Exception as exc:
            print("RAISED", repr(exc))
            raise

    monkeypatch.setattr(stream_frames, "_make", loud)
    print("FFMPEG", ffmpeg_binary(), shutil.which("ffmpeg"))
    print(real([ffmpeg_binary(), "-version"], capture_output=True).stdout[:80])
    print("TYPES", [mimetypes.guess_type("a" + x) for x in (".ts", ".m3u8", ".m4s")])
    print("KNOWN", mimetypes.knownfiles)
    print("SIZES", sorted((p.name, p.stat().st_size) for p in clips.iterdir()))
    ts = str(clips / "clip0.ts")
    for name, env in (("plain", {}), ("no gconv", {"GCONV_PATH": "/nonexistent"})):
        for times in range(3):
            done = real(
                [ffmpeg_binary(), "-v", "error", "-i", ts, "-frames:v", "1"]
                + ["-f", "null", "-"],
                capture_output=True,
                env={**os.environ, **env},
            )
            print("TRY", name, times, done.returncode, done.stderr[-200:])
    raise AssertionError("diagnosis only")
