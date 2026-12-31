from __future__ import annotations

import asyncio
import dataclasses
import logging
import os
import shutil
import tempfile
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Literal

from sestudio import downloaded, library, private, storage
from sestudio.config import AppConfig, load_config
from sestudio.config import reconcile
from sestudio.downloader import audio_file
from sestudio.models import StreamSource, sanitize_path_component
from sestudio.providers.base import ProviderError
from sestudio.sites import ContentSite, SiteError, StreamCandidate, site_for
from sestudio.voices import kept, sound
from sestudio.web import voices
from sestudio.web.worker import DownloadJob, Improve, JobStore, Prepare

logger = logging.getLogger(__name__)

# Queueing a download is more than a store.submit(): candidates have to be
# ordered and resolved with fallback, the output path built, the metadata
# recorded, and an existing file skipped. The HTTP route and the watcher poller
# both need all of it, so it lives here rather than in either caller.

Lane = Literal["user", "watcher"]


@dataclass
class DownloadSpec:
    """What to download. Mirrors the fields the HTTP request carries."""

    episode_name: str
    series_name: str = ""
    season: int = 0
    embed_url: str = ""
    provider: str = ""
    lang: str = ""
    all_providers: dict[str, str] = field(default_factory=dict)
    poster_url: str = ""
    page_url: str = ""
    to_device: bool = False
    source: str = "fstream"
    # Only the sound, kept as a music track (a page yt-dlp downloads: YouTube).
    audio_only: bool = False
    # A private storage to save to instead of the download storage; the route
    # checks the session before it gets here (SPEC-private-mode P7).
    storage: str | None = None
    # The frame rate to draw up to with AI and the height to scale down to, 0 for
    # the source's own, and the speed to play at; None keeps the video as it is
    # (SPEC-improved-downloads, SPEC-slow-motion).
    improve: tuple[int, int, float] | None = None
    # The video on disk already, by its key in the listing: improved from there.
    original: str = ""
    # Which AI voices and subtitles to make of it (`voices.PARTS`), once it is here.
    prepare: tuple[str, ...] = ()


@dataclass
class QueueResult:
    episode_name: str
    status: Literal["queued", "skipped", "error"]
    job: DownloadJob | None = None
    error: str | None = None


def episode_path(root: str, spec: DownloadSpec, site: ContentSite) -> Path:
    """Build the output file path, with a per-language subfolder.

    ``<root>/<Series>/Season NN/<LANG>/<file>`` for episodes, or
    ``<root>/<site films dir>/<LANG>/<file>`` for films. The language folder is
    omitted when no language is given (e.g. CLI downloads).
    """
    safe_ep = sanitize_path_component(spec.episode_name)
    if spec.season == 0:
        parts = [root, site.films_dirname]
    else:
        parts = [
            root,
            sanitize_path_component(spec.series_name),
            f"Season {spec.season:02d}",
        ]
    if spec.lang:
        parts.append(sanitize_path_component(spec.lang.upper()))
    return Path(*parts) / safe_ep


def improved_name(
    name: str, improve: tuple[int, int, float], keep_mkv: bool = False
) -> str:
    """What the improved version of the file *name* is called: "Film (60 fps AI).mp4"."""
    path = Path(name)
    stem = path.stem if path.suffix.lower() in downloaded._VIDEO_SUFFIXES else name
    kind = ".mkv" if keep_mkv and path.suffix.lower() == ".mkv" else ".mp4"
    return (
        f"{downloaded.version_of(stem)[0]}{downloaded.version_suffix(*improve)}{kind}"
    )


def config_storages(cfg: AppConfig) -> list[dict]:
    """*cfg*'s storages, sound: a config built in code (a test, the CLI) has none yet."""
    return reconcile(cfg).storages


class StorageUnavailable(Exception):
    """The storage downloads go to cannot take one now: away, or full."""


#: Below this much room, the download storage counts as full (SPEC-storage S8).
MIN_FREE_BYTES = 1 * 10**9


def staging(cfg: AppConfig, target: dict) -> dict:
    """Where a download to *target* is written: the target, or for a server
    (FTP, SFTP, SMB) ``local``, from which the finished file moves there."""
    if target["kind"] == storage.FOLDER:
        return target
    return next(s for s in config_storages(cfg) if s["id"] == storage.LOCAL)


def download_root(cfg: AppConfig, storage_id: str | None = None) -> dict:
    """The storage new downloads go to, checked: answers, and has room.

    Checked before anything is resolved or written, so a download fails with
    the reason at once rather than halfway through (SPEC-storage S8).
    """
    target = (
        storage.get(storage_id, True)
        if storage_id
        else next(s for s in config_storages(cfg) if s["download"])
    )
    if not storage.online(target):
        raise StorageUnavailable(f"{target['label']} is offline")
    stage = staging(cfg, target)
    try:
        free = shutil.disk_usage(stage["path"]).free
    except OSError:
        free = None
    if free is not None and free < MIN_FREE_BYTES:
        raise StorageUnavailable(f"{stage['label']} is full: {free // 10**6} MB free")
    return target


def _on_target(target: dict, rel: str) -> bool:
    """Whether a server target already holds *rel*: asked, it is not fetched again."""
    try:
        return storage.top_of(target).joinpath(*rel.split("/")).exists()
    except Exception:  # noqa: BLE001 - unsure: download it, the move then skips it
        return False


def record_downloaded_file(
    root: str, out_path: Path, spec: DownloadSpec, storage_id: str = storage.LOCAL
) -> None:
    """Note what this download is, keyed as the listing keys it (`storage:path`
    off ``local``, see ``routes/downloaded.media_key``).

    The path records the series only in sanitised form and says nothing about
    the poster, the page or the site, so the local library reads them back from
    here. Failures are swallowed: metadata is a nicety, the download is not.
    """
    try:
        relative = out_path.resolve().relative_to(Path(root).resolve()).as_posix()
    except ValueError:
        return  # outside the root (a device download) — not part of the library
    if storage_id != storage.LOCAL:
        relative = f"{storage_id}:{relative}"
    try:
        library.set_downloaded_file(
            relative,
            {
                "series_name": spec.series_name,
                "season": spec.season,
                "lang": spec.lang,
                "source": spec.source,
                "poster_url": spec.poster_url,
                "page_url": spec.page_url,
            },
        )
        downloaded.invalidate()
    except Exception as exc:  # pragma: no cover - a bad DB must not stop a download
        logger.warning("Could not record local file %s: %s", relative, exc)


def _ordered_candidates(
    spec: DownloadSpec, site: ContentSite, cfg: AppConfig
) -> list[StreamCandidate]:
    """Primary provider first, then the rest in the viewer's preferred order.

    Ranking only reorders the fallback chain — an unranked host is still tried,
    just later, so a preference never costs a download.
    """
    candidates = [
        c
        for c in site.stream_candidates(spec.all_providers)
        if c.provider != spec.provider
    ]
    if cfg.preferred_hosts:
        rank = {host: i for i, host in enumerate(cfg.preferred_hosts)}
        candidates.sort(key=lambda c: rank.get(c.provider, len(rank)))
    if spec.provider and spec.embed_url:
        candidates.insert(0, StreamCandidate(spec.provider, spec.embed_url))
    return candidates


class NoOriginal(Exception):
    """There is no such video on disk to improve."""


def on_disk(
    spec: DownloadSpec, sites: dict[str, ContentSite], cfg: AppConfig, private_: bool
) -> tuple[dict, str, Any] | None:
    """The original of a video to improve, when it is on disk: its storage, its
    path there, and the file. Named by the caller, or where a download of it
    would have gone. Raises :class:`NoOriginal` for one named and not there."""
    from fastapi import HTTPException

    from sestudio.web.routes.downloaded import _resolved, _split

    if spec.original:
        on, rel = _split(spec.original, storage.LOCAL, private_)
        try:
            return storage.get(on, private_), rel, _resolved(rel, on, private_)
        except (HTTPException, storage.Invalid) as exc:
            raise NoOriginal(str(getattr(exc, "detail", exc))) from None
    target = next(
        s
        for s in config_storages(cfg)
        if (s["id"] == spec.storage if spec.storage else s["download"])
    )
    if target["kind"] != storage.FOLDER:
        return None
    path = episode_path(target["path"], spec, site_for(sites, spec.source))
    if not path.is_file() or not path.stat().st_size:
        return None
    return target, path.relative_to(target["path"]).as_posix(), path


def improved_path(
    target: dict, rel: str, file: Any, improve: tuple[int, int, float]
) -> Path:
    """Where the improved version of the file *rel* of *target* is written: beside
    it, or for a server in the same folder of the staging one."""
    name = improved_name(file.name, improve, keep_mkv=True)
    if target["kind"] == storage.FOLDER:
        return Path(file).with_name(name)
    return Path(storage.get(storage.LOCAL)["path"], *Path(rel).parts[:-1], name)


def _queue_from_disk(
    spec: DownloadSpec, found: tuple[dict, str, Any], store: JobStore
) -> QueueResult:
    """Queue improving a video that is on disk already."""
    assert spec.improve is not None
    target, rel, file = found
    move_to = ""
    if spec.to_device:
        folder = Path(tempfile.mkdtemp(prefix="sestudio-device-"))
        out = folder / improved_name(file.name, spec.improve)
    else:
        if storage.is_read_only(target) or (
            target["kind"] == storage.FOLDER and not os.access(file.parent, os.W_OK)
        ):
            return QueueResult(
                spec.episode_name,
                "error",
                error=f"{target['label']} cannot be written to: save it to this device",
            )
        out = improved_path(target, rel, file, spec.improve)
        if target["kind"] != storage.FOLDER:
            move_to = target["id"]
        new = Path(rel).with_name(out.name).as_posix()
        if (
            out.exists()
            or (move_to and _on_target(target, new))
            or _writing(store, out)
        ):
            return QueueResult(spec.episode_name, "skipped")
        prefix = "" if target["id"] == storage.LOCAL else f"{target['id']}:"
        kept = library.downloaded_files(True).get(f"{prefix}{rel}")
        if kept:  # the same title, poster and page as the original
            library.set_downloaded_file(f"{prefix}{new}", kept)
    stem = downloaded.version_of(Path(file.name).stem)[0]
    job = store.submit(
        StreamSource(url="", referer="", provider=""),
        out,
        out.name,
        to_device=spec.to_device,
        site_id=spec.source,
        series=spec.series_name,
        season=spec.season,
        poster_url=spec.poster_url,
        move_to=move_to,
        storage_id=target["id"],
        improve=Improve(*spec.improve, stem, original=file),
    )
    job.spec = spec
    if not spec.to_device:
        job.kept_in = _kept_in(target["id"], rel)
    return QueueResult(spec.episode_name, "queued", job=job)


def _prepared_by(
    spec: DownloadSpec, target: dict, rel: str, here: bool
) -> Prepare | None:
    """The AI voices to make of the file *rel* of *target*."""
    if not spec.prepare:
        return None

    def media() -> Any:
        from sestudio.web.routes.downloaded import _resolved, media_key

        file = _resolved(rel, target["id"], True)
        return voices.stored(file, media_key(target["id"], rel), 0)

    return Prepare(voices.preparable(spec.prepare), media, here)


def is_prepared(spec: DownloadSpec, found: tuple[dict, str, Any]) -> bool:
    """Whether all that is to be prepared of a video on disk is there."""
    from sestudio.web.routes.downloaded import media_key

    target, rel, file = found
    at = kept.beside(file, media_key(target["id"], rel))
    return all(sound.is_kept(at, ask) for ask in voices.preparable(spec.prepare))


def _prepare_from_disk(
    spec: DownloadSpec, found: tuple[dict, str, Any], store: JobStore
) -> QueueResult:
    """Queue making the AI voices of a video that is on disk already."""
    target, rel, file = found
    prepare = _prepared_by(spec, target, rel, True)
    # Named by its storage's own path, a server's too: one at a time for each.
    out = file if isinstance(file, Path) else Path(target["id"], *Path(rel).parts)
    if is_prepared(spec, found) or _writing(store, out):
        return QueueResult(spec.episode_name, "skipped")
    job = store.submit(
        StreamSource(url="", referer="", provider=""),
        out,
        file.name,
        site_id=spec.source,
        series=spec.series_name,
        season=spec.season,
        poster_url=spec.poster_url,
        storage_id=target["id"],
        prepare=prepare,
    )
    job.spec = spec
    job.kept_in = _kept_in(target["id"], rel)
    return QueueResult(spec.episode_name, "queued", job=job)


def _kept_in(storage_id: str, rel: str) -> str:
    """How the listing's keys begin for what sits beside *rel* on a storage."""
    folder = rel.rpartition("/")
    prefix = "" if storage_id == storage.LOCAL else f"{storage_id}:"
    return f"{prefix}{folder[0]}{folder[1]}"


def _writing(store: JobStore, path: Path) -> bool:
    """Whether a job under way is to write *path*. Two watchers can cover the same
    title, and the user can queue one a watcher is fetching."""
    return any(
        job.output_path == path and job.status not in ("done", "failed", "cancelled")
        for job in store.all_jobs()
    )


async def queue_download(
    spec: DownloadSpec,
    *,
    store: JobStore,
    sites: dict[str, ContentSite],
    cfg: AppConfig | None = None,
    lane: Lane = "user",
    live: bool = False,
) -> QueueResult:
    """Resolve a stream and queue it, or say why not.

    *lane* separates background work from what the user asked for: watcher jobs
    are admitted a couple at a time so they cannot fill the pool and stall an
    interactive download. *live*: private storages may be read from.
    """
    cfg = cfg or load_config()
    if spec.prepare and not voices.preparable(spec.prepare):
        why = "AI voices are off in Settings, or not set up yet"
        return QueueResult(spec.episode_name, "error", error=why)
    if spec.improve or spec.prepare:
        try:
            found = await asyncio.to_thread(on_disk, spec, sites, cfg, live)
        except NoOriginal as exc:
            return QueueResult(spec.episode_name, "error", error=str(exc))
        if found:
            queue = _queue_from_disk if spec.improve else _prepare_from_disk
            return await asyncio.to_thread(queue, spec, found, store)
    site = site_for(sites, spec.source)
    # What logs say: a private download names no title, path or storage id.
    name = private.short(spec.storage) if spec.storage else spec.episode_name
    if not spec.to_device:
        try:
            target = await asyncio.to_thread(download_root, cfg, spec.storage)
        except StorageUnavailable as exc:
            return QueueResult(spec.episode_name, "error", error=str(exc))

    source: StreamSource | None = None
    last_error = "No supported provider available"
    tried: list[str] = []
    for cand in _ordered_candidates(spec, site, cfg):
        try:
            source = await asyncio.to_thread(
                site.resolve_candidate, cand, store._providers
            )
            tried.append(cand.provider)
            logger.debug("Resolved %s via %s", name, cand.provider)
            break
        except (ProviderError, SiteError) as exc:
            last_error = str(exc)
            tried.append(cand.provider)
            logger.warning(
                "Provider %s failed for %s: %s — trying next",
                cand.provider,
                name,
                exc,
            )

    if source is None:
        logger.warning("Could not resolve %s: %s", name, last_error)
        return QueueResult(spec.episode_name, "error", error=last_error)

    source = await asyncio.to_thread(site.with_subtitles, source)
    audio = (
        spec.audio_only
        and not spec.improve
        and not spec.to_device
        and bool(source.extract_url)
    )
    if audio:
        source = dataclasses.replace(source, audio_only=True)

    safe_ep = sanitize_path_component(spec.episode_name)
    move_to = ""
    if not spec.to_device:
        stage = staging(cfg, target)
        if stage is not target:
            move_to = target["id"]
        target = stage
    if spec.to_device:
        # Staged in a temp dir for the browser to collect; never treated as part
        # of the library, so the "already downloaded" check is skipped.
        out_path = Path(tempfile.mkdtemp(prefix="sestudio-device-")) / safe_ep
    else:
        out_path = episode_path(target["path"], spec, site)
    plain = out_path
    if spec.improve:
        out_path = plain.with_name(improved_name(plain.name, spec.improve))
    out_path.parent.mkdir(parents=True, exist_ok=True)

    if not spec.to_device:
        # Recorded before the skip check below, so re-queueing a file that is
        # already on disk is also the way to backfill metadata for anything
        # downloaded before this was kept.
        record_downloaded_file(target["path"], out_path, spec, target["id"])

        if audio_file(out_path) or (out_path.exists() and out_path.stat().st_size > 0):
            logger.info(
                "Skipping %s: already exists%s",
                name,
                "" if spec.storage else f" at {out_path}",
            )
            return QueueResult(spec.episode_name, "skipped")
        rel = out_path.relative_to(target["path"]).as_posix()
        if move_to and await asyncio.to_thread(
            _on_target, storage.get(move_to, True), rel
        ):
            logger.info(
                "Skipping %s: already on %s",
                name,
                private.short(move_to) if spec.storage else move_to,
            )
            return QueueResult(spec.episode_name, "skipped")

        # Writing the same path twice would have both yt-dlp processes fighting
        # over one file.
        if _writing(store, out_path):
            logger.info("Skipping %s: already downloading", name)
            return QueueResult(spec.episode_name, "skipped")

        # Remove any 0-byte remnant from a previous failed attempt
        if out_path.exists():
            out_path.unlink()

    improve = None
    if spec.improve:
        # The original goes to a folder of its own, gone with the job.
        fetch_to = Path(tempfile.mkdtemp(prefix="sestudio-improve-")) / safe_ep
        stem = downloaded.version_of(plain.stem)[0]
        improve = Improve(*spec.improve, stem, fetch_to=fetch_to, plain_path=plain)

    # Pass the untried providers so the worker can fall back if this one fails.
    remaining = {k: v for k, v in spec.all_providers.items() if k not in tried}
    job = store.submit(
        source,
        out_path,
        out_path.name if improve else safe_ep,
        all_providers=remaining,
        to_device=spec.to_device,
        site_id=site.id,
        lane=lane,
        series=spec.series_name,
        season=spec.season,
        poster_url=spec.poster_url,
        move_to=move_to,
        storage_id=spec.storage,
        improve=improve,
        prepare=None
        if improve or spec.to_device
        else _prepared_by(
            spec, target, out_path.relative_to(target["path"]).as_posix(), False
        ),
    )
    job.spec = spec
    if not spec.to_device:
        job.kept_in = _kept_in(move_to or target["id"], rel)
    return QueueResult(spec.episode_name, "queued", job=job)
