"""The downloaded library: what is on disk, and serving it back.

Listing merges two sources — the filesystem scan (:mod:`sestudio.downloaded`),
which decides what exists, and the ``downloaded_files`` manifest, which carries
what a path cannot say (the unsanitised series name, the poster, the page it
came from). Anything the tool did not download has no manifest row at all, so
the path is the whole of what is known about it.
"""

from __future__ import annotations

import asyncio
import re
import time
from collections import Counter, defaultdict
from collections.abc import Callable, Iterator, Sequence
from concurrent.futures import Future, ThreadPoolExecutor
from pathlib import Path
from typing import Any, Literal
from urllib.parse import quote

import httpx
from fastapi import APIRouter, Depends, HTTPException, Query, Request, Response
from fastapi.responses import FileResponse
from pydantic import BaseModel, Field

from sestudio import downloaded, library
from sestudio import private as pstore
from sestudio import hls_encode
from sestudio import identify
from sestudio import lengths
from sestudio import media_names
from sestudio import tmdb
from sestudio import tv_encode
from sestudio import remotefs
from sestudio import transfers
from sestudio import storage as storages
from sestudio.providers.subtitles import without_shapes
from sestudio.voices import kept
from sestudio.voices.sound import Ask
from sestudio.web import voices
from sestudio.web.ranged import ranged
from sestudio.web.routes.storages import _transfer
from sestudio.web.routes.music_libraries import require_token
from sestudio.music import runner
from sestudio.config import load_config
from sestudio.web.hls import segment_at, serve_segment, warm
from sestudio.web.streaming import ClosingStreamingResponse
from sestudio.web.tv import (
    _CORS_HEADERS,
    _npt_seconds,
    live_settings,
    tv_run_from,
    tv_seek,
    tv_stream,
)

router = APIRouter()

# Stills are made in the background, in their own small pool, and a request
# for one that is not made yet is answered at once with 404 rather than held
# open until ffmpeg is done. Held open, it cost more than its own wait: a
# browser allows six connections to a host, opening a folder in the explorer
# asks for a still per visible card, and a cold one is an ffmpeg run of several
# seconds — so the six were all sitting on stills when the player asked for
# the file, its request queued behind them, and its 8s decode check timed out
# with "No playable source" for a file that plays fine. The card retries a
# 404 a few times, so the shelf fills in as the pool gets to each one.
# ponytail: one pool for all clients; per-client fairness if it ever matters.
_THUMB_POOL = ThreadPoolExecutor(max_workers=4, thread_name_prefix="thumb")
# What is being made right now, so a card that asks again while it waits does
# not queue a second ffmpeg run for the same still.
_THUMBS_PENDING: dict[str, Future[bytes | None]] = {}
# The ten frames of a card, two files at a time: they are only for what is looked at.
_FRAMES_POOL = ThreadPoolExecutor(max_workers=2, thread_name_prefix="frames")
_FRAMES_PENDING: set[str] = set()
# When each was last asked for: a card scrolled away stops asking, and its turn is
# passed over, so the screen being looked at does not wait for the ones before it.
_FRAMES_ASKED: dict[str, float] = {}
_FRAMES_FORGOTTEN = 6  # seconds; a card asks at least every two


def video_storages(private: bool = False) -> list[dict[str, Any]]:
    """The folders and servers that hold video, ``local`` first (SPEC-storage).
    Private ones only for *private* (SPEC-private-mode §3.5)."""
    return [
        s
        for s in storages.all_storages(private)
        if s["kind"]
        in (
            storages.FOLDER,
            storages.REMOTE,
            *storages.NETWORK,
            storages.BRIDGED,
            storages.UPNP,
        )
        and "video" in s["roles"]
        and s.get("connected", True)  # a disconnected share is not listed (B14)
        and not s.get("browse_only")  # listed folder by folder, never scanned
    ]


def _listed(only: set[str] | None, private: bool) -> list[dict[str, Any]]:
    """The video storages a listing covers: those in *only*, or all of them."""
    return [
        s
        for s in video_storages(private)
        # A share opened here as a bridge is listed only for the one that asked.
        if (s["id"] in only if only is not None else not s.get("temporary"))
    ]


#: What the names say of a storage's files, for the listing they were read from.
_ARRANGED: dict[str, tuple[Any, dict[str, Any], list[media_names.Said]]] = {}


def _arranged(
    storage_id: str, files: list[Any], fixes: dict[str, Any]
) -> list[media_names.Said]:
    kept = _ARRANGED.get(storage_id)
    if kept is None or kept[0] is not files or kept[1] != fixes:
        said = media_names.arrange(
            (f for f in files if f.kind != "audio"), fixes, _key(storage_id, "")
        )
        said += [media_names.Said(f, "") for f in files if f.kind == "audio"]
        kept = _ARRANGED[storage_id] = (files, fixes, said)
    return kept[2]


def _scanned(
    only: set[str] | None,
    private: bool,
    files_of: Callable[[dict[str, Any]], Any],
    raw: bool,
    fixes: dict[str, Any],
) -> list[tuple[str, media_names.Said]]:
    """Every file of those storages, with the storage it is on. *raw*: as they lie,
    which is what another sestudio is told, as it reads the names itself."""
    out = []
    for s in _listed(only, private):
        files = files_of(s)
        said = (
            [media_names.Said(f, "") for f in files]
            if raw
            else _arranged(s["id"], files, fixes)
        )
        out += [(s["id"], one) for one in said]
    return out


def _listing(
    only: set[str] | None = None,
    private: bool = False,
    files_of: Callable[[dict[str, Any]], Any] = storages.files_of,
    unread: list[tuple[str, str]] | None = None,
    unknown: list[identify.Asked] | None = None,
    raw: bool = False,
) -> list[dict[str, Any]]:
    """Downloaded files of every video storage, grouped into titles.

    Grouping is by the folder-derived (series, season): that is what the
    filesystem can be trusted for, and a season split over two storages is one
    title whose ``storages`` say where its files are. The manifest then supplies
    the display name and artwork for whichever files it knows about.

    *unread* receives the videos whose length is not known yet (see `lengths`), and
    *unknown* the public titles, for TMDB to say what they are (see `identify`).
    """
    # Keys that changed as names are read better, with what they were: progress is
    # looked for under both (SPEC-media §4).
    renamed: Counter[str] = Counter()
    manifest = library.downloaded_files(private)
    hidden = storages.private_ids() if private else set()
    seconds = lengths.known()

    groups: dict[tuple[str, int, str], dict[str, Any]] = {}
    for storage_id, said in _scanned(
        only, private, files_of, raw, library.title_fixes(manifest)
    ):
        file = said.file
        path = _key(storage_id, file.path)
        meta = manifest.get(path, {})
        title = (file.series, file.season, file.kind)
        group = groups.get(title)
        if group is None:
            group = groups[title] = {
                "key": f"{file.series}|S{file.season}"
                + ("|audio" if file.kind == "audio" else ""),
                "kind": file.kind,
                # Falls back to the sanitised folder name for anything
                # downloaded before the manifest existed.
                "series": meta.get("series_name") or file.series,
                "season": file.season,
                # Where it lives, for the client's one-card-per-folder view.
                "folder": file.folder,
                "is_film": file.is_film,
                "poster_url": meta.get("poster_url", ""),
                "page_url": meta.get("page_url", ""),
                "source": meta.get("source", ""),
                "langs": [],
                "storages": [],
                "files": [],
                "size": 0,
                "mtime": 0.0,
                "said": [],
            }
        # A later file may be the one carrying metadata, so fill any gaps.
        for field in ("poster_url", "page_url", "source"):
            if not group[field] and meta.get(field):
                group[field] = meta[field]
        if meta.get("series_name") and not said.was:
            group["series"] = meta["series_name"]

        if file.lang and file.lang not in group["langs"]:
            group["langs"].append(file.lang)
        if storage_id not in group["storages"]:
            group["storages"].append(storage_id)
        entry = {
            # The key: what plays, casts and deletes it (see ``media_key``).
            "path": path,
            # Where it sits inside its storage, for the folder views.
            "rel": file.path,
            "storage": storage_id,
            "number": file.number,
            "title": file.title,
            "lang": file.lang,
            "size": file.size,
            "mtime": file.mtime,
            # A version sestudio made: its AI frames' rate and its height.
            "ai_fps": file.ai_fps,
            "height": file.height,
            "speed": file.speed,
        }
        for field in ("part", "recorded", "disc"):
            if value := getattr(said, field):
                entry[field] = value
        if said.was:
            series, season, number = said.was
            series = meta.get("series_name") or series
            entry["was"] = f"{series}|S{season}|E{number}"
            renamed[entry["was"]] += 1
        # A private file's name is asked of nobody, so it does not name the title.
        group["said"].append((storage_id in hidden, said))
        if file.kind == "audio":
            entry.update(
                kind="audio",
                artist=file.artist,
                album=file.album,
                duration=file.duration,
            )
            # What Music plays it by: a folder elsewhere is its own library there.
            if storage_id == storages.LOCAL and file.is_track:
                entry.update(
                    id=file.track_id,
                    library=downloaded.LOCAL_LIBRARY,
                    library_label=downloaded.LOCAL_LIBRARY_LABEL,
                    source="file",
                )
        else:
            key = lengths.key_of(
                pstore.cache_key(path) if storage_id in hidden else path,
                file.mtime,
                file.size,
            )
            length = seconds.get(key) if file.duration is None else file.duration
            if length is not None:
                entry["duration"] = length
            elif unread is not None:
                unread.append((key, path))
        group["files"].append(entry)
        group["size"] += file.size
        group["mtime"] = max(group["mtime"], file.mtime)

    for group in groups.values():
        # Known from private storages only: the pages ask nobody about its name.
        if hidden.issuperset(group["storages"]):
            group["private"] = True
        for entry in group["files"]:
            # Several files went by that one: whose progress it was cannot be told.
            if renamed[entry.get("was", "")] > 1:
                del entry["was"]
        group["langs"].sort()
        # Whoever takes the first file that fits gets the version to play.
        group["files"].sort(
            key=lambda f: (
                f["number"],
                f["lang"],
                downloaded.version_rank(f["ai_fps"], f["height"], f["speed"]),
            )
        )
    asks = _name(list(groups.values()), raw)
    if unknown is not None:
        unknown += asks
    # Newest first: what you just downloaded is what you most likely want.
    return sorted(groups.values(), key=lambda g: g["mtime"], reverse=True)


#: An unknown video shorter than this, with no year in its name, is no film.
_FILM_LEAST = 40 * 60


def _name(titles: list[dict[str, Any]], raw: bool) -> list[identify.Asked]:
    """Give each title its clean name, its kind, what TMDB says it is, and the show
    it is a part of (SPEC-media §4): two seasons, or two copies of a film, share one.
    Returns the public ones, as TMDB is asked about them."""
    asks = []
    cards: dict[tuple[str, str], list[dict[str, Any]]] = defaultdict(list)
    for title in titles:
        said = title.pop("said")
        if raw or title["kind"] == "audio":
            continue
        # The public files name it when there are any.
        told = [s for hidden, s in said if not hidden] or [s for _, s in said]
        fix = next((s.fix for s in told if s.fix), None)
        if fix and fix["as"] != "separate":
            _fix(title, fix, taped=any(s.recorded for s in told))
            continue
        name = Counter(s.name for s in told).most_common(1)[0][0]
        title["name"] = name
        title["year"] = max(s.year for s in told)
        taped = any(s.recorded for s in told)
        title["kind"] = "other" if taped else "film"
        if not title["is_film"]:
            title["kind"] = "show"
        year = title["year"] if title["kind"] == "film" else ""
        card = f"{media_names.fold(name)}|{year}"
        if fix:  # said to be a title of its own, whatever it is called
            card += f"|{title['key']}"
            title["fixed"] = True
        cards[title["kind"], card].append(title)

    known = identify.known()
    for (kind, card), parts in cards.items():
        public = [t for t in parts if not t.get("private")]
        year = max((t["year"] for t in public), default=0)
        ask = "tv" if kind == "show" else "movie"
        asked = identify.Asked(ask, parts[0]["name"], year)
        meta = known.get(asked.key) if public else None
        if public:
            asks.append(asked)
        for t in parts:
            t["meta"] = None if t.get("private") else meta
            alone = t.get("fixed") or not t["meta"]
            t["show"] = f"{kind}|{card}" if alone else f"{ask}:{meta['id']}"
            if kind != "show":
                t["kind"] = "film" if t["meta"] else _unknown_kind(t)
    return asks


def _fix(title: dict[str, Any], fix: dict[str, Any], taped: bool) -> None:
    """Make *title* what the user said it is: no name is read, and nobody is asked."""
    name = fix["name"]
    # A private one shows nothing of TMDB's, not even what it was before.
    meta = None if title.get("private") else fix.get("meta")
    title.update(name=name, fixed=True, year=meta["year"] if meta else 0, meta=meta)
    title["kind"] = "show" if fix["as"] == "show" else "film"
    if meta:
        title["show"] = f"{meta['kind']}:{meta['id']}"
        if name != meta["title"]:  # kept under its own name: a card of its own
            title["show"] += f"|{name}"
            title["meta"] = {**meta, "title": name}
        return
    title["poster_url"] = ""
    if fix["as"] != "show":
        title["kind"] = "other" if taped else _unknown_kind(title)
    title["show"] = f"{title['kind']}|own|{name}"


def _unknown_kind(title: dict[str, Any]) -> str:
    """Whether a video TMDB does not know looks like a film all the same."""
    if title["kind"] == "other":
        return "other"
    longest = max((f.get("duration") or 0 for f in title["files"]), default=0)
    return "other" if 0 < longest < _FILM_LEAST and not title["year"] else "film"


@router.get("/downloaded")
async def list_downloaded(request: Request, response: Response) -> list[dict[str, Any]]:
    """The library as last listed, at once: a sleeping disk takes 14 s to read.
    ``X-Listing`` says whether it is being read again (SPEC-media §3)."""
    runner.kick(load_config().output_root)
    private = pstore.session(request)

    jobs = request.app.state.job_store

    def listing() -> tuple[bool, list[dict[str, Any]]]:
        checking = storages.refresh(_listed(None, private))
        unread: list[tuple[str, str]] = []
        unknown: list[identify.Asked] = []
        titles = _listing(None, private, storages.last_files, unread, unknown)
        lengths.fill(
            unread,
            _open_media,
            lambda: any(j.status in ("queued", "downloading") for j in jobs.all_jobs()),
        )
        identify.fill(unknown)
        return checking, titles

    checking, titles = await asyncio.to_thread(listing)
    response.headers["X-Listing"] = "checking" if checking else "fresh"
    return titles


@router.get("/downloaded/season")
async def downloaded_season(
    request: Request, series: str = "", season: int = 0
) -> dict[str, Any]:
    """One downloaded title in the shape ``/season`` returns.

    So the watch view can open a title that exists only on disk — anything
    fetched before its page was recorded has no site page to go back to. Same
    payload shape, so the view, the playlist and the language switcher all work
    unchanged.

    ``embed_urls`` is empty by design: there is no host to resolve. The client
    pairs each episode with its file and plays that.
    """
    titles = await asyncio.to_thread(_listing, None, pstore.session(request))

    match = next(
        (t for t in titles if t["series"] == series and t["season"] == season), None
    )
    if match is None:
        raise HTTPException(status_code=404, detail="Nothing downloaded for that title")

    # One entry per episode number, carrying every language it exists in — the
    # same contract the sites' pages provide.
    episodes: dict[int, dict[str, Any]] = {}
    # Originals first: an episode goes by its original's name.
    for file in sorted(
        match["files"],
        key=lambda f: bool(f["ai_fps"] or f["height"] or f["speed"] != 1),
    ):
        entry = episodes.setdefault(
            file["number"],
            {
                "number": file["number"],
                "title": file["title"],
                "filename": downloaded.original_name(file),
                "providers": [],
                "embed_urls": {},
                "langs": [],
            },
        )
        if file["lang"] and file["lang"] not in entry["langs"]:
            entry["langs"].append(file["lang"])

    return {
        "season": match["season"],
        "is_film": match["is_film"],
        "available_langs": match["langs"],
        "source": "downloaded",
        "provider_order": [],
        "episodes": [episodes[n] for n in sorted(episodes)],
    }


@router.get("/downloaded/folder-season")
async def folder_season(
    request: Request, storage: str = Query(...), path: str = ""
) -> dict[str, Any]:
    """One folder's own videos as a season, in the shape ``/downloaded/season``
    returns (SPEC-browse-only, folder seasons): numbered 1..N in natural order, no
    subfolders, every file an episode. Works on any browsable storage."""
    found = await asyncio.to_thread(
        _transfer, transfers.browse, storage, path, private=pstore.session(request)
    )
    videos = [f for f in found["files"] if f.get("kind") != "audio"]
    if not videos:
        raise HTTPException(status_code=404, detail="No videos in that folder")
    return {
        "season": 1,
        "is_film": False,
        "available_langs": [],
        "source": "downloaded",
        "provider_order": [],
        "episodes": [
            {
                "number": n,
                "title": f["name"].rsplit(".", 1)[0],
                "filename": f["name"],
                "providers": [],
                "embed_urls": {},
                "langs": [],
                "path": f["path"],
                "storage": storage,
            }
            for n, f in enumerate(videos, 1)
        ],
    }


def _split(path: str, storage_id: str, private: bool = False) -> tuple[str, str]:
    """(storage, path inside it) of a path that may be a key (see ``media_key``).

    The listing hands out keys, so a file on any storage is played, cast and
    deleted through the one ``path`` the client already passes around. A prefix
    counts only when it names a registered storage other than ``local``.
    """
    head, colon, rest = path.partition(":")
    if storage_id == storages.LOCAL and colon and head != storages.LOCAL:
        if any(s["id"] == head for s in storages.all_storages(private)):
            return head, rest
    return storage_id, path


def media_key(storage_id: str, path: str) -> str:
    """What a stored file is known by in caches, the manifest and the listing.

    ``local`` keeps the bare path every earlier build wrote, so nothing cached
    or recorded before storages existed changes; any other storage prefixes its
    id, so the same relative path on two storages is two files.
    """
    return _key(*_split(path, storage_id))


def _key(storage_id: str, path: str) -> str:
    return path if storage_id == storages.LOCAL else f"{storage_id}:{path}"


def _on(storage_id: str) -> str:
    """The query suffix that carries a storage into a URL; none for ``local``."""
    return "" if storage_id == storages.LOCAL else f"&storage={quote(storage_id)}"


def private_key(path: str, storage_id: str = storages.LOCAL) -> bool:
    """Whether *path* names a file on a private storage."""
    return _split(path, storage_id, True)[0] in storages.private_ids()


def media_gate(
    request: Request,
    path: str = Query(...),
    storage_id: str = Query(storages.LOCAL, alias="storage"),
    pt: str = Query(""),
) -> bool:
    """Whether this request may reach private storages for this file: a live
    session, or the ``pt=`` pass a cast carries for that one key (SPEC-private-cast)."""
    return pstore.session(request) or pstore.pass_ok(
        pt, media_key(storage_id, path), tv=True
    )


def session_gate(request: Request) -> bool:
    return pstore.session(request)


def _resolved(
    path: str, storage_id: str = storages.LOCAL, private: bool = False
) -> Any:
    """The absolute path for a client-supplied one on a storage, or 4xx.

    This is the only endpoint that turns a caller-controlled string into a real
    filesystem path, so the confinement check is not optional. The storage is
    looked up in the registry, never used as a path itself.
    """
    storage_id, path = _split(path, storage_id, private)
    try:
        root = storages.get(storage_id, private)
    except storages.Invalid:
        raise HTTPException(status_code=404, detail="No such storage") from None
    if root["kind"] in (*storages.NETWORK, storages.UPNP):
        return _resolved_remote(root, path)
    if root["kind"] in (storages.REMOTE, storages.BRIDGED) and "video" in root["roles"]:
        return _resolved_peer(root, path)
    if root["kind"] != storages.FOLDER:
        raise HTTPException(status_code=404, detail="That storage holds no files here")
    try:
        target = downloaded.resolve(root["path"], path)
    except ValueError:
        raise HTTPException(status_code=403, detail="Path outside the storage")
    if not storages.online(root):
        # Answered at once: touching a share that is away can hang for a minute.
        raise HTTPException(status_code=503, detail=f"{root['label']} is offline")
    if not target.is_file():
        raise HTTPException(status_code=404, detail="No such file")
    return target


def _open_media(media_key: str) -> Any:
    """The file of a key the listing gave out, for work done in the background."""
    return _resolved(media_key, private=True)


@router.get("/downloaded/lengths")
def folder_lengths(
    storage: str = Query(...),
    path: str = "",
    private: bool = Depends(session_gate),
) -> dict[str, Any]:
    """How long the videos under a folder run, by path inside the storage; read now
    for those not known yet. ``total`` is how many there are: asked again until all
    are in (docs/SPEC-media.md §7). A browse-only storage answers for the folder's
    own videos only."""
    try:
        s = storages.get(storage, private)
    except storages.Invalid:
        raise HTTPException(status_code=404, detail="No such storage") from None
    if s.get("browse_only"):
        listed = _transfer(transfers.browse, storage, path, private=private)["files"]
        files = [
            (f["path"], f["mtime"], f["size"])
            for f in listed
            if f.get("kind") != "audio"
        ]
    else:
        under = f"{path.strip('/')}/" if path.strip("/") else ""
        files = [
            (f.path, f.mtime, f.size)
            for f in storages.last_files(s)
            if f.kind != "audio" and f.path.startswith(under)
        ]
    keys = {
        rel: lengths.key_of(pstore.cache_key(_key(storage, rel)), mtime, size)
        for rel, mtime, size in files
    }
    found = lengths.ask(
        ((key, _key(storage, rel)) for rel, key in keys.items()), _open_media
    )
    return {
        "total": len(keys),
        "lengths": {rel: found[key] for rel, key in keys.items() if key in found},
    }


def _resolved_remote(root: dict[str, Any], path: str) -> remotefs.RemoteFile:
    """A file on an FTP, SFTP or SMB storage (spec §9.1), confined to its top folder."""
    parts = [p for p in path.replace("\\", "/").split("/") if p not in ("", ".")]
    if not parts or ".." in parts:
        raise HTTPException(status_code=403, detail="Path outside the storage")
    if not storages.online(root):
        raise HTTPException(status_code=503, detail=f"{root['label']} is offline")
    target = storages.top_of(root).joinpath(*parts)
    try:
        found = target.is_file()
    except Exception:  # noqa: BLE001 - the server failing mid-request
        raise HTTPException(
            status_code=503, detail=f"{root['label']} is not answering"
        ) from None
    if not found:
        raise HTTPException(status_code=404, detail="No such file")
    return target


def _resolved_peer(root: dict[str, Any], path: str) -> remotefs.ServerFile:
    """A film on another sestudio (spec §9, X3), found in its kept listing."""
    if not storages.online(root):
        raise HTTPException(status_code=503, detail=f"{root['label']} is offline")
    entry = next((f for f in storages.files_of(root) if f.path == path), None)
    if entry is None:
        raise HTTPException(status_code=404, detail="No such file")
    return remotefs.ServerFile(
        "/" + path, storage=root, info={"size": entry.size, "mtime": entry.mtime}
    )


def _from_offset(target: Path, offset: int) -> Iterator[bytes]:
    with target.open("rb") as handle:
        handle.seek(offset)
        while chunk := handle.read(64 * 1024):
            yield chunk


@router.api_route("/downloaded/file", methods=["GET", "HEAD"])
async def get_downloaded_file(
    request: Request,
    path: str = Query(...),
    audio: int | None = None,
    storage_id: str = Query(storages.LOCAL, alias="storage"),
    private: bool = Depends(media_gate),
) -> Response:
    """Stream a downloaded file.

    No ``filename`` is passed, so the response carries no ``Content-Disposition``
    and plays inline instead of downloading — the opposite of the job-file route.
    Range handling comes from FileResponse itself, which is what makes seeking
    work in the browser.

    HEAD is registered explicitly: a DLNA renderer probes with it before playing,
    and ``@router.get`` alone answers it with 405.

    For a TV, byte ranges are not enough. A renderer decides whether to offer
    "jump to a timestamp" from what the server advertises, and answers a seek
    with ``TimeSeekRange.dlna.org`` — in time, not bytes. Told nothing, it works
    that out from the container alone, which is why seeking worked on some files
    and was refused on others.

    ``audio=N`` asks for the file carrying audio track N instead of its first.
    Answered by swapping in a derived file and serving it through everything
    below unchanged, so a chosen track seeks, byte-ranges, casts and time-seeks
    exactly as the original does — none of which would be true of a second,
    parallel endpoint.
    """
    target = await asyncio.to_thread(_resolved, path, storage_id, private)
    lengths.playing()
    if audio is not None:
        # Built here if it is not yet — which waits for ffmpeg, minutes for a
        # re-encode. Only a TV asks for one now (a browser gets the track
        # encoded into its HLS segments), and it waits.
        alternate = await asyncio.to_thread(
            downloaded.alternate_audio, target, media_key(storage_id, path), audio
        )
        if alternate is not None:
            target = alternate
        elif audio != 0:
            raise HTTPException(
                status_code=404, detail="No such audio track, or it could not be built"
            )
        # ``audio=0`` on a track that plays as it is: the original file is the
        # answer, and nothing was built.
    duration = await asyncio.to_thread(downloaded.duration_of, target)
    media_type = downloaded.media_type_for(target)
    headers = {
        **_CORS_HEADERS,
        "Accept-Ranges": "bytes",
        "contentFeatures.dlna.org": downloaded.content_features(duration is not None),
        # Renderers expect the transfer mode they asked for to be echoed.
        "transferMode.dlna.org": request.headers.get(
            "transferMode.dlna.org", "Streaming"
        ),
    }

    asked = request.headers.get("TimeSeekRange.dlna.org")
    start = _npt_seconds(asked) if asked else None
    if start is not None and duration and duration > 0:
        size = target.stat().st_size
        # Proportional: without an index there is nothing better to go on, and
        # every DLNA server does the same. Exact for constant bitrate, and off
        # by a little on variable — the renderer corrects itself as it plays.
        offset = min(max(0, int(size * (start / duration))), max(0, size - 1))
        last = size - 1
        headers |= {
            "Content-Range": f"bytes {offset}-{last}/{size}",
            "TimeSeekRange.dlna.org": (
                f"npt={start:.3f}-{duration:.3f}/{duration:.3f}"
                f" bytes={offset}-{last}/{size}"
            ),
            "Content-Length": str(size - offset),
        }
        if request.method == "HEAD":
            return Response(status_code=206, media_type=media_type, headers=headers)
        return ClosingStreamingResponse(
            _from_offset(target, offset),
            status_code=206,
            media_type=media_type,
            headers=headers,
        )

    if isinstance(target, remotefs.ServerFile):
        from sestudio.web.routes.storages import peer_stream

        return await peer_stream(target.storage, target.relative(), request)
    if isinstance(target, remotefs.RemoteFile):
        return ranged(request, target, media_type, headers)
    return FileResponse(
        target,
        # By extension: a collection that predates this tool is full of mkv and
        # avi, and calling those mp4 would mislead every player that trusts it.
        media_type=media_type,
        headers=headers,
    )


def live_audio(request: Request, live: str | None, audio: int) -> int:
    """The audio track a cast with live id *live* is to hear now: changed
    while it played, or *audio* as its URL asks."""
    changed = request.app.state.live.get(live) if live else None
    return audio if not changed else changed.get("audio", audio)


def live_ask(request: Request, live: str | None, ai: str) -> Ask | None:
    """What is asked of AI voices, the same way."""
    changed = request.app.state.live.get(live) if live else None
    return Ask.read(ai if not changed else changed.get("ai", ai))


@router.api_route("/downloaded/tv", methods=["GET", "HEAD"])
async def get_downloaded_tv(
    request: Request,
    path: str = Query(...),
    storage_id: str = Query(storages.LOCAL, alias="storage"),
    audio: int = Query(0, ge=0),
    lang: str | None = None,
    rung: int = Query(0, ge=0),
    fps: int = 0,
    live: str | None = None,
    ai: str = "",
    private: bool = Depends(media_gate),
) -> Response:
    """A stored file re-encoded for a TV as it is watched, from where it is asked.

    For what a TV will not read as it is — 10-bit HEVC, Dolby Vision, TrueHD,
    old DivX — and for captions, which DLNA has no portable way to carry: the
    *lang* subtitle is burnt into the picture. Nothing is written; ffmpeg's
    output goes straight to the socket.

    Seeking is by time only. The TV asks with ``TimeSeekRange.dlna.org`` and a
    fresh encode starts there, which is why this answers in npt and not bytes.

    With *live*, the rung, frame rate, audio track, captions and AI voices follow that
    cast's settings as they are changed, without the TV reconnecting (see
    ``_live_piped``).
    """
    target = await asyncio.to_thread(_resolved, path, storage_id, private)
    check_fps(fps)
    duration = await asyncio.to_thread(downloaded.duration_of, target)
    start, headers = tv_seek(request, duration)
    if request.method == "HEAD":
        return Response(media_type=tv_encode.TV_MEDIA_TYPE, headers=headers)

    tracks = await asyncio.to_thread(downloaded.tracks_of, target)
    run_from = tv_run_from(
        target,
        tracks.video_hdr,
        tracks.base_fps,
        subtitle_of=lambda wanted: tv_encode.tv_subtitle(target, wanted),
        media_of=lambda track: voices.stored(
            target, media_key(storage_id, path), track
        ),
    )
    settings = live_settings(request, live, rung, fps, audio, lang, ai)
    return tv_stream(request, start, settings, run_from, headers, live)


def _track_payload(track: downloaded.Track) -> dict[str, Any]:
    return {
        "index": track.index,
        "codec": track.codec,
        "lang": track.lang,
        "label": track.label,
        "default": track.default,
        "text": track.text,
    }


@router.get("/downloaded/hls")
async def get_downloaded_hls(
    request: Request,
    path: str = Query(...),
    storage_id: str = Query(storages.LOCAL, alias="storage"),
    audio: int = 0,
    rung: int | None = None,
    fps: int = 0,
    live: str | None = None,
    ai: str = "",
    pt: str = "",
    at: float = 0,
    private: bool = Depends(media_gate),
) -> Response:
    """A playlist for a downloaded file, transcoded as it is played. *at*: the
    second the player starts from, whose segments are warmed first.

    Without *rung*, the master: one entry per quality (see
    ``hls_encode.hls_variants``), so the player can drop to a lighter one when
    the link slows and climb back when it recovers. With it, that quality's own
    list of segments.

    A third of a collection put together over years is XviD in an AVI or a
    recording in MPEG-TS, and Chrome will not so much as open the container.
    Converting them all in advance would mean hours of encoding and hundreds of
    gigabytes, so playback goes through HLS instead: this lists every segment of
    the film with its duration, and each one is transcoded only when the player
    actually asks for it.

    Listing them all up front is what makes seeking work. The player knows the
    whole timeline before a frame has been encoded, so a jump to any point
    fetches that one segment rather than waiting for everything before it.
    """
    target = await asyncio.to_thread(_resolved, path, storage_id, private)
    check_fps(fps)
    durations = await asyncio.to_thread(hls_encode.hls_segment_durations, target)
    if durations is None:
        raise HTTPException(status_code=404, detail="Length of that file is unknown")
    quoted = quote(path) + _on(storage_id)
    # Only when asked for, so the URLs of the source's own rate stay as they were.
    tracks = await asyncio.to_thread(downloaded.tracks_of, target)
    fps = 0 if tracks.ai_fps else fps
    rate = f"&fps={fps}" if fps else ""
    # A cast's id, carried down to its segments (see ``segment_settings``).
    rate += f"&live={quote(live)}" if live else ""
    rate += f"&ai={quote(ai)}" if ai else ""
    # A cast has no cookie: its token rides on every URL of the playlist.
    rate += f"&pt={quote(pt)}" if pt else ""
    variants = await asyncio.to_thread(hls_encode.hls_variants, target)
    if rung is None:
        return master_playlist(
            variants,
            f"hls?path={quoted}&audio={audio}{rate}"
            + (f"&at={at:g}" if at > 0 else ""),
            fps,
            tracks.video_fps,
        )
    rung = offered_rung(variants, rung)
    response = media_playlist(
        durations, f"segment?path={quoted}&audio={audio}&rung={rung}{rate}"
    )

    # The opening segments, started now rather than when they are asked for.
    # The player wants the first one within a moment of reading this, and a cold
    # one is most of a second — long enough that its own first attempt at
    # playing gives up for want of data. Begun while the client is still parsing
    # a playlist of a thousand-odd lines, it is usually ready in time.
    # Warmed here rather than on the master, so it is the rung the player
    # actually picked that gets a head start.
    # At a live id's settings, if changed: others would call off its builds.
    rung, fps = await segment_settings(request, live, rung, fps, lambda: variants)
    fps = 0 if tracks.ai_fps else fps
    audio = live_audio(request, live, audio)
    warm(
        media_key(storage_id, path),
        (audio, rung, fps),
        hls_encode.draws(fps, tracks.video_fps),
        len(durations),
        lambda i: hls_encode.hls_segment(
            target, media_key(storage_id, path), i, audio, rung, fps
        ),
        segment_at(durations, at),
    )
    return response


async def segment_settings(
    request: Request,
    live: str | None,
    rung: int,
    fps: int,
    variants: Callable[[], list[tuple[int, int, int, int]]],
) -> tuple[int, int]:
    """The rung and frame rate one segment of a cast is made at: those its URL
    asks for, or the cast's own once they have been changed while it plays.

    This is what changes a Chromecast's quality without reloading it: the
    playlists it holds stay as they are, and the next segments it fetches come
    out at the new settings. A changed rung is taken to the nearest this source
    has (*variants*); none leaves the receiver's own choice from the master.
    """
    changed = request.app.state.live.get(live) if live else None
    if not changed:
        return rung, fps
    if changed.get("rung") is not None:
        # None to compare with (a stream that would not probe): as asked.
        if offered := await asyncio.to_thread(variants):
            rung = offered_rung(offered, changed["rung"])
    return rung, changed.get("fps", fps)


FOREVER = "public, max-age=31536000"
LIVE_CACHE = "no-store"


def check_fps(fps: int) -> None:
    if fps and fps not in hls_encode.FILM_RATES:
        raise HTTPException(status_code=422, detail="No such frame rate")


def check_speed(speed: float) -> None:
    if speed not in hls_encode.SPEEDS:
        raise HTTPException(status_code=422, detail="No such speed")


def master_playlist(
    variants: list[tuple[int, int, int, int]],
    uri: str,
    fps: int = 0,
    source_fps: float = 0.0,
    captions: Sequence[str] = (),
) -> Response:
    """An HLS master: one entry per quality, each *uri* with its `&rung=`.
    *captions*: the source's own `#EXT-X-MEDIA` lines, all of one group.

    At an *fps* above *source_fps* each is priced higher, as it is encoded, so
    the player's choice of quality allows for the frames drawn in between.
    """
    # Past what a screen shows, it is played slowed down by as much: no heavier.
    fps = min(fps, hls_encode.FRAME_RATES[-1])
    rate = fps or source_fps
    scale = (fps / source_fps) ** 0.5 if fps and source_fps and fps > source_fps else 1
    lines = ["#EXTM3U", *captions]
    group = re.search(r'GROUP-ID="[^"]*"', captions[0]) if captions else None
    subtitles = f",SUBTITLES={group[0].partition('=')[2]}" if group else ""
    for step, width, height, bandwidth in variants:
        size = f",RESOLUTION={width}x{height}" if width and height else ""
        frames = f",FRAME-RATE={rate:.3f}" if rate else ""
        lines.append(
            f"#EXT-X-STREAM-INF:BANDWIDTH={int(bandwidth * scale)}"
            f"{size}{frames}{subtitles}"
        )
        lines.append(f"{uri}&rung={step}")
    return _playlist(lines)


def offered_rung(variants: list[tuple[int, int, int, int]], rung: int) -> int:
    """*rung* if the master offers it, else the nearest it offers below it.

    A fixed choice on a Chromecast asks for 720p of a 480p film. Compared by
    real height, so the source counts at its own size.
    """
    if rung in [step for step, *_ in variants]:
        return rung
    fits = [(height, step) for step, _w, height, _b in variants if height <= rung]
    return max(fits)[1] if fits else variants[-1][0]


def media_playlist(durations: list[float], uri: str) -> Response:
    """Every segment up front, each *uri* with its `&index=`."""
    lines = [
        "#EXTM3U",
        "#EXT-X-VERSION:3",
        f"#EXT-X-TARGETDURATION:{int(hls_encode.HLS_SEGMENT_SECONDS) + 1}",
        "#EXT-X-MEDIA-SEQUENCE:0",
        # Says the whole film is there and will not grow, which is what lets the
        # player offer a scrub bar over the full duration.
        "#EXT-X-PLAYLIST-TYPE:VOD",
    ]
    for index, seconds in enumerate(durations):
        lines.append(f"#EXTINF:{seconds:.3f},")
        lines.append(f"{uri}&index={index}")
    lines.append("#EXT-X-ENDLIST")
    return _playlist(lines)


def _playlist(lines: list[str]) -> Response:
    return Response(
        content="\n".join(lines) + "\n",
        media_type="application/vnd.apple.mpegurl",
        headers=dict(_CORS_HEADERS),
    )


@router.api_route("/downloaded/segment", methods=["GET", "HEAD"])
async def get_downloaded_segment(
    request: Request,
    path: str = Query(...),
    storage_id: str = Query(storages.LOCAL, alias="storage"),
    index: int = Query(..., ge=0),
    audio: int = 0,
    rung: int = 0,
    fps: int = 0,
    live: str | None = None,
    ai: str = "",
    private: bool = Depends(media_gate),
) -> Response:
    """One segment of the playlist above, transcoded now if it is not cached.

    Waited on rather than deferred: the player is asking for the next second of
    what it is playing. Coalesced per segment, so read-ahead and a retry do not
    start the same encode twice.
    """
    target = await asyncio.to_thread(_resolved, path, storage_id, private)
    check_fps(fps)
    rung, fps = await segment_settings(
        request, live, rung, fps, lambda: hls_encode.hls_variants(target)
    )
    audio = live_audio(request, live, audio)
    durations = await asyncio.to_thread(hls_encode.hls_segment_durations, target)
    tracks = await asyncio.to_thread(downloaded.tracks_of, target) if fps else None
    fps = 0 if tracks and tracks.ai_fps else fps
    segment = await serve_segment(
        media_key(storage_id, path),
        len(durations or ()),
        index,
        (audio, rung, fps),
        bool(tracks and hls_encode.draws(fps, tracks.video_fps)),
        lambda i: hls_encode.hls_segment(
            target, media_key(storage_id, path), i, audio, rung, fps
        ),
        lambda i: hls_encode.hls_drawn(
            target, media_key(storage_id, path), i, audio, rung, fps
        ),
    )
    if segment is None:
        raise HTTPException(status_code=404, detail="No such segment")
    ask = live_ask(request, live, ai)
    key = media_key(storage_id, path)
    segment = await voices.segment(
        segment,
        ask,
        lambda: voices.media_once(
            ("file", key, audio), lambda: voices.stored(target, key, audio)
        ),
        index,
        durations or [],
    )
    return FileResponse(
        segment,
        media_type="video/mp2t",
        # Keyed on the file's identity, so a hit stays good until the file
        # itself changes — at which point the segment's own URL changes too.
        # Not under a live id: the same URL comes at another rate once changed.
        headers={
            **_CORS_HEADERS,
            "Cache-Control": LIVE_CACHE if live or ask else FOREVER,
        },
    )


@router.get("/downloaded/tracks")
async def get_downloaded_tracks(
    path: str = Query(...),
    storage_id: str = Query(storages.LOCAL, alias="storage"),
    private: bool = Depends(media_gate),
) -> dict[str, Any]:
    """What is inside one stored file: its audio and subtitle tracks.

    Its own endpoint rather than part of the listing, because each answer costs
    an ffmpeg probe: a shelf of two hundred titles would pay for two hundred
    probes to draw cards that show none of this. Asked for when an episode is
    actually opened, and cached from then on.

    Subtitles come from two places and are returned as one list — tracks inside
    the container, and the `.vtt` files written beside it, which the filesystem
    scan deliberately ignores. Whether a subtitle was muxed in or downloaded
    separately is not something the player should have to care about.
    """
    target = await asyncio.to_thread(_resolved, path, storage_id, private)
    tracks = await asyncio.to_thread(downloaded.tracks_of, target)
    sidecars = await asyncio.to_thread(downloaded.sidecar_subtitles, target)

    subtitles = [
        {
            **_track_payload(track),
            "url": f"/api/downloaded/subtitle?path={quote(path)}{_on(storage_id)}&index={track.index}"
            # Browsers keep it for a year: another address once it is served
            # differently (2: without shapes).
            "&v=2",
            "embedded": True,
        }
        for track in tracks.subtitles
    ]
    subtitles += [
        {
            "index": len(tracks.subtitles) + i,
            "codec": "webvtt",
            "lang": lang,
            "label": lang.upper(),
            "default": False,
            "text": True,
            "url": (
                f"/api/downloaded/subtitle?path={quote(path)}{_on(storage_id)}&sidecar={quote(lang)}"
            ),
            "embedded": False,
        }
        for i, (lang, _file) in enumerate(sidecars)
    ]

    return {
        "audio": [_track_payload(track) for track in tracks.audio],
        "subtitles": subtitles,
        # The rate of the AI frames saved in the file, 0 for none.
        "ai_fps": tracks.ai_fps,
        # Whether a browser plays the file as it is, its first voice included:
        # then the source's own quality needs no re-encoding at all.
        "playable": await asyncio.to_thread(downloaded.browser_can_play, target),
        # Whether its HLS playlist can be built (the length is known): the client
        # then starts the player without first fetching the playlist to check.
        "hls": await asyncio.to_thread(downloaded.duration_of, target) is not None,
    }


@router.get("/downloaded/subtitle")
async def get_downloaded_subtitle(
    path: str = Query(...),
    index: int | None = None,
    sidecar: str | None = None,
    storage_id: str = Query(storages.LOCAL, alias="storage"),
    private: bool = Depends(media_gate),
) -> Response:
    """One subtitle track as WebVTT, ready for a `<track>` element: a sidecar, or
    an embedded track, extracted and cached. Shapes are left out of both.
    """
    target = await asyncio.to_thread(_resolved, path, storage_id, private)

    if sidecar is not None:
        match = next(
            (
                file
                for lang, file in await asyncio.to_thread(
                    downloaded.sidecar_subtitles, target
                )
                if lang == sidecar
            ),
            None,
        )
        if match is None:
            raise HTTPException(status_code=404, detail="No such subtitle file")
        body = await asyncio.to_thread(lambda: without_shapes(match.read_bytes()))
        return Response(body, media_type="text/vtt", headers=dict(_CORS_HEADERS))

    if index is None:
        raise HTTPException(status_code=400, detail="Pass index= or sidecar=")

    vtt = await asyncio.to_thread(
        downloaded.extracted_subtitle, target, media_key(storage_id, path), index
    )
    if vtt is None:
        raise HTTPException(
            status_code=415,
            detail=(
                "That track cannot be shown as text — a picture-based subtitle "
                "(PGS or VOBSUB) can only be burnt into the video."
            ),
        )
    return Response(
        await asyncio.to_thread(lambda: without_shapes(vtt.read_bytes())),
        media_type="text/vtt",
        headers={
            **_CORS_HEADERS,
            # Keyed on the file's mtime, size and track, so a hit is good until
            # the file changes — at which point the key, and the URL, change too.
            "Cache-Control": "public, max-age=31536000, immutable",
        },
    )


@router.get("/downloaded/thumb")
def get_downloaded_thumb(
    path: str = Query(...),
    storage_id: str = Query(storages.LOCAL, alias="storage"),
    private: bool = Depends(media_gate),
) -> Response:
    """A still from a stored file, for a title TMDB has no poster for.

    Generated in the background on first request and cached on disk from then
    on, so a shelf of unmatched titles costs one ffmpeg run each, once. Until it
    is made the answer is 404 with ``Retry-After``; see ``_THUMB_POOL``.
    """
    target = _resolved(path, storage_id, private)
    key = media_key(storage_id, path)
    thumb = tv_encode.cached_thumbnail(target, key)
    if thumb is None:
        if key not in _THUMBS_PENDING:
            future = _THUMB_POOL.submit(tv_encode.thumbnail, target, key)
            _THUMBS_PENDING[key] = future
            future.add_done_callback(lambda _f, k=key: _THUMBS_PENDING.pop(k, None))
        raise HTTPException(
            status_code=404,
            detail="Still not made yet",
            headers={"Retry-After": "3", "Cache-Control": "no-store"},
        )
    return _picture(thumb, key)


@router.get("/downloaded/frames")
def get_downloaded_frames(
    path: str = Query(...),
    storage_id: str = Query(storages.LOCAL, alias="storage"),
    private: bool = Depends(media_gate),
) -> Response:
    """Ten frames of a stored file in one strip, for its card to go through
    (SPEC-media §7). 202 while they are being made, 204 when there are none."""
    target = _resolved(path, storage_id, private)
    key = media_key(storage_id, path)
    if strip := tv_encode.cached_thumbnail(target, key, "ten"):
        return _picture(strip, key)
    if tv_encode.no_frames(target, key):
        return Response(status_code=204)
    _FRAMES_ASKED[key] = time.monotonic()
    if key not in _FRAMES_PENDING:
        _FRAMES_PENDING.add(key)
        _FRAMES_POOL.submit(_make_frames, target, key).add_done_callback(
            lambda _f: _FRAMES_PENDING.discard(key)
        )
    return Response(status_code=202, headers={"Cache-Control": "no-store"})


def _make_frames(target: Path, key: str) -> None:
    """Make the ten frames of the file *key*, if a card still wants them."""
    if time.monotonic() - _FRAMES_ASKED[key] < _FRAMES_FORGOTTEN:
        tv_encode.make_frames(target, key)


def _picture(jpeg: bytes, key: str) -> Response:
    """A picture of the file *key*, as the browser may keep it."""
    return Response(
        jpeg,
        media_type="image/jpeg",
        # The browser keeps no picture of a private file: it would outlive the lock.
        # Any other is good for a day: a new rule or a replaced file makes a new one
        # under the same URL.
        headers={
            "Cache-Control": "no-store"
            if pstore.holds(key)
            else "public, max-age=86400"
        },
    )


@router.delete("/downloaded/file")
async def delete_downloaded_file(
    path: str = Query(...),
    storage_id: str = Query(storages.LOCAL, alias="storage"),
    private: bool = Depends(session_gate),
) -> dict[str, str]:
    """Delete one downloaded file, and forget what was recorded about it."""
    _deletion_allowed()
    storage_id, path = _split(path, storage_id, private)
    await asyncio.to_thread(_delete, storage_id, path, private)
    await asyncio.to_thread(storages.changed, storage_id, path)
    return {"status": "ok"}


def _deletion_allowed() -> None:
    # Checked here and not only by hiding the button: anything that can reach
    # the API could otherwise delete from the collection.
    if not load_config().allow_file_deletion:
        raise HTTPException(
            status_code=403, detail="Deleting files is turned off in Settings"
        )


def _delete(storage_id: str, path: str, private: bool) -> None:
    """Delete one stored file and what was recorded about it, or 4xx."""
    target = _resolved(path, storage_id, private)
    if isinstance(target, remotefs.ServerFile):
        raise HTTPException(
            status_code=403, detail="Files on another sestudio are read only here"
        )
    key = _key(storage_id, path)
    made = kept.places(target, key)
    names = [kept.name_of(target, key, i) for i in range(len(made))]
    target.unlink()
    kept.forget(made, names)
    library.delete_downloaded_file(key)


class StoredFile(BaseModel):
    storage: str = storages.LOCAL
    path: str


class DeleteFiles(BaseModel):
    items: list[StoredFile] = Field(max_length=500)


class SaidTitle(BaseModel):
    """What the user says some files are (SPEC-media §4, M4)."""

    items: list[StoredFile] = Field(max_length=20000)
    #: One of TMDB's titles, a title of their own, each its own title, or what
    #: their names say.
    said: Literal["tmdb", "own", "separate", "auto"]
    kind: Literal["movie", "tv"] = "tv"
    id: int = 0
    #: What to call it; empty for TMDB's title.
    name: str = Field("", max_length=200)


@router.post("/downloaded/title")
async def say_title(
    body: SaidTitle, private: bool = Depends(session_gate)
) -> dict[str, Any]:
    """Keep what the user says these files are: it wins over what their names say, for
    their folder too, so for what is added there later. No file is touched."""
    name = body.name.strip()
    if body.said == "own" and not name:
        raise HTTPException(status_code=422, detail="It needs a name")
    asked: dict[str, set[str]] = defaultdict(set)
    for item in body.items:
        where, path = _split(item.path, item.storage, private)
        asked[where].add(path)
    hidden = storages.private_ids()
    meta = None
    # TMDB is asked by its own number, and only for a public file.
    if body.said == "tmdb":
        if not set(asked) - hidden:
            raise HTTPException(
                status_code=422, detail="A private title is not looked up"
            )
        meta = await asyncio.to_thread(_titled, body.kind, body.id)

    def keep() -> int:
        rows = library.downloaded_files(private)
        changes: dict[str, dict[str, Any]] = {}
        kept = 0
        for s in _listed(set(asked), private):
            prefix = _key(s["id"], "")
            there = {f.path for f in storages.files_of(s) if f.kind != "audio"}
            paths = asked[s["id"]] & there
            if not paths:
                continue
            kept += len(paths)
            whole = body.kind == "tv" or body.said in ("separate", "auto")
            places = media_names.places(paths, there) if whole else paths
            folders = tuple(p for p in places if p.endswith("/"))
            for key, row in rows.items():
                inside = key.removeprefix(prefix)
                if row.get("fix") and key.startswith(prefix):
                    if inside in paths or inside.startswith(folders):
                        changes[key] = {k: v for k, v in row.items() if k != "fix"}
            left = library.title_fixes(rows | changes)
            for place in places:
                fix: dict[str, Any] = {"as": body.said}
                if body.said in ("tmdb", "own"):
                    fix["as"] = "show" if body.kind == "tv" else "film"
                    fix["name"] = name or (meta["title"] if meta else "")
                    if meta and s["id"] not in hidden:
                        fix["meta"] = meta
                key = prefix + place
                if body.said == "auto" and not media_names.fix_of(left, key):
                    continue  # nothing around it says otherwise
                changes[key] = {**(changes.get(key) or rows.get(key) or {}), "fix": fix}
        library.put_downloaded_files(changes)
        return kept

    kept = await asyncio.to_thread(keep)
    if not kept:
        raise HTTPException(status_code=404, detail="These files are not listed here")
    return {"files": kept}


def _titled(kind: str, tmdb_id: int) -> dict[str, Any]:
    try:
        meta = identify.by_id(kind, tmdb_id)
    except tmdb.TmdbDisabled as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc
    except (httpx.HTTPError, tmdb.TmdbUnavailable) as exc:
        raise HTTPException(status_code=502, detail="TMDB didn't answer") from exc
    if meta is None:
        raise HTTPException(status_code=404, detail="TMDB has no such title")
    return meta


@router.post("/downloaded/delete")
async def delete_downloaded_files(
    body: DeleteFiles, private: bool = Depends(session_gate)
) -> list[dict[str, Any]]:
    """Delete several files, and say of each what kept it (``error``, null once
    gone): one that fails does not stop the others (SPEC-media §7)."""
    _deletion_allowed()

    def run() -> list[dict[str, Any]]:
        out: list[dict[str, Any]] = []
        gone: dict[str, list[str]] = {}
        for item in body.items:
            error = None
            try:
                where, path = _split(item.path, item.storage, private)
                _delete(where, path, private)
                gone.setdefault(where, []).append(path)
            except HTTPException as exc:
                error = str(exc.detail)
            except OSError as exc:
                error = exc.strerror or "It could not be deleted"
            except Exception:  # noqa: BLE001 - a server's own errors, by protocol
                error = "The storage refused it"
            out.append({"storage": item.storage, "path": item.path, "error": error})
        for where, paths in gone.items():
            storages.changed(where, *paths)
        return out

    return await asyncio.to_thread(run)


# --- this server's video, as another sestudio reads it (SPEC-storage §9, X3) ----

video_share = APIRouter(prefix="/share/video", dependencies=[Depends(require_token)])


@video_share.get("/ping")
def share_ping() -> dict[str, bool]:
    """Whether this server answers the token: how another one tells it is up."""
    return {"ok": True}


#: What reaches this one only through another sestudio: never shared on (no chaining).
_PEERED = (storages.REMOTE, storages.BRIDGED)


@video_share.get("")
async def share_listing(storage: str | None = None) -> list[dict[str, Any]]:
    """The video titles of this server's own storages, keyed as it plays them.
    A share opened here as a bridge is listed only when asked for by *storage*
    (SPEC-storage §10), so it does not show twice at home."""
    own = {
        s["id"]
        for s in video_storages()
        if s["kind"] not in _PEERED
        and (s["id"] == storage if storage else not s.get("temporary"))
    }
    # Only its own storages are scanned: one reached through another sestudio is
    # never shared on, so asking it would only cost a round trip.
    titles = await asyncio.to_thread(_listing, own, raw=True)
    out = []
    for t in titles:
        files = [f for f in t["files"] if f.get("storage") in own]
        if files:
            out.append({**t, "files": files})
    return out


@video_share.api_route("/file", methods=["GET", "HEAD"])
def share_file(request: Request, path: str = Query(...)) -> Response:
    """One of those files, with byte ranges: never another server's (no chaining)."""
    storage_id, rel = _split(path, storages.LOCAL)
    own = {s["id"] for s in video_storages() if s["kind"] not in _PEERED}
    if storage_id not in own:
        raise HTTPException(status_code=404, detail="No such file")
    target = _resolved(rel, storage_id)
    media_type = downloaded.media_type_for(target)
    if isinstance(target, remotefs.RemoteFile):
        return ranged(request, target, media_type, dict(_CORS_HEADERS))
    return FileResponse(target, media_type=media_type, headers=dict(_CORS_HEADERS))
