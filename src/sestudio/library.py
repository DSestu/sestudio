from __future__ import annotations

import json
import logging
import os
import sqlite3
import threading
import uuid
from collections.abc import Callable, Iterator
from contextlib import contextmanager
from pathlib import Path
from typing import Any

from sestudio import private

logger = logging.getLogger(__name__)

# Server-side "library": watch progress, watchlist/favourites, and preferences —
# the state that used to live in each browser's localStorage. Stored in one
# SQLite file so a single-user setup shares it across devices (issue #24).
#
# The server is a dumb document store: each record is a key plus the exact JSON
# the client sent. All logic (watched threshold, next-up, etc.) stays client-side.

_DB_PATH = Path.home() / ".config" / "sestudio" / "library.db"

_LISTS = ("watchlist", "favourites")

# _SCHEMA is the pre-versioning script and is now FROZEN: databases already in
# the wild have exactly these four tables at user_version = 0. Every later change
# is an entry appended to _MIGRATIONS — never an edit to _SCHEMA, and never an
# edit to a migration that has shipped.
_SCHEMA = """
CREATE TABLE IF NOT EXISTS watch_state (
    key        TEXT PRIMARY KEY,
    data       TEXT NOT NULL,
    updated_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS collections (
    list       TEXT NOT NULL,
    key        TEXT NOT NULL,
    data       TEXT NOT NULL,
    added_at   INTEGER NOT NULL,
    PRIMARY KEY (list, key)
);
CREATE TABLE IF NOT EXISTS preferences (
    key   TEXT PRIMARY KEY,
    value TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS downloaded_files (
    path TEXT PRIMARY KEY,
    data TEXT NOT NULL
);
"""

# Watchers: persisted criteria the server polls, the per-item baseline it diffs
# against, and the event timeline the diff produces.
#
# watcher_seen is one row per (watcher, item) rather than one JSON blob per
# watcher so the diff is a single atomic statement. With a blob, the read-modify-
# write would race between the FastAPI threadpool and the poller's threads and
# would silently re-fire or drop events.
_MIGRATION_1_WATCHERS = """
CREATE TABLE IF NOT EXISTS watchers (
    id                   INTEGER PRIMARY KEY AUTOINCREMENT,
    kind                 TEXT    NOT NULL,
    label                TEXT    NOT NULL DEFAULT '',
    config               TEXT    NOT NULL,
    enabled              INTEGER NOT NULL DEFAULT 1,
    auto_download        INTEGER NOT NULL DEFAULT 0,
    interval_seconds     INTEGER NOT NULL DEFAULT 3600,
    created_at           INTEGER NOT NULL,
    next_poll_at         INTEGER NOT NULL DEFAULT 0,
    last_polled_at       INTEGER,
    last_ok_at           INTEGER,
    last_error           TEXT,
    consecutive_failures INTEGER NOT NULL DEFAULT 0,
    baselined_at         INTEGER
);
CREATE INDEX IF NOT EXISTS idx_watchers_due
    ON watchers(next_poll_at) WHERE enabled = 1;

CREATE TABLE IF NOT EXISTS watcher_seen (
    watcher_id    INTEGER NOT NULL REFERENCES watchers(id) ON DELETE CASCADE,
    item_key      TEXT    NOT NULL,
    state         TEXT    NOT NULL DEFAULT 'seen',
    first_seen_at INTEGER NOT NULL,
    checked_at    INTEGER NOT NULL,
    PRIMARY KEY (watcher_id, item_key)
) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS idx_watcher_seen_pending
    ON watcher_seen(watcher_id, checked_at) WHERE state = 'pending';

CREATE TABLE IF NOT EXISTS watcher_events (
    id             INTEGER PRIMARY KEY AUTOINCREMENT,
    watcher_id     INTEGER REFERENCES watchers(id) ON DELETE SET NULL,
    watcher_kind   TEXT    NOT NULL,
    event_type     TEXT    NOT NULL,
    item_key       TEXT    NOT NULL DEFAULT '',
    title          TEXT    NOT NULL DEFAULT '',
    subtitle       TEXT    NOT NULL DEFAULT '',
    poster_url     TEXT    NOT NULL DEFAULT '',
    data           TEXT    NOT NULL DEFAULT '{}',
    created_at     INTEGER NOT NULL,
    read_at        INTEGER,
    job_id         TEXT,
    download_state TEXT    NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS idx_watcher_events_timeline
    ON watcher_events(created_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS idx_watcher_events_unread
    ON watcher_events(id) WHERE read_at IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS idx_watcher_events_dedupe
    ON watcher_events(watcher_id, item_key) WHERE item_key <> '';
"""

# Music analysis (SPEC-music §13.3): one row per track id, the raw measurements
# only (envelopes as float16 blobs: `bands` is 8 rows of `n` values).
# `extra` is a JSON object for what later analyses add (key, genre, energy,
# structure) without another migration. `music_state` holds the
# library-wide normalisation, derived from these rows and rebuildable.
_MIGRATION_3_MUSIC_ANALYSIS = """
CREATE TABLE IF NOT EXISTS music_analysis (
    track_id    TEXT PRIMARY KEY,
    mtime       REAL NOT NULL,
    size        INTEGER NOT NULL,
    analysed_at INTEGER NOT NULL,
    duration    REAL NOT NULL,
    zcr         REAL NOT NULL,
    bpm         REAL,
    beat0       REAL,
    bar0        REAL,
    bpm_conf    REAL,
    n           INTEGER NOT NULL,
    bands       BLOB NOT NULL,
    loudness    BLOB NOT NULL,
    extra       TEXT NOT NULL DEFAULT '{}'
);
CREATE TABLE IF NOT EXISTS music_state (
    key   TEXT PRIMARY KEY,
    value TEXT NOT NULL
);
"""

# The music queue (sestudio.music.queue): one row per station holding the whole
# queue as a JSON document, its revision beside it.
_MIGRATION_2_MUSIC_QUEUE = """
CREATE TABLE IF NOT EXISTS music_queue (
    station TEXT    PRIMARY KEY,
    rev     INTEGER NOT NULL,
    data    TEXT    NOT NULL
);
"""

# Music playlists (sestudio.music.playlists): a tree of folders, playlists and
# smart lists. `data` is a JSON document (items and parts, or rules).
# `music_plays` remembers every track that has been played, for the "never
# played" smart rule.
_MIGRATION_4_MUSIC_PLAYLISTS = """
CREATE TABLE IF NOT EXISTS music_playlists (
    id       TEXT    PRIMARY KEY,
    parent   TEXT,
    kind     TEXT    NOT NULL,
    name     TEXT    NOT NULL,
    position INTEGER NOT NULL,
    data     TEXT    NOT NULL DEFAULT '{}'
);
CREATE TABLE IF NOT EXISTS music_plays (
    track_id  TEXT PRIMARY KEY,
    played_at INTEGER NOT NULL
);
"""

# Mix-builder flows (sestudio.music.flows): drafts and branches, one row each.
# `data` holds the fork point, the base set and the track refs.
_MIGRATION_5_MUSIC_FLOWS = """
CREATE TABLE IF NOT EXISTS music_flows (
    id       TEXT    PRIMARY KEY,
    name     TEXT    NOT NULL,
    mode     TEXT    NOT NULL,
    position INTEGER NOT NULL,
    data     TEXT    NOT NULL DEFAULT '{}'
);
"""


def _migration_6_flows_to_playlists(conn: sqlite3.Connection) -> None:
    """The Mix builder is gone: each flow with tracks becomes a playlist.

    Same name, or "<name> (mix)" when a playlist already has it. A branch becomes
    its base set's tracks followed by the branch's own (what "Save as set" did).
    Empty flows are dropped, then ``music_flows`` is dropped so this never reruns.
    The inserts and the DROP TABLE commit together (``_migrate`` commits).
    """
    if not conn.execute(
        "SELECT 1 FROM sqlite_master WHERE type='table' AND name='music_flows'"
    ).fetchone():
        return

    def playlist_tracks(node_id: str | None) -> list[dict[str, Any]]:
        row = conn.execute(
            "SELECT data FROM music_playlists WHERE id = ? AND kind = 'playlist'",
            (node_id,),
        ).fetchone()
        if row is None:
            return []
        data = json.loads(row["data"])
        parts = (i for p in data.get("parts", []) for i in p["items"])
        return [*data.get("items", []), *parts]

    names = {r["name"] for r in conn.execute("SELECT name FROM music_playlists")}
    flows = conn.execute(
        "SELECT * FROM music_flows ORDER BY position, rowid"
    ).fetchall()
    for flow in flows:
        data = json.loads(flow["data"])
        items = data.get("items") or []
        if not items:
            continue
        if flow["mode"] == "branch":
            items = [*playlist_tracks(data.get("base")), *items]
        name = flow["name"]
        n = 1
        while name in names:
            name = f"{flow['name']} (mix)" if n == 1 else f"{flow['name']} (mix {n})"
            n += 1
        names.add(name)
        tracks = [
            {**{k: v for k, v in t.items() if k != "item_id"}, "item_id": f"p{i + 1}"}
            for i, t in enumerate(items)
        ]
        (position,) = conn.execute(
            "SELECT COALESCE(MAX(position) + 1, 0) FROM music_playlists "
            "WHERE parent IS NULL"
        ).fetchone()
        conn.execute(
            "INSERT INTO music_playlists (id, parent, kind, name, position, data) "
            "VALUES (?, NULL, 'playlist', ?, ?, ?)",
            (
                uuid.uuid4().hex[:10],
                name,
                position,
                json.dumps({"items": tracks, "parts": [], "next": len(tracks) + 1}),
            ),
        )
    conn.execute("DROP TABLE music_flows")


# Flows and mixes (sestudio.music.mixes, SPEC-music-flows): one JSON document
# each. The music_flows name was freed by migration 6; this is a new table.
_MIGRATION_7_FLOWS_AND_MIXES = """
CREATE TABLE IF NOT EXISTS music_flows (
    id      TEXT    PRIMARY KEY,
    name    TEXT    NOT NULL,
    created INTEGER NOT NULL,
    data    TEXT    NOT NULL DEFAULT '{}'
);
CREATE TABLE IF NOT EXISTS music_mixes (
    id      TEXT    PRIMARY KEY,
    name    TEXT    NOT NULL,
    created INTEGER NOT NULL,
    data    TEXT    NOT NULL DEFAULT '{}'
);
"""


# Watchers left on their kind's old built-in interval now follow the source
# default from Settings (interval_seconds = 0). A user-picked interval that
# happens to equal the old default is indistinguishable and follows it too.
_MIGRATION_8_SOURCE_INTERVALS = """
UPDATE watchers SET interval_seconds = 0 WHERE
    (kind IN ('series_episodes', 'title_lang', 'film_available') AND interval_seconds = 3600)
    OR (kind = 'saved_search' AND interval_seconds = 21600)
    OR (kind = 'tmdb_criteria' AND interval_seconds = 86400)
    OR (kind = 'channel' AND interval_seconds = 300);
"""


# How long each video runs (sestudio.lengths), by a hash that names no file; 0 when
# the file does not say.
# shortcut: rows of files long gone stay, 50 bytes each; sweep them if it ever shows.
_MIGRATION_9_MEDIA_LENGTHS = """
CREATE TABLE IF NOT EXISTS media_lengths (
    key     TEXT PRIMARY KEY,
    seconds REAL NOT NULL
) WITHOUT ROWID;
"""

# What TMDB says each public title on disk is (sestudio.identify); "null" when it
# does not know it.
_MIGRATION_10_MEDIA_TITLES = """
CREATE TABLE IF NOT EXISTS media_titles (
    key   TEXT PRIMARY KEY,
    asked REAL NOT NULL,
    meta  TEXT NOT NULL
) WITHOUT ROWID;
"""


# A migration is SQL (run as a script) or a function of the connection.
_MIGRATIONS: tuple[str | Callable[[sqlite3.Connection], None], ...] = (
    _MIGRATION_1_WATCHERS,
    _MIGRATION_2_MUSIC_QUEUE,
    _MIGRATION_3_MUSIC_ANALYSIS,
    _MIGRATION_4_MUSIC_PLAYLISTS,
    _MIGRATION_5_MUSIC_FLOWS,
    _migration_6_flows_to_playlists,
    _MIGRATION_7_FLOWS_AND_MIXES,
    _MIGRATION_8_SOURCE_INTERVALS,
    _MIGRATION_9_MEDIA_LENGTHS,
    _MIGRATION_10_MEDIA_TITLES,
)

_conn: sqlite3.Connection | None = None
_lock = threading.Lock()


def _db_path() -> Path:
    env = os.environ.get("SESTUDIO_DB")
    return Path(env) if env else _DB_PATH


def _migrate(conn: sqlite3.Connection) -> None:
    """Apply pending migrations, once, in order.

    ``PRAGMA user_version`` holds the count of migrations already applied, so a
    database created before this mechanism existed reads 0 and picks up every
    migration. Each one must be idempotent (``IF NOT EXISTS``): executescript()
    commits before it runs, so a crash mid-script can leave the work done with
    the version unbumped, and the next start re-runs it.
    """
    applied = int(conn.execute("PRAGMA user_version").fetchone()[0])
    for index in range(applied, len(_MIGRATIONS)):
        step = _MIGRATIONS[index]
        if callable(step):
            step(conn)
        else:
            conn.executescript(step)
        # PRAGMA takes no placeholders; the value is a loop counter, not input.
        conn.execute(f"PRAGMA user_version = {index + 1}")
        conn.commit()
        logger.info("Applied library migration %d", index + 1)


def _connect() -> sqlite3.Connection:
    """The shared connection, opened (and schema-initialised) on first use.

    One connection guarded by ``_lock`` is enough for a single-user LAN app; the
    FastAPI threadpool may touch it from different threads, so check_same_thread
    is disabled and every accessor holds the lock. WAL keeps readers unblocked.
    """
    global _conn
    if _conn is None:
        path = _db_path()
        path.parent.mkdir(parents=True, exist_ok=True)
        conn = sqlite3.connect(str(path), check_same_thread=False)
        conn.row_factory = sqlite3.Row
        conn.execute("PRAGMA journal_mode=WAL")
        conn.execute("PRAGMA synchronous=NORMAL")
        # Per-connection and off by default, so it must be set here for
        # watcher_seen's ON DELETE CASCADE to actually fire.
        conn.execute("PRAGMA foreign_keys=ON")
        conn.executescript(_SCHEMA)
        conn.commit()
        _migrate(conn)
        _conn = conn
    return _conn


@contextmanager
def tx() -> Iterator[sqlite3.Connection]:
    """The shared connection under ``_lock``: commits when the block ends, rolls back on error."""
    with _lock:
        conn = _connect()
        try:
            yield conn
        except BaseException:
            conn.rollback()
            raise
        conn.commit()


@contextmanager
def read() -> Iterator[sqlite3.Connection]:
    """The shared connection under ``_lock``, for reading: nothing is committed."""
    with _lock:
        yield _connect()


def schema_version() -> int:
    """How many migrations the open database has applied."""
    with _lock:
        return int(_connect().execute("PRAGMA user_version").fetchone()[0])


def reset_connection() -> None:
    """Close and forget the connection (so tests can point SESTUDIO_DB elsewhere)."""
    global _conn
    with _lock:
        if _conn is not None:
            _conn.close()
            _conn = None


# --- snapshot (hydration) --------------------------------------------------- #


def get_snapshot(with_private: bool = False) -> dict[str, Any]:
    """The whole library in the shape the frontend stores expect. A client with a
    live private session also gets the private watch entries (SPEC-private-mode §3.5)."""
    with _lock:
        conn = _connect()
        watch = {
            row["key"]: json.loads(row["data"])
            for row in conn.execute("SELECT key, data FROM watch_state")
        }
        collections: dict[str, dict[str, Any]] = {name: {} for name in _LISTS}
        for row in conn.execute("SELECT list, key, data FROM collections"):
            collections.setdefault(row["list"], {})[row["key"]] = json.loads(
                row["data"]
            )
        prefs = {
            row["key"]: json.loads(row["value"])
            for row in conn.execute("SELECT key, value FROM preferences")
        }
    if with_private:
        try:
            watch |= private.load()["watch"]
        except (OSError, private.Unreadable):
            pass
    return {
        "watch": watch,
        "collections": collections,
        "player": prefs.get("player"),
        "playlist_collapsed": bool(prefs.get("playlist_collapsed", True)),
        "library_layout": prefs.get("library_layout"),
        "check_sources": bool(prefs.get("check_sources")),
    }


# --- watch state ------------------------------------------------------------ #


def upsert_watch(key: str, entry: dict[str, Any]) -> None:
    """Store one watch entry. Last-write-wins by ``updatedAt`` so a stale write
    from another device can't clobber a newer position."""
    updated_at = int(entry.get("updatedAt", 0))
    with _lock:
        conn = _connect()
        conn.execute(
            "INSERT INTO watch_state (key, data, updated_at) VALUES (?, ?, ?) "
            "ON CONFLICT(key) DO UPDATE SET data=excluded.data, updated_at=excluded.updated_at "
            "WHERE excluded.updated_at >= watch_state.updated_at",
            (key, json.dumps(entry), updated_at),
        )
        conn.commit()


def delete_watch(key: str) -> None:
    with _lock:
        conn = _connect()
        conn.execute("DELETE FROM watch_state WHERE key = ?", (key,))
        conn.commit()


# --- collections ------------------------------------------------------------ #


def upsert_collection(list_name: str, key: str, entry: dict[str, Any]) -> None:
    added_at = int(entry.get("addedAt", 0))
    with _lock:
        conn = _connect()
        conn.execute(
            "INSERT INTO collections (list, key, data, added_at) VALUES (?, ?, ?, ?) "
            "ON CONFLICT(list, key) DO UPDATE SET data=excluded.data, added_at=excluded.added_at",
            (list_name, key, json.dumps(entry), added_at),
        )
        conn.commit()


def delete_collection(list_name: str, key: str) -> None:
    with _lock:
        conn = _connect()
        conn.execute(
            "DELETE FROM collections WHERE list = ? AND key = ?", (list_name, key)
        )
        conn.commit()


# --- batch ------------------------------------------------------------------ #


def apply_batch(
    watch_delete: list[str],
    collections_delete: list[tuple[str, str]],
    collections_put: list[tuple[str, str, dict[str, Any]]],
    watch_put: list[tuple[str, dict[str, Any]]] | None = None,
) -> None:
    """Apply many mutations in one transaction.

    Batch selection in the library removes tens of entries at once, and "move to
    favourites" is a delete from one list plus a put to another — neither should
    be able to half-apply. Deletes run before puts, so a batch that touches the
    same (list, key) both ways ends with the entry present.

    Callers must validate list names first; unknown lists are written as-is.
    """
    with _lock:
        conn = _connect()
        with conn:  # transaction
            conn.executemany(
                "DELETE FROM watch_state WHERE key = ?",
                [(key,) for key in watch_delete],
            )
            # Same last-write-wins guard as the single-entry upsert, so a stale
            # batch from another device can't roll back a newer position.
            conn.executemany(
                "INSERT INTO watch_state (key, data, updated_at) VALUES (?, ?, ?) "
                "ON CONFLICT(key) DO UPDATE SET data=excluded.data, updated_at=excluded.updated_at "
                "WHERE excluded.updated_at >= watch_state.updated_at",
                [
                    (key, json.dumps(entry), int(entry.get("updatedAt", 0)))
                    for key, entry in (watch_put or [])
                ],
            )
            conn.executemany(
                "DELETE FROM collections WHERE list = ? AND key = ?",
                collections_delete,
            )
            conn.executemany(
                "INSERT INTO collections (list, key, data, added_at) VALUES (?, ?, ?, ?) "
                "ON CONFLICT(list, key) DO UPDATE SET data=excluded.data, added_at=excluded.added_at",
                [
                    (list_name, key, json.dumps(entry), int(entry.get("addedAt", 0)))
                    for list_name, key, entry in collections_put
                ],
            )


# --- preferences ------------------------------------------------------------ #


def get_pref(key: str, default: Any = None) -> Any:
    with _lock:
        row = (
            _connect()
            .execute("SELECT value FROM preferences WHERE key = ?", (key,))
            .fetchone()
        )
    return default if row is None else json.loads(row["value"])


def set_pref(key: str, value: Any) -> None:
    with _lock:
        conn = _connect()
        conn.execute(
            "INSERT INTO preferences (key, value) VALUES (?, ?) "
            "ON CONFLICT(key) DO UPDATE SET value=excluded.value",
            (key, json.dumps(value)),
        )
        conn.commit()


# --- local files ------------------------------------------------------------ #
#
# What a downloaded file's path cannot say: the series name as the site spells
# it (the folder is sanitised), the poster, and the page it came from. Written
# when a download is queued and read back when the library is listed; the
# filesystem, not this table, decides what actually exists.


def _private_key(path: str) -> bool:
    """Whether *path* is the key of a file on a private storage (kept in the store)."""
    return path.partition(":")[0] in private.ids()


def set_downloaded_file(path: str, data: dict[str, Any]) -> None:
    """Record the metadata for the file a download will write to *path*."""
    if _private_key(path):
        private.update(lambda st: st["downloaded"].__setitem__(path, data))
        return
    with _lock:
        conn = _connect()
        conn.execute(
            "INSERT INTO downloaded_files (path, data) VALUES (?, ?) "
            "ON CONFLICT(path) DO UPDATE SET data=excluded.data",
            (path, json.dumps(data)),
        )
        conn.commit()


def downloaded_files(with_private: bool = False) -> dict[str, dict[str, Any]]:
    """Every recorded file, by path relative to the download root. The private
    storages' rows are added only when asked."""
    with _lock:
        conn = _connect()
        rows = {
            row["path"]: json.loads(row["data"])
            for row in conn.execute("SELECT path, data FROM downloaded_files")
        }
    return rows | private.downloaded() if with_private else rows


def title_fixes(rows: dict[str, dict[str, Any]] | None = None) -> dict[str, Any]:
    """What the user said files and folders are (see `media_names.fix_of`), by key;
    of the public ones, unless other *rows* are given."""
    rows = downloaded_files() if rows is None else rows
    return {key: row["fix"] for key, row in rows.items() if row.get("fix")}


def delete_downloaded_file(path: str) -> None:
    """Forget one file. Safe to call for a path that was never recorded."""
    if _private_key(path):
        private.update(lambda st: st["downloaded"].pop(path, None))
        return
    with _lock:
        conn = _connect()
        conn.execute("DELETE FROM downloaded_files WHERE path = ?", (path,))
        conn.commit()


def put_downloaded_files(rows: dict[str, dict[str, Any]]) -> None:
    """Record several rows at once; an empty one is forgotten."""

    def put(st: dict[str, Any]) -> None:
        for path, data in hidden.items():
            if data:
                st["downloaded"][path] = data
            else:
                st["downloaded"].pop(path, None)

    hidden = {k: v for k, v in rows.items() if _private_key(k)}
    if hidden:
        private.update(put)
    plain = {k: v for k, v in rows.items() if k not in hidden}
    with tx() as conn:
        conn.executemany(
            "DELETE FROM downloaded_files WHERE path = ?", [(k,) for k in plain]
        )
        conn.executemany(
            "INSERT INTO downloaded_files (path, data) VALUES (?, ?)",
            [(k, json.dumps(v)) for k, v in plain.items() if v],
        )


def take_downloaded_files(storage_id: str) -> dict[str, dict[str, Any]]:
    """Remove and return the rows of one storage's files (to move them into the store)."""
    with _lock:
        conn = _connect()
        mine = {
            row["path"]: json.loads(row["data"])
            for row in conn.execute("SELECT path, data FROM downloaded_files")
            if row["path"].partition(":")[0] == storage_id
        }
        conn.executemany(
            "DELETE FROM downloaded_files WHERE path = ?", [(k,) for k in mine]
        )
        conn.commit()
        return mine


def vacuum() -> None:
    """Rewrite the database file so deleted rows leave no trace in free pages."""
    with _lock:
        conn = _connect()
        conn.commit()
        conn.execute("VACUUM")
        conn.execute("PRAGMA wal_checkpoint(TRUNCATE)")


# --- migration -------------------------------------------------------------- #


def is_empty() -> bool:
    """True when no library data exists yet (gate for the one-time import)."""
    with _lock:
        conn = _connect()
        for table in ("watch_state", "collections", "preferences"):
            if conn.execute(f"SELECT 1 FROM {table} LIMIT 1").fetchone() is not None:
                return False
    return True


def import_bulk(payload: dict[str, Any]) -> None:
    """Atomically load a full localStorage snapshot on first run. Callers must
    gate on is_empty(); this writes unconditionally."""
    watch = payload.get("watch") or {}
    collections = payload.get("collections") or {}
    player = payload.get("player")
    collapsed = payload.get("playlist_collapsed")
    layout = payload.get("library_layout")
    with _lock:
        conn = _connect()
        with conn:  # transaction
            conn.executemany(
                "INSERT OR REPLACE INTO watch_state (key, data, updated_at) VALUES (?, ?, ?)",
                [
                    (k, json.dumps(v), int(v.get("updatedAt", 0)))
                    for k, v in watch.items()
                ],
            )
            for name in _LISTS:
                conn.executemany(
                    "INSERT OR REPLACE INTO collections (list, key, data, added_at) VALUES (?, ?, ?, ?)",
                    [
                        (name, k, json.dumps(v), int(v.get("addedAt", 0)))
                        for k, v in (collections.get(name) or {}).items()
                    ],
                )
            if player is not None:
                conn.execute(
                    "INSERT OR REPLACE INTO preferences (key, value) VALUES ('player', ?)",
                    (json.dumps(player),),
                )
            if collapsed is not None:
                conn.execute(
                    "INSERT OR REPLACE INTO preferences (key, value) VALUES ('playlist_collapsed', ?)",
                    (json.dumps(bool(collapsed)),),
                )
            if layout is not None:
                conn.execute(
                    "INSERT OR REPLACE INTO preferences (key, value) VALUES ('library_layout', ?)",
                    (json.dumps(layout),),
                )
