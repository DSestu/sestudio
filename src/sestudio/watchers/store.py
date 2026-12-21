"""The watchers' tables: saved criteria, what each has seen, and the event timeline.

Kept on the shared connection of :mod:`sestudio.library`, through its
``tx()`` and ``read()``.
"""

from __future__ import annotations

import json
import sqlite3
import time
from typing import Any

from sestudio import library

# --- watchers --------------------------------------------------------------- #
#
# A watcher is a saved criterion the poller re-evaluates on a schedule. Two
# invariants live in this section and nowhere else:
#
#   * The first successful poll of a watcher stores its keys and fires nothing
#     (``baselined_at``). Without it, creating a watcher would notify about the
#     entire back catalogue.
#   * watcher_seen only ever grows. A key is never deleted and a language is
#     never retracted, because either would re-fire an old item as if it were new.
#     Events are prunable; seen-state is not.

_WATCHER_FIELDS = (
    "id, kind, label, config, enabled, auto_download, interval_seconds, "
    "created_at, next_poll_at, last_polled_at, last_ok_at, last_error, "
    "consecutive_failures, baselined_at"
)

# Fields a PATCH may touch. Poll bookkeeping is written by the poller only.
_WATCHER_PATCHABLE = (
    "label",
    "config",
    "enabled",
    "auto_download",
    "interval_seconds",
    "next_poll_at",
)


def _watcher_dict(row: sqlite3.Row) -> dict[str, Any]:
    entry = dict(row)
    entry["config"] = json.loads(entry["config"])
    entry["enabled"] = bool(entry["enabled"])
    entry["auto_download"] = bool(entry["auto_download"])
    return entry


def watcher_list() -> list[dict[str, Any]]:
    with library.read() as conn:
        return [
            _watcher_dict(row)
            for row in conn.execute(
                f"SELECT {_WATCHER_FIELDS} FROM watchers ORDER BY created_at DESC, id DESC"
            )
        ]


def watcher_get(watcher_id: int) -> dict[str, Any] | None:
    with library.read() as conn:
        row = conn.execute(
            f"SELECT {_WATCHER_FIELDS} FROM watchers WHERE id = ?", (watcher_id,)
        ).fetchone()
    return _watcher_dict(row) if row is not None else None


def watcher_create(
    kind: str,
    config: dict[str, Any],
    *,
    label: str = "",
    auto_download: bool = False,
    interval_seconds: int = 0,
    next_poll_at: int = 0,
) -> dict[str, Any]:
    """Create a watcher. Callers must validate *kind* and *config* first."""
    now = int(time.time())
    with library.tx() as conn:
        cur = conn.execute(
            "INSERT INTO watchers "
            "  (kind, label, config, enabled, auto_download, interval_seconds, "
            "   created_at, next_poll_at) "
            "VALUES (?, ?, ?, 1, ?, ?, ?, ?)",
            (
                kind,
                label,
                json.dumps(config),
                int(auto_download),
                int(interval_seconds),
                now,
                int(next_poll_at),
            ),
        )
        row = conn.execute(
            f"SELECT {_WATCHER_FIELDS} FROM watchers WHERE id = ?", (cur.lastrowid,)
        ).fetchone()
    return _watcher_dict(row)


def watcher_update(watcher_id: int, **fields: Any) -> dict[str, Any] | None:
    """Patch whitelisted watcher fields. Unknown keys are ignored."""
    updates = {k: v for k, v in fields.items() if k in _WATCHER_PATCHABLE}
    if not updates:
        return watcher_get(watcher_id)
    if "config" in updates:
        updates["config"] = json.dumps(updates["config"])
    for flag in ("enabled", "auto_download"):
        if flag in updates:
            updates[flag] = int(bool(updates[flag]))
    assignments = ", ".join(f"{name} = ?" for name in updates)
    with library.tx() as conn:
        conn.execute(
            f"UPDATE watchers SET {assignments} WHERE id = ?",
            (*updates.values(), watcher_id),
        )
        row = conn.execute(
            f"SELECT {_WATCHER_FIELDS} FROM watchers WHERE id = ?", (watcher_id,)
        ).fetchone()
    return _watcher_dict(row) if row is not None else None


def watcher_delete(watcher_id: int) -> bool:
    """Delete a watcher and its seen-state. Its events survive, orphaned."""
    with library.tx() as conn:
        cur = conn.execute("DELETE FROM watchers WHERE id = ?", (watcher_id,))
    return cur.rowcount > 0


def watcher_list_due(now: int) -> list[dict[str, Any]]:
    """Enabled watchers whose next_poll_at has passed, oldest due first."""
    with library.read() as conn:
        return [
            _watcher_dict(row)
            for row in conn.execute(
                f"SELECT {_WATCHER_FIELDS} FROM watchers "
                "WHERE enabled = 1 AND next_poll_at <= ? "
                "ORDER BY next_poll_at ASC",
                (now,),
            )
        ]


def watcher_record_success(watcher_id: int, next_poll_at: int) -> None:
    """Clear the failure state after a poll that completed."""
    now = int(time.time())
    with library.tx() as conn:
        conn.execute(
            "UPDATE watchers SET last_polled_at = ?, last_ok_at = ?, last_error = NULL, "
            "  consecutive_failures = 0, next_poll_at = ? WHERE id = ?",
            (now, now, int(next_poll_at), watcher_id),
        )


def watcher_record_failure(watcher_id: int, error: str, next_poll_at: int) -> int:
    """Note a failed poll and return the new consecutive failure count.

    Deliberately touches no seen-state: a site being unreachable must not be able
    to lose a baseline, which is what would let the whole catalogue re-fire.
    """
    now = int(time.time())
    with library.tx() as conn:
        conn.execute(
            "UPDATE watchers SET last_polled_at = ?, last_error = ?, "
            "  consecutive_failures = consecutive_failures + 1, next_poll_at = ? "
            "WHERE id = ?",
            (now, error[:500], int(next_poll_at), watcher_id),
        )
        row = conn.execute(
            "SELECT consecutive_failures FROM watchers WHERE id = ?", (watcher_id,)
        ).fetchone()
    return int(row["consecutive_failures"]) if row is not None else 0


def watcher_seen_count(watcher_id: int) -> int:
    with library.read() as conn:
        row = conn.execute(
            "SELECT COUNT(*) AS n FROM watcher_seen WHERE watcher_id = ?",
            (watcher_id,),
        ).fetchone()
    return int(row["n"])


def watcher_record_seen(
    watcher_id: int, item_keys: list[str], *, state: str = "seen"
) -> list[str]:
    """Store *item_keys* as seen and return only those that were new.

    When the watcher has no baseline yet this stores the keys, stamps
    baselined_at and returns [] — the first poll of a watcher fires nothing. The
    insert and the baseline stamp share one transaction: split apart, a crash
    between them would re-fire the whole catalogue on the next poll.

    A key already recorded as 'seen' never regresses to 'pending', so a candidate
    that has fired once cannot fire again.
    """
    now = int(time.time())
    with library.tx() as conn:
        with conn:  # transaction
            row = conn.execute(
                "SELECT baselined_at FROM watchers WHERE id = ?", (watcher_id,)
            ).fetchone()
            if row is None:
                return []
            first_poll = row["baselined_at"] is None
            # Read the known set up front: executemany reports only an aggregate
            # rowcount, so it cannot say which individual rows were new.
            known = {
                r["item_key"]
                for r in conn.execute(
                    "SELECT item_key FROM watcher_seen "
                    "WHERE watcher_id = ? AND state = 'seen'",
                    (watcher_id,),
                )
            }
            conn.executemany(
                "INSERT INTO watcher_seen "
                "  (watcher_id, item_key, state, first_seen_at, checked_at) "
                "VALUES (?, ?, ?, ?, ?) "
                "ON CONFLICT(watcher_id, item_key) DO UPDATE SET "
                "  checked_at = excluded.checked_at, "
                "  state = CASE WHEN watcher_seen.state = 'seen' THEN 'seen' "
                "               ELSE excluded.state END",
                [(watcher_id, key, state, now, now) for key in item_keys],
            )
            if first_poll:
                conn.execute(
                    "UPDATE watchers SET baselined_at = ? WHERE id = ?",
                    (now, watcher_id),
                )
                return []
    return [key for key in item_keys if key not in known]


def watcher_seen_keys(watcher_id: int, state: str = "seen") -> set[str]:
    """Item keys already recorded for a watcher, in one state.

    Read by the criteria collector: it can only bound its per-poll work if it
    knows which candidates it has already dealt with.
    """
    with library.read() as conn:
        return {
            row["item_key"]
            for row in conn.execute(
                "SELECT item_key FROM watcher_seen WHERE watcher_id = ? AND state = ?",
                (watcher_id, state),
            )
        }


def watcher_drop_stale_pending(watcher_id: int, first_seen_before: int) -> int:
    """Forget stage-1 candidates no site ever picked up.

    The only rows ever deleted from watcher_seen, and safe to delete precisely
    because they never fired: a 'seen' row must never be removed, but a stale
    'pending' one is a candidate that has aged out of interest.
    """
    with library.tx() as conn:
        cur = conn.execute(
            "DELETE FROM watcher_seen "
            "WHERE watcher_id = ? AND state = 'pending' AND first_seen_at < ?",
            (watcher_id, first_seen_before),
        )
    return cur.rowcount


def watcher_pending_keys(watcher_id: int, checked_before: int) -> list[str]:
    """Stage-1 candidates not yet confirmed, stale enough to re-check."""
    with library.read() as conn:
        return [
            row["item_key"]
            for row in conn.execute(
                "SELECT item_key FROM watcher_seen "
                "WHERE watcher_id = ? AND state = 'pending' AND checked_at < ? "
                "ORDER BY checked_at ASC",
                (watcher_id, checked_before),
            )
        ]


# --- watcher events (the notification timeline) ----------------------------- #


def _event_dict(row: sqlite3.Row) -> dict[str, Any]:
    entry = dict(row)
    entry["data"] = json.loads(entry["data"])
    return entry


def watcher_add_event(
    *,
    watcher_id: int | None,
    watcher_kind: str,
    event_type: str,
    item_key: str = "",
    title: str = "",
    subtitle: str = "",
    poster_url: str = "",
    data: dict[str, Any] | None = None,
    job_id: str | None = None,
    download_state: str = "",
) -> int | None:
    """Append one timeline event. Returns its id, or None if it was a duplicate.

    A unique index on (watcher_id, item_key) makes re-notifying about the same
    item a no-op, which keeps a retried poll from doubling up the timeline.
    """
    now = int(time.time())
    with library.tx() as conn:
        cur = conn.execute(
            "INSERT OR IGNORE INTO watcher_events "
            "  (watcher_id, watcher_kind, event_type, item_key, title, subtitle, "
            "   poster_url, data, created_at, job_id, download_state) "
            "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
            (
                watcher_id,
                watcher_kind,
                event_type,
                item_key,
                title,
                subtitle,
                poster_url,
                json.dumps(data or {}),
                now,
                job_id,
                download_state,
            ),
        )
    return cur.lastrowid if cur.rowcount > 0 else None


def watcher_set_event_download(
    event_id: int, *, job_id: str | None, download_state: str
) -> None:
    """Record what auto-download did with an event, so the row can show the job."""
    with library.tx() as conn:
        conn.execute(
            "UPDATE watcher_events SET job_id = ?, download_state = ? WHERE id = ?",
            (job_id, download_state, event_id),
        )


def watcher_reset_lost_downloads(live_job_ids: set[str]) -> int:
    """Mark events whose download is queued or running under a job that no longer
    exists (the server restarted) as errored; returns how many."""
    with library.tx() as conn:
        rows = conn.execute(
            "SELECT id, job_id FROM watcher_events "
            "WHERE download_state IN ('queued', 'downloading')"
        ).fetchall()
        lost = [r[0] for r in rows if r[1] not in live_job_ids]
        conn.executemany(
            "UPDATE watcher_events SET download_state = 'error' WHERE id = ?",
            [(i,) for i in lost],
        )
    return len(lost)


def watcher_event_list(
    *,
    limit: int = 50,
    offset: int = 0,
    unread_only: bool = False,
    content_only: bool = False,
) -> list[dict[str, Any]]:
    """One page of the timeline, newest first.

    *content_only* keeps what was found and leaves out watcher problems, which
    belong on the watcher rather than in the feed.

    The id tiebreaker is load-bearing: several items found in one poll share a
    created_at second, and without it paging could repeat or skip rows.
    """
    conds = (["read_at IS NULL"] if unread_only else []) + (
        ["event_type = 'new_item'"] if content_only else []
    )
    clause = f"WHERE {' AND '.join(conds)} " if conds else ""
    with library.read() as conn:
        return [
            _event_dict(row)
            for row in conn.execute(
                f"SELECT * FROM watcher_events {clause}"
                "ORDER BY created_at DESC, id DESC LIMIT ? OFFSET ?",
                (max(1, limit), max(0, offset)),
            )
        ]


def watcher_unread_count(*, content_only: bool = False) -> int:
    content = " AND event_type = 'new_item'" if content_only else ""
    with library.read() as conn:
        row = conn.execute(
            f"SELECT COUNT(*) AS n FROM watcher_events WHERE read_at IS NULL{content}"
        ).fetchone()
    return int(row["n"])


def watcher_mark_read(event_ids: list[int] | None = None) -> list[int]:
    """Mark the given events read, or every unread event when *event_ids* is None.

    Returns the ids that changed, so the caller can offer an exact undo.
    """
    now = int(time.time())
    with library.tx() as conn:
        if event_ids is None:
            rows = conn.execute(
                "UPDATE watcher_events SET read_at = ? WHERE read_at IS NULL RETURNING id",
                (now,),
            ).fetchall()
        else:
            if not event_ids:
                return []
            placeholders = ",".join("?" for _ in event_ids)
            rows = conn.execute(
                f"UPDATE watcher_events SET read_at = ? "
                f"WHERE read_at IS NULL AND id IN ({placeholders}) RETURNING id",
                (now, *event_ids),
            ).fetchall()
    return [int(r["id"]) for r in rows]


def watcher_mark_unread(event_ids: list[int]) -> int:
    """Undo a mark-read: the given events become unread again."""
    if not event_ids:
        return 0
    placeholders = ",".join("?" for _ in event_ids)
    with library.tx() as conn:
        cur = conn.execute(
            f"UPDATE watcher_events SET read_at = NULL WHERE id IN ({placeholders})",
            tuple(event_ids),
        )
    return cur.rowcount


def watcher_prune_events(
    now: int, *, max_age_days: int = 90, max_rows: int = 5000
) -> int:
    """Drop old read events and cap the table.

    Only events are prunable — never watcher_seen, where deleting a row would
    make an old item look new again.
    """
    cutoff = now - max_age_days * 86400
    with library.tx() as conn:
        with conn:  # transaction
            aged = conn.execute(
                "DELETE FROM watcher_events "
                "WHERE read_at IS NOT NULL AND created_at < ?",
                (cutoff,),
            ).rowcount
            capped = conn.execute(
                "DELETE FROM watcher_events WHERE id <= "
                "  (SELECT MAX(id) - ? FROM watcher_events)",
                (max_rows,),
            ).rowcount
    return aged + capped
