from __future__ import annotations

import copy
import json
import logging
import os
import shutil
import threading
import time
from collections.abc import Callable
from dataclasses import asdict, dataclass, field
from pathlib import Path
from typing import TypeVar

from sestudio.util import write_json_atomic

logger = logging.getLogger(__name__)

# Held by `save_config` and `update_config`, so two load-change-save cycles never
# interleave and lose one change. Re-entrant: `update_config` saves under it.
_lock = threading.RLock()
# Set when config.json could not be read: saving defaults over it would erase
# the user's storages, servers and keys, so `save_config` refuses until it parses.
_unreadable = False

_CONFIG_PATH = Path.home() / ".config" / "sestudio" / "config.json"

# A key baked into released wheels by the release workflow, so `uvx sestudio`
# has metadata working out of the box. The module is generated at build time
# and is absent from the repo (and from local builds), hence the guard. A build
# from source (the Android app's nightly) gets the same key from the app instead.
try:
    from sestudio._tmdb_default import (  # type: ignore[import-not-found]
        TMDB_API_KEY as _DEFAULT_TMDB_API_KEY,
    )
except ImportError:
    _DEFAULT_TMDB_API_KEY = os.environ.get("SESTUDIO_DEFAULT_TMDB_API_KEY", "")


# What a download reaches for first, most-wanted last-resort last: the hosts
# that have proved most reliable. Anything not listed still runs as
# fallback, after these.
DEFAULT_DOWNLOAD_ORDER: list[str] = [
    "flixhq",
    "primesrc",
    "allmovies",
    "yflix",
    "ophim",
    "uniquestream",
    "uqload",
    "vidzy",
    "premium",
    "netu",
    "luluvid",
    "filmoon",
    "voe",
    "kisskh",
    # Flemmix's unnamed player tabs, by slot.
    "lecteur1",
    "lecteur2",
    "lecteur3",
    "youtube",
    "twitch",
    "web",
]

# Which site a title is taken from when several carry it, most-wanted first.
DEFAULT_SITE_ORDER: list[str] = [
    "french-manga",
    "uniquestream",
    "flemmix",
    "fstream",
    "bflix",
    "kisskh",
    "youtube",
    "twitch",
]


#: What the AI voices are told, per language of a dub: how to speak, said to the
#: voice before each line, and what to translate into. A setting can change each.
AI_PROMPTS: dict[str, str] = {
    # Of five tried, the one that never made a line nonsense, as longer ones did.
    "voice-fr": "accent français de France",
    "voice-en": "",
    "into-fr": "French as spoken in France",
    "into-en": "English",
}


@dataclass
class AppConfig:
    output_root: str = "."
    lang: str = "vf"
    # Web UI default download destination: "server" (job queue on the server's
    # disk) or "device" (forwarded to the browser as a file download).
    download_destination: str = "server"
    # Optional TMDB key enabling metadata enrichment; empty disables the feature.
    tmdb_api_key: str = ""
    # Group results by their resolved TMDB id rather than by title. Costs a
    # lookup per result and needs a key to do anything. Stored under a new name
    # (it was tmdb_merge, off by default) so it comes on once for every server.
    tmdb_group: bool = True
    # Dress search result cards in TMDB posters, ratings and years. On by
    # default (it is the point of configuring a key); off falls back to the
    # source's own posters and titles.
    tmdb_posters: bool = True
    # Content sites excluded from search. Stored as an opt-out list so a newly
    # added site is enabled by default. Only search is affected: a disabled
    # site still resolves streams, so saved library entries keep working.
    disabled_sites: list[str] = field(default_factory=list)
    # The site to favour when several carry the same title: its results are
    # listed first, and it wins the card when listings are merged.
    preferred_site: str = "fstream"
    # Download preference, most-wanted first; see DEFAULT_DOWNLOAD_ORDER.
    # Anything unlisted still runs as fallback, after the ranked entries, so an
    # order can change which host is used but never whether a file can be got.
    preferred_hosts: list[str] = field(
        default_factory=lambda: list(DEFAULT_DOWNLOAD_ORDER)
    )
    # Which site a title is taken from when several carry it.
    preferred_sites: list[str] = field(default_factory=lambda: list(DEFAULT_SITE_ORDER))
    # Start playing as soon as a title is opened, unless something is already
    # playing — that keeps the floor. Off means opening a title only browses it:
    # the description and episode list, nothing started until you press play.
    autoplay_on_open: bool = True
    # Show one card per show in search results instead of one per season, with
    # the season count on the card. On by default: a long-running series
    # otherwise fills the grid with near-identical cards.
    collapse_seasons: bool = True
    # How many watcher-queued downloads may run at once. Deliberately far below
    # the worker pool: background work should never be what makes a download you
    # asked for sit and wait.
    watcher_max_concurrent: int = 2
    # Default check interval per watcher source, in seconds; a watcher set to
    # "Default" (interval 0) follows its source's value.
    watcher_interval_twitch: int = 300
    watcher_interval_youtube: int = 86400
    watcher_interval_other: int = 86400
    # Outbound notification when a watcher finds something. Off unless a channel
    # is configured, so nothing is ever sent by default.
    notifications_enabled: bool = False
    # CallMeBot WhatsApp: the number to message, in international form without
    # the leading '+', and the key their bot replies with.
    callmebot_phone: str = ""
    callmebot_apikey: str = ""
    # Reach every video site and host through Cloudflare WARP, for a server whose
    # own address they refuse (Google Colab, a VPS); see `warp.for_sources`.
    sources_through_warp: bool = False
    # Lets the downloaded browser delete files from disk. Off by default: the
    # media folder holds a collection built over years, and one misclick there
    # is not undoable.
    allow_file_deletion: bool = False
    # Frame rates above the source's, drawn by AI on the GPU. Off by default:
    # on, the first video fetches GBs of GPU runtime and times the GPU.
    frame_interpolation: bool = False
    # Anime holds each drawing for a few frames, and 24 fps video in a 30 fps
    # file repeats one in five: with this above 0, a picture repeated for up to
    # that many frames is drawn across as one, so AI frames smooth it out; held
    # longer, it is a pause and stays still. One of AI_MAX_HOLDS; 0, off.
    ai_max_hold: int = 4
    # AI voices (docs/SPEC-ai-voices.md), each off by default: the first one
    # switched on fetches 25 GB of models. A dub in the speakers' own voices,
    # subtitles written and translated, voices apart from the background.
    ai_dubbing: bool = False
    ai_subtitles: bool = False
    ai_balance: bool = False
    # New episodes of a followed series watched with any of them are prepared.
    ai_prepare_new: bool = False
    #: Keep the models of AI voices in the computer's memory while unused, some
    #: 12 GB: a dub starts in seconds. Off, they load as a video is opened.
    ai_voices_ready: bool = False
    # What the models are told, where it is not :data:`AI_PROMPTS`.
    ai_prompts: dict[str, str] = field(default_factory=dict)
    # Music libraries beyond the download root (SPEC-music §13.1): dicts
    # `{id, kind, label, path | url, token}`; see `sestudio.music.libraries`.
    music_libraries: list[dict] = field(default_factory=list)
    # Folders the user removed from the libraries the server added by itself
    # (the Android app's Music/Download folders): they are not added again.
    music_dismissed: list[str] = field(default_factory=list)
    # Bearer tokens this server issues to other sestudio servers to read its
    # music: `{id, label, hash, created}`. Only the hash is kept.
    music_share_tokens: list[dict] = field(default_factory=list)
    # A Netscape cookies.txt of a signed-in YouTube session, for the YouTube
    # Music account library; empty means not signed in.
    ytmusic_cookies: str = ""
    # The `auth-token` cookie of a signed-in Twitch session: lets yt-dlp play
    # the VODs the account's subscriptions unlock. Empty means no account.
    twitch_auth_token: str = ""
    # The station's picture (SPEC-music §7): frames per second (20 is what a
    # machine without a GPU sustains; 30 where the page keeps up), and the
    # browser that draws it: a path or a channel (chrome, msedge); empty finds one.
    station_fps: int = 20
    station_browser: str = ""
    # Detect music genres with the offline Discogs model (SPEC-music §9).
    music_genre_model: bool = True
    # How much theory the music views show: "plain" (mood words), "tap" (words,
    # a tap opens the key card) or "theory" (key names); the default harmony
    # rule ("same" notes, "close", "any"); whether mood words show; the arc
    # Autopilot follows.
    music_theory_level: str = "plain"
    music_harmony_rule: str = "same"
    music_mood_words: bool = True
    music_autopilot_arc: str = "warmup"
    # Other sestudio servers this one can stand in front of (SPEC-remote-servers):
    # `{id, name, url, fingerprint}`, fingerprint being the SHA-256 of the
    # certificate the user accepted ("" for http). active_server: the id in
    # use, "" for this machine.
    servers: list[dict] = field(default_factory=list)
    active_server: str = ""
    # Every place files live (SPEC-storage): `{id, kind, label, path | url, token,
    # roles, download}`. The source of truth; `output_root` and `music_libraries`
    # above are kept as mirrors of it (see `reconcile`) so older readers and a
    # downgraded build keep working.
    storages: list[dict] = field(default_factory=list)


THEORY_LEVELS = ("plain", "tap", "theory")
HARMONY_RULES = ("same", "close", "any")
AUTOPILOT_ARCS = ("warmup", "slow-burn", "dubstep", "flat-out")
#: A saved 2 or 3, offered once, reads as 4: it does all they did.
AI_MAX_HOLDS = (4, 0, 8)

T = TypeVar("T")


def _choice(data: dict, key: str, allowed: tuple[T, ...]) -> T:
    """The stored value when it is one of the allowed ones, else the first (the default)."""
    return data[key] if data.get(key) in allowed else allowed[0]


def _config_path() -> Path:
    env = os.environ.get("SESTUDIO_CONFIG")
    return Path(env) if env else _CONFIG_PATH


def config_dir() -> Path:
    """Where this app keeps its own files — settings, library, derived caches.

    Follows ``SESTUDIO_CONFIG`` so a test (or a second instance) that redirects
    the settings takes everything else with it.
    """
    return _config_path().parent


def _set_aside(path: Path, exc: Exception) -> None:
    """Keep a copy of a config.json that cannot be read, once, and block saving."""
    global _unreadable
    with _lock:
        first = not _unreadable
        _unreadable = True
    if not first:
        return
    bad = path.with_name(f"{path.name}.bad-{time.strftime('%Y%m%d-%H%M%S')}")
    try:
        shutil.copy2(path, bad)
    except OSError as copy_exc:
        logger.error("Could not set %s aside: %s", path, copy_exc)
    logger.error(
        "Config at %s is unreadable (%s); a copy is at %s. Defaults are used and "
        "nothing is saved over it until it is fixed or removed.",
        path, exc, bad,
    )  # fmt: skip


# (path, mtime_ns, size) of the file last parsed, and what it parsed to. Callers
# mutate what they get, so every hit is a deep copy. Only a successful parse is
# kept: a failed one must run again to keep the "unreadable" flag honest.
_cached: tuple[tuple[str, int, int], AppConfig] | None = None


def load_config() -> AppConfig:
    global _unreadable, _cached
    path = _config_path()
    try:
        st = path.stat()
    except OSError:
        _unreadable = False
        return reconcile(AppConfig())
    key = (str(path), st.st_mtime_ns, st.st_size)
    hit = _cached
    if hit is not None and hit[0] == key:
        _unreadable = False
        return copy.deepcopy(hit[1])
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
        cfg = AppConfig(
            output_root=str(data.get("output_root", ".")),
            lang=str(data.get("lang", "vf")),
            download_destination=str(data.get("download_destination", "server")),
            tmdb_api_key=str(data.get("tmdb_api_key", "")),
            tmdb_group=bool(data.get("tmdb_group", True)),
            tmdb_posters=bool(data.get("tmdb_posters", True)),
            disabled_sites=[str(s) for s in data.get("disabled_sites", []) or []],
            preferred_site=str(data.get("preferred_site", "fstream")),
            preferred_hosts=[
                str(h) for h in data.get("preferred_hosts", DEFAULT_DOWNLOAD_ORDER)
            ],
            preferred_sites=[
                str(s) for s in data.get("preferred_sites", DEFAULT_SITE_ORDER)
            ],
            autoplay_on_open=bool(data.get("autoplay_on_open", True)),
            collapse_seasons=bool(data.get("collapse_seasons", True)),
            watcher_max_concurrent=int(data.get("watcher_max_concurrent", 2)),
            watcher_interval_twitch=max(
                300, int(data.get("watcher_interval_twitch", 300))
            ),
            watcher_interval_youtube=max(
                300, int(data.get("watcher_interval_youtube", 86400))
            ),
            watcher_interval_other=max(
                300, int(data.get("watcher_interval_other", 86400))
            ),
            notifications_enabled=bool(data.get("notifications_enabled", False)),
            callmebot_phone=str(data.get("callmebot_phone", "")),
            callmebot_apikey=str(data.get("callmebot_apikey", "")),
            sources_through_warp=bool(data.get("sources_through_warp", False)),
            allow_file_deletion=bool(data.get("allow_file_deletion", False)),
            frame_interpolation=bool(data.get("frame_interpolation", False)),
            ai_max_hold=_choice(data, "ai_max_hold", AI_MAX_HOLDS),
            ai_dubbing=bool(data.get("ai_dubbing", False)),
            ai_subtitles=bool(data.get("ai_subtitles", False)),
            ai_balance=bool(data.get("ai_balance", False)),
            ai_prepare_new=bool(data.get("ai_prepare_new", False)),
            ai_voices_ready=bool(data.get("ai_voices_ready", False)),
            ai_prompts={
                k: str(v)
                for k, v in (data.get("ai_prompts") or {}).items()
                if k in AI_PROMPTS
            },
            music_libraries=[
                d for d in data.get("music_libraries", []) or [] if isinstance(d, dict)
            ],
            music_dismissed=[str(p) for p in data.get("music_dismissed", []) or []],
            music_share_tokens=[
                d
                for d in data.get("music_share_tokens", []) or []
                if isinstance(d, dict)
            ],
            ytmusic_cookies=str(data.get("ytmusic_cookies", "")),
            twitch_auth_token=str(data.get("twitch_auth_token", "")),
            station_fps=min(30, max(10, int(data.get("station_fps", 20)))),
            station_browser=str(data.get("station_browser", "")),
            music_genre_model=bool(data.get("music_genre_model", True)),
            music_theory_level=_choice(data, "music_theory_level", THEORY_LEVELS),
            music_harmony_rule=_choice(data, "music_harmony_rule", HARMONY_RULES),
            music_mood_words=bool(data.get("music_mood_words", True)),
            music_autopilot_arc=_choice(data, "music_autopilot_arc", AUTOPILOT_ARCS),
            servers=[d for d in data.get("servers", []) or [] if isinstance(d, dict)],
            active_server=str(data.get("active_server", "")),
            storages=[d for d in data.get("storages", []) or [] if isinstance(d, dict)],
        )
        _unreadable = False
        cfg = reconcile(cfg)
        _cached = (key, copy.deepcopy(cfg))
        return cfg
    except Exception as exc:
        _set_aside(path, exc)
        return reconcile(AppConfig())


def tmdb_key() -> str:
    """TMDB API key: environment, then saved config, then the shipped default.

    Env first so it needn't be stored on disk; the built-in default last so a
    user-supplied key always wins over it.
    """
    return (
        os.environ.get("TMDB_API_KEY")
        or load_config().tmdb_api_key
        or _DEFAULT_TMDB_API_KEY
    )


LOCAL_STORAGE = "local"
FOLDER_STORAGE = "folder"
ROLES = ("video", "music")
# The music settings' own names for kinds: a folder is "local_folder" there.
_MUSIC_KIND = {FOLDER_STORAGE: "local_folder"}
_STORAGE_KIND = {v: k for k, v in _MUSIC_KIND.items()}


def _clean_storage(d: dict) -> dict | None:
    """One stored storage, made sound; None when it cannot be used at all."""
    sid, kind = str(d.get("id", "")), str(d.get("kind", ""))
    if not sid or not kind:
        return None
    if kind == FOLDER_STORAGE and sid != LOCAL_STORAGE and not d.get("path"):
        return None
    out = {k: v for k, v in d.items() if k not in ("roles", "download")}
    out["id"], out["label"] = sid, str(d.get("label", "") or sid)
    out["roles"] = [r for r in ROLES if r in (d.get("roles") or [])] or ["music"]
    # A server takes downloads too: each lands in `local`, then moves there.
    out["download"] = bool(d.get("download")) and kind in (
        FOLDER_STORAGE,
        "ftp",
        "sftp",
        "smb",
    )
    return out


def reconcile(cfg: AppConfig) -> AppConfig:
    """Make ``storages`` sound and the two mirrors agree with it.

    A config from before storages is migrated: the download root becomes the
    storage ``local`` (video and music, takes downloads), each music library a
    music-only storage with its id kept. ``output_root`` wins over the stored
    ``local`` path, so the Settings field that still edits it keeps working.
    """
    storages = [s for s in map(_clean_storage, cfg.storages) if s]
    if not storages:
        storages = [
            {
                **{k: v for k, v in lib.items()},
                "kind": _STORAGE_KIND.get(lib.get("kind", ""), lib.get("kind", "")),
                "roles": ["music"],
                "download": False,
            }
            for lib in cfg.music_libraries
        ]
        storages = [s for s in map(_clean_storage, storages) if s]
    # shortcut: an old build that edited `music_libraries` after an upgrade is not
    # merged back; only `output_root` is. Fine while downgrades are rare.
    local = next((s for s in storages if s["id"] == LOCAL_STORAGE), None)
    if local is None:
        local = {"id": LOCAL_STORAGE, "kind": FOLDER_STORAGE, "label": "This PC",
                 "roles": list(ROLES), "download": False}  # fmt: skip
        storages.insert(0, local)
    local["kind"], local["path"] = FOLDER_STORAGE, cfg.output_root
    seen: set[str] = set()
    storages = [s for s in storages if not (s["id"] in seen or seen.add(s["id"]))]
    targets = [s for s in storages if s["download"]]
    for s in storages:
        s["download"] = s is (targets[0] if targets else local)
    cfg.storages = storages
    cfg.music_libraries = [
        {
            **{k: v for k, v in s.items() if k not in ("roles", "download")},
            "kind": _MUSIC_KIND.get(s["kind"], s["kind"]),
        }
        for s in storages
        if s["id"] != LOCAL_STORAGE
        and "music" in s["roles"]
        # FTP, SFTP and SMB storages reach the music page through their own
        # listing (SPEC-storage §9), not as libraries an older build would read.
        and s["kind"] not in ("ftp", "sftp", "smb")
    ]
    return cfg


def save_config(cfg: AppConfig) -> None:
    global _cached
    cfg = reconcile(cfg)
    path = _config_path()
    with _lock:
        if _unreadable and path.exists():
            load_config()  # the full parse: valid JSON with one bad field still fails
            if _unreadable:
                logger.error("Refusing to overwrite unreadable config %s", path)
                raise RuntimeError(f"config {path} is unreadable; not overwritten")
        write_json_atomic(path, asdict(cfg), indent=2)
        _cached = None
    logger.debug("Config saved to %s", path)


def update_config(change: Callable[[AppConfig], object]) -> AppConfig:
    """Load, apply *change* and save as one step no other update can interleave with.

    Returns the saved config. If *change* raises, nothing is saved. Keep *change*
    short and free of awaits and slow I/O: the lock is held while it runs.
    """
    with _lock:
        cfg = load_config()
        change(cfg)
        save_config(cfg)
        return cfg
