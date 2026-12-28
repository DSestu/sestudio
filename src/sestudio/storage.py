"""Storages: every place this server's files live (SPEC-storage).

A storage is a folder the OS can open (a disk, a network share such as
``\\\\nas\\films``, an rclone mount of an FTP server) or one of the music-only
sources (another sestudio server, a YouTube Music account). Each says what it
holds (``roles``: video, music) and exactly one folder takes new downloads.

The list lives in the config as ``storages``; ``local`` is the download root the
app always had and cannot be removed. ``config.reconcile`` keeps the older
``output_root`` and ``music_libraries`` keys in step with it.
"""

from __future__ import annotations

import dataclasses
import json

import httpx
import secrets
import threading
import time
import types
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from typing import Any

from sestudio import boxvpn, errors, remotefs, smbshares, vault
from sestudio import private as pstore
from sestudio.config import (
    FOLDER_STORAGE,
    LOCAL_STORAGE,
    ROLES,
    config_dir,
    load_config,
    update_config,
)
from sestudio.util import write_json_atomic

LOCAL, FOLDER = LOCAL_STORAGE, FOLDER_STORAGE
REMOTE, YTMUSIC = "remote_sestudio", "ytmusic_account"
#: Servers read in the app over their protocol (SPEC-storage §9, X1).
NETWORK = ("ftp", "sftp", "smb")
#: Kinds that can list one directory on demand, so can be browse-only.
BROWSABLE = ("folder", *NETWORK)
_BROWSE_KINDS = "Browse only works for a folder or an FTP, SFTP or SMB server"
#: A share another sestudio (a bridge) opened on its own network for this one
#: (SPEC-storage §10); read through that bridge.
BRIDGED = "bridged"
#: A UPnP media server, read only (SPEC-storage §11, M5): a Freebox's, a NAS's.
UPNP = "upnp"
KINDS = (FOLDER, REMOTE, YTMUSIC, *NETWORK, BRIDGED, UPNP)
#: What files are read from but never written to.
READ_ONLY = (REMOTE, UPNP)
#: Kinds that only hold music (another sestudio holds video too: SPEC-storage §9, X3).
MUSIC_ONLY = (YTMUSIC,)
_PREFIX = {
    FOLDER: "f",
    REMOTE: "r",
    YTMUSIC: "y",
    "ftp": "n",
    "sftp": "n",
    "smb": "n",
    BRIDGED: "b",
    UPNP: "u",
}
#: Shares this sestudio opened as a bridge for another one: in memory only, gone
#: with the process or when that one disconnects (SPEC-storage §10, B16).
_temporary: dict[str, dict[str, Any]] = {}


class Invalid(errors.Invalid):
    pass


def all_storages(private: bool = False) -> list[dict[str, Any]]:
    """``local`` first, then the others in the order they were added, then the
    shares opened here as a bridge. The private storages (SPEC-private-mode §3.5)
    come last, and only when asked: a server job, or a client with a session."""
    base = [*load_config().storages, *_temporary.values()]
    return [*base, *pstore.storages()] if private else base


def visible(request: Any) -> list[dict[str, Any]]:
    """The storages this client may see."""
    return all_storages(private=pstore.session(request))


def get(storage_id: str, private: bool = False) -> dict[str, Any]:
    for s in all_storages(private):
        if s["id"] == storage_id:
            return s
    raise Invalid(f"unknown storage: {storage_id}")


def private_ids() -> set[str]:
    return pstore.ids()


def download_target() -> dict[str, Any]:
    return next(s for s in all_storages() if s["download"])  # never a private one


def _roles(kind: str, roles: list[str]) -> list[str]:
    clean = [r for r in ROLES if r in roles]
    if not clean or len(clean) != len(set(roles)):
        raise Invalid("Say what it holds: video, music, or both")
    if kind in MUSIC_ONLY and clean != ["music"]:
        raise Invalid("This kind of storage can only hold music for now")
    if kind in (BRIDGED, UPNP) and clean != ["video"]:
        raise Invalid("A share opened through a bridge holds video only, for now")
    return clean


def add(
    kind: str,
    roles: list[str],
    label: str = "",
    path: str = "",
    url: str = "",
    token: str = "",
    network: dict[str, Any] | None = None,
    bridge: bool = False,
    via: str = "",
    auto: bool = True,
    private: bool = False,
    browse_only: bool | None = None,
) -> dict[str, Any]:
    """Add a storage. *bridge* marks another sestudio that opens shares on its
    own network for this one (SPEC-storage §10). *network* carries an FTP, SFTP or SMB server's fields
    (host, port, share, username, domain, tls) and its password, which goes to
    the vault, never the config."""
    label = label.strip()
    s: dict[str, Any] = {"kind": kind}
    password = ""
    conf: boxvpn.Conf | None = None
    if private:
        # shortcut: video only and no bridge; a private storage never feeds music or a bridge
        roles = ["video"]
        if kind == BRIDGED or bridge:
            raise Invalid("A share opened through a bridge cannot be private yet")
    if kind == FOLDER:
        folder = Path(path.strip()).expanduser()
        if not path.strip() or not folder.is_dir():
            raise Invalid("That folder does not exist on this machine")
        s["path"] = str(folder)
        label = label or folder.name or str(folder)
    elif kind == REMOTE:
        url = url.strip().rstrip("/")
        if not url.startswith(("http://", "https://")):
            raise Invalid("The server address must start with http:// or https://")
        if not token.strip():
            raise Invalid("A token from the other server is needed")
        s |= {"url": url, "token": token.strip()}
        if bridge:
            s["bridge"] = True
        label = label or url.split("//", 1)[1]
    elif kind == YTMUSIC:
        if any(x["kind"] == YTMUSIC for x in all_storages()):
            raise Invalid("A YouTube Music account is already added")
        label = label or "YouTube Music"
    elif kind in NETWORK:
        network = network or {}
        if network.get("vpn_conf"):  # a Freebox in another home
            if kind != "smb":
                raise Invalid("A Freebox in another home is opened over SMB")
            conf = boxvpn.read(str(network["vpn_conf"]))
            host = boxvpn.check_address(conf, network.get("host") or conf.box)
            network = {**network, "host": host, "port": None}
            s["vpn"] = {"model": boxvpn.known_model(conf)}
            label = label or s["vpn"]["model"]
        s |= _network_fields(kind, path, network)
        password = str(network.get("password") or "")
        label = label or f"{s['host']}{'/' + s['share'] if kind == 'smb' else ''}"
    elif kind == UPNP:
        s |= _media_server(url)
        label = label or "Media server"
    elif kind == BRIDGED:
        b = get(via)
        if not b.get("bridge"):
            raise Invalid("A share is opened through a bridge")
        proto = str((network or {}).get("proto") or "")
        if proto not in (*NETWORK, UPNP):
            raise Invalid("Open an SMB, SFTP or FTP share, or a media server")
        fields = (
            _media_server(url)
            if proto == UPNP
            else _network_fields(proto, path, network or {})
        )
        s |= {"via": via, "proto": proto, **fields}
        password = str((network or {}).get("password") or "")
        s |= {
            "wifi": (_networks.get(via) or {}).get("wifi"),
            "auto": bool(auto),
            "connected": True,
        }
        label = label or f"{s['host']}{'/' + s['share'] if proto == 'smb' else ''}"
    else:
        raise Invalid(f"unknown storage kind: {kind}")
    s |= {
        "id": _PREFIX[kind] + secrets.token_hex(3),
        "label": label,
        "roles": _roles(kind, roles),
        "download": False,
    }
    if browse_only is None:
        browse_only = private and kind in BROWSABLE  # SPEC-browse-only: private default
    if browse_only:
        if kind not in BROWSABLE:
            raise Invalid(_BROWSE_KINDS)
        s["browse_only"] = True
    if kind == BRIDGED:
        _bridge_open(s, password)  # refused there: nothing is saved here
    secret: dict[str, Any] = {"password": password} if password else {}
    if conf:
        secret["vpn"] = boxvpn.to_keep(conf)
    if private:
        s["private"] = True
        pstore.update(
            lambda st: (
                st["storages"].append(s),
                secret and st["secrets"].__setitem__(s["id"], secret),
            )
        )
        return s
    if secret:
        vault.put(s["id"], secret)
    update_config(lambda cfg: cfg.storages.append(s))
    return s


def _media_server(url: str) -> dict[str, Any]:
    """A media server's fields: the address of its description (``…/device.xml``)."""
    from urllib.parse import urlparse

    url = url.strip()
    host = urlparse(url).hostname
    if not url.startswith(("http://", "https://")) or not host:
        raise Invalid(
            "A media server is opened by its description address, like http://192.168.1.254:52424/device.xml"
        )
    return {"url": url, "host": host}


def is_read_only(s: dict[str, Any]) -> bool:
    """Whether files are only read from it: another sestudio, a media server, or a
    media server opened through a bridge."""
    return s["kind"] in READ_ONLY or (s["kind"] == BRIDGED and s.get("proto") == UPNP)


def top_of(s: dict[str, Any]) -> Any:
    """A server's top folder, to walk or resolve paths from."""
    from sestudio import upnpfs

    return upnpfs.top(s) if s["kind"] == UPNP else remotefs.top(s)


def _network_fields(kind: str, path: str, net: dict[str, Any]) -> dict[str, Any]:
    host = str(net.get("host") or "").strip()
    if not host or "/" in host or " " in host:
        raise Invalid(
            "The server's name or address is needed, like nas.local or 192.168.1.20"
        )
    out: dict[str, Any] = {"host": host, "path": "/" + path.strip().strip("/")}
    port = net.get("port")
    if port not in (None, ""):
        try:
            out["port"] = int(port)
        except (TypeError, ValueError):
            raise Invalid("The port is a number, like 21") from None
        if not 0 < out["port"] < 65536:
            raise Invalid("The port is a number from 1 to 65535")
    if net.get("username"):
        out["username"] = str(net["username"]).strip()
    if kind == "smb":
        share = str(net.get("share") or "").strip().strip("/\\")
        if not share:
            raise Invalid("The share's name is needed, like films")
        out["share"] = share
        if net.get("domain"):
            out["domain"] = str(net["domain"]).strip()
    if kind == "ftp":
        out["tls"] = bool(net.get("tls"))
    return out


def _edit(storage_id: str, change, private: bool = False) -> dict[str, Any]:
    edited: list[dict[str, Any]] = []

    def apply(cfg) -> None:
        for s in cfg.storages:
            if s["id"] == storage_id:
                change(cfg, s)
                edited.append(s)
                return
        raise Invalid(f"unknown storage: {storage_id}")

    if private and storage_id in pstore.ids():
        # the store holds the same dicts as the config, so the same `change` applies
        pstore.update(lambda st: apply(types.SimpleNamespace(storages=st["storages"])))
        return edited[0] | {"private": True}
    update_config(apply)
    return edited[0]


def rename(storage_id: str, label: str, private: bool = False) -> dict[str, Any]:
    def change(_cfg, s):
        s["label"] = label.strip() or s["label"]

    return _edit(storage_id, change, private)


def set_roles(
    storage_id: str, roles: list[str], private: bool = False
) -> dict[str, Any]:
    def change(_cfg, s):
        s["roles"] = _roles(s["kind"], roles)
        if storage_id in pstore.ids() and s["roles"] != ["video"]:
            raise Invalid("A private storage holds video only")

    return _edit(storage_id, change, private)


def set_browse_only(storage_id: str, on: bool, private: bool = False) -> dict[str, Any]:
    """Never scan this storage: it is listed one folder at a time (SPEC-browse-only).
    Turning it on drops the listing kept for it."""

    def change(_cfg, s):
        if on and s["kind"] not in BROWSABLE:
            raise Invalid(_BROWSE_KINDS)
        if on:
            s["browse_only"] = True
        else:
            s.pop("browse_only", None)

    out = _edit(storage_id, change, private)
    if on:
        _forget(storage_id)
        if storage_id in pstore.ids():
            pstore.update(lambda st: st["listings"].pop(storage_id, None))
    else:
        _forget_memory(storage_id)  # scanned afresh on the next visit
    return out


def set_bridge(storage_id: str, on: bool) -> dict[str, Any]:
    """Mark another sestudio as a bridge to its network, or not (SPEC-storage §10)."""

    def change(_cfg, s):
        if s["kind"] != REMOTE:
            raise Invalid("Only another sestudio can be a bridge")
        if on:
            s["bridge"] = True
        else:
            s.pop("bridge", None)

    return _edit(storage_id, change)


def set_download(storage_id: str) -> dict[str, Any]:
    """Make *storage_id* the one storage new downloads go to."""

    def change(cfg, s):
        if s.get("private") or s["id"] in pstore.ids():
            raise Invalid("Downloads cannot go to a private storage")
        if s["kind"] not in (FOLDER, *NETWORK):
            raise Invalid(
                "Downloads can only go to a folder or an FTP, SFTP or SMB server"
            )
        for other in cfg.storages:
            other["download"] = other is s

    return _edit(storage_id, change)


def remove(storage_id: str, private: bool = False) -> dict[str, Any]:
    """Forget a storage; its files are never touched. The download target moves to ``local``."""
    if storage_id == LOCAL:
        raise Invalid("This PC cannot be removed")
    if private and storage_id in pstore.ids():
        gone = get(storage_id, True)
        key = _vpn_key(gone)

        def drop(st) -> None:
            st["storages"] = [x for x in st["storages"] if x["id"] != storage_id]
            for part in ("secrets", "listings"):
                st[part].pop(storage_id, None)
            st["downloaded"] = {
                k: v
                for k, v in st["downloaded"].items()
                if k.partition(":")[0] != storage_id
            }

        pstore.update(drop)
        _forget(storage_id)
        remotefs.forget(storage_id)
        close_vpn(key)
        return gone
    if storage_id in _temporary:
        return close_temporary(storage_id)
    removed: list[dict[str, Any]] = []

    def apply(cfg) -> None:
        gone = next((s for s in cfg.storages if s["id"] == storage_id), None)
        if gone is None:
            raise Invalid(f"unknown storage: {storage_id}")
        removed.append(gone)
        cfg.storages = [s for s in cfg.storages if s is not gone]

    # with no target left, `reconcile` gives the download target back to `local`
    cfg = update_config(apply)
    gone = removed[0]
    if gone.get("bridge"):  # what was opened through it goes with it
        for child in [s for s in cfg.storages if s.get("via") == storage_id]:
            remove(child["id"])
    if gone["kind"] == BRIDGED:
        _bridge_close(gone)
        _drop_listing(gone)
    _forget(storage_id)
    key = _vpn_key(gone)
    vault.drop(storage_id)
    remotefs.forget(storage_id)
    close_vpn(key)
    return gone


def make_private(storage_id: str) -> dict[str, Any]:
    """Move a storage's record, secrets, listing and file records into the private
    store, then wipe the plain copies (SPEC-private-mode §3.2, trap 4)."""
    from sestudio import identify, library, media_names

    s = dict(get(storage_id))
    if storage_id == LOCAL or s.get("download") or s.get("temporary"):
        raise Invalid(
            "This storage takes downloads or is built in: it cannot be private"
        )
    if s["kind"] in (BRIDGED, YTMUSIC) or s.get("bridge") or s["roles"] != ["video"]:
        raise Invalid("Only a video-only storage can be private")
    files = _kept(storage_id)
    _drop_stills(storage_id, files)  # made in the clear: made again, sealed
    prefix = f"{storage_id}:"
    fixes = library.title_fixes()
    # Their names as read, and as the user had them read.
    said = media_names.arrange(files) + media_names.arrange(files, fixes, prefix)
    identify.forget({one.name for one in said})
    listing = [dataclasses.asdict(f) for f in files]
    secret = vault.get(storage_id)
    rows = library.take_downloaded_files(storage_id)
    s["private"] = True

    def move(st) -> None:
        st["storages"].append(s)
        st["listings"][storage_id] = listing
        st["downloaded"].update(rows)
        if secret:
            st["secrets"][storage_id] = secret

    pstore.update(move)
    _drop_plain(storage_id)
    update_config(
        lambda cfg: setattr(
            cfg, "storages", [x for x in cfg.storages if x["id"] != storage_id]
        )
    )
    _forget(storage_id)
    library.vacuum()
    return s


def _drop_plain(storage_id: str) -> None:
    """Remove *storage_id*'s secrets from secrets.json (``vault.drop`` goes to the store
    once the id is private)."""
    data = vault._read()
    if data.pop(storage_id, None) is not None:
        vault._write(data)


def make_public(storage_id: str) -> dict[str, Any]:
    """The way back: the private record, secrets, listing and file records return to
    the config, ``secrets.json``, ``storage/`` and the database."""
    from sestudio import library

    s = get(storage_id, True)
    if not s.get("private"):
        raise Invalid(f"unknown storage: {storage_id}")
    _drop_stills(storage_id, _kept(storage_id))
    store = pstore.load()
    listing = store["listings"].get(storage_id, [])
    secret = dict(store["secrets"].get(storage_id, {}))
    rows = {
        k: v
        for k, v in store["downloaded"].items()
        if k.partition(":")[0] == storage_id
    }
    s.pop("private", None)
    update_config(lambda cfg: cfg.storages.append(s))

    def drop(st) -> None:
        st["storages"] = [x for x in st["storages"] if x["id"] != storage_id]
        for part in ("secrets", "listings"):
            st[part].pop(storage_id, None)
        for k in rows:
            st["downloaded"].pop(k, None)

    pstore.update(drop)
    if secret:
        vault.put(storage_id, secret)
    for k, v in rows.items():
        library.set_downloaded_file(k, v)
    write_json_atomic(_list_file(storage_id), listing)
    _forget_memory(storage_id)
    return s


# --- shares opened through a bridge (SPEC-storage §10) --------------------------
#
# Home keeps the share (address and login) and asks the bridge to open it; the
# bridge holds it in memory as a temporary storage, ``t<home id>``, lists it in
# its share and gives its files with the same token. Nothing of it is written on
# the bridge.

BRIDGE_TIMEOUT = 20.0


def peer_of(s: dict[str, Any]) -> dict[str, Any]:
    """The sestudio a storage's files are asked of: itself, or its bridge."""
    return get(s["via"]) if s["kind"] == BRIDGED else s


def temp_id(s: dict[str, Any]) -> str:
    """What the bridge calls a share it opened for this one."""
    return "t" + s["id"]


def remote_key(s: dict[str, Any], path: str) -> str:
    """The key the peer gives a file by: a bridge prefixes its temporary storage."""
    return f"{temp_id(s)}:{path}" if s["kind"] == BRIDGED else path


def _bridge_call(
    s: dict[str, Any], method: str, path: str, **kw: Any
) -> httpx.Response:
    b = get(s["via"])
    try:
        with httpx.Client(timeout=BRIDGE_TIMEOUT) as client:
            return client.request(
                method, f"{b['url']}/api/share/bridge{path}", headers=_bearer(b), **kw
            )
    except httpx.HTTPError:
        raise Invalid(f"{b['label']} did not answer") from None


def _bridge_open(s: dict[str, Any], password: str) -> None:
    keys = ("host", "port", "share", "path", "username", "domain", "tls", "url")
    fields = {k: s[k] for k in keys if s.get(k) is not None}
    r = _bridge_call(s, "POST", "/open", json={
        "key": s["id"], "kind": s["proto"], "label": s.get("label", ""), "password": password, **fields,
    })  # fmt: skip
    if r.status_code == 404:
        raise Invalid(
            f"{get(s['via'])['label']} runs an older sestudio: update it to open shares"
        )
    if r.status_code != 200:
        try:
            detail = r.json().get("detail")
        except ValueError:
            detail = None
        raise Invalid(detail or f"The share did not open ({r.status_code})")
    _networks.pop(s["via"], None)  # its list of open shares changed
    with _lock:
        _state.pop(s["via"], None)
        _state.pop(s["id"], None)


def _bridge_close(s: dict[str, Any]) -> None:
    try:
        _bridge_call(s, "DELETE", f"/open/{temp_id(s)}")
    except Invalid:
        pass  # a bridge that is away has nothing open anyway


def _drop_listing(s: dict[str, Any]) -> None:
    """Nothing of theirs is kept after a disconnect (B16): the listing and the stills."""
    _drop_stills(s["id"], _entry(s)["files"] or _kept(s["id"]))
    _forget(s["id"])


def _drop_stills(storage_id: str, files: list[Any]) -> None:
    from sestudio import tv_encode

    tv_encode.drop_thumbnails(
        [(f"{storage_id}:{f.path}", f.mtime, f.size) for f in files]
    )


def set_connected(storage_id: str, on: bool) -> dict[str, Any]:
    """Open a share through its bridge again with the saved login, or close it
    and drop what was listed (B14, B16). The login stays saved."""
    s = get(storage_id)
    if s["kind"] != BRIDGED:
        raise Invalid("Only a share opened through a bridge connects and disconnects")
    if on:
        _bridge_open(s, vault.get(storage_id).get("password", ""))
    else:
        _bridge_close(s)
        _drop_listing(s)

    def change(_cfg, x):
        x["connected"] = on
        if on:
            x["wifi"] = (_networks.get(x["via"]) or {}).get("wifi") or x.get("wifi")

    return _edit(storage_id, change)


def set_path(storage_id: str, path: str, private: bool = False) -> dict[str, Any]:
    """List a network share from another of its folders. The folder is opened
    first: one that does not open changes nothing."""
    s = get(storage_id, private)
    if (s["proto"] if s["kind"] == BRIDGED else s["kind"]) not in NETWORK:
        raise Invalid("Only a network share's folder can be changed")
    path = "/" + path.strip().strip("/")
    if path == s.get("path"):
        return s
    moved = {**s, "path": path}
    if s["kind"] != BRIDGED:
        try:
            remotefs.check_with(moved, "")  # its password is in the vault
        except Exception as exc:  # noqa: BLE001 - the server's own words are the answer
            raise Invalid(f"Could not open that folder: {exc}") from None
    elif s.get("connected", True):
        _bridge_open(moved, vault.get(storage_id).get("password", ""))

    def change(_cfg, x):
        x["path"] = path

    out = _edit(storage_id, change, private)
    _drop_listing(s)
    return out


# --- a Freebox in another home (docs/SPEC-freebox-vpn.md) -----------------------

#: How long its file sharing has to answer, once the tunnel does.
SHARES_TIMEOUT = 6.0
VPN_TROUBLE = {
    "silent": "This Freebox doesn't answer",
    "program": "The VPN program could not be started",
    "sharing": "The Freebox answers, but its Windows sharing is off",
    "login": "The Freebox answers, but refuses this login",
}


def _vpn_key(s: dict[str, Any]) -> str:
    return (vault.get(s["id"]).get("vpn") or {}).get("private_key", "")


def close_vpn(key: str) -> None:
    """End the tunnel of *key*, unless a storage still uses it."""
    users = (s for s in all_storages(private=True) if s.get("vpn"))
    if key and not any(_vpn_key(s) == key for s in users):
        boxvpn.close(key)


def look_vpn(
    conf: boxvpn.Conf, address: str = "", username: str = "", password: str = ""
) -> dict[str, Any]:
    """What a login gets at the other end of the tunnel. ``state`` is ``shares``,
    ``login`` when one is needed (or refused), or what is wrong (VPN_TROUBLE)."""
    address = boxvpn.check_address(conf, address.strip() or conf.box)
    out: dict[str, Any] = {"address": address, "model": "", "shares": []}
    try:
        name = boxvpn.model(conf, address)
        port = boxvpn.open_(conf, address).smb if name else 0
    except OSError:
        return out | {"state": "program"}
    if not name:
        return out | {"state": "silent"}
    out["model"] = name
    try:
        rows = smbshares.shares(
            boxvpn.HERE, port, username, password, timeout=SHARES_TIMEOUT
        )
    except smbshares.Refused:
        return out | {"state": "login"}
    except Exception:  # noqa: BLE001 - whatever it says, no share is to be had
        return out | {"state": "sharing"}
    readable = [r for r in rows if r["read"]]
    if not readable and any(r.get("login") for r in rows):
        return out | {"state": "login"}
    return out | {"state": "shares", "shares": readable}


def set_connection(
    storage_id: str,
    vpn_conf: str | None = None,
    username: str | None = None,
    password: str | None = None,
    private: bool = False,
) -> dict[str, Any]:
    """A new file, a new login, or both, for a Freebox in another home. Tried
    first: one that does not open the share changes nothing."""
    s = get(storage_id, private)
    if not s.get("vpn"):
        raise Invalid("Only a Freebox in another home has a connection to change")
    secret, old = vault.get(storage_id), _vpn_key(s)
    try:
        conf = boxvpn.read(vpn_conf) if vpn_conf else boxvpn.kept(secret)
    except OSError:
        raise Invalid("Its VPN file is missing: choose it again") from None
    try:
        host = boxvpn.check_address(conf, s["host"])
    except errors.Invalid:  # its network has changed
        host = conf.box
    user = s.get("username", "") if username is None else username.strip()
    word = secret.get("password", "") if password is None else password
    found = look_vpn(conf, host, user, word)
    try:
        if found["state"] != "shares":
            raise Invalid(VPN_TROUBLE[found["state"]])
        if s["share"] not in [r["name"] for r in found["shares"]]:
            raise Invalid(f"“{s['share']}” isn't on this Freebox")
    except Invalid:
        close_vpn(conf.private_key)
        raise

    def change(_cfg, x):
        x |= {"host": host, "username": user, "vpn": {"model": found["model"]}}

    vault.put(storage_id, {"password": word, "vpn": boxvpn.to_keep(conf)})
    out = _edit(storage_id, change, private)
    remotefs.forget(storage_id)
    with _lock:
        _state.pop(storage_id, None)
    close_vpn(old)
    return out


def _vpn_trouble(s: dict[str, Any]) -> str:
    """Why a Freebox in another home cannot be read; "" when it can. Asked over a
    connection of its own: the one in use can wait a minute on a box that is gone."""
    secret = vault.get(s["id"])
    try:
        conf = boxvpn.kept(secret)
    except OSError:
        return "program"
    found = look_vpn(conf, s["host"], s.get("username", ""), secret.get("password", ""))
    if found["state"] == "shares":
        if s["share"] in [r["name"] for r in found["shares"]]:
            return ""
        found["state"] = "share"
    remotefs.forget(s["id"])  # a dropped connection is not reused
    return found["state"]


def set_auto(storage_id: str, on: bool) -> dict[str, Any]:
    """Whether a share opens by itself when its bridge is back on the same Wi-Fi (B8)."""

    def change(_cfg, x):
        if x["kind"] != BRIDGED:
            raise Invalid("Only a share opened through a bridge opens by itself")
        x["auto"] = on

    return _edit(storage_id, change)


def open_temporary(
    key: str, kind: str, net: dict[str, Any], label: str = ""
) -> dict[str, Any]:
    """On a bridge: open a share for the sestudio that asked, in memory only."""
    if kind not in (*NETWORK, UPNP):
        raise Invalid("Open an SMB, SFTP or FTP share, or a media server")
    sid = "t" + "".join(ch for ch in key if ch.isalnum())[:24]
    if sid == "t":
        raise Invalid("A key is needed")
    fields = (
        _media_server(str(net.get("url") or ""))
        if kind == UPNP
        else _network_fields(kind, str(net.get("path") or ""), net)
    )
    s: dict[str, Any] = {"id": sid, "kind": kind, **fields}
    s |= {
        "label": label.strip() or s["host"],
        "roles": ["video"],
        "download": False,
        "temporary": True,
    }
    password = str(net.get("password") or "")
    if kind == UPNP:
        if not _media_server_up(s):
            raise Invalid("The media server did not answer")
    else:
        try:
            remotefs.check_with(s, password)
        except Exception as exc:  # noqa: BLE001 - the server's own words are the answer
            raise Invalid(f"Could not open it: {exc}") from None
    remotefs.forget(sid)
    _forget(sid)
    vault.hold(sid, {"password": password})
    _temporary[sid] = s
    return s


def close_temporary(storage_id: str) -> dict[str, Any]:
    gone = _temporary.pop(storage_id, None)
    if gone is None:
        raise Invalid(f"unknown storage: {storage_id}")
    vault.release(storage_id)
    remotefs.forget(storage_id)
    _forget(storage_id)
    return gone


def temporary_ids() -> list[str]:
    return list(_temporary)


# --- reachability and listings (SPEC-storage PR 4) ------------------------------
#
# A share whose server is off can hold `is_dir()` for 20–60 s on Windows, so a
# storage is checked off the request thread with a timeout, and a listing never
# waits on one that is away: it gets the storage's last listing, kept on disk so
# it survives a restart (S13–S15).

#: How long a reachability check may take before the storage counts as offline.
CHECK_TIMEOUT = 3.0
#: The same for a server reached over FTP, SFTP or SMB: a handshake takes longer.
NET_CHECK_TIMEOUT = 8.0
#: How long a check's answer is trusted.
STATE_TTL = 15.0
#: How long a listing is trusted; past it, it is read again in the background.
LOCAL_TTL = 10.0
OTHER_TTL = 60.0
#: How long a first listing (nothing kept yet) is waited for.
FIRST_WAIT = 5.0
#: How long an answer waits for the disk when there is a last listing to give
#: (SPEC-media §3): a disk that is awake is read by then, a sleeping one is not.
GRACE = 0.3

_lock = threading.Lock()
_state: dict[str, dict[str, Any]] = {}
#: Why each Freebox in another home is away: a key of VPN_TROUBLE, "share", or
#: "starting" while a check is still finding out.
_why: dict[str, str] = {}
_lists: dict[str, dict[str, Any]] = {}
#: What each bridge last said about its network (SPEC-storage §10): name, Wi-Fi.
_networks: dict[str, dict[str, Any]] = {}


def _media_server_up(s: dict[str, Any]) -> bool:
    try:
        return httpx.get(s["url"], timeout=NET_CHECK_TIMEOUT).status_code < 400
    except httpx.HTTPError:
        return False


def _reachable(s: dict[str, Any]) -> bool:
    if s["kind"] == FOLDER:
        return Path(s["path"]).is_dir()
    if s["kind"] == UPNP:
        return _media_server_up(s)
    if s["kind"] == BRIDGED:  # its bridge is up, and has it open
        b = get(s["via"])
        if not online(b):
            return False
        said = _networks.get(b["id"]) or {}
        if temp_id(s) in (said.get("open") or []):
            return True
        # Back on the Wi-Fi it was opened on: opened again with the saved login (B8).
        if s.get("auto") and s.get("wifi") and said.get("wifi") == s["wifi"]:
            try:
                _bridge_open(s, vault.get(s["id"]).get("password", ""))
                return True
            except Invalid:
                return False
        return False
    if s["kind"] == REMOTE:  # another sestudio: any answer means it is up
        try:
            with httpx.Client(timeout=NET_CHECK_TIMEOUT) as client:
                if s.get("bridge"):
                    # A bridge also says what network it is on; an older one has no such route.
                    r = client.get(f"{s['url']}/api/share/bridge", headers=_bearer(s))
                    if r.status_code == 200:
                        _networks[s["id"]] = r.json()
                    else:
                        _networks.pop(s["id"], None)
                else:
                    r = client.get(
                        f"{s['url']}/api/share/video/ping", headers=_bearer(s)
                    )
            return r.status_code < 500
        except httpx.HTTPError:
            return False
    if s.get("vpn"):
        _why.setdefault(s["id"], "starting")
        _why[s["id"]] = _vpn_trouble(s)
        return not _why[s["id"]]
    try:  # a server: connect and list its top folder
        remotefs.filesystem(s).ls(remotefs.root(s))
        return True
    except Exception:  # noqa: BLE001 - any failure to answer is "away"
        remotefs.forget(s["id"])  # a dropped connection is not reused
        return False


def _probe(
    s: dict[str, Any], previous: dict[str, Any] | None
) -> tuple[bool, threading.Thread | None]:
    """Whether *s* answers, decided within its timeout; a check still running
    from before is not doubled, and counts as offline."""
    # A local disk that is slow to answer is waking up (a sleeping drive takes 20 s),
    # not gone: it keeps its last state, online at first. A share that hangs is away.
    slow = s["kind"] == FOLDER and (
        previous["state"] == "online" if previous else not _is_share(s["path"])
    )
    if previous and previous.get("probe") and previous["probe"].is_alive():
        return slow, previous["probe"]
    found: list[bool] = []

    def check() -> None:
        found.append(_reachable(s))
        with _lock:  # a late answer counts as soon as it comes
            known = _state.get(s["id"])
            if known and known.get("probe") is threading.current_thread():
                known.update(state="online" if found[0] else "offline", probe=None,
                             since=None if found[0] else known["since"] or time.time())  # fmt: skip

    probe = threading.Thread(target=check, daemon=True, name="storage-probe")
    probe.start()
    probe.join(CHECK_TIMEOUT if s["kind"] == FOLDER else NET_CHECK_TIMEOUT)
    return (bool(found[0]) if found else slow, None if found else probe)


def _is_share(path: str) -> bool:
    return path.startswith(("\\\\", "//"))


def _where(s: dict[str, Any]) -> tuple:
    """What a check's answer is about: a changed address is checked again."""
    return (s.get("host"), s.get("share"), s.get("port"), s.get("path"), s.get("via"))


def state(s: dict[str, Any]) -> dict[str, Any]:
    """``{state: online | offline, since}``: ``since`` is when it went away. A
    bridge adds ``network``: what it said about the network it is on."""
    if s["kind"] == BRIDGED and not s.get("connected", True):
        return {"state": "closed", "since": None}
    out = _state_of(s)
    if s.get("bridge"):
        out["network"] = _networks.get(s["id"]) if out["state"] == "online" else None
    if s.get("vpn") and out["state"] == "offline":
        out["why"] = _why.get(s["id"]) or "starting"
    return out


def _state_of(s: dict[str, Any]) -> dict[str, Any]:
    if s["kind"] not in (FOLDER, REMOTE, *NETWORK, BRIDGED, UPNP):
        return {"state": "online", "since": None}
    now = time.time()
    with _lock:
        known = _state.get(s["id"])
        if known and known["path"] == _where(s) and now - known["checked"] < STATE_TTL:
            return {"state": known["state"], "since": known["since"]}
    ok, probe = _probe(s, known)
    since = None if ok else ((known or {}).get("since") or now)
    with _lock:
        _state[s["id"]] = {
            "state": "online" if ok else "offline",
            "since": since,
            "checked": time.time(),
            "path": _where(s),
            "probe": probe,
        }
    return {"state": "online" if ok else "offline", "since": since}


def online(s: dict[str, Any]) -> bool:
    return state(s)["state"] == "online"


#: Most storages checked at once; each check is a thread that can wait on a share.
MAX_CHECKS = 8


def state_many(storages: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """`state` of each, asked side by side: a few away shares cost one timeout, not one each."""
    if len(storages) < 2:
        return [state(s) for s in storages]
    with ThreadPoolExecutor(min(len(storages), MAX_CHECKS)) as pool:
        return list(pool.map(state, storages))


def online_many(storages: list[dict[str, Any]]) -> list[bool]:
    return [st["state"] == "online" for st in state_many(storages)]


def _list_file(storage_id: str) -> Path:
    return config_dir() / "storage" / f"{storage_id}.json"


def _kept(storage_id: str) -> list[Any]:
    from sestudio import downloaded

    try:
        if storage_id in pstore.ids():
            rows = pstore.load()["listings"].get(storage_id, [])
        else:
            rows = json.loads(_list_file(storage_id).read_text("utf-8"))
        return [downloaded.DownloadedFile(**r) for r in rows]
    except (OSError, ValueError, TypeError):
        return []


def kept_for(root: str) -> list[Any]:
    """The kept listing of the folder storage whose path is *root* ([] if none)."""
    for s in all_storages():
        if s["kind"] == FOLDER and s.get("path") and Path(s["path"]) == Path(root):
            return _kept(s["id"])
    return []


def _keep(storage_id: str, files: list[Any]) -> None:
    rows = [dataclasses.asdict(f) for f in files]
    try:
        if storage_id in pstore.ids():  # a private listing never reaches storage/
            pstore.update(lambda st: st["listings"].__setitem__(storage_id, rows))
        else:
            write_json_atomic(_list_file(storage_id), rows)
    except OSError:
        pass  # only the copy kept for when it is away is lost


def _entry(s: dict[str, Any]) -> dict[str, Any]:
    with _lock:
        entry = _lists.get(s["id"])
        if entry is None or entry["path"] != _where(s):
            entry = _lists[s["id"]] = {
                # A folder that was just changed for another shows nothing of the old one.
                "files": None if entry is None else [],
                # `due`: when it is to be read again. `changes`: see `changed`.
                "due": 0.0, "changes": 0, "scan": None, "path": _where(s),
            }  # fmt: skip
    if entry["files"] is None:
        # shortcut: a download folder changed while the app was stopped shows the old
        # one's files until the first walk ends; keep the path in the file if it matters.
        entry["files"] = _kept(s["id"])
    return entry


def _read(s: dict[str, Any]) -> list[Any]:
    """Every file of a storage, asked of the storage itself."""
    from sestudio import downloaded

    if s["kind"] in (REMOTE, BRIDGED):
        return _peer_files(s)
    if s["kind"] == UPNP:
        from sestudio import upnpfs

        upnpfs.load(s)  # browsed again: its index is what the files are read by
        return downloaded.scan(upnpfs.top(s))
    return downloaded.scan(remotefs.top(s) if s["kind"] in NETWORK else s["path"])


def _walk(s: dict[str, Any], entry: dict[str, Any]) -> None:
    """Read a storage again into its listing. Away, its last listing stays."""
    ttl = STATE_TTL
    try:
        while online(s):
            seen = entry["changes"]
            files = _read(s)
            with _lock:
                if entry["changes"] != seen:
                    continue  # a file came or went meanwhile: this may miss it
                kept, entry["files"] = entry["files"], files
            if files != kept:
                _keep(s["id"], files)
            ttl = LOCAL_TTL if s["id"] == LOCAL else OTHER_TTL
            break
    finally:
        entry["due"] = time.monotonic() + ttl


def _walking(s: dict[str, Any], entry: dict[str, Any]) -> threading.Thread | None:
    """The thread reading *s*, started when its listing is due; None when it is not."""
    with _lock:
        scan = entry["scan"]
        if scan is not None and scan.is_alive():
            return scan
        if time.monotonic() < entry["due"]:
            return None
        scan = entry["scan"] = threading.Thread(
            target=_walk, args=(s, entry), daemon=True, name="storage-scan"
        )
        scan.start()
    return scan


def _bearer(s: dict[str, Any]) -> dict[str, str]:
    return {"Authorization": f"Bearer {s.get('token', '')}"}


def _peer_files(s: dict[str, Any]) -> list[Any]:
    """Another sestudio's films and audio (spec §9, X3), as its share lists them: each file
    keeps that server's own key as its path."""
    from sestudio import downloaded

    peer = peer_of(s)
    params = {"storage": temp_id(s)} if s["kind"] == BRIDGED else None
    prefix = f"{temp_id(s)}:" if s["kind"] == BRIDGED else ""
    with httpx.Client(timeout=30.0) as client:
        r = client.get(
            f"{peer['url']}/api/share/video", headers=_bearer(peer), params=params
        )
    r.raise_for_status()
    return [
        downloaded.DownloadedFile(
            path=f["path"].removeprefix(prefix),
            series=t.get("series", ""),
            season=int(t.get("season") or 0),
            number=int(f.get("number") or 0),
            title=f.get("title", ""),
            lang=f.get("lang") or downloaded.UNKNOWN_LANG,
            folder=t.get("folder", ""),
            size=int(f.get("size") or 0),
            mtime=float(f.get("mtime") or 0),
            ai_fps=int(f.get("ai_fps") or 0),
            height=int(f.get("height") or 0),
            speed=float(f.get("speed") or 1),
            duration=f.get("duration"),
            kind="audio" if t.get("kind") == "audio" else "video",
            artist=f.get("artist") or "",
            album=f.get("album") or "",
        )  # fmt: skip
        for t in r.json()
        for f in t.get("files", [])
        if f.get("path")
    ]


def files_of(s: dict[str, Any]) -> list[Any]:
    """Every file of a storage: its last listing, read again when it is old."""
    if s.get("browse_only"):
        return []  # never walked, never kept (SPEC-browse-only)
    entry = _entry(s)
    if scan := _walking(s, entry):
        scan.join(GRACE if entry["files"] else FIRST_WAIT)
    return entry["files"]


def refresh(storages: list[dict[str, Any]]) -> bool:
    """Read again those whose listing is old, side by side, and wait `GRACE` for
    them together. Whether any is still being read: `last_files` may be out of date."""
    scans = [t for s in storages if (t := _walking(s, _entry(s)))]
    until = time.monotonic() + GRACE
    for scan in scans:
        scan.join(max(0.0, until - time.monotonic()))
    return any(scan.is_alive() for scan in scans)


def last_files(s: dict[str, Any]) -> list[Any]:
    """What the last listing of *s* holds, without asking the storage."""
    return _entry(s)["files"]


def changed(storage_id: str, *paths: str) -> None:
    """Files were just written, moved or deleted there: their folders are read
    again now, so no answer shows what was there before (SPEC-media §3). The whole
    storage is read again on next use."""
    from sestudio import downloaded

    downloaded.invalidate()
    try:
        s = get(storage_id, True)
        if s.get("browse_only") or s["kind"] not in (FOLDER, *NETWORK):
            return
        entry = _entry(s)
        root = s["path"] if s["kind"] == FOLDER else top_of(s)
        for folder in {p.rpartition("/")[0] for p in paths}:
            fresh = downloaded.files_in(root, folder)
            with _lock:
                entry["files"] = [
                    f for f in entry["files"] if f.path.rpartition("/")[0] != folder
                ] + fresh
        _keep(storage_id, entry["files"])
    except Exception:  # noqa: BLE001 - the walk on next use finds them all the same
        pass


def wrote(path: Path) -> None:
    """A download just ended at *path*: `changed`, when it is in the download folder."""
    root = Path(get(LOCAL)["path"]).resolve()
    if path.resolve().is_relative_to(root):
        changed(LOCAL, path.resolve().relative_to(root).as_posix())


def invalidate(storage_id: str | None = None) -> None:
    """Listings are read again on next use (after a download or a delete)."""
    with _lock:
        for sid, entry in _lists.items():
            if storage_id in (None, sid):
                entry["due"] = 0.0
                entry["changes"] += 1


def _forget_memory(storage_id: str) -> None:
    with _lock:
        _state.pop(storage_id, None)
        _lists.pop(storage_id, None)


def _forget(storage_id: str) -> None:
    from sestudio import upnpfs

    _forget_memory(storage_id)
    _list_file(storage_id).unlink(missing_ok=True)
    upnpfs.forget(storage_id)
