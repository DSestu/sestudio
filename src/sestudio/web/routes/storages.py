"""Storages as the client sees and manages them (SPEC-storage §8): the Media
switcher reads them, Settings › Storage adds, edits and removes them."""

from __future__ import annotations

import asyncio
import shutil
import threading

import httpx
from pathlib import Path
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from fastapi.responses import StreamingResponse
from pydantic import BaseModel

from sestudio import boxvpn, bridge, nearby, remotefs, storage, transfers, wireproxy
from sestudio import private as pstore
from sestudio.config import load_config, update_config
from sestudio.music import libraries, runner
from sestudio.web import ptoken
from sestudio.web.ranged import ranged
from sestudio.web.routes.music_libraries import require_token

router = APIRouter()

#: How long the add form's live check of a folder may take.
CHECK_SECONDS = 5.0


class NewStorage(BaseModel):
    kind: str
    roles: list[str]
    label: str = ""
    path: str = ""
    url: str = ""
    token: str = ""
    download: bool = False
    #: Another sestudio that opens shares on its own network (SPEC-storage §10).
    bridge: bool = False
    #: A share opened through that bridge: which bridge, which protocol, whether it
    #: opens by itself on the same Wi-Fi.
    via: str = ""
    proto: str = ""
    auto: bool = True
    # An FTP, SFTP or SMB server (SPEC-storage §9); the password goes to the vault.
    host: str = ""
    port: int | None = None
    share: str = ""
    username: str = ""
    domain: str = ""
    tls: bool = False
    password: str = ""
    #: The WireGuard file of a Freebox in another home (docs/SPEC-freebox-vpn.md).
    vpn_conf: str = ""
    #: Listed one folder at a time, never scanned; omitted, a private storage is.
    browse_only: bool | None = None

    def network(self) -> dict[str, Any]:
        return self.model_dump(
            include={
                "host",
                "port",
                "share",
                "username",
                "domain",
                "tls",
                "password",
                "proto",
                "vpn_conf",
            }
        )


class StorageEdit(BaseModel):
    label: str | None = None
    #: The folder of a network share to list from; "" for its top.
    path: str | None = None
    roles: list[str] | None = None
    #: Only `true`: downloads move *to* a storage, never away to nowhere.
    download: bool | None = None
    bridge: bool | None = None
    #: A share opened through a bridge: open it again, or disconnect it (B14).
    connected: bool | None = None
    auto: bool | None = None
    browse_only: bool | None = None
    #: A Freebox in another home: a new file, a new login, or both.
    vpn_conf: str | None = None
    username: str | None = None
    password: str | None = None


def public(s: dict[str, Any]) -> dict[str, Any]:
    """A storage without its secrets: another server's token never leaves this one."""
    return {k: v for k, v in s.items() if k != "token"}


def _usage(s: dict[str, Any], state: dict[str, Any]) -> dict[str, int] | None:
    if s["kind"] != storage.FOLDER or state["state"] != "online":
        return None
    try:
        du = shutil.disk_usage(s["path"])
    except OSError:
        return None
    return {"total": du.total, "free": du.free}


def _row(s: dict[str, Any], state: dict[str, Any] | None = None) -> dict[str, Any]:
    state = state or storage.state(s)
    row = {"browse_only": False} | public(s) | state | {"usage": _usage(s, state)}
    if s["kind"] == storage.BRIDGED:
        try:
            row["via_label"] = storage.get(s["via"])["label"]
        except storage.Invalid:
            row["via_label"] = ""
    return row


@router.get("/storages")
async def list_storages(request: Request) -> list[dict[str, Any]]:
    seen = storage.visible(request)

    # A share opened here as a bridge belongs to the sestudio that asked for it.
    def rows() -> list[dict[str, Any]]:
        mine = [s for s in seen if not s.get("temporary")]
        return [_row(s, st) for s, st in zip(mine, storage.state_many(mine))]

    return await asyncio.to_thread(rows)


def _check(path: str) -> dict[str, Any]:
    folder = Path(path.strip()).expanduser()
    if not path.strip() or not folder.is_dir():
        raise storage.Invalid("That folder does not exist on this machine")
    try:
        folders = sum(1 for e in folder.iterdir() if e.is_dir())
        du = shutil.disk_usage(folder)
    except OSError as exc:
        raise storage.Invalid(
            f"That folder cannot be read: {exc.strerror or exc}"
        ) from None
    return {"path": str(folder), "name": folder.name or str(folder), "folders": folders,
            "total": du.total, "free": du.free}  # fmt: skip


@router.get("/storages/check")
async def check_folder(path: str) -> dict[str, Any]:
    """What the add form says under the folder field: found, how many folders, how much room."""
    try:
        return await asyncio.wait_for(asyncio.to_thread(_check, path), CHECK_SECONDS)
    except TimeoutError:
        raise HTTPException(
            400, "That folder did not answer: is its server on?"
        ) from None


@router.post("/storages/test")
async def test_server(body: NewStorage) -> dict[str, Any]:
    """The add form's Test: connect to an FTP, SFTP or SMB server and list its folder,
    without adding anything."""
    if body.kind not in storage.NETWORK:
        raise HTTPException(400, "Only a server is tested this way")

    def attempt() -> dict[str, Any]:
        probe = {"id": "test", "kind": body.kind}
        probe |= storage._network_fields(body.kind, body.path, body.network())
        try:
            return remotefs.check_with(probe, body.password)
        except Exception as exc:  # noqa: BLE001 - the server's own words are the answer
            raise HTTPException(400, f"Could not connect: {exc}") from None

    try:
        return await asyncio.wait_for(asyncio.to_thread(attempt), CHECK_SECONDS * 2)
    except TimeoutError:
        raise HTTPException(400, "The server did not answer in time") from None


#: How long a tunnel opened from the add form waits for its storage.
LOOK_SECONDS = 120


class VpnLook(BaseModel):
    conf: str
    address: str = ""
    username: str = ""
    password: str = ""


@router.get("/storages/vpn")
def vpn_available() -> dict[str, bool]:
    """Whether this machine can open a Freebox in another home."""
    return {"available": wireproxy.build() is not None}


@router.post("/storages/vpn/look")
def look_vpn(body: VpnLook) -> dict[str, Any]:
    """Open the tunnel of a Freebox in another home and say what a login gets there.
    Nothing is saved; the tunnel closes by itself if nothing is added."""
    conf = boxvpn.read(body.conf)
    found = storage.look_vpn(conf, body.address, body.username, body.password)
    timer = threading.Timer(LOOK_SECONDS, storage.close_vpn, [conf.private_key])
    timer.daemon = True
    timer.start()
    return found


@router.post("/storages")
def add_storage(body: NewStorage) -> dict[str, Any]:
    return add_storage_row(body, False)


def add_storage_row(body: NewStorage, private: bool) -> dict[str, Any]:
    s = storage.add(
        body.kind,
        body.roles,
        body.label,
        body.path,
        body.url,
        body.token,
        body.network() if body.kind in (*storage.NETWORK, storage.BRIDGED) else None,
        body.bridge,
        body.via,
        body.auto,
        private,
        body.browse_only,
    )
    if body.download and not private:
        s = storage.set_download(s["id"])
    if "music" in s["roles"]:
        runner.kick(load_config().output_root)
    return _row(s)


def _session_only(request: Request) -> None:
    if not pstore.session(request):
        raise HTTPException(status_code=401, detail="no")


@router.post("/storages/{storage_id}/private")
def make_private(storage_id: str, request: Request) -> dict[str, Any]:
    _session_only(request)
    return _row(storage.make_private(storage_id))


@router.post("/storages/{storage_id}/public")
def make_public(storage_id: str, request: Request) -> dict[str, Any]:
    _session_only(request)
    return _row(storage.make_public(storage_id))


@router.patch("/storages/{storage_id}")
def edit_storage(
    storage_id: str, body: StorageEdit, request: Request
) -> dict[str, Any]:
    seen = pstore.session(request)
    s = storage.get(storage_id, seen)
    if body.label is not None:
        s = storage.rename(storage_id, body.label, seen)
    if (body.vpn_conf, body.username, body.password) != (None, None, None):
        s = storage.set_connection(
            storage_id, body.vpn_conf, body.username, body.password, seen
        )
    if body.path is not None:
        s = storage.set_path(storage_id, body.path, seen)
        if "music" in s["roles"]:
            runner.kick(load_config().output_root)
    if body.roles is not None:
        s = storage.set_roles(storage_id, body.roles, seen)
        if "music" in s["roles"]:
            runner.kick(load_config().output_root)
    if body.download:
        s = storage.set_download(storage_id)
    if body.bridge is not None:
        s = storage.set_bridge(storage_id, body.bridge)
    if body.connected is not None:
        s = storage.set_connected(storage_id, body.connected)
    if body.auto is not None:
        s = storage.set_auto(storage_id, body.auto)
    if body.browse_only is not None:
        s = storage.set_browse_only(storage_id, body.browse_only, seen)
    return _row(s)


@router.delete("/storages/{storage_id}")
def remove_storage(storage_id: str, request: Request) -> dict[str, bool]:
    """Forget a storage; its files are never touched."""
    gone = storage.remove(storage_id, pstore.session(request))
    if gone["kind"] == storage.FOLDER and not gone.get("private"):
        # The Android app's standard folders are not added back by themselves.

        def dismiss(cfg) -> None:
            if gone["path"] not in cfg.music_dismissed:
                cfg.music_dismissed.append(gone["path"])

        update_config(dismiss)
    libraries.forget(storage_id)
    return {"ok": True}


@router.api_route("/storages/{storage_id}/raw/{path:path}", methods=["GET", "HEAD"])
async def relay(storage_id: str, path: str, request: Request, pt: str = "") -> Response:
    """A file on an FTP, SFTP or SMB storage, served with byte ranges (spec §9.1):
    what ffmpeg, the browser, a cast and a TV read it through. *pt* is the token
    the server's own ffmpeg carries for a private file (``RemoteFile.url``)."""
    from sestudio import downloaded
    from sestudio.web.routes.downloaded import _resolved_remote

    private = pstore.session(request) or ptoken.ok(
        remotefs.RELAY_SECRET, remotefs.relay_key(storage_id, path), pt
    )
    s = storage.get(storage_id, private)
    if s["kind"] in (storage.REMOTE, storage.BRIDGED) and "video" in s["roles"]:
        return await peer_stream(s, path, request)
    if s["kind"] not in storage.NETWORK:
        raise HTTPException(404, "Only a server's files are relayed")
    target = await asyncio.to_thread(_resolved_remote, s, path)
    return ranged(
        request,
        target,
        downloaded.media_type_for(target),
        {"Access-Control-Allow-Origin": "*"},
    )


#: What a file's answer from another sestudio passes on: what a player needs to seek.
_PASS = ("content-type", "content-length", "content-range", "accept-ranges")


async def peer_stream(s: dict[str, Any], remote_key: str, request: Request) -> Response:
    """A film on another sestudio (spec §9, X3), asked of it with the share token
    and streamed on, ranges and all: what the relay answers for it."""
    peer = storage.peer_of(s)
    remote_key = storage.remote_key(s, remote_key)
    headers = {
        "Authorization": f"Bearer {peer.get('token', '')}",
        "Accept-Encoding": "identity",
    }
    if rng := request.headers.get("range"):
        headers["Range"] = rng
    client = httpx.AsyncClient(timeout=httpx.Timeout(10.0, read=None))
    req = client.build_request(
        request.method, f"{peer['url']}/api/share/video/file",
        params={"path": remote_key}, headers=headers,
    )  # fmt: skip
    try:
        r = await client.send(req, stream=True)
    except httpx.HTTPError:
        await client.aclose()
        raise HTTPException(502, f"{s['label']} is not reachable") from None
    if r.status_code >= 400:
        await r.aclose()
        await client.aclose()
        raise HTTPException(502 if r.status_code in (401, 403) else r.status_code,
                            f"{s['label']} did not give the file")  # fmt: skip

    async def body():
        try:
            async for chunk in r.aiter_bytes():
                yield chunk
        finally:
            await r.aclose()
            await client.aclose()

    passed = {k: v for k, v in r.headers.items() if k.lower() in _PASS}
    passed["Access-Control-Allow-Origin"] = "*"
    return StreamingResponse(body(), status_code=r.status_code, headers=passed)


# --- copy and move between storages (SPEC-storage §9, X2) -----------------------


class NewTransfer(BaseModel):
    #: The files, by the key the listing gives them.
    files: list[str]
    to: str
    mode: str = "copy"
    on_conflict: str = "skip"
    #: Where they land on the destination; omitted, each keeps its path.
    folder: str | None = None
    #: Where each file lands, in the order of *files*; overrides *folder*.
    dests: list[str] | None = None
    label: str = ""


def _transfer(fn, *args, **kw):
    try:
        return fn(*args, **kw)
    except transfers.Offline:
        raise HTTPException(409, "offline") from None
    except (transfers.Invalid, storage.Invalid, ValueError) as exc:
        raise HTTPException(400, str(exc)) from None


@router.post("/transfers")
def start_transfer(body: NewTransfer, request: Request) -> dict[str, Any]:
    job = _transfer(
        transfers.create,
        body.files,
        body.to,
        body.mode,
        body.on_conflict,
        body.folder,
        body.label,
        body.dests,
        private=pstore.session(request),
    )
    return job.public()


@router.get("/storages/{storage_id}/folders")
async def list_folders(
    storage_id: str, request: Request, path: str = ""
) -> dict[str, Any]:
    """The folders inside *path* on a storage: the copy picker's folder chooser."""
    return {
        "folders": await asyncio.to_thread(
            _transfer,
            transfers.folders,
            storage_id,
            path,
            private=pstore.session(request),
        )
    }


@router.get("/storages/{storage_id}/browse")
async def browse_folder(
    storage_id: str, request: Request, path: str = ""
) -> dict[str, Any]:
    """One level of a storage: its folders and video files, fetched when opened."""
    return await asyncio.to_thread(
        _transfer, transfers.browse, storage_id, path, private=pstore.session(request)
    )


@router.get("/transfers")
def list_transfers(request: Request) -> list[dict[str, Any]]:
    return transfers.all_jobs(pstore.session(request))


@router.post("/transfers/{job_id}/{action}")
def control_transfer(job_id: str, action: str, request: Request) -> dict[str, Any]:
    if action not in ("pause", "resume", "cancel", "clear"):
        raise HTTPException(404, "Pause, resume, cancel or clear")
    return _transfer(transfers.control, job_id, action, private=pstore.session(request))


# --- this server as a bridge to the network it is on (SPEC-storage §10) ---------

bridge_share = APIRouter(prefix="/share/bridge", dependencies=[Depends(require_token)])


@bridge_share.get("")
async def bridge_info() -> dict[str, Any]:
    """Its name, the Wi-Fi it is on, the shares it holds open for the sestudio
    that uses it as a bridge, and the names of its own: that one lists their films
    under this machine's name."""
    from sestudio.web.routes.downloaded import video_storages

    own = [
        s["label"]
        for s in video_storages()
        if s["kind"] in (*storage.NETWORK, storage.UPNP) and not s.get("temporary")
    ]
    return {
        **await asyncio.to_thread(bridge.info),
        "open": storage.temporary_ids(),
        "shares": own,
    }


class BridgeOpen(BaseModel):
    #: The asking sestudio's id for the share: the bridge calls it ``t<key>``.
    key: str
    kind: str
    label: str = ""
    host: str = ""
    port: int | None = None
    share: str = ""
    path: str = ""
    username: str = ""
    domain: str = ""
    tls: bool = False
    password: str = ""
    #: A media server's description address.
    url: str = ""


@bridge_share.post("/open")
async def bridge_open(body: BridgeOpen) -> dict[str, Any]:
    """Open a share on this network for the sestudio that asked, in memory only."""
    net = body.model_dump(exclude={"key", "kind", "label"})
    s = await asyncio.to_thread(
        storage.open_temporary, body.key, body.kind, net, body.label
    )
    return public(s)


@bridge_share.delete("/open/{storage_id}")
def bridge_close(storage_id: str) -> dict[str, bool]:
    if storage_id in storage.temporary_ids():
        storage.close_temporary(storage_id)
    return {"ok": True}


@bridge_share.get("/nearby")
async def bridge_nearby() -> dict[str, Any]:
    """What holds files on this bridge's network (B3–B5)."""
    return await asyncio.to_thread(nearby.scan)


# --- looking around (SPEC-storage §10, B3–B5) -----------------------------------

#: A bridge looks for a few seconds, then answers over Tailscale.
NEARBY_SECONDS = 30.0


@router.get("/nearby")
async def look_around() -> dict[str, Any]:
    """What holds files on this server's own network."""
    return await asyncio.to_thread(nearby.scan)


@router.get("/storages/{storage_id}/nearby")
async def look_around_bridge(storage_id: str, request: Request) -> dict[str, Any]:
    """What a bridge finds on the network it is on."""
    s = storage.get(storage_id, pstore.session(request))
    if not s.get("bridge"):
        raise HTTPException(400, "Only a bridge looks around its network")
    try:
        async with httpx.AsyncClient(timeout=NEARBY_SECONDS) as client:
            r = await client.get(
                f"{s['url']}/api/share/bridge/nearby", headers=storage._bearer(s)
            )
    except httpx.HTTPError:
        raise HTTPException(503, f"{s['label']} did not answer") from None
    if r.status_code == 404:
        raise HTTPException(
            409, f"{s['label']} runs an older sestudio: update it to look around"
        )
    if r.status_code != 200:
        raise HTTPException(
            502, f"{s['label']} could not look around ({r.status_code})"
        )
    return r.json()


# --- files of a share held here, for the sestudio that opened it (SPEC-storage §10, B12, B13)
#
# What its copy engine needs to write into the share, or move out of it: whether a
# file is there, writing one, renaming one, deleting one. Only a share held here
# for it: never this server's own storages.


def _held(key: str) -> remotefs.RemoteFile:
    sid, colon, rel = key.partition(":")
    if not colon or sid not in storage.temporary_ids():
        raise HTTPException(404, "No such share open here")
    parts = [p for p in rel.replace("\\", "/").split("/") if p not in ("", ".")]
    if not parts or ".." in parts:
        raise HTTPException(403, "Path outside the share")
    return storage.top_of(storage.get(sid)).joinpath(*parts)


@bridge_share.get("/stat")
def held_stat(path: str) -> dict[str, Any]:
    target = _held(path)
    try:
        st = target.stat()
    except (OSError, FileNotFoundError):
        return {"exists": False}
    return {"exists": True, "size": st.st_size, "mtime": st.st_mtime}


@bridge_share.put("/file")
async def held_write(path: str, request: Request) -> dict[str, Any]:
    """The request's body, written to *path*; its folders are made first."""
    target = _held(path)
    await asyncio.to_thread(target.fs.makedirs, str(target.parent), exist_ok=True)
    out = await asyncio.to_thread(target.open, "wb")
    size = 0
    try:
        async for chunk in request.stream():
            if chunk:
                await asyncio.to_thread(out.write, chunk)
                size += len(chunk)
    finally:
        await asyncio.to_thread(out.close)
    return {"size": size}


@bridge_share.delete("/file")
def held_delete(path: str) -> dict[str, bool]:
    _held(path).unlink(missing_ok=True)
    return {"ok": True}


class HeldMove(BaseModel):
    source: str
    target: str


@bridge_share.post("/move")
def held_move(body: HeldMove) -> dict[str, bool]:
    """Rename inside one share held here; whatever was at *target* is replaced."""
    src, dst = _held(body.source), _held(body.target)
    if src.storage["id"] != dst.storage["id"]:
        raise HTTPException(400, "Both inside the same share")
    if dst.exists():
        dst.unlink()
    src.fs.mv(str(src), str(dst))
    return {"ok": True}


# --- what a found place lets in ---------------------------------------------------


class Probe(BaseModel):
    kind: str
    host: str
    port: int | None = None
    #: Empty: anonymous, then guest, are tried.
    username: str = ""
    password: str = ""


def _probe(body: Probe) -> dict[str, Any]:
    return nearby.probe(
        body.kind, body.host.strip(), body.port, body.username, body.password
    )


@bridge_share.post("/probe")
async def bridge_probe(body: Probe) -> dict[str, Any]:
    """On a bridge: who gets into a place on its network, and its shares."""
    return await asyncio.to_thread(_probe, body)


@router.post("/nearby/probe")
async def probe_here(body: Probe) -> dict[str, Any]:
    """Who gets into a place on this server's network, and what each share allows."""
    return await asyncio.to_thread(_probe, body)


@router.post("/storages/{storage_id}/nearby/probe")
async def probe_through(
    storage_id: str, body: Probe, request: Request
) -> dict[str, Any]:
    """The same, asked of a bridge on its own network."""
    s = storage.get(storage_id, pstore.session(request))
    if not s.get("bridge"):
        raise HTTPException(400, "Only a bridge looks around its network")
    try:
        async with httpx.AsyncClient(timeout=NEARBY_SECONDS) as client:
            r = await client.post(
                f"{s['url']}/api/share/bridge/probe",
                headers=storage._bearer(s),
                json=body.model_dump(),
            )
    except httpx.HTTPError:
        raise HTTPException(503, f"{s['label']} did not answer") from None
    if r.status_code == 404:
        raise HTTPException(409, f"{s['label']} runs an older sestudio: update it")
    if r.status_code != 200:
        raise HTTPException(502, f"{s['label']} could not check it ({r.status_code})")
    return r.json()


# --- a Freebox through Freebox OS (SPEC-storage §11, M4) --------------------------


class FreeboxCall(BaseModel):
    op: str
    host: str
    app_token: str = ""
    track_id: int = 0
    device_name: str = "sestudio"
    user: str = ""
    password: str = ""


def _freebox_run(body: FreeboxCall) -> Any:
    """Run one Freebox OS call here, where the box is reachable."""
    from sestudio import freebox

    ops = {
        "info": lambda: freebox.info(body.host),
        "pair": lambda: freebox.pair(body.host, body.device_name),
        "pair_status": lambda: {
            "status": freebox.pair_status(body.host, body.track_id)
        },
        "disks": lambda: freebox.disks(body.host, body.app_token),
        "sharing": lambda: freebox.sharing(body.host, body.app_token),
        "turn_on_sharing": lambda: freebox.turn_on_sharing(
            body.host, body.app_token, body.user, body.password
        ),
    }
    if body.op not in ops:
        raise HTTPException(400, "Unknown Freebox call")
    try:
        return ops[body.op]()
    except freebox.FreeboxError as exc:
        raise HTTPException(400, str(exc)) from None


@bridge_share.post("/freebox")
async def bridge_freebox(body: FreeboxCall) -> Any:
    """On a bridge: a Freebox OS call to the box on its network, for the sestudio
    that asked, with the token it keeps."""
    return await asyncio.to_thread(_freebox_run, body)


class FreeboxAsk(BaseModel):
    #: '' for this server's network, else a bridge's id.
    via: str = ""
    op: str
    host: str
    track_id: int = 0
    user: str = ""
    password: str = ""


def _freebox_through(ask: FreeboxAsk, call: FreeboxCall) -> Any:
    if not ask.via:
        return _freebox_run(call)
    b = storage.get(ask.via)
    try:
        r = httpx.post(f"{b['url']}/api/share/bridge/freebox", headers=storage._bearer(b),
                       json=call.model_dump(), timeout=30.0)  # fmt: skip
    except httpx.HTTPError:
        raise HTTPException(503, f"{b['label']} did not answer") from None
    if r.status_code == 404:
        raise HTTPException(409, f"{b['label']} runs an older sestudio: update it")
    if r.status_code != 200:
        try:
            detail = r.json().get("detail")
        except ValueError:
            detail = None
        raise HTTPException(
            r.status_code if r.status_code < 500 else 502,
            detail or "The Freebox call failed",
        )
    return r.json()


def _freebox(ask: FreeboxAsk) -> Any:
    """A Freebox OS step, here or through a bridge. The box's token is kept here
    (``secrets.json``, by the box's id), never sent to the browser."""
    from sestudio import vault

    def call(op: str, **kw: Any) -> Any:
        return _freebox_through(ask, FreeboxCall(op=op, host=ask.host, **kw))

    box = call("info")
    uid = str(box.get("uid") or ask.host)
    key = f"freebox:{uid}"
    kept = vault.get(key)
    if ask.op == "status":
        return {"paired": bool(kept.get("granted")), "name": box.get("device_name") or "Freebox",
                "model": box.get("box_model_name") or ""}  # fmt: skip
    if ask.op == "unpair":
        vault.drop(key)
        return {"paired": False}
    if ask.op == "pair":
        label = storage.get(ask.via)["label"] if ask.via else "this server"
        got = call("pair", device_name=f"sestudio ({label})")
        vault.put(key, {"app_token": got["app_token"], "granted": False})
        return {"track_id": got["track_id"]}
    if ask.op == "pair_status":
        status = call("pair_status", track_id=ask.track_id)["status"]
        if status == "granted":
            vault.put(key, {"granted": True})
        return {"status": status}
    if not kept.get("granted"):
        raise HTTPException(409, "Pair with the Freebox first")
    token = kept["app_token"]
    if ask.op in ("disks", "sharing"):
        return call(ask.op, app_token=token)
    if ask.op == "turn_on_sharing":
        return call(
            "turn_on_sharing", app_token=token, user=ask.user, password=ask.password
        )
    raise HTTPException(400, "Unknown Freebox step")


@router.post("/nearby/freebox")
async def freebox_step(ask: FreeboxAsk) -> Any:
    """Pair with a Freebox, read its disks and sharing, turn its sharing on (§11, M4)."""
    return await asyncio.to_thread(_freebox, ask)
