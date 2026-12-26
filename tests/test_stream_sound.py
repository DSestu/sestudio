"""The sound read out of an HLS stream starts where it is asked, whatever its
segments are: a dub out of step with the lips is worse than none."""

import functools
import http.server
import subprocess
import threading
import wave

import numpy as np
import pytest

from sestudio import hls_encode
from sestudio.downloaded import ffmpeg_binary
from sestudio.voices import sound


@pytest.fixture(params=["mpegts", "fmp4"])
def stream(request, tmp_path, monkeypatch):
    """A second of tone from 0 s, 3 s, 6 s…: its pitch says which one it is."""
    monkeypatch.setenv("SESTUDIO_CONFIG", str(tmp_path / "config.json"))
    folder = tmp_path / "hls"
    folder.mkdir()
    subprocess.run(
        [ffmpeg_binary(), "-v", "error", "-f", "lavfi", "-i", "testsrc=s=160x90:r=24"]
        + ["-f", "lavfi", "-i"]
        + ["aevalsrc='if(lt(mod(t,3),1),0.5*sin(2*PI*(300+100*floor(t/3))*t),0)':s=44100"]
        + ["-t", "30", "-c:v", "libx264", "-preset", "ultrafast", "-g", "96"]
        + ["-pix_fmt", "yuv420p", "-c:a", "aac", "-hls_time", "4"]
        + ["-hls_playlist_type", "vod", "-hls_segment_type", request.param]
        # Named so the static ffmpeg can read it back (see hls_encode._TS_OUTPUT).
        + hls_encode._TS_OUTPUT[:4]
        + [str(folder / "in.m3u8")],
        check=True,
    )  # fmt: skip
    quiet = type(
        "Quiet",
        (http.server.SimpleHTTPRequestHandler,),
        {"log_message": lambda *a: None},
    )
    server = http.server.ThreadingHTTPServer(
        ("127.0.0.1", 0), functools.partial(quiet, directory=str(folder))
    )
    threading.Thread(target=server.serve_forever, args=(0.01,), daemon=True).start()
    yield f"http://127.0.0.1:{server.server_port}/in.m3u8"
    server.shutdown()


@pytest.mark.slow
@pytest.mark.parametrize("at", [0.0, 11.5, 20.0])
def test_a_streams_sound_starts_where_asked(stream, tmp_path, at):
    out = tmp_path / "out.wav"
    options, source, cut, folder = hls_encode.stream_sound(stream, at, 6.0, hls=True)
    with folder:
        sound.write_sound(options, source, cut, 6.0, out)
    with wave.open(str(out), "rb") as f:
        assert f.getnframes() / sound.RATE == pytest.approx(6.0, abs=0.05)
        y = np.frombuffer(f.readframes(f.getnframes()), "<i2").reshape(-1, 2)[:, 0]
    nth = int(at // 3) + (1 if at % 3 else 0)
    began = int((nth * 3 - at) * sound.RATE)
    near = np.abs(y[max(0, began - 4000) : began + 4000].astype(float))
    if began:
        assert (np.argmax(near > 1500) - 4000) / sound.RATE == pytest.approx(
            0, abs=0.03
        )
    tone = y[began + 4000 : began + 30000].astype(float)
    pitch = np.argmax(np.abs(np.fft.rfft(tone))) * sound.RATE / len(tone)
    assert pitch == pytest.approx(300 + 100 * nth, abs=3)
