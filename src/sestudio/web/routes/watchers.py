from __future__ import annotations

import asyncio
from typing import Annotated, Any

from fastapi import APIRouter, HTTPException, Query, Request
from pydantic import BaseModel, Field

from sestudio.watchers import feed
from sestudio.watchers import store as watcher_store
from sestudio.watchers.models import (
    WATCHER_KINDS,
    Watcher,
    normalise_interval,
    validate_config,
)
from sestudio.watchers.poller import (
    initial_next_poll,
    maybe_auto_download,
    run_watcher,
)

router = APIRouter()

# What the feed shows: everything, one category, or one watcher's items.
SHOW = r"^(all|titles|channels|\d+)$"


class WatcherCreateBody(BaseModel):
    kind: str
    config: dict[str, Any]
    label: str = ""
    auto_download: bool = False
    interval_seconds: int | None = None


class WatcherPatchBody(BaseModel):
    label: str | None = None
    config: dict[str, Any] | None = None
    enabled: bool | None = None
    auto_download: bool | None = None
    interval_seconds: int | None = None


class MarkReadBody(BaseModel):
    ids: list[int] | None = None
    all: bool = False
    show: str | None = Field(default=None, pattern=SHOW)


@router.get("/watchers")
async def list_watchers() -> list[dict[str, Any]]:
    return await asyncio.to_thread(watcher_store.watcher_list)


@router.post("/watchers", status_code=201)
async def create_watcher(body: WatcherCreateBody) -> dict[str, Any]:
    if body.kind not in WATCHER_KINDS:
        raise HTTPException(
            status_code=400, detail=f"Unknown watcher kind: {body.kind}"
        )
    try:
        config = validate_config(body.kind, body.config)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc

    interval = normalise_interval(body.interval_seconds)
    return await asyncio.to_thread(
        watcher_store.watcher_create,
        body.kind,
        config,
        label=body.label,
        auto_download=body.auto_download,
        interval_seconds=interval,
        # Jittered rather than immediate, so creating several watchers at once
        # does not fire them all in the same tick.
        next_poll_at=initial_next_poll(),
    )


@router.patch("/watchers/{watcher_id}")
async def patch_watcher(watcher_id: int, body: WatcherPatchBody) -> dict[str, Any]:
    existing = await asyncio.to_thread(watcher_store.watcher_get, watcher_id)
    if existing is None:
        raise HTTPException(status_code=404, detail="No such watcher")

    updates: dict[str, Any] = {}
    if body.label is not None:
        updates["label"] = body.label
    if body.enabled is not None:
        updates["enabled"] = body.enabled
    if body.auto_download is not None:
        updates["auto_download"] = body.auto_download
    if body.interval_seconds is not None:
        updates["interval_seconds"] = normalise_interval(body.interval_seconds)
    if body.config is not None:
        try:
            updates["config"] = validate_config(existing["kind"], body.config)
        except ValueError as exc:
            raise HTTPException(status_code=422, detail=str(exc)) from exc

    updated = await asyncio.to_thread(
        watcher_store.watcher_update, watcher_id, **updates
    )
    if updated is None:
        raise HTTPException(status_code=404, detail="No such watcher")
    return updated


@router.delete("/watchers/{watcher_id}")
async def delete_watcher(watcher_id: int) -> dict[str, str]:
    """Delete a watcher and its baseline. Its past events stay in the timeline."""
    removed = await asyncio.to_thread(watcher_store.watcher_delete, watcher_id)
    if not removed:
        raise HTTPException(status_code=404, detail="No such watcher")
    return {"status": "ok"}


@router.post("/watchers/{watcher_id}/poll")
async def poll_watcher(watcher_id: int, request: Request) -> dict[str, Any]:
    """Poll one watcher now.

    Goes through the same run_watcher() the background loop uses, so a manual
    check records failures and advances the schedule identically. A watcher that
    has never been polled records its baseline here and reports zero events —
    that is the intended behaviour, not an empty result.
    """
    row = await asyncio.to_thread(watcher_store.watcher_get, watcher_id)
    if row is None:
        raise HTTPException(status_code=404, detail="No such watcher")
    watcher = Watcher.from_row(row)
    outcome = await asyncio.to_thread(run_watcher, watcher, request.app.state.sites)
    # Same follow-up as a background tick, so "Check now" is not a weaker check.
    await maybe_auto_download(watcher, outcome, request.app)
    return {
        "events": outcome.events,
        "error": outcome.error,
        "failures": outcome.failures,
        "disabled": outcome.disabled,
    }


@router.get("/notifications")
async def list_notifications(
    limit: int = 50, offset: int = 0, unread_only: bool = False
) -> dict[str, Any]:
    """The Activity feed: what watchers found. Their problems show on the watcher."""
    events = await asyncio.to_thread(
        watcher_store.watcher_event_list,
        limit=min(max(limit, 1), 200),
        offset=max(offset, 0),
        unread_only=unread_only,
        content_only=True,
    )
    counts = await asyncio.to_thread(feed.counts)
    return {"events": events, "unread": counts["all"]}


@router.get("/notifications/feed")
async def activity_feed(
    show: Annotated[str, Query(pattern=SHOW)] = "all",
    unread_only: bool = False,
    before: int | None = None,
    limit: Annotated[int, Query(ge=1, le=200)] = 50,
) -> dict[str, Any]:
    """The Activity page: a stream's notices joined, with the unread counts."""
    return await asyncio.to_thread(
        feed.page, show, unread_only=unread_only, before=before, limit=limit
    )


@router.post("/notifications/read")
async def mark_notifications_read(body: MarkReadBody) -> dict[str, Any]:
    """Mark specific events read, what a filter shows, or everything with ``all``."""
    if not body.all and body.ids is None and body.show is None:
        raise HTTPException(status_code=422, detail="Provide ids, show or all=true")
    if body.show is not None:
        ids = await asyncio.to_thread(feed.mark_read, body.show)
    else:
        ids = await asyncio.to_thread(
            watcher_store.watcher_mark_read, None if body.all else body.ids
        )
    counts = await asyncio.to_thread(feed.counts)
    return {"marked": len(ids), "ids": ids, "unread": counts["all"], "counts": counts}


@router.post("/notifications/unread")
async def mark_notifications_unread(body: MarkReadBody) -> dict[str, Any]:
    """Undo a mark-read for the given ids."""
    if not body.ids:
        raise HTTPException(status_code=422, detail="Provide ids")
    await asyncio.to_thread(watcher_store.watcher_mark_unread, body.ids)
    counts = await asyncio.to_thread(feed.counts)
    return {"unread": counts["all"], "counts": counts}
