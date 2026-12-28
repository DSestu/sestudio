"""What is actually on disk under the download root.

Downloads are written to a fixed shape by ``_episode_path`` in
:mod:`sestudio.web.routes.downloads`::

    <root>/<Series>/Season NN/<LANG>/S01E02 - Title.mp4   # episodes
    <root>/<films dirname>/<LANG>/Title.mp4               # films

but that is only the shape *this* tool writes. A collection older than the tool
sits wherever its owner put it — loose in the root, or under an arrangement of
their own — so the whole tree is walked and every file is read for what its own
path says about it.

What the path cannot say — the real (unsanitised) series name, the poster, the
site it came from — is recorded separately at download time; see
``library.downloaded_files``. Anything the tool did not download has no such
record, so the path is the whole of what is known about it.
"""

from __future__ import annotations

import functools
import glob
import contextlib
import dataclasses
import hashlib
import os
import re
import subprocess
import collections
import threading
import time
import urllib.parse
from collections.abc import Iterator
from dataclasses import dataclass
from pathlib import Path

from sestudio import private
from sestudio.remotefs import RemoteFile, media_input
from sestudio.config import config_dir
from sestudio.media import ffmpeg_binary

# `S01E02`, the prefix written by `Episode.filename` — matched anywhere in the
# name, since a file from elsewhere usually carries the show's name in front of
# it. `1x02` is the other common spelling.
_EPISODE_RES = (
    re.compile(r"S(\d{1,3})[\s._-]*E(\d{1,3})", re.IGNORECASE),
    re.compile(r"(?<!\d)(\d{1,2})x(\d{1,2})(?!\d)", re.IGNORECASE),
)
# `Season 01`, and the `S01` a hand-made library tends to use instead.
_SEASON_RE = re.compile(r"^(?:Season|Saison|S)\s*(\d{1,3})$", re.IGNORECASE)

# Version folders, as `_episode_path` writes them.
_LANG_DIRS = frozenset({"vf", "vostfr", "vo", "vf-vostfr", "vfq", "vosta"})

# A file stored outside any language folder — hand-placed, or fetched before the
# app sorted them — still has to be playable. It gets its own language rather
# than none: the watch view pairs an episode with a file by language, so a file
# with no language could never be matched, and its row stayed unclickable.
UNKNOWN_LANG = "other"

# What counts as something to play. Everything else in the tree — artwork,
# subtitles, notes — is not the library's business.
_VIDEO_SUFFIXES = frozenset(
    {
        ".mp4",
        ".m4v",
        ".mkv",
        ".avi",
        ".mov",
        ".webm",
        ".ts",
        ".m2ts",
        ".wmv",
        ".flv",
        ".mpg",
        ".mpeg",
        ".ogv",
    }
)

_MEDIA_TYPES = {
    ".mp4": "video/mp4",
    ".m4v": "video/mp4",
    ".webm": "video/webm",
    ".ogv": "video/ogg",
    ".mkv": "video/x-matroska",
    ".avi": "video/x-msvideo",
    ".mov": "video/quicktime",
    ".ts": "video/mp2t",
    ".m2ts": "video/mp2t",
    ".wmv": "video/x-ms-wmv",
    ".flv": "video/x-flv",
    ".mpg": "video/mpeg",
    ".mpeg": "video/mpeg",
}

# Music. An audio file is never regrouped into a show: it is listed as a track
# (see `_describe_audio`).
_AUDIO_MEDIA_TYPES = {
    ".m4a": "audio/mp4",
    ".m4b": "audio/mp4",
    ".mp3": "audio/mpeg",
    ".opus": "audio/ogg",
    ".ogg": "audio/ogg",
    ".flac": "audio/flac",
    ".wav": "audio/wav",
}
_AUDIO_SUFFIXES = frozenset(_AUDIO_MEDIA_TYPES)
_MEDIA_TYPES.update(_AUDIO_MEDIA_TYPES)

#: An audiobook: for Media to play (SPEC-media-listen), never a track of Music.
_BOOK_SUFFIX = ".m4b"
_TRACK_SUFFIXES = _AUDIO_SUFFIXES - {_BOOK_SUFFIX}

#: The one library there is for now (SPEC-music §13.1): the download root.
LOCAL_LIBRARY = "local"
LOCAL_LIBRARY_LABEL = "This PC"

# Deep enough for any sane arrangement, shallow enough that a stray mount or a
# link loop cannot turn a listing into a filesystem crawl.
_MAX_DEPTH = 6

# When loose files in one folder count as a single numbered show. Three files is
# enough to establish a pattern; a prefix shorter than four characters is more
# likely a coincidence than a title; and a run tolerates a few oddly-named
# strays (a special, an extra) without breaking apart.
_RUN_MIN_FILES = 3
_RUN_MIN_PREFIX = 4
_RUN_MIN_NUMERIC = 0.8

# The tree changes only when a download finishes, and the views refetch on focus,
# so a short cache is enough to keep repeated listings off the filesystem.
_CACHE_TTL = 10.0

_lock = threading.Lock()
_cache: dict[str, tuple[float, list["DownloadedFile"]]] = {}
#: Bumped by `invalidate`: a scan begun before it may miss the change, and is not kept.
_changes = 0
#: Scans running now, by key: a caller that finds one waits for it, not walks too.
_flights: dict[str, threading.Event] = {}
#: Roots whose kept listing already fed the tag cache (see `_seed_tags`).
_seeded: set[str] = set()


@dataclass
class DownloadedFile:
    """One playable file, described by where it sits."""

    #: Path relative to the download root, POSIX separators. The id everywhere.
    path: str
    #: Folder name — sanitised, so not necessarily the title as the site spells it.
    series: str
    #: 0 for a film.
    season: int
    #: 0 when the name carries no SxxEyy prefix (films, and renamed files).
    number: int
    title: str
    #: Lower-cased folder name, or ``UNKNOWN_LANG`` for a file stored without
    #: one. Never empty, so every file can be matched by language.
    lang: str
    #: Directory that names the title, relative to the root — season and
    #: language folders stripped. '' for a file loose in the root. The client
    #: cannot work this out from `path`, because only the scan knows which
    #: parts of it were consumed.
    folder: str
    size: int
    mtime: float
    #: "video" or "audio". The fields below are only filled for audio.
    kind: str = "video"
    #: See `track_id`.
    track_id: str = ""
    artist: str = ""
    album: str = ""
    duration: float | None = None
    #: The genre tag; None when not read yet (a listing kept by an older build).
    genre: str | None = None
    #: What sestudio changed, for a version of a video (`version_of`): the rate
    #: its AI frames draw it up to, and its height. Both 0 for the original.
    ai_fps: int = 0
    height: int = 0
    #: And how fast it plays, under 1 for a slowed one (docs/SPEC-slow-motion.md).
    speed: float = 1

    @property
    def is_film(self) -> bool:
        return self.season == 0

    @property
    def is_track(self) -> bool:
        """Whether Music lists it."""
        return self.kind == "audio" and not self.path.lower().endswith(_BOOK_SUFFIX)


def media_type_for(file: Path | str) -> str:
    """Content type for a stored file, by extension.

    Only mp4 and webm play in a browser; the rest are listed and served all the
    same, because a renderer on the network may well handle what a browser will
    not, and hiding a file you own would be worse than failing to play it.
    """
    return _MEDIA_TYPES.get(Path(file).suffix.lower(), "application/octet-stream")


def _walk(root: Path, depth: int = 0) -> Iterator[Path]:
    """Every video file under *root*, at any depth (at `_MAX_DEPTH`, its own only).

    A media folder is arranged however its owner arranged it: ours writes
    ``<Series>/Season NN/<LANG>/``, but a collection that predates this tool sits
    wherever it was put — often loose in the root. So the whole tree is walked
    and each file is read for what it says about itself, rather than only the
    shape this tool happens to write.
    """
    stack: list[tuple[Path, int]] = [(root, depth)]
    while stack:
        directory, depth = stack.pop()
        try:
            entries = sorted(directory.iterdir())
        except OSError:
            continue  # unreadable mount or permission — skip, don't fail the scan
        for entry in entries:
            if entry.name.startswith("."):
                continue
            try:
                if entry.is_dir():
                    # Depth-capped, and symlinked directories are not followed:
                    # a media root can be a network mount, and a link loop there
                    # would hang the scan.
                    if depth < _MAX_DEPTH and not entry.is_symlink():
                        stack.append((entry, depth + 1))
                elif (
                    entry.suffix.lower() in _VIDEO_SUFFIXES | _AUDIO_SUFFIXES
                    and entry.stat().st_size > 0
                ):
                    yield entry
            except OSError:
                continue


def episode_of(stem: str) -> tuple[int, int, str] | None:
    """(season, number, title) read out of a filename, or None if it names no
    episode. The title is whatever follows the marker, which for our own files
    is the episode title and for a scene release is usually junk — either way it
    beats showing the raw filename."""
    for pattern in _EPISODE_RES:
        match = pattern.search(stem)
        if not match:
            continue
        rest = stem[match.end() :].strip(" -_.\u2013\u2014")
        return int(match.group(1)), int(match.group(2)), rest
    return None


def before_episode(stem: str) -> str:
    """What a name says before its episode marker: mostly the show's name."""
    marker = next((m for p in _EPISODE_RES if (m := p.search(stem))), None)
    return stem[: marker.start()] if marker else ""


def _describe(file: Path, root: Path, siblings: set[str]) -> DownloadedFile:
    """Read a file's own path for what it says about itself.

    The directories above it are consumed from the bottom up — a version folder,
    then a season folder — and whatever remains directly above names the show. A
    film is named by the file instead: it may sit loose in the root, or inside a
    folder holding a hundred others, and neither names it.

    An improved file goes by the name of what it was made from, so all the
    versions of a video are one title. *siblings* are the names beside it: "(720p)"
    alone is common in names from elsewhere, and only means that next to its original.
    """
    rel = file.relative_to(root)
    dirs = list(rel.parts[:-1])
    stem, ai_fps, height, speed = version_of(file.stem)
    if not ai_fps and speed == 1 and stem not in siblings:
        stem, height = file.stem, 0

    lang = UNKNOWN_LANG
    if dirs and dirs[-1].lower() in _LANG_DIRS:
        lang = dirs.pop().lower()

    season = 0
    if dirs:
        match = _SEASON_RE.match(dirs[-1])
        if match:
            season = int(match.group(1))
            dirs.pop()

    number = 0
    title = stem
    episode = episode_of(stem)
    if episode is not None:
        from_name, number, rest = episode
        # The folder wins when it gave one: `Season 02` is deliberate, whereas a
        # filename's `S01` is often left over from wherever the file came from.
        season = season or from_name
        title = rest or stem

    # An episode belongs to the folder above it; anything else stands alone.
    series = dirs[-1] if (season and dirs) else stem

    stat = file.stat()
    return DownloadedFile(
        path=rel.as_posix(),
        series=series,
        season=season,
        number=number,
        title=title,
        lang=lang,
        folder="/".join(dirs),
        size=stat.st_size,
        mtime=stat.st_mtime,
        ai_fps=ai_fps,
        height=height,
        speed=speed,
    )


def track_id(relative: str, library: str = LOCAL_LIBRARY) -> str:
    """Id of a track: a hash of its library and its path inside it.

    It survives rescans, restarts and moving the whole root, and it is what the
    queue and the analysis table key on. It does not survive a rename or a move
    of the file inside the library: the path is all a bare file has to say who it
    is, and a content hash would mean reading every file on every scan.
    """
    return hashlib.sha1(f"{library}\0{relative}".encode()).hexdigest()[:16]


# `Title [1234567]`: the numeric id SoundCloud downloads append.
_TRAILING_ID_RE = re.compile(r"\s*\[\d+\]$")
_ARTIST_SPLIT_RE = re.compile(r"\s+-\s+")


def parse_track_name(stem: str) -> tuple[str, str]:
    """(artist, title) out of a file name, for a file with no tags.

    ``Artist - Title [id]`` gives both; ``Title [id]`` gives a title and no artist.
    """
    stem = _TRAILING_ID_RE.sub("", stem).strip()
    parts = _ARTIST_SPLIT_RE.split(stem, maxsplit=1)
    return (parts[0].strip(), parts[1].strip()) if len(parts) == 2 else ("", stem)


def _describe_audio(file: Path, root: Path) -> DownloadedFile:
    rel = file.relative_to(root)
    artist, title, album, duration = audio_info(file)
    if not title:
        artist, title = parse_track_name(file.stem)
    stat = file.stat()
    folder = rel.parent.as_posix() if rel.parent.parts else ""
    return DownloadedFile(
        path=rel.as_posix(),
        series=rel.parent.name or title,
        season=0,
        number=0,
        title=title,
        lang=UNKNOWN_LANG,
        folder=folder,
        size=stat.st_size,
        mtime=stat.st_mtime,
        kind="audio",
        track_id=track_id(rel.as_posix()),
        artist=artist,
        album=album,
        duration=duration,
        genre=audio_genre(file),
    )


def _common_prefix(values: list[str]) -> str:
    first, last = min(values), max(values)
    for i, ch in enumerate(first):
        if i >= len(last) or last[i] != ch:
            return first[:i]
    return first


def numbered_run(stems: list[str]) -> str | None:
    """The shared prefix when these names differ only by a number, else None.

    This is what tells `One Piece/` (one show, a thousand files named alike)
    from `Movies/` (a thousand films named differently). Requiring the *whole*
    difference to be numeric is what keeps a trilogy apart: "The Matrix" and
    "The Matrix Reloaded" share a long prefix, but the remainder is a word.
    """
    if len(stems) < _RUN_MIN_FILES:
        return None
    lowered = [s.lower() for s in stems]
    prefix = _common_prefix(lowered)
    if len(prefix.strip(" -_.")) < _RUN_MIN_PREFIX:
        return None
    numeric = 0
    for stem in lowered:
        rest = re.sub(r"[^0-9a-z]+", "", stem[len(prefix) :])
        # Empty counts: one file may be exactly the prefix, the rest numbered.
        if not rest or rest.isdigit():
            numeric += 1
    return prefix if numeric >= len(stems) * _RUN_MIN_NUMERIC else None


def trailing_number(stem: str, prefix: str, fallback: int) -> int:
    """The number that distinguishes this file within its run."""
    digits = re.findall(r"\d+", stem[len(prefix) :] or stem)
    return int(digits[-1]) if digits else fallback


def _regroup_run(films: list[DownloadedFile], folder: str) -> None:
    """Rewrite a numbered run of loose files as one series, named by its folder.

    Left alone they are a thousand separate "films", each named after a file and
    each asking TMDB about a name it has never heard of. Named by the folder
    they are one title, and the lookup is one TMDB actually answers.
    """
    # Versions of one film share its title, and are not a run.
    prefix = numbered_run(list({f.title for f in films}))
    if prefix is None:
        return
    for index, film in enumerate(films, start=1):
        film.series = folder
        # Season 1 is a claim, but a modest one: the point is that these belong
        # together, and one flat folder gives nothing better to say.
        film.season = 1
        film.number = trailing_number(film.title.lower(), prefix, index)


def _scan_uncached(root: Path) -> list[DownloadedFile]:
    if not root.is_dir():
        return []

    # Grouped by folder, because whether a loose file is a film or one episode
    # of something cannot be told from the file alone — only from what sits
    # beside it.
    by_folder: dict[Path, list[Path]] = {}
    found: list[DownloadedFile] = []
    for file in _walk(root):
        if file.suffix.lower() in _AUDIO_SUFFIXES:
            found.append(_describe_audio(file, root))
        else:
            by_folder.setdefault(file.parent, []).append(file)

    for folder, files in by_folder.items():
        found.extend(_describe_folder(folder, files, root))
    return found


def _describe_folder(
    folder: Path, files: list[Path], root: Path
) -> list[DownloadedFile]:
    """The videos of one folder, which are read together (see `_scan_uncached`)."""
    names = {file.stem for file in files}
    described = [_describe(file, root, names) for file in files]
    # Only files that came out as standalone films are candidates: anything
    # already carrying SxxEyy, or sitting under `Season NN`, has said what
    # it is. Files loose in the root have no folder to be named after.
    if folder != root:
        films = [d for d in described if d.season == 0]
        if len(films) == len(described):
            _regroup_run(films, folder.name)
    return described


def files_in(root: str | Path | RemoteFile, folder: str) -> list[DownloadedFile]:
    """The files of one folder under *root*, as `scan` describes them."""
    base = root if isinstance(root, RemoteFile) else Path(root)
    directory = base.joinpath(*folder.split("/")) if folder else base
    audio: list[Path] = []
    videos: list[Path] = []
    for file in _walk(directory, _MAX_DEPTH):
        (audio if file.suffix.lower() in _AUDIO_SUFFIXES else videos).append(file)
    return [
        *(_describe_audio(file, base) for file in audio),
        *_describe_folder(directory, videos, base),
    ]


def scan(root: str | Path | RemoteFile) -> list[DownloadedFile]:
    """Every video file under *root*. Cached briefly; see ``_CACHE_TTL``.

    *root* may be a server's top folder (``remotefs.top``): it is walked the same
    way, over its protocol (SPEC-storage §9).
    """
    base = root if isinstance(root, RemoteFile) else Path(root)
    key = f"{root.storage['id']}:{root}" if isinstance(root, RemoteFile) else str(base)
    while True:
        now = time.monotonic()
        with _lock:
            hit = _cache.get(key)
            if hit and now - hit[0] < _CACHE_TTL:
                return hit[1]
            flight = _flights.get(key)
            leader, seen = flight is None, _changes
            if leader:
                flight = _flights[key] = threading.Event()
        if leader:
            break
        # Someone is already walking it: take the previous listing if there is
        # one, else (first start) wait, so nobody is handed an empty list.
        if hit:
            return hit[1]
        flight.wait()
    try:
        if not isinstance(root, RemoteFile):
            _seed_tags(base)
        files = _scan_uncached(base)
        with _lock:
            if seen == _changes:
                _cache[key] = (now, files)
    finally:
        with _lock:
            _flights.pop(key, None)
        flight.set()
    return files


def _seed_tags(root: Path) -> None:
    """Feed the tag cache from this root's kept listing, once per process.

    Without it a restart probes every audio file again with ffmpeg. The key is
    the file's own (path, size, mtime), so a changed file is not matched and is
    read again.
    """
    key = str(root)
    with _lock:
        if key in _seeded:
            return
        _seeded.add(key)
    from sestudio import storage

    try:
        kept = storage.kept_for(key)
    except Exception:  # a kept listing is a shortcut, never a reason to fail a scan
        return
    for f in kept:
        # genre None: listed by a build that did not keep it, so read it again.
        if f.kind == "audio" and f.genre is not None:
            k = (media_input(root / f.path), f.size, f.mtime)
            _audio_infos[k] = (f.artist, f.title, f.album, f.duration)
            _audio_genres[k] = f.genre


def audio_files(root: str | Path, library: str = LOCAL_LIBRARY) -> list[DownloadedFile]:
    """The audio files under *root*, with track ids of *library*.

    ``local`` ids are the ones every earlier build wrote; another library hashes
    its own id in, so the same relative path in two folders is two tracks.
    """
    files = [f for f in scan(root) if f.is_track]
    if library == LOCAL_LIBRARY:
        return files
    return [dataclasses.replace(f, track_id=track_id(f.path, library)) for f in files]


def invalidate() -> None:
    """Drop the cache, so the next scan sees a just-written or deleted file."""
    from sestudio import storage  # storage reads through this module

    global _changes
    with _lock:
        _changes += 1
        _cache.clear()
    storage.invalidate()


_DURATION_RE = re.compile(r"Duration:\s*(\d+):(\d\d):(\d\d(?:\.\d+)?)")
#: ffmpeg's report of each file, keyed on its identity; "" when it could not run.
_reports: dict[tuple[str, int, float], str] = {}


def _seconds(match: re.Match[str]) -> float:
    """The length a ``Duration:`` match (see `_DURATION_RE`) stands for."""
    hours, minutes, rest = match.groups()
    return int(hours) * 3600 + int(minutes) * 60 + float(rest)


def _identity(file: Path) -> tuple[str, int, float]:
    """What an answer about *file* is kept under: it changes when the file does."""
    stat = file.stat()
    return media_input(file), stat.st_size, stat.st_mtime


def _ffmpeg_report(file: Path) -> str | None:
    """What ``ffmpeg -i`` prints about *file*, or None when it cannot be read.

    One probe per file identity feeds `tracks_of`, `duration_of` and `audio_info`.
    There is no ffprobe beside the bundled ffmpeg, and describing a file it will
    not convert costs a fraction of a second; a failed probe is cached as well.
    """
    try:
        key = _identity(file)
    except OSError:
        return None
    if key not in _reports:
        text = ""
        try:
            # No output file: ffmpeg describes the input, complains, and exits.
            result = subprocess.run(
                [ffmpeg_binary(), "-nostdin", "-hide_banner", "-i", media_input(file)],
                timeout=30,
                check=False,
                stdout=subprocess.DEVNULL,
                stderr=subprocess.PIPE,
            )
            text = result.stderr.decode("utf-8", "replace")
        except (RuntimeError, OSError, subprocess.SubprocessError):
            pass  # no ffmpeg, or an unreadable file
        _reports[key] = text
    return _reports[key]


#: Seconds of a video its frame rate is measured over.
_RATE_SECONDS = 5
#: Codecs of the cover art a music file carries as a video stream.
_STILLS = frozenset({"mjpeg", "png", "bmp", "gif", "webp"})
#: What was measured of a file or stream whose header does not say, by its
#: identity: its frame rate, and its length (None while it is being read).
_rates: dict[object, float] = {}
_lengths: dict[object, float | None] = {}
_measure_lock = threading.Lock()


def _packet_times(before: list[str], source: str, stream: str) -> list[float]:
    """When each packet of *stream* starts, in seconds, and when the last one
    ends; without decoding any. *before*: input options."""
    try:
        run = subprocess.run(
            [ffmpeg_binary(), "-nostdin", "-v", "error", *before, "-i", source,
             "-map", stream, "-c", "copy", "-copyts", "-copypriorss", "1",
             "-f", "framecrc", "-"],
            timeout=3600, check=False, stdin=subprocess.DEVNULL,
            stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, text=True,
        )  # fmt: skip
    except (RuntimeError, OSError, subprocess.SubprocessError):
        return []
    tick = 0.0
    times: list[float] = []
    end = 0.0
    for line in run.stdout.splitlines():
        if line.startswith("#tb 0:"):
            num, den = line.split(":")[1].split("/")
            tick = int(num) / int(den)
        elif not line.startswith("#"):
            _index, _dts, pts, length, *_rest = (x.strip() for x in line.split(","))
            # A raw stream has no timestamps: a huge negative number.
            if abs(int(pts)) < 2**62:
                times.append(int(pts) * tick)
                end = max(end, (int(pts) + int(length)) * tick)
    return [*sorted(times), end] if times else []


def _measured_rate(key: object, before: list[str], source: str, stream: str) -> float:
    """The average frame rate over the first seconds, kept; 0 if there is none."""
    if key not in _rates:
        times = _packet_times([*before, "-t", str(_RATE_SECONDS)], source, stream)[:-1]
        span = times[-1] - times[0] if times else 0
        rate = round((len(times) - 1) / span, 2) if span > 0 else 0.0
        _rates[key] = rate if 1 <= rate <= 300 else 0.0
    return _rates[key]


def _measured_length(
    key: object, before: list[str], source: str, stream: str
) -> float | None:
    """How long it runs, from its last packet: found from its end, or by reading
    it through once. None while that goes on, and 0 when it cannot be told."""

    def work() -> None:
        found = 0.0
        # Far past any end: the read starts at the last keyframe there is.
        for seek in (["-ss", "360000", "-noaccurate_seek"], []):
            times = _packet_times([*before, *seek], source, stream)
            if times and times[-1] > 0:
                # A recording cut from a broadcast does not start at zero.
                first = _packet_times([*before, "-t", "1"], source, stream)
                found = max(0.0, times[-1] - (first[0] if first else 0.0))
                break
        _lengths[key] = found

    with _measure_lock:
        first = key not in _lengths
        if first:
            _lengths[key] = None
            reading = threading.Thread(target=work, daemon=True)
            reading.start()
    if first:
        reading.join(3)  # a short one is known at once
    return _lengths[key]


# `  Stream #0:1[0x2](fra): Audio: aac (LC) (mp4a / …), 44100 Hz, stereo, …`
# The language is in brackets when the muxer recorded one; `und` (or nothing) is
# what a file assembled by a downloader usually carries.
_STREAM_RE = re.compile(
    r"^\s*Stream #0:(\d+)(?:\[[^\]]*\])?(?:\((?P<lang>[^)]*)\))?: "
    r"(?P<kind>Audio|Subtitle): (?P<codec>[A-Za-z0-9_]+)"
)
# The video stream, for deciding whether a browser can play the file at all.
# Its codec is followed by any number of parenthesised notes — `(High)`,
# `(avc1 / 0x31637661)` — and then the pixel format, which matters as much as
# the codec: Chrome plays 8-bit H.264 and not the 10-bit High 10 profile an
# anime release often carries, and both report `h264`.
_VIDEO_STREAM_RE = re.compile(
    r"^\s*Stream #0:\d+(?:\[[^\]]*\])?(?:\([^)]*\))?: Video: (?P<codec>[A-Za-z0-9_]+)"
    r"(?:\s*\([^)]*\))*,\s*(?P<pix_fmt>[a-z0-9]+)"
)
# `, 1920x1080` on that same line. Searched for rather than matched in place:
# the pixel format's own notes, `(tv, bt709, progressive)`, sit in between.
_FRAME_SIZE_RE = re.compile(r",\s*(\d{2,5})x(\d{2,5})\b")
# `, 23.98 fps` — the stream's frame rate, there when ffmpeg knows it.
_FPS_RE = re.compile(r",\s*(\d+(?:\.\d+)?)\s*fps\b")

# `      title           : VF` inside a stream's own Metadata block. This is what
# a human named the track, and it beats "Track 2" whenever it is there.
_TITLE_RE = re.compile(r"^\s+title\s*:\s*(.+?)\s*$")

# Subtitles a browser can be given as text. Everything else in this list's place
# — PGS and VOBSUB — is a picture of a subtitle, and converting one to WebVTT is
# not a conversion but an OCR job, so those are reported and not offered.
_TEXT_SUBTITLE_CODECS = frozenset(
    {
        "subrip",
        "srt",
        "ass",
        "ssa",
        "mov_text",
        "webvtt",
        "text",
        "eia_608",
        "subviewer",
    }
)


@dataclass
class Track:
    """One audio or subtitle stream inside a file."""

    #: Index among streams of this kind — what ffmpeg's `-map 0:a:N` wants, and
    #: not the absolute stream number, which counts video too.
    index: int
    codec: str
    #: ISO-ish language as the container spells it, '' when it records none.
    lang: str
    #: The track's own name, when it has one.
    title: str
    default: bool
    #: Subtitles only: whether this can be served as WebVTT at all.
    text: bool = True

    @property
    def label(self) -> str:
        """What to show in a track menu.

        The title if the file names one, else the language, else the position —
        a menu of "Track 1 / Track 2" is poor but still better than blank rows.
        """
        return self.title or self.lang.upper() or f"Track {self.index + 1}"


@dataclass
class MediaTracks:
    audio: list[Track]
    subtitles: list[Track]
    #: Codec of the first video stream, '' when the file has none.
    video: str = ""
    #: Its pixel format, e.g. `yuv420p` or `yuv420p10le`. See `_VIDEO_STREAM_RE`.
    video_pix_fmt: str = ""
    #: PQ or HLG transfer: shown on an SDR picture without tone-mapping, washed out.
    video_hdr: bool = False
    #: Frame size of the first video stream, 0 when unknown.
    video_width: int = 0
    video_height: int = 0
    #: Its frame rate, 0 when unknown.
    video_fps: float = 0.0
    #: The rate sestudio drew it up to with AI, 0 when it did not (`version_mark`).
    ai_fps: int = 0

    @property
    def base_fps(self) -> float:
        """What another frame rate may be made from: 0 (none) once AI drew the
        frames, so that a file with AI frames always plays at its own rate."""
        return 0.0 if self.ai_fps else self.video_fps


def version_suffix(fps: int, height: int, speed: float = 1) -> str:
    """What an improved file's name ends with: " (60 fps AI, 720p, 0.25x)"."""
    parts = [f"{fps} fps AI"] if fps else []
    parts += [f"{height}p"] if height else []
    parts += [f"{speed:g}x"] if speed != 1 else []
    return f" ({', '.join(parts)})" if parts else ""


_VERSION_RE = re.compile(
    r" \((?=\d)(?:(\d+) fps AI(?:, |(?=\))))?(?:(\d+)p(?:, |(?=\))))?"
    r"(?:(0\.\d+)x)?(?<!, )\)$"
)


def version_of(stem: str) -> tuple[str, int, int, float]:
    """*stem* without what :func:`version_suffix` added, then the AI rate, the
    height and the speed that said: 0, 0 and 1 for a name with no such ending."""
    found = _VERSION_RE.search(stem)
    if not found:
        return stem, 0, 0, 1
    fps, height, speed = found.groups()
    return stem[: found.start()], int(fps or 0), int(height or 0), float(speed or 1)


def original_name(file: dict) -> str:
    """The name of a listed file, or for a version of the one it was made from."""
    name = Path(file["path"].rsplit("/", 1)[-1])
    if not (file["ai_fps"] or file["height"] or file["speed"] != 1):
        return name.name
    return version_of(name.stem)[0] + name.suffix


def version_rank(
    ai_fps: int, height: int, speed: float = 1
) -> tuple[float, int, bool, int]:
    """Sorts versions of a video, the one that plays by itself first: AI frames,
    then the original, then a file that is only smaller, and slowed ones last."""
    return -speed, -ai_fps, height > 0, -height


def version_mark(source_fps: float, ai_fps: int) -> str:
    """The comment inside a file sestudio improved. It outlives a new name, and is
    what says the frames are AI's: a name can be anyone's."""
    drawn = f", AI frames to {ai_fps} fps" if ai_fps else ""
    return f"sestudio: from {source_fps:g} fps{drawn}"


_MARK_RE = re.compile(
    r"^\s+comment\s*:\s*sestudio: from [\d.]+ fps, AI frames to (\d+) fps",
    re.IGNORECASE,
)
# `Display Matrix: rotation of -90.00 degrees`: a phone clip, stored lying down.
_ROTATED_RE = re.compile(r"rotation of -?(?:90|270)\.")


def _parse_streams(text: str) -> MediaTracks:
    """Read ffmpeg's own report of a file into its audio and subtitle tracks.

    Parsed from the human-readable output rather than ffprobe's JSON for the
    reason ``duration_of`` gives: there is no ffprobe beside the bundled ffmpeg.
    Titles arrive *after* the stream line they belong to, so the current track is
    held open until the next stream (or the end) closes it.
    """
    audio: list[Track] = []
    subtitles: list[Track] = []
    video = pix_fmt = ""
    hdr = False
    width = height = 0
    fps = 0.0
    ai_fps = 0
    current: Track | None = None

    for line in text.splitlines():
        if not video and (found := _VIDEO_STREAM_RE.match(line)):
            video, pix_fmt = found.group("codec").lower(), found.group("pix_fmt")
            # `yuv420p10le(tv, bt2020nc/bt2020/smpte2084)` — the transfer is last.
            hdr = "smpte2084" in line or "arib-std-b67" in line
            if size := _FRAME_SIZE_RE.search(line):
                width, height = int(size.group(1)), int(size.group(2))
            if rate := _FPS_RE.search(line):
                fps = float(rate.group(1))
            current = None  # a title after it belongs to the video, not a track
            continue
        if not video and (mark := _MARK_RE.match(line)):
            ai_fps = int(mark.group(1))
        if video and not audio and _ROTATED_RE.search(line):
            width, height = height, width  # as ffmpeg decodes it, and players show it
        match = _STREAM_RE.match(line)
        if match:
            kind = match.group("kind")
            lang = (match.group("lang") or "").strip()
            codec = match.group("codec").lower()
            bucket = audio if kind == "Audio" else subtitles
            current = Track(
                index=len(bucket),
                codec=codec,
                # `und` is the muxer's way of saying it does not know, which is
                # not a language and should not be offered as one.
                lang="" if lang.lower() in ("", "und") else lang,
                title="",
                default="(default)" in line,
                text=kind == "Audio" or codec in _TEXT_SUBTITLE_CODECS,
            )
            bucket.append(current)
            continue
        if current is not None:
            title = _TITLE_RE.match(line)
            if title:
                current.title = title.group(1)
                current = None  # one title per stream; don't take the next one's

    return MediaTracks(
        audio=audio,
        subtitles=subtitles,
        video=video,
        video_pix_fmt=pix_fmt,
        video_hdr=hdr,
        video_width=width,
        video_height=height,
        video_fps=fps,
        ai_fps=ai_fps,
    )


def tracks_of(file: Path) -> MediaTracks:
    """The audio and subtitle tracks inside *file*.

    Read from the cached `_ffmpeg_report`: the answer only changes when the file
    does, and a probe costs a process.
    """
    report = _ffmpeg_report(file)
    if report is None:
        return MediaTracks(audio=[], subtitles=[])
    tracks = _parse_streams(report)
    if tracks.video and not tracks.video_fps and tracks.video not in _STILLS:
        tracks.video_fps = _measured_rate(
            _identity(file), [], media_input(file), "0:v:0"
        )
    return tracks


def sidecar_subtitles(file: Path) -> list[tuple[str, Path]]:
    """`(language, path)` for the `.vtt` files sitting beside *file*.

    ``download_subtitles`` and yt-dlp's ``--write-subs`` both write
    ``<stem>.<lang>.vtt`` here, so the language is read back off the name. These
    are why the scan can ignore subtitle files and still find them: they are
    found from the video they belong to, not by walking for them. Those made by
    AI (``ai-<lang>``) are not among them: a player asks for these apart.
    """
    found: list[tuple[str, Path]] = []
    for candidate in sorted(file.parent.glob(f"{glob.escape(file.stem)}.*.vtt")):
        # `<stem>.<lang>.vtt` — whatever sits between the stem and the suffix.
        middle = candidate.name[len(file.stem) + 1 : -len(".vtt")]
        if middle and not middle.startswith("ai-"):
            found.append((middle, candidate))
    return found


def _subtitle_dir() -> Path:
    return config_dir() / "subs"


def _audio_dir() -> Path:
    return config_dir() / "audio"


# Audio a browser and a TV will both take as-is inside an mp4. Anything else —
# AC-3, E-AC-3, DTS, TrueHD, and the FLAC an anime release often carries — is
# re-encoded to AAC. Chrome plays none of those (I checked: `canPlayType` for
# ac-3 and ec-3 both answer ""), so copying them through would produce a file
# that plays picture and no sound, which is worse than waiting for an encode.
_BROWSER_SAFE_AUDIO = frozenset({"aac", "mp3"})


def browser_plays(codec: str) -> bool:
    """Whether a browser takes this audio codec as-is (see ``_BROWSER_SAFE_AUDIO``)."""
    return codec in _BROWSER_SAFE_AUDIO


# Containers a browser will open. Matroska is on the list because Chrome demuxes
# it (WebM is a subset); AVI, MPEG-TS, ASF and FLV are not, and no codec inside
# them changes that — Chrome answers `DEMUXER_ERROR_COULD_NOT_OPEN` before it
# ever looks at a stream.
_BROWSER_CONTAINERS = frozenset({".mp4", ".m4v", ".webm", ".mkv", ".mov", ".ogv"})

# Video a browser decodes. HEVC is deliberately absent: support for it depends on
# the machine's hardware, so a file that plays here would fail on the phone.
_BROWSER_SAFE_VIDEO = frozenset({"h264", "vp8", "vp9", "av1"})

# 8-bit 4:2:0 only. `yuv420p10le` is the High 10 profile an anime release often
# carries, which reports `h264` and plays in no browser.
_BROWSER_SAFE_PIX_FMTS = frozenset({"yuv420p", "yuvj420p", ""})


def browser_can_play(file: Path) -> bool:
    """Whether a browser can play *file* as it sits on disk.

    False means playback has to go through :func:`hls_segment` instead, which is
    the whole reason that exists: a third of a collection assembled over years is
    XviD in an AVI, or a TV recording in MPEG-TS, and none of it opens in a tab.
    """
    if file.suffix.lower() not in _BROWSER_CONTAINERS:
        return False
    tracks = tracks_of(file)
    if tracks.video and (
        tracks.video not in _BROWSER_SAFE_VIDEO
        or tracks.video_pix_fmt not in _BROWSER_SAFE_PIX_FMTS
    ):
        return False
    return not tracks.audio or browser_plays(tracks.audio[0].codec)


def chromecast_can_play(file: Path) -> bool:
    """Whether every Chromecast can play *file* as it sits on disk: H.264 in an
    mp4, narrower than a browser, which opens Matroska and newer codecs."""
    return (
        file.suffix.lower() in (".mp4", ".m4v")
        and tracks_of(file).video == "h264"
        and browser_can_play(file)
    )


def _audio_path(file: Path, relative: str, index: int) -> Path | None:
    """Where the rebuilt file for audio track *index* lives, made or not.

    None when there is no such track, or when it is the first track and plays
    as it is — then the original file is the answer and nothing is built.
    """
    tracks = tracks_of(file)
    if index < 0 or index >= len(tracks.audio):
        return None
    codec = tracks.audio[index].codec
    if index == 0 and browser_plays(codec):
        return None
    try:
        stat = file.stat()
    except OSError:
        return None
    key = hashlib.sha1(
        f"{private.cache_key(relative)}|{int(stat.st_mtime)}|{stat.st_size}|a{index}|{codec}".encode()
    ).hexdigest()
    return _audio_dir() / f"{key}.mp4"


def alternate_audio(file: Path, relative: str, index: int) -> Path | None:
    """*file* rebuilt with audio track *index* as its only audio, cached on disk.

    This is the whole of "switch audio track" in a browser. No browser implements
    `HTMLMediaElement.audioTracks`, so the track cannot be chosen client-side; the
    server has to hand over a file that already carries the wanted one. Jellyfin
    does the same thing, and for the same reason.

    The video is always copied, never re-encoded, so this costs about a second
    for a whole episode. The audio is copied too unless its codec would not play
    (see ``_BROWSER_SAFE_AUDIO``), which is the only case that spends real time.

    Cached under the file's identity and the track index, so switching back and
    forth pays once. Returns None when there is no such track, and for a first
    track that already plays — that one is the original file, and a copy of it
    would be pure waste. A first track that does *not* play (AC-3 in a rip) is
    rebuilt like any other: without that, the file plays picture and no sound.
    """
    out = _audio_path(file, relative, index)
    if out is None:
        return None
    if out.is_file() and out.stat().st_size > 0:
        # Touched so eviction reads it as recently used, not merely old.
        out.touch()
        return out
    key = out.stem
    codec = tracks_of(file).audio[index].codec

    try:
        binary = ffmpeg_binary()
    except RuntimeError:
        return None
    out.parent.mkdir(parents=True, exist_ok=True)

    audio_args = (
        ["-c:a", "copy"]
        if codec in _BROWSER_SAFE_AUDIO
        else ["-c:a", "aac", "-b:a", "192k"]
    )
    tmp = out.with_name(f"{key}.{os.getpid()}.{threading.get_ident()}.tmp.mp4")
    try:
        result = subprocess.run(
            [
                binary,
                "-nostdin",
                "-loglevel",
                "error",
                "-y",
                "-i",
                media_input(file),
                "-map",
                "0:v:0",
                "-map",
                f"0:a:{index}",
                "-c:v",
                "copy",
                *audio_args,
                # Index at the front: this file is served with byte ranges and
                # cast to renderers, both of which need to seek without first
                # fetching the tail.
                "-movflags",
                "+faststart",
                str(tmp),
            ],
            # Generous: a copy takes a second, but re-encoding the audio of a long
            # film is minutes, and dying half way would leave the track permanently
            # unavailable.
            timeout=1800,
            check=False,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
        )
        if result.returncode == 0 and tmp.is_file() and tmp.stat().st_size > 0:
            os.replace(tmp, out)
            # Lazy: hls_encode imports this module.
            from sestudio.hls_encode import _prune_video_cache

            _prune_video_cache(keep=out)
            return out
        return None
    except (OSError, subprocess.SubprocessError):
        return None
    finally:
        # Windows can hold a file a moment past its writer (an antivirus scan):
        # left for the cache's pruning rather than failing the segment.
        with contextlib.suppress(OSError):
            tmp.unlink(missing_ok=True)


@dataclass
class StreamProbe:
    """What ffmpeg reports of a stream it reads over HTTP."""

    duration: float
    width: int
    height: int
    #: The best picture, by height, among the video streams; an HLS master
    #: lists one per variant, and the first is often the smallest.
    video: int
    #: The audio beside it: the same position when every variant carries its
    #: own, else the first (a shared audio rendition).
    audio: int
    hdr: bool
    hls: bool
    #: The best picture's frame rate, 0 when unknown.
    fps: float = 0.0
    #: Whether a Chromecast decodes it: 8-bit H.264, and AAC or MP3.
    cast: bool = False
    #: Whether its sound is what a browser takes in any container: AAC, stereo
    #: at most.
    plain_sound: bool = False


_probes: dict[str, StreamProbe | None] = {}
# One probe per URL at a time: a player opening a stream asks several routes for
# it at once, and each would otherwise run its own ffmpeg over the network.
_probe_locks: collections.defaultdict[str, threading.Lock] = collections.defaultdict(
    threading.Lock
)


@functools.cache
def _extension_picky() -> bool:
    """Whether this ffmpeg's HLS reader refuses segments by file extension.

    Since 7.1 it does, and proxied segment URLs carry none (hosts that disguise
    segments as `.png` would fail anyway), so the check is turned off where it
    exists. Asked of the binary, since the option is an error where it is not.
    """
    try:
        result = subprocess.run(
            [ffmpeg_binary(), "-hide_banner", "-h", "demuxer=hls"],
            timeout=15,
            check=False,
            capture_output=True,
        )
    except (RuntimeError, OSError, subprocess.SubprocessError):
        return False
    return b"extension_picky" in result.stdout


def stream_input_opts(probe: StreamProbe | None, *, hls: bool) -> list[str]:
    """ffmpeg input options for reading a stream over HTTP."""
    # A stalled upstream fails the run rather than hanging the player on it.
    opts = ["-rw_timeout", "30000000"]
    if (probe.hls if probe else hls) and _extension_picky():
        opts += ["-extension_picky", "0"]
    return opts


def _open_command(url: str, hls: bool) -> list[str]:
    """ffmpeg only opening *url*, which has it report what is inside."""
    opts = stream_input_opts(None, hls=hls)
    return [ffmpeg_binary(), "-nostdin", "-hide_banner", *opts, "-i", url]


def glance_stream(
    url: str, *, hls: bool, stop: threading.Event, limit: float = 30
) -> StreamProbe | None:
    """What *url* says of itself on opening, never measured further as
    `probe_stream` does; None when unreadable, or killed by *stop*."""
    try:
        with subprocess.Popen(
            _open_command(url, hls), stdout=subprocess.DEVNULL, stderr=subprocess.PIPE
        ) as proc:
            until = time.monotonic() + limit
            while True:
                try:
                    _out, report = proc.communicate(timeout=0.2)
                    break
                except subprocess.TimeoutExpired:
                    if stop.is_set() or time.monotonic() > until:
                        proc.kill()
    except (RuntimeError, OSError):
        return None
    return _parse_stream_probe(report.decode("utf-8", "replace"), hls)


def probe_stream(url: str, *, hls: bool) -> StreamProbe | None:
    """Length, picture size and best streams of *url*; None when unreadable.

    Cached per URL: the probe reads the playlist (or the mp4's index) over the
    network, which is seconds, and every segment would otherwise repeat it.
    """
    with _probe_locks[url]:
        return _probe_stream(url, hls)


def _probe_stream(url: str, hls: bool) -> StreamProbe | None:
    if url in _probes:
        found = _probes[url]
        if found and not found.duration and not hls:
            found.duration = _lengths.get(url) or 0.0
        return found
    found = None
    try:
        result = subprocess.run(
            _open_command(url, hls),
            timeout=60,
            check=False,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.PIPE,
        )
        found = _parse_stream_probe(result.stderr.decode("utf-8", "replace"), hls)
    except (RuntimeError, OSError, subprocess.SubprocessError):
        found = None
    if found is not None:
        opts, stream = stream_input_opts(found, hls=hls), f"0:v:{found.video}"
        if not found.duration and hls:
            found.duration, said = _playlist_facts(url)
            if not found.duration:
                # A live one may open on an advert, of another size and rate.
                found.width, found.height = said[:2] if said[1] else (
                    found.width, found.height
                )  # fmt: skip
                found.fps = said[2] or found.fps
        elif not found.duration:
            found.duration = _measured_length(url, opts, url, stream) or 0.0
        if not found.fps:
            found.fps = _measured_rate(url, opts, url, stream)
    # A failure is not cached: the host may only have been slow this once.
    if found is not None:
        _probes[url] = found
    return found


def _playlist_facts(url: str) -> tuple[float, tuple[int, int, float]]:
    """The length of a recorded HLS stream, its segments added up; 0 for a live
    one, whose playlist has no end. And the width, height and frame rate its
    master says it has, 0 for what it does not."""
    import httpx

    said = (0, 0, 0.0)

    try:
        # The server's own proxy, which may be its self-signed HTTPS front.
        with httpx.Client(verify=False, timeout=30, follow_redirects=True) as client:
            for _hop in range(2):  # a master, then the variant it names
                text = client.get(url).text
                lines = [x.strip() for x in text.splitlines() if x.strip()]
                if "#EXT-X-STREAM-INF" not in text:
                    break
                at = next(i for i, x in enumerate(lines) if "#EXT-X-STREAM-INF" in x)
                size = re.search(r"[:,]RESOLUTION=(\d+)x(\d+)", lines[at])
                rate = re.search(r"[:,]FRAME-RATE=([\d.]+)", lines[at])
                said = (
                    int(size.group(1)) if size else 0,
                    int(size.group(2)) if size else 0,
                    float(rate.group(1)) if rate else 0.0,
                )
                url = urllib.parse.urljoin(
                    url, next(x for x in lines[at:] if x[0] != "#")
                )
    except (httpx.HTTPError, StopIteration):
        return 0.0, said
    if "#EXT-X-ENDLIST" not in text and "#EXT-X-PLAYLIST-TYPE:VOD" not in text:
        return 0.0, said
    ends = (float(x[8:].split(",")[0]) for x in lines if x.startswith("#EXTINF:"))
    return sum(ends), said


def _parse_stream_probe(text: str, hls: bool) -> StreamProbe | None:
    duration = _DURATION_RE.search(text)
    # A live stream has no length: 0, which everything reads as unknown.
    if not duration and "Duration: N/A" not in text:
        return None
    videos: list[tuple[int, int, bool, float]] = []
    common: list[bool] = []
    audios: list[str] = []
    plain: list[bool] = []
    for line in text.splitlines():
        if found := _VIDEO_STREAM_RE.match(line):
            common.append(
                found.group("codec").lower() == "h264"
                and found.group("pix_fmt") in _BROWSER_SAFE_PIX_FMTS
            )
            size = _FRAME_SIZE_RE.search(line)
            w, h = (int(size.group(1)), int(size.group(2))) if size else (0, 0)
            rate = _FPS_RE.search(line)
            hdr = "smpte2084" in line or "arib-std-b67" in line
            videos.append((w, h, hdr, float(rate.group(1)) if rate else 0.0))
        elif (match := _STREAM_RE.match(line)) and match.group("kind") == "Audio":
            audios.append(match.group("codec").lower())
            plain.append(
                audios[-1] == "aac" and (", stereo" in line or ", mono" in line)
            )
    if not videos:
        return None
    best = max(range(len(videos)), key=lambda i: videos[i][1])
    width, height, hdr, fps = videos[best]
    return StreamProbe(
        duration=_seconds(duration) if duration else 0.0,
        width=width,
        height=height,
        video=best,
        audio=best if len(audios) == len(videos) else 0,
        hdr=hdr,
        hls=hls,
        fps=fps,
        cast=common[best] and all(map(browser_plays, audios)),
        plain_sound=all(plain),
    )


def extracted_subtitle(file: Path, relative: str, index: int) -> Path | None:
    """A subtitle track lifted out of *file* as WebVTT, cached on disk.

    Needed because no browser exposes the subtitle tracks inside a container:
    they have to become the sidecar files a `<track>` element can load. Cached
    under the file's identity and the track index, exactly as ``thumbnail`` is,
    so this costs one ffmpeg run per track, once.

    Returns None when the track cannot be text — a PGS or VOBSUB track is an
    image and only burning it into the video would show it.
    """
    tracks = tracks_of(file)
    if index >= len(tracks.subtitles) or not tracks.subtitles[index].text:
        return None
    try:
        stat = file.stat()
    except OSError:
        return None

    key = hashlib.sha1(
        f"{private.cache_key(relative)}|{int(stat.st_mtime)}|{stat.st_size}|{index}".encode()
    ).hexdigest()
    out = _subtitle_dir() / f"{key}.vtt"
    if out.is_file() and out.stat().st_size > 0:
        return out

    try:
        binary = ffmpeg_binary()
    except RuntimeError:
        return None
    out.parent.mkdir(parents=True, exist_ok=True)

    # Written aside and moved into place, so two players asking for the same
    # track at once waste work at worst and never read a half-written file.
    tmp = out.with_name(f"{key}.{os.getpid()}.{threading.get_ident()}.tmp.vtt")
    try:
        result = subprocess.run(
            [
                binary,
                "-nostdin",
                "-loglevel",
                "error",
                "-y",
                "-i",
                media_input(file),
                "-map",
                f"0:s:{index}",
                "-f",
                "webvtt",
                str(tmp),
            ],
            timeout=120,
            check=False,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
        )
        if result.returncode == 0 and tmp.is_file() and tmp.stat().st_size > 0:
            os.replace(tmp, out)
            return out
        return None
    except (OSError, subprocess.SubprocessError):
        return None
    finally:
        # Windows can hold a file a moment past its writer (an antivirus scan):
        # left for the cache's pruning rather than failing the segment.
        with contextlib.suppress(OSError):
            tmp.unlink(missing_ok=True)


def duration_of(file: Path) -> float | None:
    """Length in seconds, or None when it cannot be determined.

    Read from ffmpeg's own report rather than ffprobe: there is no ffprobe
    alongside the bundled ffmpeg, and asking ffmpeg to describe a file it will
    not convert costs a fraction of a second.

    Needed for DLNA: a renderer will only offer "jump to a timestamp" for media
    the server says it can seek by time, and time cannot be turned into a byte
    offset without knowing how long the file runs.
    """
    report = _ffmpeg_report(file)
    if match := _DURATION_RE.search(report) if report else None:
        return _seconds(match)
    # Read, but its header does not say: a recording never finished properly.
    if not report or "Duration: N/A" not in report:
        return None
    stream = "0:v:0" if tracks_of(file).video else "0:a:0"
    return _measured_length(_identity(file), [], media_input(file), stream) or None


def measuring(target: Path | str) -> bool:
    """Whether a file, or a stream's URL, is being read through for its length."""
    try:
        key = target if isinstance(target, str) else _identity(target)
    except OSError:
        return False
    return _lengths.get(key, 0) is None


_META_RE = re.compile(r"^    (title|artist|album|genre)\s*:\s*(.*?)\s*$", re.IGNORECASE)
_audio_infos: dict[tuple[str, int, float], tuple[str, str, str, float | None]] = {}
_audio_genres: dict[tuple[str, int, float], str] = {}


def audio_genre(file: Path) -> str:
    """The genre tag of an audio file ("" when untagged), read with `audio_info`."""
    audio_info(file)
    try:
        stat = file.stat()
    except OSError:
        return ""
    return _audio_genres.get((media_input(file), stat.st_size, stat.st_mtime), "")


def audio_info(file: Path) -> tuple[str, str, str, float | None]:
    """(artist, title, album, duration) read from a file's tags; "" when untagged.

    From ffmpeg's report, like `duration_of`: the file-level tags are the
    ``Metadata:`` block before ``Duration:`` (stream tags sit deeper).
    """
    try:
        stat = file.stat()
    except OSError:
        return "", "", "", None
    key = (media_input(file), stat.st_size, stat.st_mtime)
    if key in _audio_infos:
        return _audio_infos[key]
    tags: dict[str, str] = {}
    seconds: float | None = None
    for line in (_ffmpeg_report(file) or "").splitlines():
        if line.lstrip().startswith("Duration:"):
            if match := _DURATION_RE.search(line):
                seconds = _seconds(match)
            break
        if match := _META_RE.match(line):
            tags.setdefault(match.group(1).lower(), match.group(2))
    info = (
        tags.get("artist", ""),
        tags.get("title", ""),
        tags.get("album", ""),
        seconds,
    )
    _audio_infos[key] = info
    _audio_genres[key] = tags.get("genre", "")
    return info


def content_features(time_seekable: bool) -> str:
    """The ``contentFeatures.dlna.org`` value for a stored file.

    ``DLNA.ORG_OP`` is two flags: time-seek then byte-seek. Byte-seek is always
    true here — the file is served with Range support. Time-seek is claimed only
    when the duration is known, because claiming it without being able to answer
    a ``TimeSeekRange`` request is what makes a renderer sit there doing nothing.

    Advertising this at all is the point: told nothing, a renderer decides for
    itself whether the media can be seeked, and for anything it cannot index —
    an mp4 with its moov at the end, a container it half-knows — it decides no,
    and the TV reports the action as unavailable.
    """
    op = "11" if time_seekable else "01"
    # Streaming transfer mode, plus the usual background-transfer and
    # connection-stall flags every DLNA server sends.
    return f"DLNA.ORG_OP={op};DLNA.ORG_FLAGS=01700000000000000000000000000000"


def resolve(root: str | Path, relative: str) -> Path:
    """Absolute path for a client-supplied relative path, confined to *root*.

    Raises ``ValueError`` for anything that escapes — this is the only place a
    caller-controlled filesystem path is turned into a real one, so the check
    lives here rather than in each route.
    """
    base = Path(root).resolve()
    target = (base / relative).resolve()
    if not target.is_relative_to(base):
        raise ValueError("path escapes the download root")
    return target
