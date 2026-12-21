# Spec: private mode (sudo for video storages), V1

> Draft, 2026-12-21. Intent confirmed in conversation the same day (interview, 9 rounds).
> Stories first (§2); screens are drawn from them in `.impeccable/mocks/private-mode/`.

## 1. Objective

Some video storages are **private**: nothing in the app, the API or the server's files shows
they exist until a device switches into private mode, the way `sudo` switches a shell.

- **Who:** the owner, on a phone, a desktop or casting to the TV, in a home shared with
  housemates and guests.
- **Hidden from:** (1) anyone using the app on any device; (2) anyone reading the server's state
  (`config.json`, `library.db`, `secrets.json`, the listing caches, a backup or copy of them).
- **Not hidden:** the video files on disk. The owner keeps them somewhere out of the way (another
  drive, a share, a VeraCrypt volume). sestudio never encrypts or moves media files.
- **Success:** someone holding the owner's phone after it locked, or reading a copy of the config
  directory and the DB, cannot tell whether a private storage exists, what it is called, where it
  lives or what was watched from it.

## 2. User stories

**P1. Enter private mode from Search.** I type my passphrase in the Search box and press Enter.
The device switches to private mode: no search runs, nothing is added to recent searches, and
the URL does not change. A wrong phrase is an ordinary search. Desktop (Ctrl K field) and
phone (search tab) alike.

**P2. Enter private mode from `/private`.** I type `/private` and press Enter. If a passphrase
exists, a modal asks for it (one field). It never offers to change or overwrite the passphrase.
`/private` never reaches recent searches or the sites.

**P3. Set the passphrase the first time.** Before any passphrase exists, `/private` or
Settings › Storage › Private mode opens *Set passphrase* (*New · Confirm*). After saving, the
device is in private mode.

**P4. See my private storages.** In private mode the private storages appear everywhere a
storage does: the Media storage switcher and Tree roots, search over Downloaded, Home rows
(Continue watching, recently added), history, the download target picker, Settings › Storage.

**P5. Add or make a storage private.** In private mode, Settings › Storage shows *Add private
storage* and, on each ordinary storage, *Make private*. Making one private moves its record,
password, listing cache and downloaded-file records into the private store and deletes the
plain copies. *Make public* does the reverse.

**P6. Watch and cast privately.** Playing or casting a private file works as usual. Progress is
saved to the private store, not the shared watch history. The TV and every other device keep
an ordinary Home.

**P7. Download into a private storage.** In private mode a private storage can be the download
target for one download. A download in flight keeps going after the device locks. Its queue
row shows only to devices in private mode.

**P8. Leave private mode.** A discreet lock control shows only while the device is in private
mode; one tap locks. It also locks after 30 minutes without activity and when the app or tab
closes. Locking leaves no private title, id or name in the device's storage.

**P9. Change the passphrase.** Only in private mode, from Settings › Storage › Private mode
› *Change passphrase* (*New · Confirm*).

**P10. Forgot the passphrase.** On the server's terminal I run `sestudio private reset`, type a
new passphrase twice, and every private record is still there. There is no recovery key and no
reset in the app.

**Order of value:** P1, P4, P8, P6, P3, P5, P2, P9, P10, P7.

## 3. What is decided

### 3.1 One key, held by the OS; the passphrase is the gate

- A random 256-bit **data key** encrypts the private store (AES-256-GCM, `cryptography`, which
  is already a dependency).
- The data key is held by the OS, not in the config directory:
  - **Windows:** DPAPI (`CryptProtectData`, current user) through `ctypes`, saved as
    `private.key`. A copy of the file is useless outside this Windows account. No new
    dependency.
  - **Elsewhere** (Linux, Docker, Android proot): a key file readable by the server's user only
    (0600), in `$SESTUDIO_KEY_DIR` (default `~/.local/share/sestudio/`), **outside** the config
    directory so a copy of the config does not carry it. This is weaker, and the docs say so.
- The server can therefore always read and write the private store, while locked too. That is
  what lets downloads, cast progress and listing scans keep going (P6, P7) and makes the
  terminal reset possible (P10).
- The **passphrase** never encrypts anything. It is checked against a scrypt verifier (salt,
  n=2^15, r=8, p=1) kept **inside** the encrypted store, so the verifier is not readable either.
- A second value inside the store, `search_tag = HMAC(data key, normalised passphrase)`, lets
  the search route recognise the passphrase cheaply, without scrypt per keystroke (§3.4).

### 3.2 The private store: one file, always there, fixed size

- All private state lives in **one encrypted file**, `private.bin`, in the config directory:
  - the private storages (the same dicts as `config.storages`);
  - their secrets (what `vault` would hold);
  - their listing caches (what `storage/<id>.json` would hold);
  - their `downloaded_files` records;
  - watch state of titles played from them;
  - the verifier and `search_tag`.
- Nothing private is ever written to `config.json`, `secrets.json`, `library.db` or
  `storage/`.
- The plaintext is padded to the next multiple of **256 KiB** before encryption, and the file
  is rewritten whole and atomically on every change.
- **At first start** of any install, the server writes `private.bin` (and the key) with random
  content of the first size, whether or not private mode is ever used. With no passphrase set,
  the file decrypts to the "empty" state. An install that never used private mode and one with
  private storages look the same on disk, up to the size bucket.
- Reads are cached in memory and decrypted once per process.

### 3.3 Sessions: this device only

- `POST /api/private/unlock {passphrase}` checks the verifier. On success it sets an
  **HttpOnly, SameSite=Strict session cookie** `sst_p` (no `Max-Age`, so the browser drops it
  when it closes) holding a random session id. The server keeps `id → last_seen`.
- Every request carrying a live session refreshes `last_seen`. After **30 min** without a
  request, the server forgets the session.
- The cookie works for `<video src>`, HLS and thumbnails without changing their URLs.
- `POST /api/private/lock` forgets the session and clears the cookie.
- An unlock failure answers `401 {}` with the same body and roughly the same time (a dummy
  scrypt run) whether no passphrase is set or the phrase is wrong.
- Unlock attempts are limited to **5 per minute per client IP**. Past the limit the answer is
  the same `401` (no tell).
- `GET /api/private/state` answers `{set: bool, open: bool}`. `/private` needs `set` to choose
  between *Set* and *Enter* (P2, P3). The user accepted that this tells whether a passphrase
  exists. It never tells whether private storages exist.

### 3.4 Search box: the passphrase never leaves the server or the device

- **Enter in the Search box** (desktop field and phone search tab) first sends
  `POST /api/private/unlock` with the term in the body. Only on `401` does the normal path run
  (`rememberSearch`, `navigate('search', {q})`).
- `/private` (case-insensitive, trimmed) is caught **before** both and opens the modal. It
  never reaches recent searches, the URL or the server.
- **Search as you type** (`useTitleSearch`, 300 ms debounce) would send the passphrase to every
  content site. The `/api/search*` routes compare `HMAC(data key, normalise(q))` to
  `search_tag` first. On a match they return the normal empty answer and call no site. A wrong
  phrase cannot be told apart from a search with no results.
- **Access logs:** the server's access log drops the query string of `/api/search*` and the
  body of `/api/private/*`. No log line ever carries a passphrase, a private storage id, path
  or title.
- Prefixes typed on the way to the passphrase still reach the sites while typing. See Q1.

### 3.5 What every route does with the session

A helper `private.visible(request) -> bool` is the one gate. Without a live session:

- `storage.all_storages()` callers that answer a client get only the public storages. A private
  storage id in any `?storage=` / `?path=` answers `404`, exactly like an unknown id.
- Home, history, Continue watching and Downloaded search skip private records.
- The download queue hides rows whose target is private.
- Watchers never fire on, nor store, anything from a private storage (they have no access in
  V1).

With a live session, the same routes merge the private store in. Server-side jobs (scans,
downloads, cast progress) use the store directly, without a session.

### 3.6 The device leaves no trace

Client caches that would keep private names after a lock:

- `watchState` (localStorage)
- `storageChoice` (last storage id)
- `deviceDownloads` (copies list)
- `useTmdb` (looked-up titles)
- recent searches

While in private mode, they write private entries to **memory only**. On lock (button, 401
from an expired session, `pagehide`), the app drops those entries and reloads the current
route. A private title saved to the device as a file is the owner's business. Its entry in the
device-copies list is memory-only, like the rest.

### 3.7 The lock control and the Settings row

- **Lock control:** a small lock glyph that exists only in private mode. Desktop: in the header
  card, left of the search field. Phone: in the top bar. One tap locks. No banner, no colour
  change of the chrome (a guest glancing at the screen should not see "PRIVATE").
- **Settings › Storage › Private mode:** a row that looks the same whether or not a passphrase
  exists and whether or not private storages exist. Tapping it opens the same *Set* or
  *Enter* sheet as `/private`. In private mode the row expands to *Change passphrase*, *Add
  private storage* and *Lock now*.
- Private storages are listed under the row in private mode. Each ordinary storage card gets a
  *Make private* action.

### 3.8 Terminal

- `sestudio private reset`: prompts twice with `getpass`, then rewrites the verifier and
  `search_tag`. The store keeps everything else. It needs no running server; a running one
  picks the change up on its next unlock (the store is re-read when its file changes).
- `sestudio private lock-all`: forgets every live session (through the running server's local
  API).

## 4. Building blocks that already exist

- `storage.py`: the registry (`all_storages`, `get`, `add`, `_edit`, listing cache `_keep` /
  `_kept`). Private storages plug in as a second source behind `all_storages()`.
- `vault.py`: secrets per storage id. Private secrets go in the store instead.
- `library.py` `watch_state` / `downloaded_files`: the routes that read them get a private
  overlay.
- `titleSearch.ts` (`rememberSearch`, `useTitleSearch`), `App.tsx` `searchTitles`: the Enter
  path.
- `views/settings/Storage.tsx`: disk cards, motion rules (nothing waits, ≤180 ms).
- `cli.py` (`fire`): the `private` command group.

## 5. Traps

1. **Search as you type leaks to third parties** (§3.4, Q1). The HMAC check covers the full
   phrase only.
2. **The access log** prints `GET /api/search?q=...`. Filter it before the first private build
   ships.
3. **Path is the id.** Thumbnail, HLS and subtitle cache keys hold relative paths of private
   files in plain names on disk. Key them by `HMAC(data key, path)` for private storages, and
   drop them on *Make public* / remove.
4. **Making a storage private** leaves its old copies in earlier backups of `config.json` and
   the DB, and in SQLite free pages. Run `VACUUM` after moving the rows. The UI says plainly
   that older backups are not cleaned.
5. **Title-keyed watch state:** a film watched from a private storage and also present on a
   public one shares a title key. Progress from a private play goes to the private store only,
   so the public row keeps its own.
6. **Android WebView** may keep session cookies across app restarts. The APK must clear
   `sst_p` on `onStop` when finishing, so "closes the app" really locks.
7. **Casting:** the TV fetches with a stream token, not the cookie. Tokens for private files
   live as long as the cast session and are never listed in `/api/cast` state for devices
   without a session.
8. **Timing:** `/api/private/unlock` must cost the same with no passphrase set (dummy scrypt).
   The search HMAC check runs on every query, match or not.

## 6. Commands

```
Backend tests:  uv run pytest tests/test_private_store.py tests/web/test_private_mode.py -q
All tests:      ./tests.sh
Frontend build: cmd.exe /c "npm run build"   (in frontend/, see memory: build via Windows)
Frontend tests: cd frontend && npx vitest run src/privateMode.test.ts
Lint:           ./precommit.sh
CLI:            uv run sestudio private reset
```

## 7. Project structure (new pieces)

```
src/sestudio/private.py              store: key, encrypt/decrypt, pad, verifier, search_tag, sessions
src/sestudio/web/routes/private.py   /api/private/state | unlock | lock
src/sestudio/cli.py                  `private reset`, `private lock-all`
frontend/src/privateMode.ts          state hook, unlock/lock calls, memory-only cache switch
frontend/src/components/private/     PrivateSheet (Set / Enter / Change), LockButton
tests/test_private_store.py          crypto, padding, dummy store, reset
tests/web/test_private_mode.py       gate on every route, 404 parity, logs, search HMAC
```

## 8. Code style

The repo's own: short modules with a docstring that names the spec section, `Invalid` for user
errors, atomic writes. For example:

```python
def unlock(passphrase: str) -> str | None:
    """A new session id if *passphrase* is right, else None after the same work (§3.3)."""
    store = load()
    ok = _verify(store.get("verifier") or _DUMMY, passphrase)
    return _new_session() if ok and store.get("verifier") else None
```

## 9. Testing strategy

- **Store:** round trip; padding buckets; a fresh install's file decrypts to empty and has the
  same size as one with two private storages and 1,000 listed files under 256 KiB; a wrong key
  fails closed; `reset` keeps records.
- **Leak tests (the main suite):** after making a storage private, grep `config.json`,
  `secrets.json`, `library.db` (after `VACUUM`), `storage/` and the captured log output for its
  label, path, a file name and its id: none found.
- **Gate:** every route that takes a storage id or lists storages/titles answers the same for a
  private id without a session as for an unknown id (status and body).
- **Search:** the passphrase as `q` calls no site (mock transport records zero calls) and
  answers like an empty search; `/private` never hits the server.
- **Frontend:** Enter with the passphrase does not call `rememberSearch` or change the hash;
  lock clears memory caches; nothing private is in localStorage after lock.

## 10. Boundaries

- **Always:** route every private read through `private.visible`; keep tests above green; build
  the frontend after frontend changes.
- **Ask first:** any new dependency; changing the DB schema of existing tables; anything that
  touches the live server's config directory (first start writes `private.bin` and the key).
- **Never:** log a passphrase, private id, path or title; write private data in plain text
  anywhere; add an in-app reset or recovery key; encrypt or move media files.

## 11. Success criteria

1. With private mode set up and two private storages, a copy of the config directory and DB
   reveals neither their names, paths, file names nor watch history (leak test).
2. A fresh install and a used one have the same files with the same sizes, up to the 256 KiB
   bucket.
3. Typing the passphrase in Search and pressing Enter unlocks in under 500 ms. Nothing is added
   to recent searches, the URL, the server log or any site request for the full phrase.
4. A device that did not unlock never sees a private storage, title or queue row, through the
   UI or the API.
5. Lock, 30 min idle, or closing the tab: after it, the device's localStorage holds no private
   name or id.
6. `sestudio private reset` sets a new passphrase and every private record is still there.

## 12. Out of scope (deferred)

- Encrypting or hiding the media files themselves: the owner keeps them out of the way.
- Music libraries in private mode: asked for video only.
- Several passphrases or layered private spaces: one sudo mode was asked for.
- A recovery key or an in-app reset: the terminal is the only override.
- Watchers on private titles: they would need the store while nobody is unlocked to report to.
- Plausible deniability against someone who forces the passphrase out of the owner.

## 13. Open questions (decided by default in autopilot; change here if wrong)

- **Q1. Prefixes while typing.** Search as you type sends `hun`, `hunte`, … to the sites on the
  way to `hunter2`. **Default:** accepted for V1. The full phrase never leaves, and the sites
  cannot know a prefix is a passphrase. **Alternative:** the passphrase must start with a
  space, and the live search never fires for a query starting with a space (the field shows
  nothing different). Say if you want it.
- **Q2. Idle time.** 30 min, from the interview. Not a setting in V1.
- **Q3. Session cookie on the TV station page (`/?tv`).** It never unlocks; the station only
  plays what it is cast.
