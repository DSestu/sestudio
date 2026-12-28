from __future__ import annotations

import glob
import logging
import os
import re
import signal
import shutil
import subprocess
import threading
import time
from collections.abc import Callable
from dataclasses import dataclass
from pathlib import Path
from urllib.parse import urlsplit

from sestudio import warp
from sestudio.http_client import IMPERSONATE_PROVIDERS, new_client
from sestudio.media import ffmpeg_location
from sestudio.models import StreamSource, sanitize_path_component
from sestudio.providers.subtitles import is_srt_url, srt_to_vtt, without_shapes

logger = logging.getLogger(__name__)

# Tolerant progress parser: yt-dlp drops the size/speed/ETA fields when they
# aren't known yet (common for HLS), so everything after the percentage is
# optional — otherwise progress would appear frozen for the whole download.
_PROGRESS_RE = re.compile(
    r"\[download\]\s+(?P<pct>[\d.]+)%"
    r"(?:\s+of\s+~?\s*(?P<size>\S+))?"
    r"(?:\s+at\s+(?P<speed>\S+))?"
    r"(?:\s+ETA\s+(?P<eta>\S+))?"
    r"(?:.*?\(frag\s+(?P<frag>\d+/\d+)\))?"
)

# Post-processing steps worth surfacing — the download bar sits at 100% while
# these run, which otherwise looks like a stall on large files.
_POSTPROCESS_RE = re.compile(r"^\[(Merger|ffmpeg|FixupM3u8|VideoConvertor)\]\s*(.*)")


@dataclass
class ProgressEvent:
    percent: float
    speed: str
    eta: str
    total_size: str = ""
    fragment: str = ""


#: Best audio stream, the container it comes in (m4a preferred: every browser plays
#: it); a webm one is remuxed to .opus, which the library lists as audio.
AUDIO_ONLY_ARGS = ("-f", "ba[ext=m4a]/ba", "--remux-video", "webm>opus")


def _audio_siblings(stem: Path) -> list[Path]:
    """Files yt-dlp wrote for an audio-only download named *stem* (no extension)."""
    if not stem.parent.is_dir():
        return []
    return [
        p
        for p in stem.parent.iterdir()
        if p.name.startswith(stem.name + ".") and p.is_file()
    ]


def audio_file(stem: Path) -> Path | None:
    """The finished audio file of an audio-only download, if there is one."""
    for p in _audio_siblings(stem):
        if p.suffix.lower() in (".m4a", ".opus", ".ogg", ".mp3", ".flac") and (
            p.stat().st_size > 0
        ):
            return p
    return None


def check_yt_dlp() -> str:
    """Return the path to yt-dlp or raise RuntimeError if not found."""
    path = shutil.which("yt-dlp")
    if not path:
        raise RuntimeError(
            "yt-dlp not found in PATH. Install it with: pip install yt-dlp"
        )
    return path


def js_runtime() -> str:
    """The JavaScript runtime yt-dlp will use for YouTube, or "" for none.

    YouTube extraction needs one; yt-dlp only enables deno by default, so node
    — far more often installed — has to be named on the command line.
    """
    for name in ("deno", "node"):
        if shutil.which(name):
            return name
    return ""


def js_runtime_args() -> list[str]:
    """yt-dlp flags that enable the runtime :func:`js_runtime` found."""
    runtime = js_runtime()
    return ["--js-runtimes", runtime] if runtime and runtime != "deno" else []


_RETRYABLE = re.compile(
    r"HTTP Error 5\d\d|429|Too Many|Service Unavailable", re.IGNORECASE
)
_MAX_RETRIES = 3
_RETRY_BACKOFF = (10, 30, 60)  # seconds between attempts
_INACTIVITY_SECONDS = 600  # yt-dlp silent this long is hung: kill it
_WATCH_POLL = 1.0  # how often the watcher looks at cancel and the deadline


def _kill_tree(proc: subprocess.Popen) -> None:  # type: ignore[type-arg]
    """Stop yt-dlp and everything it started (ffmpeg, fragment fetchers)."""
    if os.name == "nt":
        subprocess.run(
            ["taskkill", "/T", "/F", "/PID", str(proc.pid)],
            capture_output=True,
            check=False,
        )
        return
    try:
        os.killpg(proc.pid, signal.SIGTERM)
        proc.wait(timeout=10)
    except subprocess.TimeoutExpired:
        proc.kill()
    except ProcessLookupError:
        return
    try:
        os.killpg(proc.pid, signal.SIGKILL)  # stragglers of the group
    except (ProcessLookupError, PermissionError):
        pass


def download(
    source: StreamSource,
    output_path: Path,
    on_progress: Callable[[ProgressEvent], None] | None = None,
    cancel_event: threading.Event | None = None,
    on_status: Callable[[str, str], None] | None = None,
) -> bool:
    """Download a single stream via yt-dlp. Retries up to 3 times on 5xx/429.

    ``on_status(phase, detail)`` reports what the job is doing beyond the
    percentage — post-processing, retries, and the real failure reason — so the
    UI doesn't have to guess during the gaps.

    Returns True on success.
    """

    def status(phase: str, detail: str = "") -> None:
        if on_status:
            on_status(phase, detail)

    cmd: list[str] = [
        check_yt_dlp(),
        "--add-header",
        f"Referer: {source.referer}",
        # Some CDN nodes (e.g. vidzy's u*.vidzy.cc) 403 requests lacking the
        # Sec-Fetch-* headers a browser sends — match them here too.
        "--add-header",
        "Sec-Fetch-Dest: empty",
        "--add-header",
        "Sec-Fetch-Mode: cors",
        "--add-header",
        "Sec-Fetch-Site: cross-site",
        # Luluvid's CDN (*.tnmr.org) 403s any request carrying Accept-Language,
        # which yt-dlp sends by default; an empty value drops the header.
        "--add-header",
        "Accept-Language:",
    ]
    # Some CDNs (e.g. vidzy) 403 requests without a browser User-Agent; use the
    # one the provider resolved with so the download matches the embed fetch.
    if source.user_agent:
        cmd += ["--user-agent", source.user_agent]
    if source.provider in IMPERSONATE_PROVIDERS:
        cmd += ["--impersonate", "chrome"]
    cmd += js_runtime_args()
    if source.audio_only:
        cmd += list(AUDIO_ONLY_ARGS)
    elif source.extract_url:
        # H.264 + AAC first so the merged mp4 plays on every browser and TV; a
        # site with only combined formats (Twitch, live) falls through to `b`.
        cmd += ["-f", "bv*[vcodec^=avc1][height<=1080]+ba[ext=m4a]/b[height<=1080]/b"]
    # Point yt-dlp at a bundled ffmpeg when the system has none (returns None
    # when a system ffmpeg is on PATH, so yt-dlp uses that instead).
    ffmpeg_dir = ffmpeg_location()
    if ffmpeg_dir:
        cmd += ["--ffmpeg-location", ffmpeg_dir]
    if source.audio_only:
        # yt-dlp picks the extension, so the name is a stem it completes.
        cmd += ["-o", f"{output_path}.%(ext)s", "--progress", "--newline"]
    else:
        cmd += [
            # Subtitles the manifest itself advertises. yt-dlp names them
            # `<stem>.<lang>.vtt`, matching where download_subtitles puts the sidecar
            # ones, so both kinds land in the same place. A no-op when there are none.
            "--write-subs",
            "--sub-langs",
            "all",
            "--sub-format",
            "vtt",
            "--merge-output-format",
            "mp4",
            # `--merge-output-format` only governs *merging* separate audio and video
            # streams; a single HLS stream is written in its native container, so an
            # `.mp4` from a TS-segment manifest held MPEG-TS and no browser would
            # play it (MEDIA_ERR_SRC_NOT_SUPPORTED, and the file's own name lied
            # about it to every client that trusts the extension). Remuxing puts the
            # stream in the container the name claims; it is a copy, not a re-encode.
            "--remux-video",
            "mp4",
            "-o",
            str(output_path),
            "--progress",
            "--newline",
        ]
    url = source.extract_url or source.url
    if not re.match(r"https?://", url, re.IGNORECASE):
        logger.error("Refusing to download a non-http(s) URL: %.80s", url)
        status("failed", "Not an http(s) URL")
        return False
    # Not for this server's own proxy (`via_proxy` streams), which goes there itself.
    proxy = None if urlsplit(url).hostname == "127.0.0.1" else warp.for_sources(url)

    for attempt in range(_MAX_RETRIES):
        # `--` so a URL can never be read as a yt-dlp option (e.g. --exec).
        run = [*cmd, *(["--proxy", proxy] if proxy else []), "--", url]
        logger.debug("Running: %s", " ".join(run))
        proc = subprocess.Popen(
            run,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            text=True,
            start_new_session=os.name != "nt",  # own group: killable as a tree
        )

        assert proc.stdout is not None
        stderr_lines: list[str] = []
        last_output = [time.monotonic()]
        finished = threading.Event()
        why: list[str] = []  # "cancelled" or "stalled", set by the watcher

        def _watch(_proc: subprocess.Popen = proc) -> None:  # type: ignore[type-arg]
            while not finished.wait(_WATCH_POLL):
                if cancel_event and cancel_event.is_set():
                    why.append("cancelled")
                elif time.monotonic() - last_output[0] > _INACTIVITY_SECONDS:
                    why.append("stalled")
                else:
                    continue
                _kill_tree(_proc)
                return

        def _drain_stderr(_proc: subprocess.Popen = proc) -> None:  # type: ignore[type-arg]
            if _proc.stderr:
                for line in _proc.stderr:
                    last_output[0] = time.monotonic()
                    stripped = line.rstrip()
                    if stripped:
                        stderr_lines.append(stripped)
                        logger.debug("yt-dlp stderr: %s", stripped)

        stderr_thread = threading.Thread(target=_drain_stderr, daemon=True)
        stderr_thread.start()
        watcher = threading.Thread(target=_watch, daemon=True)
        watcher.start()

        try:
            for line in proc.stdout:
                last_output[0] = time.monotonic()
                line = line.rstrip()
                if on_progress:
                    m = _PROGRESS_RE.search(line)
                    if m:
                        on_progress(
                            ProgressEvent(
                                percent=float(m.group("pct")),
                                speed=_known(m.group("speed")),
                                eta=_known(m.group("eta")),
                                total_size=_known(m.group("size")),
                                fragment=m.group("frag") or "",
                            )
                        )
                        continue
                post = _POSTPROCESS_RE.match(line)
                if post:
                    status("processing", post.group(2) or post.group(1))
            proc.wait()
        finally:
            finished.set()
            watcher.join()
            stderr_thread.join(timeout=5)
            proc.stdout.close()
            if proc.stderr:
                proc.stderr.close()

        if why:
            _cleanup(output_path)
            for leftover in _audio_siblings(output_path) if source.audio_only else ():
                leftover.unlink(missing_ok=True)
            if why[0] == "stalled":
                logger.error("yt-dlp silent for too long: %s", output_path.name)
                status("failed", "yt-dlp stopped answering")
            return False

        if proc.returncode == 0 and source.audio_only:
            if audio_file(output_path) is not None:
                return True
        elif proc.returncode == 0:
            # 64 KB: only an empty file is a failure. A GIF can be a few KB.
            _MIN_SIZE = 1024 if source.loop else 64 * 1024
            if output_path.exists() and output_path.stat().st_size >= _MIN_SIZE:
                # Only once the video is known good, so a discarded attempt does
                # not leave orphaned subtitles behind.
                download_subtitles(source, output_path)
                _drop_shapes(output_path)
                return True
            actual = output_path.stat().st_size if output_path.exists() else 0
            logger.warning(
                "yt-dlp exited 0 but output is too small (%d bytes) for %s",
                actual,
                output_path.name,
            )

        # Clean up any partial/empty file left by yt-dlp before retrying or giving up
        _cleanup(output_path)
        for leftover in _audio_siblings(output_path) if source.audio_only else ():
            leftover.unlink(missing_ok=True)

        stderr = "\n".join(stderr_lines).strip()

        if proxy and warp.BOT_CHECK in stderr and attempt < _MAX_RETRIES - 1:
            # YouTube refuses WARP's address, not the video: go direct, at once.
            warp.set_youtube_direct(True)
            proxy = None
            continue

        if attempt < _MAX_RETRIES - 1 and _RETRYABLE.search(stderr):
            wait = _RETRY_BACKOFF[attempt]
            logger.warning(
                "yt-dlp transient error for %s (attempt %d/%d), retrying in %ds: %s",
                output_path.name,
                attempt + 1,
                _MAX_RETRIES,
                wait,
                stderr,
            )
            status(
                "retrying",
                f"attempt {attempt + 2}/{_MAX_RETRIES} in {wait}s — {_short(stderr)}",
            )
            time.sleep(wait)
            continue

        logger.error("yt-dlp failed for %s: %s", output_path.name, stderr)
        status("failed", _short(stderr) or "yt-dlp exited without a usable file")
        return False

    return False


def subtitle_path(output_path: Path, lang: str) -> Path:
    """Where a sidecar subtitle for *output_path* is written.

    ``<video stem>.<lang>.vtt`` — the convention VLC and mpv look for, so an
    external player picks it up with no configuration, and one the library can
    find by globbing the stem.
    """
    safe = sanitize_path_component(lang) or "sub"
    return output_path.with_suffix("").with_name(f"{output_path.stem}.{safe}.vtt")


def download_subtitles(source: StreamSource, output_path: Path) -> list[Path]:
    """Fetch the stream's sidecar subtitles alongside the finished video.

    These are the ones lifted out of the embed page (vidzy's `/srtproxy/` VTTs
    and the like); yt-dlp cannot see them, because they are never referenced by
    the manifest it is given. Subtitles carried *inside* the manifest are a
    separate matter, left to yt-dlp's own ``--write-subs``.

    Failures are logged and skipped rather than raised: the video is the
    download, and losing its subtitles should not fail the job or delete it.
    """
    written: list[Path] = []
    if not source.subtitles:
        return written

    headers = {"User-Agent": source.user_agent, "Referer": source.referer}
    with new_client(headers=headers) as client:
        for sub in source.subtitles:
            target = subtitle_path(output_path, sub.lang)
            try:
                resp = client.get(sub.url)
                resp.raise_for_status()
                body = srt_to_vtt(resp.content) if is_srt_url(sub.url) else resp.content
                target.write_bytes(body)
            except Exception as exc:  # noqa: BLE001 — best effort, see docstring
                logger.warning("Could not fetch subtitle %s: %s", sub.url[:80], exc)
                continue
            logger.debug("Wrote subtitle %s (%d bytes)", target.name, len(resp.content))
            written.append(target)
    return written


def _drop_shapes(output_path: Path) -> None:
    """Take the shapes out of the subtitles beside *output_path*, yt-dlp's too:
    a TV has these files burnt into the picture as they are."""
    beside = f"{glob.escape(output_path.stem)}.*.vtt"
    for path in output_path.parent.glob(beside):
        try:
            body = path.read_bytes()
            if (clean := without_shapes(body)) != body:
                path.write_bytes(clean)
        except OSError as exc:  # as above: the video is the download
            logger.warning("Could not clean subtitle %s: %s", path.name, exc)


def _known(value: str | None) -> str:
    """Drop yt-dlp's "Unknown" placeholders so the UI shows nothing instead."""
    if not value or value.startswith("Unknown") or value == "N/A":
        return ""
    return value


def _short(text: str, limit: int = 300) -> str:
    """Last meaningful line of a stderr blob, trimmed for display."""
    lines = [ln.strip() for ln in text.splitlines() if ln.strip()]
    if not lines:
        return ""
    # yt-dlp puts the actionable message on the last ERROR line when there is one.
    errors = [ln for ln in lines if "ERROR" in ln]
    msg = (errors or lines)[-1]
    return msg[:limit]


def _cleanup(path: Path) -> None:
    """Remove output file and any .part sibling left by a failed yt-dlp run."""
    for p in [path, path.with_suffix(path.suffix + ".part")]:
        try:
            if p.exists():
                p.unlink()
                logger.debug("Removed partial file: %s", p)
        except OSError:
            pass
