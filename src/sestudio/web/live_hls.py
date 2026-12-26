"""A live HLS stream re-encoded as it is published, one of its segments giving
one of ours (docs/SPEC-stream-fixes.md F2).

What a recorded stream's builder relies on is not there: no length, so no list
of segments up front, and nothing to seek in. The source's playlist is followed
instead, while somebody plays it, and each segment it adds is encoded on its
own, on the source's own clock.
"""

from __future__ import annotations

import asyncio
import dataclasses
import logging
import math
import re
import subprocess
import threading
import time
import urllib.parse
import uuid
import wave
from concurrent.futures import Future
from datetime import datetime
from pathlib import Path

import httpx

from sestudio import downloaded, hls_encode, interpolate
from sestudio.voices import sound as voices
from sestudio.web import hls as hls_builds

logger = logging.getLogger(__name__)

#: Quality (a rung) and frame rate.
Settings = tuple[int, int]

#: Seconds after the last ask that a stream is still followed, and that its
#: segments are kept.
FOLLOWED_FOR = 30.0
KEPT_FOR = 60.0
#: Seconds without an ask after which nothing more is made at a viewer's settings.
VIEWER_FOR = 15.0
#: Segments ours stops short of the source's newest with AI frames: the time
#: there is to draw one.
DRAWN_BEHIND = 2
#: Segments kept past those the source still lists, for a player that lags.
LAGGING = 3
#: Seconds behind the live edge a viewer with AI voices is kept: what they take.
VOICED_BEHIND = 30.0
#: Segments listed for one, and at least so many from the start: a stream just
#: opened has less than that behind it, and catches up as they play.
VOICED_LISTED, VOICED_FIRST = 6, 3
#: Failed reads of the playlist after which the master is read again: some hosts
#: end the address a master gave out.
FAILURES = 3

_URI = re.compile(r'URI="([^"]*)"')
_ATTR = re.compile(r'([A-Z0-9-]+)=("[^"]*"|[^,]*)')
#: What stands before a segment and has to be said again when it is read alone.
_NEEDED = ("#EXT-X-KEY", "#EXT-X-MAP")


@dataclasses.dataclass
class Piece:
    """One segment of a playlist, with all it takes to read it alone."""

    seq: int
    seconds: float
    uri: str
    head: tuple[str, ...]
    fresh: bool  # after a discontinuity
    clock: float | None  # when it was filmed, if said


@dataclasses.dataclass
class Segment:
    """A segment of ours: the source's picture, and its sound when apart."""

    number: int
    #: Seconds of the stream before it, counted from the first one read.
    at: float
    #: Changes at each discontinuity: segments of one run follow each other.
    run: int
    video: Piece
    audio: Piece | None


def parse_media(text: str, url: str) -> tuple[list[Piece], float, bool]:
    """A media playlist's segments, its target duration, and whether it ended."""
    pieces: list[Piece] = []
    seq, target, seconds, fresh = 0, 6.0, 0.0, False
    clock: float | None = None
    standing: dict[str, str] = {}
    once: list[str] = []
    for line in filter(None, map(str.strip, text.splitlines())):
        name, _, value = line.partition(":")
        if name in _NEEDED:
            standing[name] = _URI.sub(
                lambda m: f'URI="{urllib.parse.urljoin(url, m.group(1))}"', line
            )
        elif name == "#EXTINF":
            seconds = float(value.split(",")[0])
        elif name == "#EXT-X-MEDIA-SEQUENCE":
            seq = int(value)
        elif name == "#EXT-X-TARGETDURATION":
            target = float(value)
        elif name == "#EXT-X-BYTERANGE":
            once.append(line)
        elif name == "#EXT-X-DISCONTINUITY":
            fresh = True
        elif name == "#EXT-X-PROGRAM-DATE-TIME":
            try:
                clock = datetime.fromisoformat(value.replace("Z", "+00:00")).timestamp()
            except ValueError:
                clock = None
        elif not line.startswith("#"):
            head = (*standing.values(), *once)
            uri = urllib.parse.urljoin(url, line)
            pieces.append(Piece(seq, seconds, uri, head, fresh, clock))
            seq, fresh, once = seq + 1, False, []
            clock = clock + seconds if clock is not None else None
    return pieces, target, "#EXT-X-ENDLIST" in text


def sound_for(video: Piece, pictures: list[Piece], sounds: list[Piece]) -> Piece | None:
    """The sound of *video* in a playlist of its own: by number when the two
    number alike, else by time. None when it is not published yet."""
    # Numbered in a row, as a playlist is.
    at = video.seq - sounds[0].seq if sounds else -1
    alike = sounds[at] if 0 <= at < len(sounds) else None

    def apart(other: Piece) -> float:
        if video.clock is None or other.clock is None:
            return 0.0
        return abs(other.clock - video.clock)

    if alike and apart(alike) < video.seconds / 2:
        return alike
    if video.clock is not None and all(s.clock is not None for s in sounds):
        near = min(sounds, key=apart, default=None)
        return near if near and apart(near) < video.seconds / 2 else None
    if not sounds or max(pictures[0].seq, sounds[0].seq) <= min(
        pictures[-1].seq, sounds[-1].seq
    ):
        return None  # they number alike: this one is still to come
    # No numbers nor clock in common: as far from the end in both.
    # shortcut: exact only where both cut segments of one length; read every
    # sound segment a picture overlaps if a host cuts them otherwise.
    back = len(pictures) - pictures.index(video)
    return sounds[-back] if back <= len(sounds) else None


def _get(url: str) -> httpx.Response:
    # The server's own proxy: its HTTPS front has a self-signed certificate.
    with httpx.Client(verify=False, timeout=15, follow_redirects=True) as client:
        return client.get(url).raise_for_status()


class Live:
    """One live stream, followed while it is asked for."""

    def __init__(self, url: str, probe: downloaded.StreamProbe) -> None:
        self.url, self.probe = url, probe
        self.id = uuid.uuid4().hex[:12]
        self.segments: dict[int, Segment] = {}
        #: The oldest of them the source still lists.
        self.oldest = 0
        self.target, self.ended = 6.0, False
        self.asked = time.monotonic()
        #: Per viewer: the settings it plays at, when it last asked, and the
        #: last segment it was sent.
        self.viewers: dict[str, tuple[Settings, float, int | None]] = {}
        #: Per settings: whether the last segment sent was drawn by AI.
        self.shown: dict[Settings, bool] = {}
        self._lists: tuple[str, str | None] | None = None
        #: What to add to a number of the source's for ours, which never goes back.
        self._offset = 0
        self._run = 0
        self._length = 0.0
        #: Its sound for AI voices, once they are asked for (see `media`).
        self._media: voices.Media | None = None
        self._restarted = False
        self._failures = 0
        self._lock = threading.Lock()
        self._read = threading.Event()
        threading.Thread(target=self._follow, daemon=True, name="live-hls").start()

    # Following the source.

    def _playlists(self) -> tuple[str, str | None]:
        """The picture's playlist and the sound's, when that has its own, off
        the master. Read once: some hosts open a new session at each read."""
        if self._lists is None:
            found = _get(self.url)
            base, lines = str(found.url), found.text.splitlines()
            at = next(
                (i for i, x in enumerate(lines) if x.startswith("#EXT-X-STREAM-INF")),
                -1,
            )
            if at < 0:
                self._lists = (self.url, None)
                return self._lists
            group = dict(_ATTR.findall(lines[at])).get("AUDIO")
            sound = None
            for line in lines:
                attrs = dict(_ATTR.findall(line))
                if (
                    line.startswith("#EXT-X-MEDIA:")
                    and attrs.get("TYPE") == "AUDIO"
                    and attrs.get("GROUP-ID") == group
                    and "URI" in attrs
                    and (sound is None or attrs.get("DEFAULT") == "YES")
                ):
                    sound = urllib.parse.urljoin(base, attrs["URI"].strip('"'))
            picture = next(x for x in lines[at + 1 :] if x.strip() and x[0] != "#")
            self._lists = (urllib.parse.urljoin(base, picture.strip()), sound)
        return self._lists

    def _refresh(self) -> None:
        """Read the source's playlists and add what they gained."""
        picture, sound = self._playlists()
        # The sound first: what the picture then lists, it has or is about to.
        sounds = parse_media(_get(sound).text, sound)[0] if sound else []
        pictures, self.target, self.ended = parse_media(_get(picture).text, picture)
        if not pictures:
            return
        with self._lock:
            newest = max(self.segments, default=None)
            last = self.segments[newest] if newest is not None else None
            if last and (
                self._restarted
                or pictures[-1].seq + self._offset < newest - len(pictures)
            ):
                # Another session, counting from its own start.
                self._offset = newest + 1 - pictures[0].seq
                self._run += 1
                if last.video.clock is not None:
                    seen = last.video.clock + last.video.seconds / 2
                    pictures = [p for p in pictures if (p.clock or math.inf) > seen]
                    if pictures:
                        self._offset = newest + 1 - pictures[0].seq
            if not pictures:
                return
            self._restarted = False
            for piece in pictures:
                number = piece.seq + self._offset
                if newest is not None and number <= newest:
                    continue
                heard = sound_for(piece, pictures, sounds) if sound else None
                if sound and heard is None:
                    continue  # still to come, or gone from the sound's list
                if self.segments and (piece.fresh or number - 1 not in self.segments):
                    self._run += 1
                self.segments[number] = Segment(
                    number, self._length, self._run, piece, heard
                )
                self._length += piece.seconds
            self.oldest = pictures[0].seq + self._offset
            back = VOICED_BEHIND + (VOICED_LISTED + LAGGING) * self.target
            gone = [
                n
                for n, s in self.segments.items()
                if n < self.oldest - LAGGING
                and not (self._media and s.at > self._length - back)
            ]
            for number in gone:
                del self.segments[number]
            if self._media:
                self._media.duration = self._length
                self._media.live = not self.ended
                oldest = min((s.at for s in self.segments.values()), default=0.0)
        if self._media and gone and (take := voices.TAKES.get(self._media.key)):
            take.let_go(oldest)
        for number in gone:
            self._drop(f"-{number}-")
            for settings in list(self.shown):
                for pool in (hls_builds.RAW, hls_builds.DRAWN):
                    built = pool.built.get(self._key(settings))
                    if built:
                        built[1].pop(number, None)

    def _follow(self) -> None:
        try:
            while not self.ended and time.monotonic() - self.asked < FOLLOWED_FOR:
                try:
                    self._refresh()
                    self._failures = 0
                    self._read.set()
                except (httpx.HTTPError, StopIteration, ValueError) as exc:
                    logger.warning("Live playlist not read: %s", exc)
                    self._failures += 1
                    if self._failures % FAILURES == 0:
                        self._lists, self._restarted = None, True
                        self._read.set()
                now = time.monotonic()
                for settings in {
                    s
                    for s, at, _ in list(self.viewers.values())
                    if now - at < VIEWER_FOR
                }:
                    self._make(settings)
                time.sleep(max(0.5, min(self.target / 2, 3.0)))
            while time.monotonic() - self.asked < KEPT_FOR:
                time.sleep(1)
        finally:
            self.close()

    def close(self) -> None:
        """Forget the stream: nothing made of it is left."""
        with _lock:
            if LIVES.get(self.url) is self:
                del LIVES[self.url]
        for settings in list(self.shown):
            hls_builds.RAW.call_off(self._key(settings))
            hls_builds.DRAWN.call_off(self._key(settings))
            hls_builds.DRAW_SPEED.pop(self._key(settings), None)
        self._drop("-")
        if self._media:
            voices.WANTS.pop(self._media.key, None)
            voices.drop(self._media.key)

    def _drop(self, part: str) -> None:
        for path in hls_encode._hls_dir().glob(f"live-{self.id}{part}*"):
            try:
                path.unlink(missing_ok=True)
            except OSError:  # being sent, on Windows: the cache's pruning takes it
                pass

    # Read as one stream, for a TV.

    def at(self, seconds: float | None, voiced: bool = False) -> tuple[int, float]:
        """The segment *seconds* into the stream, and how far into it: the
        closest still there. None: where a viewer who arrives now starts, held
        back for AI voices when *voiced*."""
        self.asked = time.monotonic()
        self._read.wait(20)
        with self._lock:
            found = sorted(self.segments.values(), key=lambda s: s.number)
        if not found:
            return 0, 0.0
        if seconds is None and voiced:
            seconds = max(found[0].at, self._length - VOICED_BEHIND)
        if seconds is None:
            return found[-min(3, len(found))].number, 0.0
        here = max(
            (s for s in found if s.at <= seconds), key=lambda s: s.at, default=None
        )
        if here is None:
            return found[0].number, 0.0
        return here.number, min(seconds - here.at, here.video.seconds)

    def reading_from(self, number: int) -> str:
        """Where ffmpeg reads the stream from segment *number* on: two of them
        given the same one start together."""
        return urllib.parse.urljoin(
            self.url, f"/api/stream/live?id={self.id}&start={number}"
        )

    def source_playlist(self, start: int, part: str) -> list[str]:
        """The source's own segments from number *start*, as it publishes them:
        the *part* asked, "v" or "a", or without one the master of both."""
        self.asked = time.monotonic()
        with self._lock:
            found = [s for n, s in sorted(self.segments.items()) if n >= start]
        if not part:
            here = f"live?id={self.id}&start={start}&part="
            if not any(s.audio for s in found):
                return ["#EXTM3U", "#EXT-X-STREAM-INF:BANDWIDTH=1", f"{here}v"]
            return [
                "#EXTM3U",
                '#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="a",NAME="a",DEFAULT=YES,'
                f'URI="{here}a"',
                '#EXT-X-STREAM-INF:BANDWIDTH=1,AUDIO="a"',
                f"{here}v",
            ]
        lines = [
            "#EXTM3U",
            "#EXT-X-VERSION:7",
            f"#EXT-X-TARGETDURATION:{math.ceil(self.target)}",
            f"#EXT-X-MEDIA-SEQUENCE:{found[0].number if found else start}",
        ]
        run = found[0].run if found else 0
        for segment in found:
            piece = segment.audio if part == "a" else segment.video
            if piece is None:
                continue
            if segment.run != run:
                lines.append("#EXT-X-DISCONTINUITY")
                run = segment.run
            # Without an IV a key is applied with the source's number, not ours.
            lines += [
                f"{x},IV=0x{piece.seq:032x}" if "AES-128" in x and "IV=" not in x else x
                for x in piece.head
            ]
            lines += [f"#EXTINF:{piece.seconds:.6f},", piece.uri]
        return [*lines, "#EXT-X-ENDLIST"] if self.ended else lines

    # Its sound, for AI voices.

    def media(self) -> voices.Media:
        """This stream as :mod:`sestudio.voices.sound` takes it: its length is
        what came of it so far."""
        if self._media is None:
            self._read.wait(20)
            self._media = voices.Media(
                f"live-{self.id}", self._length, self._sound, live=not self.ended
            )
        return self._media

    def _sound(self, at: float, seconds: float, to: Path) -> None:
        """Write its sound from *at* on, out of the segments made of it: the
        source may not have its own any more."""
        with self._lock:
            wanted = [
                s
                for _, s in sorted(self.segments.items())
                if s.at < at + seconds - 0.01 and s.at + s.video.seconds > at + 0.01
            ]
        settings = max(
            self.viewers.values(), key=lambda v: v[1], default=((0, 0), 0.0, None)
        )[0]
        size = round(seconds * voices.RATE) * 4
        heard = bytearray(size)
        while wanted:
            # Those that follow each other are read as one: their sound is whole.
            run = [s for s in wanted if s.run == wanted[0].run]
            wanted = wanted[len(run) :]
            paths = [self._raw(settings, s.number).result(60) for s in run]
            if None not in paths:
                self._add_sound(heard, paths, run[0].at - at)
                continue
            for path, segment in zip(paths, run):  # silence for one not to be had
                if path:
                    self._add_sound(heard, [path], segment.at - at)
        with wave.open(str(to), "wb") as f:
            f.setnchannels(2)
            f.setsampwidth(2)
            f.setframerate(voices.RATE)
            f.writeframes(bytes(heard[:size]))

    @staticmethod
    def _add_sound(heard: bytearray, paths: list[Path], at: float) -> None:
        """Put the sound of the segments at *paths* into *heard*, *at* seconds in:
        counted from their first picture, as a player does."""
        pcm = subprocess.run(
            [hls_encode.ffmpeg_binary(), "-nostdin", "-v", "error", "-copyts"]
            + ["-f", "mpegts", "-i", "pipe:0", "-map", "0:a:0"]
            + ["-af", f"asetpts=PTS-{clock_of(paths[0]):.4f}/TB,"
               "aresample=async=1:first_pts=0"]
            + ["-ac", "2", "-ar", str(voices.RATE), "-f", "s16le", "pipe:1"],
            input=b"".join(p.read_bytes() for p in paths),
            capture_output=True, timeout=60, check=False,
        ).stdout  # fmt: skip
        start = round(at * voices.RATE) * 4
        pcm = pcm[max(0, -start) :]
        start = max(0, start)
        pcm = pcm[: len(heard) - start]
        heard[start : start + len(pcm)] = pcm

    def voiced(self) -> bool:
        """Whether somebody plays it with AI voices now."""
        return self._media is not None and self._media.key in voices.WANTS

    def heard(self) -> float:
        """Where the last segment sent to a viewer starts."""
        sent = [(at, n) for _, at, n in list(self.viewers.values()) if n is not None]
        last = self.segments.get(max(sent)[1]) if sent else None
        return last.at if last else max(0.0, self._length - VOICED_BEHIND)

    # Making segments.

    def _key(self, settings: Settings) -> str:
        """What segments at *settings* are built under: each its own, so two
        viewers at two qualities do not call off each other's."""
        return f"live|{self.id}|{settings[0]}|{settings[1]}"

    def draws(self, settings: Settings) -> bool:
        return hls_encode.draws(settings[1], self.probe.fps)

    def _after(self, number: int) -> Segment | None:
        """The segment that goes on from *number*, not one after a cut."""
        here, after = self.segments.get(number), self.segments.get(number + 1)
        return after if here and after and after.run == here.run else None

    def _raw(self, settings: Settings, number: int) -> Future[Path | None]:
        # Drawn at any rate, from the same segments at the source's.
        plain = (settings[0], 0) if self.draws(settings) else settings
        segment = self.segments.get(number)

        def build() -> Path | None:
            if segment is None:
                return None
            return hls_encode.live_segment(
                f"live-{self.id}-{number}-",
                segment.video,
                segment.audio,
                self.probe,
                *plain,
            )

        self.shown.setdefault(plain, False)
        return hls_builds.RAW.queue(self._key(plain), plain, number, build)

    def _drawn(self, settings: Settings, number: int) -> None:
        near = [number, *([number + 1] if self._after(number) else [])]
        sources = [self._raw(settings, n) for n in near]
        before = self._raw(settings, number - 1) if self._after(number - 1) else None

        def build() -> Path | None:
            paths = [source.result() for source in sources]
            if paths[0] is None:
                return None
            start = time.monotonic()
            path = hls_encode.live_drawn(
                paths[0],
                paths[1] if len(paths) > 1 else None,
                before.result() if before else None,
                self.probe,
                *settings,
            )
            took = time.monotonic() - start
            if path is not None and took > 0 and interpolate.drew():
                hls_builds.DRAW_SPEED[self._key(settings)] = (
                    self.segments[number].video.seconds / took
                    if number in self.segments
                    else 0.0,
                    time.monotonic(),
                    settings,
                )
            return path

        hls_builds.DRAWN.queue(self._key(settings), settings, number, build)

    def _make(self, settings: Settings) -> None:
        """Make what a viewer at *settings* asks for next."""
        self.shown.setdefault(settings, False)
        numbers = sorted(self.segments)
        if not numbers:
            return
        now = time.monotonic()
        sent = [
            n
            for s, at, n in list(self.viewers.values())
            if s == settings and n is not None and now - at < VIEWER_FOR
        ]
        # A player starts about three segments from the end.
        start = min(sent) + 1 if sent else numbers[-1] - 4
        ahead = [n for n in numbers if n >= start][: hls_builds.READ_AHEAD]
        if self.voiced():
            # Up to the newest: its voices are made of them, half a minute ahead.
            for number in [n for n in numbers if n >= start]:
                self._raw(settings, number)
        for number in ahead:
            self._raw(settings, number)
        if not self.draws(settings):
            return
        # What was sent already is never fetched again.
        hls_builds.DRAWN.keep(self._key(settings), start, numbers[-1])
        for number in ahead[: hls_builds.DRAW_AHEAD]:
            after = self.segments.get(number + 1)
            if after is not None:  # its last frames need it, unless after a cut
                self._drawn(settings, number)

    # Answering a player.

    def _ask(self, viewer: str, settings: Settings) -> None:
        self.asked = time.monotonic()
        last = self.viewers.get(viewer, (None, 0.0, None))[2]
        self.viewers[viewer] = (settings, self.asked, last)

    def playlist(
        self, viewer: str, settings: Settings, uri: str, ask: voices.Ask | None = None
    ) -> list[str] | None:
        """Ours, as it is now; None when the source has none to give. With AI
        voices, what they *ask*, it is held back for them."""
        self._ask(viewer, settings)
        self._read.wait(20)
        media = self.media() if ask else None
        behind = DRAWN_BEHIND if self.draws(settings) and not self.ended else 0
        with self._lock:
            numbers = [n for n in sorted(self.segments) if n >= self.oldest - behind]
            listed = [self.segments[n] for n in numbers]
        listed = listed[: max(1, len(listed) - behind)]
        if ask and media:
            listed = self._held_back(self.viewers[viewer][2])
        if not listed:
            return None
        if ask and media and media.key not in voices.WANTS:
            # Where a player starts, before it asks for a segment.
            begins = listed[max(0, len(listed) - 3)].at
            voices.want(voices.take(media), ask, begins)
        self._make(settings)
        longest = max(math.ceil(self.target), *(round(s.video.seconds) for s in listed))
        lines = [
            "#EXTM3U",
            "#EXT-X-VERSION:3",
            f"#EXT-X-TARGETDURATION:{longest}",
            f"#EXT-X-MEDIA-SEQUENCE:{listed[0].number}",
            f"#EXT-X-DISCONTINUITY-SEQUENCE:{listed[0].run}",
        ]
        run = listed[0].run
        for segment in listed:
            if segment.run != run:
                lines += ["#EXT-X-DISCONTINUITY"] * (segment.run - run)
                run = segment.run
            lines += [
                f"#EXTINF:{segment.video.seconds:.3f},",
                f"{uri}&index={segment.number}",
            ]
        return [*lines, "#EXT-X-ENDLIST"] if self.ended else lines

    def _held_back(self, sent: int | None) -> list[Segment]:
        """The segments listed for a viewer with AI voices, *sent* the last it had:
        a playlist never takes back what it listed."""
        with self._lock:
            found = [s for _, s in sorted(self.segments.items())]
        edge = math.inf if self.ended else self._length - VOICED_BEHIND
        old = [
            s
            for s in found
            if s.at + s.video.seconds <= edge or (sent and s.number <= sent)
        ]
        return (
            old[-VOICED_LISTED:] if len(old) >= VOICED_FIRST else found[:VOICED_FIRST]
        )

    async def segment(
        self, viewer: str, settings: Settings, number: int
    ) -> Path | None:
        """Segment *number* at *settings*: the one AI drew if it is ready, else
        the one at the source's rate. The player never waits for the GPU."""
        self._ask(viewer, settings)
        if number not in self.segments:
            return None
        self.viewers[viewer] = (settings, self.asked, number)
        plain = (settings[0], 0) if self.draws(settings) else settings
        asked = self._raw(settings, number)
        await asyncio.to_thread(self._make, settings)
        if self.draws(settings):
            key = self._key(settings)
            found = hls_builds.DRAWN.ready(key, settings, number)
            speed = hls_builds.draw_speed(key) or 0.0
            # Not back to AI frames on a GPU that falls behind: it would flick
            # between the two.
            if found and (self.shown.get(settings) or speed > 1):
                self.shown[settings] = True
                return found
        self.shown[settings] = False
        return await hls_builds.RAW.wait(self._key(plain), plain, number, asked)


def clock_of(segment: Path) -> float:
    """The timestamp of the first picture of *segment*."""
    return next(iter(downloaded._packet_times([], str(segment), "0:v:0")), 0.0)


#: The live streams followed now, by the URL they are read from.
LIVES: dict[str, Live] = {}
_lock = threading.Lock()


def follow(url: str, probe: downloaded.StreamProbe) -> Live:
    """The live stream read from *url*, followed from now if it was not."""
    with _lock:
        found = LIVES.get(url)
        idle = found is not None and time.monotonic() - found.asked >= FOLLOWED_FOR
        if found is None or (idle and not found.ended):
            found = LIVES[url] = Live(url, probe)
        return found


def by_id(asked: str) -> Live | None:
    return next((x for x in list(LIVES.values()) if x.id == asked), None)


def shown(url: str) -> tuple[Settings, bool] | None:
    """What the last viewer of the live stream at *url* plays at, and whether
    the last segment sent was drawn by AI; None when it is not followed."""
    live = LIVES.get(url)
    if live is None or not live.viewers:
        return None
    settings, _at, _n = max(live.viewers.values(), key=lambda v: v[1])
    return settings, live.shown.get(settings, False)


def speed(url: str) -> float | None:
    """How many times faster than playback its AI frames were last drawn."""
    found, live = shown(url), LIVES.get(url)
    return hls_builds.draw_speed(live._key(found[0])) if found and live else None
