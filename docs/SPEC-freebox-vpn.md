# Spec: Freebox away from home (V1)

Status: built 2026-12-28 (plan: `docs/PLAN-freebox-vpn.md`). Extends `SPEC-storage.md` §9 (servers read in the app) and replaces
the manual part of story B17 (§10.1: reach another home without a phone there).
Mockups: `docs/proto/storage/mockups-round6.html`.

## 1. Objective

Open the disk of a Freebox in another home as a normal storage, by importing the WireGuard file that
Freebox makes. Several Freeboxes work at once, although they all sit on `192.168.1.x` and their
owners cannot change that. It works on the PC and in the Android app.

**Tested by hand on 2026-12-28** (WSL, one real remote Freebox v9, `wireproxy` 1.1.3): the tunnel
came up, guests were refused, the login was accepted, and sestudio's own storage code listed folders
and read a video at about 94 Mbit/s, with the first data after 0.1 s.

### Stories

| | Story | Screen |
|---|---|---|
| V1 | At home, I import the file of Mum's Freebox and her disk opens. I install nothing at her place. | 1–4 |
| V2 | I add a second and a third home. Same addresses there, no clash, each with its own name. | 4, 6 |
| V3 | I browse, play, cast and copy from it like any other storage. I never think about a VPN. | Media, unchanged |
| V4 | When it stops working, its card says which part failed and what to do. | 5, 6 |
| V5 | The Freebox gives me a new file, or its login changes. I replace it and keep the storage, its name and my progress. | 6 |
| V6 | I remove the storage and its VPN key is gone from my machine. | 6 |
| V7 | My phone runs its own sestudio. I import a file on the phone and it works without my PC. | 1–4 |

## 2. What is decided

1. **One tunnel per Freebox**, run by `wireproxy`, which sestudio already ships for WARP. It needs no
   admin rights, no network card and no Android VPN permission, so it can run beside Tailscale or NordVPN.
2. **It stays an `smb` storage.** Only the connection changes: the storage keeps the Freebox's real
   address and share, and the address is swapped for the tunnel's local port when it connects.
   Browsing, playing, casting, copying, downloads, folders only and private mode keep their code.
3. **The file is read, never run.** sestudio takes the keys, address, port, MTU and home network from
   it, checks each, and writes its own `wireproxy` config. Anything else in the file is ignored.
4. **Only that home's network goes through the tunnel**, whatever the file's `AllowedIPs` say.
5. **The box is found, not typed.** The file names the home's network (`192.168.1.0/24`), so
   sestudio tries `.254` there and checks that a Freebox answers. If none does, it asks for the address.
6. **Shares are listed, not typed.** A guest is tried first; the login is asked only if refused.
7. **One WireGuard user per sestudio.** The same file on the PC and the phone makes them cut each
   other off. The first screen says so.
8. **A phone connected to the home server needs nothing**: the server holds the tunnels.

## 3. Screens

- **Entry.** A **Freebox away** tab in Add a storage, third, after Server. The Server tab's help
  "On another home's network, without a phone there?" gets a link to it.
- **1. Pick the file.** Drop it or choose it; on a phone, one full-width button. The four steps in
  Freebox OS are shown below, with its French menu names.
- **2. Connecting.** Starts as soon as the file is read. Cancel stops it.
- **3. Log in.** Only when guests are refused. A wrong login says so under the fields and keeps the user name.
- **4. Choose and add.** The shares with what the login may do, the first one picked. The name starts
  as the Freebox's model. "What does it hold?" has no default, as for the other kinds.
- **5. No answer.** What to check, most likely first, then **Try again**.
- **6. Settings › Storage.** A new group, **In other homes**, after On your network, with **Add a
  Freebox**. The ⋯ menu gains **Change connection**: a new file, a new login, or both.

| What is wrong | How it is known | The card says |
|---|---|---|
| The home can't be reached | the box does not answer over HTTP through the tunnel | Offline since …, "No answer through its VPN. That home's internet may be down." |
| Sharing is off | the box answers over HTTP, but SMB does not | "The Freebox answers, but its Windows sharing is off." |
| The login changed | SMB refuses it | "The Freebox answers, but its sharing login has changed.", **Log in again** |
| The share is gone | SMB lists the others, not this one | "The Freebox answers, but “Disque 1” isn't there. Is its disk plugged in?" |
| No tunnel program | it could not be downloaded or started | "The VPN program could not be started…", **Try again** |
| Not known yet | the first check is running | "Connecting…", asked again every 3 s |

Bad files are refused before any connection: "This isn't a WireGuard file", "This file has no key",
"This file names no home network". On a machine without a `wireproxy` build (a Mac today), the tab
says it isn't available there.

## 4. How it works

```
player / ffmpeg → sestudio → 127.0.0.1:<free port> → wireproxy → internet → Freebox → 192.168.1.254:445
```

- **`src/sestudio/wireproxy.py` (new).** The download with its checksum, the free port, the start and
  the clean-up of leftovers move here from `warp.py`, which uses them. No second copy.
- **`src/sestudio/boxvpn.py` (new).** Reads the file, keeps one process per WireGuard key, gives the
  local port for a storage, and says whether the box answers through it.
- **Starting and stopping.** Started on first use, restarted if it died, with at least 30 s between
  tries. Stopped when its last storage goes and when sestudio ends. Two shares of one Freebox use one tunnel.
- **No keepalive**, so an idle phone isn't woken.
- **Kept where.** In the storage: `vpn: {model}`. In the vault (`secrets.json`, or the encrypted
  store for a private storage): the rest of the file, keys and endpoint, next to the password. The API never returns the keys or the endpoint.

| Route | Does |
|---|---|
| `GET /api/storages/vpn` | `{available}`: whether this machine has a tunnel program |
| `POST /api/storages/vpn/look` `{conf, address?, username?, password?}` | Opens the tunnel and answers `state`: `shares` (with the list), `login`, `sharing`, `silent` or `program`, with the box's model. Saves nothing; an unused tunnel closes after 2 minutes. |
| `POST /api/storages` with `vpn_conf` | Adds the storage |
| `PATCH /api/storages/{id}` with `vpn_conf`, `username`, `password` | Change connection |

**Android.** The tunnel program already has a Linux ARM64 build for the app. The app's web view has
no file chooser today, so `<input type="file">` does nothing in it: it gains one
(`onShowFileChooser`). That also repairs the file button of Import follows in the app.

## 5. Traps

- `smbclient`'s `DirEntry.stat()` ignores a custom port and tries 445 (seen in the hand test). Every
  file operation used on a storage (list, read, write, rename, delete) is tested on a custom port.
- The local port changes at each start: nothing may save it or use it as a key. A dropped tunnel must
  also drop the kept SMB session.
- The offline check allows 8 s; a first start with a download takes longer. It counts as connecting, not offline.
- WireGuard is silent on a wrong key, a closed port and a dead line alike. The app must not claim to know which.
- `warp.py` ends leftover `wireproxy` processes at start. It must never end a live Freebox tunnel.
- The tunnel's status page hides the keys, but its log shows part of the peer key: it is not kept.

## 6. Commands, tests and style

- Lint and types: `scripts/heavy.sh uv run ruff check src tests`, `scripts/heavy.sh npm --prefix frontend run build`.
- Tests run on GitHub, on the PR (no local test runs for now).
- `tests/test_boxvpn.py`: reading good and bad files, an injected `[Socks5]` section ignored, one
  process for two shares, restart after a crash, keys absent from every API answer and log. A fake
  `wireproxy` (a small TCP relay) stands in for the tunnel; no test reaches the internet.
- `tests/test_storage.py`: each file operation on a custom port; each row of the "what is wrong" table.
- Frontend: the add flow's states and the card's messages.
- Style as in the code around it: short functions, plain-English errors raised as `storage.Invalid`.

## 7. Boundaries

- **Always:** keep keys in the vault; send only that home's network through the tunnel; say what is known and no more.
- **Ask first:** a test on a real Freebox; restarting the live server; a new dependency.
- **Never:** open a port on a Freebox; change its settings; log or show a key; commit a real file or address.

## 8. Done when

1. From a `.conf` file to a storage in Media, without typing an address or a share name.
2. Two Freeboxes, both on `192.168.1.x`, are open together and play a video each.
3. A 1080p film plays, jumps and casts from one, on the PC and in the Android app.
4. Unplugged at the far end, its card says so within 30 s of being checked, and it comes back alone.
5. After Remove, neither the key nor the process is left.
6. WARP and the existing storages behave as before.

## 9. Not in V1

- Other boxes and routers with WireGuard (Livebox, Fritz!Box): likely to work later, but untested.
- Scanning the QR code Freebox OS shows: needs the camera; the file is enough.
- Adding several shares in one go: add the storage twice, the tunnel is shared.
- Pairing with Freebox OS from afar: Free only allows it from the box's own network.
- FTP through the tunnel: SMB works, and FTP opens extra ports.

## 10. Open questions

1. **Sending downloads to a far Freebox.** Proposed: allowed, as for any server. It takes your upload speed.
2. **Films from afar in Media.** Proposed: scanned and matched like the others, with Folders only in the ⋯ menu for a slow line.
