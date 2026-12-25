"""A video whose picture and sound are apart (DASH), written as HLS.

yt-dlp lists where each piece is; an HLS playlist over the same pieces plays in
everything the app already sends HLS to, and seeks, with nothing re-encoded.
"""

from __future__ import annotations

import struct
import uuid
from collections.abc import Callable
from functools import partial
from typing import Any, NamedTuple
from urllib.parse import urljoin

from sestudio.catalogs import parallel

# How much of a whole file is read for its index, which follows its header.
_HEAD = 128 * 1024
_MOST_HEIGHTS = 6

# (url, how many) -> its first bytes
Read = Callable[[str, int], bytes]


class Written(NamedTuple):
    playlists: dict[str, str]  # by address
    master: str  # the address of the one to play
    first: str  # a real address, to try the host with
    height: int
    seconds: float


def split_formats(info: dict[str, Any]) -> tuple[list[dict], dict | None]:
    """The pictures to offer, tallest first, and the sound that goes with them."""

    def in_mp4(f: dict[str, Any], ext: str) -> bool:
        # Pieces, or one file with its own index: an MPEG-4 one either way.
        return f.get("ext") == ext and (
            f.get("protocol") == "http_dash_segments"
            and bool(f.get("fragments"))
            or f.get("protocol") in ("http", "https")
            and bool(f.get("url"))
        )

    formats = info["formats"]  # yt-dlp's order: worst first
    sounds = [f for f in formats if f.get("vcodec") == "none" and in_mp4(f, "m4a")]
    pictures = [
        f
        for f in formats
        if f.get("acodec") == "none" and f.get("height") and in_mp4(f, "mp4")
    ]
    # H.264 when there is any: every browser and TV decodes it.
    plain = [f for f in pictures if str(f.get("vcodec")).startswith("avc")]
    by_height = {f["height"]: f for f in plain or pictures}
    tallest = [by_height[h] for h in sorted(by_height, reverse=True)[:_MOST_HEIGHTS]]
    return tallest, sounds[-1] if sounds else None


def written(info: dict[str, Any], read: Read) -> Written | None:
    """The playlists for *info*'s separate picture and sound; None when it has
    none that can be written."""
    pictures, sound = split_formats(info)
    if not pictures or sound is None:
        return None
    made = parallel([partial(_media_playlist, f, read) for f in (sound, *pictures)])
    if made[0] is None:
        return None
    # An address no real host has, and no other link's: what is read is kept by it.
    base = f"http://{uuid.uuid4().hex}.invalid"
    playlists = {f"{base}/sound.m3u8": made[0][0]}
    lines = [
        "#EXTM3U",
        '#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="sound",NAME="Sound",DEFAULT=YES,'
        f'AUTOSELECT=YES,URI="{base}/sound.m3u8"',
    ]
    kept = [(f, m) for f, m in zip(pictures, made[1:], strict=True) if m]
    if not kept:
        return None
    for f, (text, _first, _seconds) in kept:
        bits = int(((f.get("tbr") or 1000) + (sound.get("tbr") or 128)) * 1000)
        address = f"{base}/{f['height']}.m3u8"
        lines += [
            f"#EXT-X-STREAM-INF:BANDWIDTH={bits},"
            f'CODECS="{f["vcodec"]},{sound["acodec"]}",'
            f"RESOLUTION={f.get('width') or f['height'] * 16 // 9}x{f['height']},"
            'AUDIO="sound"',
            address,
        ]
        playlists[address] = text
    master = f"{base}/master.m3u8"
    playlists[master] = "\n".join(lines) + "\n"
    best, (_text, first, seconds) = kept[0]
    return Written(playlists, master, first, best["height"], seconds)


def _media_playlist(f: dict[str, Any], read: Read) -> tuple[str, str, float] | None:
    """One format's playlist, a real address in it, and its length."""
    if fragments := f.get("fragments"):
        base = f.get("fragment_base_url") or f.get("url") or ""
        urls = [x.get("url") or urljoin(base, x["path"]) for x in fragments]
        lengths = [x.get("duration") for x in fragments]
        # The first, with no length of its own, is the header every piece needs.
        if lengths[0] or not all(lengths[1:]) or len(urls) < 2:
            return None
        head = f'#EXT-X-MAP:URI="{urls[0]}"'
        pieces = [(n, [u]) for n, u in zip(lengths[1:], urls[1:], strict=True)]
    else:
        url = f["url"]
        index = indexed(read(url, _HEAD))
        if index is None:
            return None
        size, parts = index
        head = f'#EXT-X-MAP:URI="{url}",BYTERANGE="{size}@0"'
        pieces = [(n, [f"#EXT-X-BYTERANGE:{of}@{at}", url]) for n, at, of in parts]
        urls = [url]
    out = [
        "#EXTM3U",
        "#EXT-X-VERSION:7",
        f"#EXT-X-TARGETDURATION:{round(max(n for n, _ in pieces) + 0.5)}",
        "#EXT-X-PLAYLIST-TYPE:VOD",
        head,
    ]
    for seconds, lines in pieces:
        out += [f"#EXTINF:{seconds:.6f},", *lines]
    out.append("#EXT-X-ENDLIST")
    return "\n".join(out) + "\n", urls[0], sum(n for n, _ in pieces)


def indexed(data: bytes) -> tuple[int, list[tuple[float, int, int]]] | None:
    """The header's size and the (seconds, offset, size) of each piece of an
    MPEG-4 file, from the index ("sidx") its first bytes hold; None without."""
    at = 0
    header = 0
    while at + 8 <= len(data):
        size, kind = struct.unpack_from(">I4s", data, at)
        if kind == b"sidx" and at + size <= len(data):
            return _pieces(data[at : at + size], at + size, header)
        if size < 8 or kind in (b"moof", b"mdat"):
            return None
        at += size
        if kind == b"moov":
            header = at
    return None


def _pieces(
    box: bytes, end: int, header: int
) -> tuple[int, list[tuple[float, int, int]]] | None:
    version = box[8]
    (scale,) = struct.unpack_from(">I", box, 16)
    if version == 0:
        (skipped,) = struct.unpack_from(">I", box, 24)
        at = 28
    else:
        (skipped,) = struct.unpack_from(">Q", box, 28)
        at = 36
    if not scale or not header:
        return None
    (count,) = struct.unpack_from(">H", box, at + 2)
    offset = end + skipped
    pieces = []
    for n in range(count):
        ref, ticks = struct.unpack_from(">II", box, at + 4 + 12 * n)
        if ref >> 31:  # an index of indexes
            return None
        pieces.append((ticks / scale, offset, ref & 0x7FFFFFFF))
        offset += ref & 0x7FFFFFFF
    return (header, pieces) if pieces else None
