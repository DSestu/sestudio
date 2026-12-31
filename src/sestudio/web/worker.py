from __future__ import annotations

import dataclasses
import logging
import shutil
import threading
import time
import uuid
from collections import deque
from collections.abc import Callable
from concurrent.futures import Future, ThreadPoolExecutor
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Literal

from sestudio import private
from sestudio.downloader import ProgressEvent, download
from sestudio.models import StreamSource
from sestudio.providers.base import ProviderError, StreamProvider
from sestudio.sites import ContentSite, SiteError, StreamCandidate

logger = logging.getLogger(__name__)

JobStatus = Literal["queued", "downloading", "done", "failed", "cancelled"]


@dataclass
class Improve:
    """What to make of the original (SPEC-improved-downloads), and where it is."""

    #: The rate to draw up to and the height to scale down to, 0 for its own.
    fps: int
    height: int
    #: How fast it plays, 1 as the original does.
    speed: float
    #: The new file's name without what was changed: "S01E02 - Title".
    stem: str
    #: The original when it is on disk already. Only ever read.
    original: Any = None
    #: Else where it is downloaded to: alone in a temporary folder.
    fetch_to: Path | None = None
    #: Where the original goes when there turns out to be nothing to change.
    plain_path: Path | None = None


@dataclass
class Prepare:
    """What AI is to make of the video's sound ahead (docs/SPEC-ai-voices.md, D6)."""

    asks: list[Any]
    #: The video as `sestudio.voices.sound` reads it, once it is here.
    media: Callable[[], Any]
    #: Whether it is: nothing of it is then removed, whatever becomes of the job.
    here: bool = False


@dataclass
class DownloadJob:
    id: str
    episode_name: str
    source: StreamSource
    output_path: Path
    all_providers: dict[str, str] = field(default_factory=dict)
    tried_providers: list[str] = field(default_factory=list)
    # Id of the ContentSite whose candidates this job downloads.
    site_id: str = "fstream"
    # Downloaded on the server for the browser to fetch afterwards (rather than
    # kept in the library), so the file lives in a temp dir and is served once.
    to_device: bool = False
    status: JobStatus = "queued"
    progress: float = 0.0
    speed: str = ""
    eta: str = ""
    error: str | None = None
    # Verbosity: what the job is doing beyond the percentage.
    # downloading | processing | retrying | resolving, then for one to improve
    # waiting | improving | paused
    phase: str = ""
    detail: str = ""  # human-readable note for the current phase
    total_size: str = ""  # e.g. "412.53MiB", as reported by yt-dlp
    fragment: str = ""  # HLS fragment counter, e.g. "42/318"
    # Which admission lane queued this: "user" starts immediately, "watcher" waits
    # for a slot so background work cannot crowd out an interactive download.
    lane: str = "user"
    # When it finished or failed (epoch seconds): Home's Now strip shows what
    # ended since the last visit.
    finished_at: float | None = None
    # What the job is of, for showing it with its title and poster (Home).
    series: str = ""
    season: int = 0
    poster_url: str = ""
    # The server (FTP, SFTP, SMB storage id) the finished file then moves to.
    move_to: str = ""
    # The private storage it was asked to save to (SPEC-private-mode P7): the
    # queue hides it, and logs name its hash instead of the title.
    storage_id: str | None = None
    # Improved once it is here, rather than kept as it is.
    improve: Improve | None = None
    # Its AI voices and subtitles are made once it is here.
    prepare: Prepare | None = None
    # What was asked for, to ask again when it failed (a DownloadSpec).
    spec: Any = None
    # The folder it is kept in, as the listing's keys begin: "", "Show/S01/" or
    # "nas:Show/". None for a file staged for a device.
    kept_in: str | None = None

    @property
    def log_name(self) -> str:
        return (
            private.short(self.storage_id)
            if self.storage_id in private.ids()
            else self.episode_name
        )

    @property
    def hidden(self) -> bool:
        """Whether it belongs to a private storage, so only a session sees it."""
        return self.storage_id in private.ids()


class JobStore:
    def __init__(
        self,
        max_workers: int = 20,
        provider_registry: dict[str, StreamProvider] | None = None,
        sites: dict[str, ContentSite] | None = None,
        watcher_max_concurrent: int = 2,
        local_proxy: Callable[[StreamSource], str | None] | None = None,
    ) -> None:
        # Maps a via_proxy stream to this server's own proxy URL for it, or
        # None when the server has no plain-HTTP listener to reach.
        self._local_proxy = local_proxy
        self._jobs: dict[str, DownloadJob] = {}
        self._cancel_events: dict[str, threading.Event] = {}
        self._lock = threading.Lock()
        self._pool = ThreadPoolExecutor(max_workers=max_workers)
        # Improving runs one job at a time, apart from the downloads: it fills the
        # GPU, and one waiting its turn must not hold a download worker.
        self._improver = ThreadPoolExecutor(1, thread_name_prefix="improve")
        self._improving: dict[str, Future[None]] = {}
        self._providers: dict[str, StreamProvider] = provider_registry or {}
        self._sites: dict[str, ContentSite] = sites or {}
        # Watcher jobs are throttled on *admission* rather than inside _run: a
        # job waiting on a semaphore would still be holding a pool worker, so
        # enough of them would starve interactive downloads of workers — the
        # opposite of what the limit is for. Holding them out of the pool
        # entirely means a user download always finds a free worker.
        self._lane_limit = max(1, watcher_max_concurrent)
        self._lane_queue: deque[str] = deque()
        self._lane_running = 0

    def submit(
        self,
        source: StreamSource,
        output_path: Path,
        episode_name: str,
        all_providers: dict[str, str] | None = None,
        to_device: bool = False,
        site_id: str = "fstream",
        lane: str = "user",
        series: str = "",
        season: int = 0,
        poster_url: str = "",
        move_to: str = "",
        storage_id: str | None = None,
        improve: Improve | None = None,
        prepare: Prepare | None = None,
    ) -> DownloadJob:
        job = DownloadJob(
            id=str(uuid.uuid4()),
            episode_name=episode_name,
            source=source,
            output_path=output_path,
            all_providers=dict(all_providers or {}),
            tried_providers=[source.provider],
            to_device=to_device,
            site_id=site_id,
            lane=lane,
            series=series,
            season=season,
            poster_url=poster_url,
            move_to=move_to,
            storage_id=storage_id,
            improve=improve,
            prepare=prepare,
        )
        cancel_event = threading.Event()
        with self._lock:
            self._jobs[job.id] = job
            self._cancel_events[job.id] = cancel_event
        if improve and improve.original is not None:
            self._queue_improving(job)
        elif prepare and prepare.here:
            self._queue_improving(job)
        elif lane == "user":
            self._pool.submit(self._run, job.id)
        else:
            with self._lock:
                self._lane_queue.append(job.id)
            self._pump_lane()
        logger.debug("Queued job %s for %s (%s lane)", job.id, job.log_name, lane)
        return job

    def _pump_lane(self) -> None:
        """Start queued background jobs up to the lane limit."""
        starting: list[str] = []
        with self._lock:
            while self._lane_running < self._lane_limit and self._lane_queue:
                starting.append(self._lane_queue.popleft())
                self._lane_running += 1
        for job_id in starting:
            self._pool.submit(self._run_lane, job_id)

    def _run_lane(self, job_id: str) -> None:
        """Run a background job, then let the next one in."""
        try:
            self._run(job_id)
        finally:
            with self._lock:
                self._lane_running -= 1
            self._pump_lane()

    def set_lane_limit(self, limit: int) -> None:
        """Retune the background limit live, and admit anything that now fits."""
        with self._lock:
            self._lane_limit = max(1, int(limit))
        self._pump_lane()

    def cancel(self, job_id: str) -> bool:
        """Cancel a queued or downloading job, clean up partial files. Returns True if found."""
        from sestudio.downloader import _cleanup

        with self._lock:
            job = self._jobs.get(job_id)
            event = self._cancel_events.get(job_id)
            if job is None:
                return False
            if job.status in ("done", "failed", "cancelled"):
                return False
            job.status = "cancelled"
            job.finished_at = time.time()
            # A background job still waiting for a slot must leave the queue, or
            # _pump_lane would later spend a slot starting something cancelled.
            if job.id in self._lane_queue:
                self._lane_queue.remove(job.id)
        if event:
            event.set()
        if job:
            if job.improve:
                if (waiting := self._improving.get(job_id)) and waiting.cancel():
                    self._drop_fetched(job)  # else the thread at work on it does
            elif job.prepare and job.prepare.here:
                if waiting := self._improving.get(job_id):
                    waiting.cancel()
            else:
                _cleanup(job.output_path)
            logger.info("Cancelled job %s (%s)", job_id, job.log_name)
        return True

    def shutdown(self) -> None:
        """Server stopping: cancel every running job (their yt-dlp processes get
        killed by the download loop) and stop taking work."""
        with self._lock:
            events = list(self._cancel_events.values())
        for event in events:
            event.set()
        self._pool.shutdown(wait=False, cancel_futures=True)
        self._improver.shutdown(wait=False, cancel_futures=True)

    def clear_terminal(self, only: str | None = None) -> int:
        """Remove done/failed/cancelled jobs from the store, or the one named *only*.
        Returns count removed."""
        terminal = {"done", "failed", "cancelled"}
        with self._lock:
            to_remove = [
                jid
                for jid, j in self._jobs.items()
                if j.status in terminal and only in (None, jid)
            ]
            for jid in to_remove:
                job = self._jobs[jid]
                # Device-bound files live in a temp dir purely to be served to
                # the browser — drop them with the job so they don't pile up.
                if job.to_device:
                    try:
                        job.output_path.unlink(missing_ok=True)
                    except OSError as exc:  # pragma: no cover — best effort
                        logger.debug("Could not remove %s: %s", job.output_path, exc)
                del self._jobs[jid]
                self._cancel_events.pop(jid, None)
                self._improving.pop(jid, None)
        logger.info("Cleared %d terminal jobs", len(to_remove))
        return len(to_remove)

    def get(self, job_id: str) -> DownloadJob | None:
        with self._lock:
            return self._jobs.get(job_id)

    def all_jobs(self) -> list[DownloadJob]:
        with self._lock:
            return list(self._jobs.values())

    def _run(self, job_id: str) -> None:
        job = self.get(job_id)
        if job is None or not job.improve:
            if self._fetch(job_id) and job and job.prepare:
                self._queue_improving(job)
            return
        handed_over = False
        try:
            if self._fetch(job_id):
                self._queue_improving(job)
                handed_over = True
        finally:
            if not handed_over:
                self._drop_fetched(job)

    def _queue_improving(self, job: DownloadJob) -> None:
        with self._lock:
            if job.status == "cancelled":
                self._drop_fetched(job)
                return
            job.status = "downloading"  # non-terminal: what every reader knows
            job.phase, job.detail = "waiting", ""
            job.progress, job.speed, job.eta, job.fragment = 0.0, "", "", ""
            work = self._improve if job.improve else self._prepare
            self._improving[job.id] = self._improver.submit(work, job)

    @staticmethod
    def _drop_fetched(job: DownloadJob) -> None:
        """Remove the original downloaded only to be improved, folder and all."""
        if job.improve and job.improve.fetch_to:
            shutil.rmtree(job.improve.fetch_to.parent, ignore_errors=True)

    def _improve(self, job: DownloadJob) -> None:
        """Make the improved file of a job whose original is here."""
        from sestudio import improve, storage

        cancel = self._cancel_events.get(job.id)
        assert job.improve is not None and cancel is not None
        try:
            if cancel.is_set():
                return
            notes = self._make(job, cancel)
            if notes is None or cancel.is_set():
                return
            storage.wrote(job.output_path)
            with self._lock:
                job.phase, job.eta, job.detail = "", "", ". ".join(notes)
            self._set_status(job.id, "done", progress=100.0)
            if job.move_to and job.output_path.exists():
                self._move(job)
        except improve.Failed as exc:
            self._set_status(job.id, "failed", error=str(exc))
        except Exception as exc:
            logger.exception("Improving %s failed", job.log_name)
            self._set_status(job.id, "failed", error=str(exc))
        finally:
            self._drop_fetched(job)

    def _prepare(self, job: DownloadJob) -> None:
        """Make the AI voices and subtitles of a job's video, kept beside it."""
        from sestudio.voices import sound

        cancel = self._cancel_events.get(job.id)
        assert job.prepare is not None and cancel is not None
        try:
            if cancel.is_set():
                return
            media = job.prepare.media()
            if media is None:
                raise ValueError("This video has no sound to work from")
            step = self._voices_stepper(job, cancel)
            # A dub is most of the work, and the rest is made of what it leaves.
            sizes = [4 if ask.voice else 1 for ask in job.prepare.asks]
            before = 0
            for ask, size in zip(job.prepare.asks, sizes):
                share = (before / sum(sizes), size / sum(sizes))
                if not sound.prepare(
                    sound.take(media), ask, lambda d, s=share: step(s[0] + s[1] * d)
                ):
                    return
                before += size
            with self._lock:
                job.phase = job.eta = job.detail = ""
            sound.drop(media.key)
            self._set_status(job.id, "done", progress=100.0)
            if job.move_to:
                self._move(job)
        except Exception as exc:
            logger.warning("Preparing %s failed: %s", job.log_name, exc)
            self._set_status(job.id, "failed", error=str(exc)[-300:])

    def _voices_stepper(
        self, job: DownloadJob, cancel: threading.Event
    ) -> Callable[[float], bool]:
        """What is told how far it is between two pieces: it gives way to whoever
        watches with AI and to other programs on the card, and is False once
        cancelled."""
        from sestudio import interpolate
        from sestudio.voices import sound
        from sestudio.web.voices import Room

        room = Room()
        began, first = time.monotonic(), None

        def step(done: float) -> bool:
            nonlocal began, first
            held = time.monotonic()
            while (watched := sound.watched() or interpolate.watched()) or not room():
                with self._lock:
                    job.phase = "paused"
                    job.detail = "" if watched else "Waiting for the graphics card"
                if cancel.wait(1):
                    return False
            began += time.monotonic() - held
            first = done if first is None else first
            with self._lock:
                job.phase, job.detail = "preparing", ""
                job.progress = round(100 * done, 1)
                # Its first pieces load the models, and say little of the rest.
                if done - first > 0.03:
                    spent = time.monotonic() - began
                    job.eta = _about(spent * (1 - done) / (done - first))
            return not cancel.is_set()

        return step

    def _make(self, job: DownloadJob, cancel: threading.Event) -> list[str] | None:
        """Write a job's improved file. What to tell of it, or None once cancelled."""
        from sestudio import improve, interpolate
        from sestudio.web.download_service import MIN_FREE_BYTES

        asked = job.improve
        assert asked is not None
        original = asked.original if asked.original is not None else asked.fetch_to
        # The AI sets itself up on first use, minutes the first time ever.
        while asked.fps and interpolate.status().get("preparing"):
            if cancel.wait(0.5):
                return None
            if interpolate.info()["step"] == "failed":
                break
        work = improve.work_for(original, asked.fps, asked.height, asked.speed)
        if work.nothing:
            return self._keep_original(job, original)
        # Named by what is really done: a source may have the rate asked already.
        out = job.output_path.with_name(
            f"{asked.stem}{work.suffix}{job.output_path.suffix}"
        )
        if out.exists():
            raise improve.Failed(f"{out.name} is already there")
        with self._lock:
            job.output_path, job.episode_name = out, out.name
        out.parent.mkdir(parents=True, exist_ok=True)
        free = shutil.disk_usage(out.parent).free
        if free < original.stat().st_size + MIN_FREE_BYTES:
            raise improve.Failed(f"Not enough room: {free // 10**6} MB free")
        return improve.make(original, out, work, self._stepper(job, cancel))

    def _stepper(
        self, job: DownloadJob, cancel: threading.Event
    ) -> Callable[[float], bool]:
        """What `improve.make` calls ahead of each frame: gives way to whoever is
        watching, says how far it is, and False once cancelled."""
        from sestudio import interpolate

        worked = shown = 0.0
        since = time.monotonic()

        def say(phase: str) -> None:
            with self._lock:
                job.phase = phase

        say("improving")

        def step(done: float) -> bool:
            nonlocal worked, shown, since
            if interpolate.watched():
                worked += time.monotonic() - since
                say("paused")
                while interpolate.watched():
                    if cancel.wait(0.25):
                        return False
                say("improving")
                since = time.monotonic()
            now = time.monotonic()
            if now - shown > 0.5:
                shown = now
                spent = worked + now - since
                with self._lock:
                    job.progress = round(100 * done, 1)
                    # Its first seconds load the model, and say little of the rest.
                    if spent > 5 and done:
                        job.eta = _about(spent * (1 - done) / done)
            return not cancel.is_set()

        return step

    def _keep_original(self, job: DownloadJob, original: Any) -> list[str]:
        """Save the original where the improved file would have gone."""
        asked = job.improve
        assert asked is not None
        why = "Already as asked: this is the original"
        if asked.original is not None and not job.to_device:
            return ["Already as asked: nothing to make"]
        suffix = Path(original.name).suffix
        out = asked.plain_path or job.output_path.with_name(asked.stem + suffix)
        out.parent.mkdir(parents=True, exist_ok=True)
        if asked.fetch_to:
            for file in asked.fetch_to.parent.iterdir():  # its subtitles too
                shutil.move(file, out.parent / file.name)
        else:
            with original.open("rb") as source, open(out, "wb") as copy:
                shutil.copyfileobj(source, copy, 1 << 20)
        with self._lock:
            job.output_path, job.episode_name = out, out.name
        return [why]

    def _fetch(self, job_id: str) -> bool:
        """Download a job's file. True once it is there: the job is then done,
        unless it is still to be improved."""
        from sestudio import storage

        with self._lock:
            job = self._jobs.get(job_id)
            cancel_event = self._cancel_events.get(job_id)
        if job is None:
            return False

        # Job may have been cancelled before it even started
        if cancel_event and cancel_event.is_set():
            return False

        self._set_status(job_id, "downloading")

        def on_progress(ev: ProgressEvent) -> None:
            with self._lock:
                j = self._jobs.get(job_id)
                if j:
                    j.progress = ev.percent
                    j.speed = ev.speed
                    j.eta = ev.eta
                    j.phase = "downloading"
                    if ev.total_size:
                        j.total_size = ev.total_size
                    j.fragment = ev.fragment

        def on_status(phase: str, detail: str) -> None:
            with self._lock:
                j = self._jobs.get(job_id)
                if j:
                    # "failed" here is advisory: a fallback provider may still
                    # succeed, so only the note is kept — the status is set by
                    # the run loop once every provider has been tried.
                    j.phase = phase
                    j.detail = detail
                    if phase == "failed":
                        j.error = detail

        while True:
            if cancel_event and cancel_event.is_set():
                return False

            source = job.source
            if (
                source.via_proxy
                and not source.extract_url
                and self._local_proxy is not None
            ):
                proxied = self._local_proxy(source)
                if proxied:
                    source = dataclasses.replace(source, url=proxied)
            try:
                ok = download(
                    source,
                    fetching.fetch_to
                    if (fetching := job.improve) and fetching.fetch_to
                    else job.output_path,
                    on_progress=on_progress,
                    cancel_event=cancel_event,
                    on_status=on_status,
                )
            except Exception as exc:
                logger.error("Job %s failed: %s", job_id, exc)
                on_status("failed", str(exc))
                ok = False

            if cancel_event and cancel_event.is_set():
                return False

            if ok and job.improve:
                return True
            if ok and job.prepare:
                storage.wrote(job.output_path)  # it can be watched meanwhile
                job.prepare.here = True
                return True
            if ok:
                with self._lock:
                    j = self._jobs.get(job_id)
                    if j:
                        j.phase = ""
                        j.detail = ""
                storage.wrote(job.output_path)
                self._set_status(job_id, "done", progress=100.0)
                if job.move_to:
                    self._move(job)
                return True

            # Try the next untried provider
            with self._lock:
                last_detail = job.detail
            self._set_status(job_id, "downloading")  # keep the row non-terminal
            next_source = self._resolve_next_provider(job)
            if next_source is None:
                tried = ", ".join(job.tried_providers) or "none"
                reason = f" — {last_detail}" if last_detail else ""
                self._set_status(
                    job_id,
                    "failed",
                    error=f"All providers failed ({tried}){reason}",
                )
                return False

            logger.warning(
                "Provider %s failed for %s, falling back to %s",
                job.source.provider,
                job.log_name,
                next_source.provider,
            )
            with self._lock:
                previous = job.source.provider
                job.source = next_source
                job.progress = 0.0
                job.speed = ""
                job.eta = ""
                job.total_size = ""
                job.fragment = ""
                job.phase = "retrying"
                job.detail = f"{previous} failed — trying {next_source.provider}"

    def _move(self, job: DownloadJob) -> None:
        """Hand the finished file to a transfer that moves it to its server."""
        from sestudio import storage, transfers
        from sestudio.downloader import audio_file

        path = audio_file(job.output_path) or job.output_path
        try:
            root = Path(storage.get(storage.LOCAL)["path"]).resolve()
            key = path.resolve().relative_to(root).as_posix()
            transfers.create(
                [key], job.move_to, "move", label=job.episode_name, private=True
            )
            note = f"Moving to {storage.get(job.move_to, True)['label']}"
        except Exception as exc:  # noqa: BLE001 - the file is kept where it is
            logger.warning("Could not move %s: %s", job.log_name, exc)
            note = f"Kept on this device: {exc}"
        with self._lock:
            job.detail = note

    def _resolve_next_provider(self, job: DownloadJob) -> StreamSource | None:
        site = self._sites.get(job.site_id)
        if site is not None:
            candidates = site.stream_candidates(job.all_providers)
        else:
            # No site registry (old callers/tests): resolve against the shared
            # host-resolver registry directly, preserving the map's order.
            candidates = [
                StreamCandidate(pname, purl)
                for pname, purl in job.all_providers.items()
            ]
        for cand in candidates:
            if cand.provider in job.tried_providers:
                continue
            try:
                if site is not None:
                    source = site.with_subtitles(
                        site.resolve_candidate(cand, self._providers)
                    )
                else:
                    handler = self._providers.get(cand.provider)
                    if handler is None:
                        job.tried_providers.append(cand.provider)
                        continue
                    source = handler.get_stream_url(cand.embed_url)
                job.tried_providers.append(cand.provider)
                return source
            except (ProviderError, SiteError) as exc:
                logger.warning(
                    "Fallback provider %s failed for %s: %s",
                    cand.provider,
                    job.log_name,
                    exc,
                )
                job.tried_providers.append(cand.provider)
        return None

    def _set_status(
        self,
        job_id: str,
        status: JobStatus,
        progress: float | None = None,
        error: str | None = None,
    ) -> None:
        with self._lock:
            job = self._jobs.get(job_id)
            if job and job.status != "cancelled":  # a late worker must not undo it
                job.status = status
                if status in ("done", "failed"):
                    job.finished_at = time.time()
                if progress is not None:
                    job.progress = progress
                if error is not None:
                    job.error = error


def _about(seconds: float) -> str:
    """*seconds* as a person says it: "18 min", "2 h 5 min"."""
    minutes = round(seconds / 60)
    if minutes < 1:
        return "under a minute"
    hours, rest = divmod(minutes, 60)
    return f"{hours} h {rest} min" if hours else f"{minutes} min"
