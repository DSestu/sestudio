"""Private mode's unlock API (SPEC-private-mode §3.3): one passphrase, one session cookie."""

from __future__ import annotations

import collections
import time
from typing import Any

from fastapi import APIRouter, HTTPException, Request, Response
from pydantic import BaseModel

from sestudio import private
from sestudio.web.routes.storages import NewStorage, add_storage_row

router = APIRouter(prefix="/private")

ATTEMPTS = 30
WINDOW = 60.0
_tries: dict[str, collections.deque[float]] = {}


class Unlock(BaseModel):
    passphrase: str


class NewPassphrase(BaseModel):
    passphrase: str
    confirm: str


def _no() -> HTTPException:
    # One answer for every failure, so nothing tells a wrong phrase from none set.
    return HTTPException(status_code=401, detail="no")


def _limited(request: Request) -> bool:
    ip = request.client.host if request.client else ""
    now = time.monotonic()
    q = _tries.setdefault(ip, collections.deque())
    while q and now - q[0] > WINDOW:
        q.popleft()
    q.append(now)
    return len(q) > ATTEMPTS


def _open(request: Request, response: Response) -> None:
    response.set_cookie(
        private.COOKIE,
        private.open_session(),
        httponly=True,
        samesite="strict",
        secure=request.url.scheme == "https",
        path="/",
    )


@router.get("/state")
def state(request: Request) -> dict[str, bool]:
    return {"set": private.has_passphrase(), "open": private.session(request)}


@router.post("/unlock")
def unlock(body: Unlock, request: Request, response: Response) -> dict[str, bool]:
    limited = _limited(request)
    ok = private.verify(body.passphrase)  # always runs, for timing parity
    if limited or not ok:
        raise _no()
    _open(request, response)
    return {"open": True}


@router.post("/lock")
def lock(request: Request, response: Response) -> dict[str, bool]:
    private.close_session(request.cookies.get(private.COOKIE))
    response.delete_cookie(private.COOKIE, path="/")
    return {"open": False}


@router.post("/storages")
def add_private_storage(body: NewStorage, request: Request) -> dict[str, Any]:
    """Add a storage that lives only in the private store (video only, never a
    download target). Needs a live session."""
    if not private.session(request):
        raise _no()
    return add_storage_row(body, True)


@router.post("/passphrase")
def passphrase(
    body: NewPassphrase, request: Request, response: Response
) -> dict[str, bool]:
    first = not private.has_passphrase()
    if not first and not private.session(request):
        raise _no()
    if body.passphrase != body.confirm:
        raise private.Invalid("The two passphrases differ")
    private.set_passphrase(body.passphrase)
    if first:
        _open(request, response)
    return {"ok": True}
