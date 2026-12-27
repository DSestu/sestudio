from __future__ import annotations

import base64
import hashlib
import hmac
import json
import re
import time
import urllib.parse
from collections.abc import Callable

# Streams resolved from providers cannot be handed to a browser or cast device
# directly (they need a provider Referer, tolerate broken upstream TLS, and hit
# CORS). They are served through /api/stream/proxy instead. To keep that proxy
# *closed* — never an open relay for arbitrary URLs — the target URL, referer
# and provider are sealed into an HMAC-signed, expiring token. Only tokens this
# process minted are honoured; everything else is rejected before any network
# call is made.

PROXY_TOKEN_TTL = (
    6 * 3600
)  # seconds; long enough for a cast session, short enough that stale links die


class TokenError(Exception):
    """Raised when a proxy token is malformed, tampered, or expired."""


def _b64url_encode(raw: bytes) -> str:
    return base64.urlsafe_b64encode(raw).rstrip(b"=").decode("ascii")


def _b64url_decode(s: str) -> bytes:
    pad = "=" * ((4 - len(s) % 4) % 4)
    return base64.urlsafe_b64decode(s + pad)


def sign(
    secret: bytes,
    target_url: str,
    referer: str,
    provider: str,
    ttl: int = PROXY_TOKEN_TTL,
    *,
    now: float | None = None,
    upstream: str = "",
) -> str:
    """Seal a proxy target into a URL-safe ``<payload>.<sig>`` token.

    *upstream* names how to fetch it, kept by the server: the payload is signed,
    not encrypted, so cookies have no place in it.
    """
    issued = time.time() if now is None else now
    payload = {"u": target_url, "r": referer, "p": provider, "exp": issued + ttl}
    if upstream:
        payload["h"] = upstream
    payload_json = json.dumps(payload, separators=(",", ":"), sort_keys=True).encode(
        "utf-8"
    )
    payload_b64 = _b64url_encode(payload_json)
    sig = hmac.new(secret, payload_b64.encode("ascii"), hashlib.sha256).digest()
    return f"{payload_b64}.{_b64url_encode(sig)}"


def verify(secret: bytes, token: str, *, now: float | None = None) -> dict:
    """Validate *token* and return its ``{u, r, p, exp[, h]}`` payload. Raises TokenError.

    Performs no I/O: signature and expiry are checked before the caller ever
    touches the network.
    """
    try:
        payload_b64, sig_b64 = token.split(".", 1)
    except ValueError as exc:
        raise TokenError("Malformed proxy token") from exc

    expected = hmac.new(secret, payload_b64.encode("ascii"), hashlib.sha256).digest()
    try:
        provided = _b64url_decode(sig_b64)
    except Exception as exc:
        raise TokenError("Malformed proxy token signature") from exc

    if not hmac.compare_digest(expected, provided):
        raise TokenError("Bad proxy token signature")

    try:
        payload = json.loads(_b64url_decode(payload_b64))
    except Exception as exc:
        raise TokenError("Malformed proxy token payload") from exc

    current = time.time() if now is None else now
    if float(payload.get("exp", 0)) < current:
        raise TokenError("Expired proxy token")

    return payload


# --------------------------------------------------------------------------- #
# HLS playlist rewriting
# --------------------------------------------------------------------------- #

# Tags whose value carries a URI="..." attribute that must be proxied too
# (encryption keys, fMP4 init segments, alternate audio/subtitle renditions,
# and I-frame variant playlists).
_URI_ATTR_RE = re.compile(r'URI="([^"]*)"')
_URI_TAGS = (
    "#EXT-X-KEY",
    "#EXT-X-MAP",
    "#EXT-X-MEDIA",
    "#EXT-X-I-FRAME-STREAM-INF",
)

_SUBTITLE_MEDIA_RE = re.compile(r"#EXT-X-MEDIA:.*TYPE=SUBTITLES", re.I)
_GROUP_ID_RE = re.compile(r'GROUP-ID="([^"]*)"')


def _subtitle_group(text: str) -> str | None:
    """The GROUP-ID of the subtitle renditions no variant references, if any.

    Some hosts (the vidzy/premium player family) ship `#EXT-X-MEDIA:TYPE=SUBTITLES`
    renditions in the master but omit the matching `SUBTITLES="..."` attribute on
    `#EXT-X-STREAM-INF`. Per the HLS spec a rendition group only exists once a
    variant references it, so players — hls.js included — correctly ignore them
    and the subtitles silently vanish. The site's own page patches this in
    JavaScript before handing the playlist to its player; we do the same here.
    """
    if "SUBTITLES=" in text:
        return None  # already associated — leave a well-formed master alone
    for line in text.splitlines():
        if _SUBTITLE_MEDIA_RE.match(line.strip()):
            group = _GROUP_ID_RE.search(line)
            if group:
                return group.group(1)
    return None


_ATTR_RE = re.compile(r'([A-Z0-9-]+)=("[^"]*"|[^,]*)')


def _variant_lines(text: str) -> list[tuple[int, dict[str, str]]]:
    """Each ``#EXT-X-STREAM-INF`` of a master: its line number and attributes."""
    return [
        (i, dict(_ATTR_RE.findall(line.split(":", 1)[1])))
        for i, line in enumerate(text.splitlines())
        if line.startswith("#EXT-X-STREAM-INF")
    ]


def lists_itself(text: str, base_url: str) -> bool:
    """Whether a master names its own URL as a variant: a CDN's decoy that
    would send a player round the same playlist forever."""
    lines = text.splitlines()
    for i, _attrs in _variant_lines(text):
        uri = next((x.strip() for x in lines[i + 1 :] if x.strip()), "")
        if not uri.startswith("#") and urllib.parse.urljoin(base_url, uri) == base_url:
            return True
    return False


def stand_ins(text: str, base_url: str) -> dict[str, list[str]]:
    """For each quality of a master, the others that can play in its place,
    nearest height first: same codecs, and sound carried the same way."""
    lines = text.splitlines()
    found = []
    for i, attrs in _variant_lines(text):
        uri = next((x.strip() for x in lines[i + 1 :] if x.strip()), "#")
        if not uri.startswith("#"):
            codecs = attrs.get("CODECS", "").strip('"').split(",")
            kind = ({c.strip()[:4] for c in codecs}, "AUDIO" in attrs)
            found.append((urllib.parse.urljoin(base_url, uri), kind, _size(attrs)[1]))
    return {
        url: list(
            dict.fromkeys(
                u
                for u, k, _h in sorted(found, key=lambda v: abs(v[2] - height))
                if u != url and k == kind
            )
        )
        for url, kind, height in found
    }


def _size(attrs: dict[str, str]) -> tuple[int, int, int]:
    width, _, height = attrs.get("RESOLUTION", "0x0").partition("x")
    return int(width or 0), int(height or 0), int(attrs.get("BANDWIDTH", "0") or 0)


def master_variants(text: str) -> list[tuple[int, int, int]]:
    """A master's pictures as ``(width, height, bandwidth)``, tallest first, one
    per height (its best bandwidth); empty for any other playlist."""
    seen: dict[int, tuple[int, int, int]] = {}
    for _i, attrs in _variant_lines(text):
        width, height, bits = _size(attrs)
        if height and bits > seen.get(height, (0, 0, -1))[2]:
            seen[height] = (width, height, bits)
    return sorted(seen.values(), key=lambda v: -v[1])


def best_variant(text: str, height: int = 0) -> str:
    """An HLS master cut down to its best variant (by height, then bandwidth)
    and the renditions that variant uses; any other playlist as it is.

    With *height*, the best of those at most that tall (the shortest when none
    is): a quality picked from the source's own, read without the rest.

    For the server's own ffmpeg, which reads every variant of a master before
    it starts: a YouTube master took 14 s to probe, its best variant 0.7 s.
    """
    lines = text.splitlines()
    variants = _variant_lines(text)
    if not variants:
        return text

    def rank(variant: tuple[int, dict[str, str]]) -> tuple[bool, int, int]:
        _w, tall, bits = _size(variant[1])
        return (
            (not height or tall <= height),
            (-tall if height and tall > height else tall),
            bits,
        )

    # One with no size may be sound alone: not a picture of the height asked.
    sized = [v for v in variants if not height or _size(v[1])[1]] or variants
    best, attrs = max(sized, key=rank)
    groups = {attrs.get(k) for k in ("AUDIO", "VIDEO", "SUBTITLES") if attrs.get(k)}
    # Captions no variant names are kept too: `rewrite_playlist` adopts them.
    groups.add(f'"{_subtitle_group(text)}"')
    dropped = {i for i, _ in variants if i != best} | {
        i + 1 for i, _ in variants if i != best
    }
    out = []
    for i, line in enumerate(lines):
        if i in dropped:
            continue
        if line.startswith("#EXT-X-MEDIA") and "URI=" in line:
            if (
                dict(_ATTR_RE.findall(line.split(":", 1)[1])).get("GROUP-ID")
                not in groups
            ):
                continue
        out.append(line)
    return "\n".join(out)


def caption_lines(text: str) -> list[str]:
    """The ``#EXT-X-MEDIA`` lines of a master's captions."""
    return [line for line in text.splitlines() if _SUBTITLE_MEDIA_RE.match(line)]


def rewrite_playlist(
    text: str,
    base_url: str,
    mint_token: Callable[[str], str],
) -> str:
    """Rewrite every URI in an m3u8 so it loads through the proxy.

    *base_url* is the absolute URL the playlist was fetched from; relative URIs
    resolve against it. *mint_token* maps an absolute upstream URL to a proxy
    path. Segment URIs, nested (master → media) playlist URIs, and the URI="..."
    attribute of key/map/media/i-frame tags are all rewritten; every other line
    (``#EXTINF``, ``#EXT-X-BYTERANGE``, blanks, comments) passes through verbatim.

    Orphaned subtitle renditions are additionally adopted onto the variant lines
    — see :func:`_subtitle_group` for why that is necessary.
    """
    orphan_group = _subtitle_group(text)

    out: list[str] = []
    for line in text.splitlines():
        stripped = line.strip()
        if not stripped:
            out.append(line)
            continue

        if stripped.startswith("#"):
            if orphan_group and stripped.startswith("#EXT-X-STREAM-INF"):
                line = f'{line.rstrip()},SUBTITLES="{orphan_group}"'
            if stripped.startswith(_URI_TAGS) and "URI=" in stripped:

                def _sub(m: re.Match[str]) -> str:
                    absolute = urllib.parse.urljoin(base_url, m.group(1))
                    return f'URI="{mint_token(absolute)}"'

                out.append(_URI_ATTR_RE.sub(_sub, line))
            else:
                out.append(line)
            continue

        # A bare URI line: a media segment or a nested variant playlist.
        absolute = urllib.parse.urljoin(base_url, stripped)
        out.append(mint_token(absolute))

    return "\n".join(out)
