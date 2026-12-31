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
mode; one tap locks. It also locks after 30 minutes without activity (a video or sound playing
on this device is activity), after 5 minutes in the background, and when the app or tab closes.
Locking leaves no private title, id or name in the device's storage.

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
- A page in use asks `GET /api/private/state` every 10 s, which refreshes `last_seen`; no other
  request does. After **5 min** without it, the server forgets the session: the app was left, the
  phone sleeps, or the browser was killed (2026-12-31).
- In use means on the screen, in the floating window, or playing a video or sound on this device.
  A cast does not count: it plays on after the lock. A page in the background asks with
  `?away=true`, which refreshes nothing and only tells it when to lock, so another tab in use
  keeps both open. Back after the time is over, the page is covered before the server answers.
- **30 min** without a tap or a key locks a page in use; the page counts it. A video or sound
  that plays on this device holds it off, in any tab: the lock closes them all, so the tab that
  plays tells the others. Once it is paused, ended or stuck, a full 30 min start (2026-12-31). A
  cast does not hold it off, and plays on after the lock.
- The cookie works for `<video src>`, HLS and thumbnails without changing their URLs.
- `POST /api/private/lock` forgets the session and clears the cookie.
- A page that goes away in private mode sends `lock?wipe=true&leaving=true`. It cannot tell a
  refresh from a close, so the session ends 15 s later unless a page asks for the state: a refresh
  stays in private mode, a close ends it (2026-12-31). Another tab in use keeps it.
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
from an expired session), the app drops those entries and reloads the current
route. A private title saved to the device as a file is the owner's business. Its entry in the
device-copies list is memory-only, like the rest.

### 3.7a Picks from the mockups (2026-12-21: F1 + L1 + M2)

- **F1:** after an unlock, the lock glyph appearing is the only feedback. No toast.
  Replaced on 2026-12-27 by the big lock (§3.7b).
- **L1:** the lock glyph sits beside the search field on desktop (every page), and at the
  trailing end of every page's header card on phone.
- **M2:** private storages are listed after a divider, under a small "Unlocked" group label
  with the open-lock glyph. This applies in the Media switcher, the download target picker
  and Settings › Storage (inside the Private mode block).
- Mockups: `.impeccable/mocks/private-mode/index.html`.

### 3.7b The big lock (2026-12-27, mockup B)

- **Unlock:** a large lock arrives shut over the page, swings open and fades (800 ms). Taps go
  through it.
- **Lock** (button, *Lock now*, 30 min idle, 5 min in the background, session ended by the server): the whole page is
  covered on the first frame and the lock shuts over it (320 ms). The page then reloads under
  the shut lock, which fades over the public page.
- The page's other requests are dropped first: a browser opens six connections to the server,
  and thumbnails or videos holding all six kept the lock request waiting.
- The page reloads only once the server took the lock. Until then it stays covered, says
  "Locked. Waiting for the server…" and asks again every second.
- The browser's cache is wiped by the page after the reload (`/api/private/lock?wipe=true`), not
  by the lock request: the browser holds that answer until the wipe is done, which kept a phone
  under the shut lock for half a minute (2026-12-31).
- A private video's page names it in its address, so locking there leads to Media.
- Reduced motion: the lock is drawn shut (or open) at once, and only fades.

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
5. Lock, 30 min idle, 5 min in the background, or closing the tab: after it, the device's localStorage holds no private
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
- **Q2. Idle time.** 30 min, from the interview, not counted while something plays; 5 min in the background (2026-12-31). Not a setting in V1.
- **Q3. Session cookie on the TV station page (`/?tv`).** It never unlocks; the station only
  plays what it is cast.

## 14. Build plan (2026-12-21)

**Primary goal:** you type your passphrase in Search on any device and your private storages
appear there and nowhere else. A locked device, another device, or a copy of the server's
files shows no sign they exist.

### 14.0 What discovery found (changes to §3 and §5)

Read from the code on 2026-12-21; file:line references are in the PR notes below.

- **The TV and Chromecast fetch `/api/downloaded/*` with no cookie** (`cast.py:173-185`, HLS URLs
  for Chromecast, Android DownloadManager over 127.0.0.1). A cookie gate alone breaks casting a
  private file. **Decision:** for private storages these routes accept the session cookie *or* a
  signed `pt=` token, minted by `cast plan` for that one media key. It is signed HMAC-SHA256 with
  `app.state.proxy_secret` (same scheme as `web/proxy.py:38,58`) and expires after 12 h.
- **An unknown id answers differently per route:** 400 from `storage.get` (via `app.py:267`),
  404 from `downloaded._resolved`. **Decision:** a private id without a session answers exactly
  what an unknown id answers *on that route*. The test asserts parity per route, not one status.
- **No download target picker exists;** downloads go to the one storage marked `download`, and
  jobs don't record a target id (`worker.py:26-59`). **Decision:** a private storage can never
  be the global download target. In private mode, the download confirm modal (`ConfirmDownloadModal`)
  gets a *Save to* choice (M2 grouping). `DownloadItem` gains `storage`, and `DownloadJob` gains
  `storage_id` so private rows can be hidden.
- **More leak paths:**
  - `/api/server/log` returns the access log to any client.
  - `config.reconcile` mirrors music-role storages into `music_libraries`.
  - `/api/share/video` lists storages to peers.
  - `/api/cast/dlna/status` shows title and media.
  - `/api/transfers` lists job labels.
  - `/api/health` lists storage paths.
  - `tmdb_cache.json` keeps looked-up titles.
  - Logs carry paths (`download_service.py:255`, `worker.py:128`, `transfers.py:516`).
  - **Decision:** private storages are **video-only** in V1 (no music mirror), every listed route
    filters them, TMDB lookups for private titles stay in memory, and those log lines name only
    the storage id's hash.
- **Watch progress is written by the client** (`watchState.commit` → `putWatchEntry`), and
  `hydrateLibrary` imports the local snapshot to the server when the server is empty.
  **Decision:** a watch entry for a private file goes to `PUT /api/private/watch/{key}`, never
  to `/api/library/watch`. It is held in memory on the client and never reaches localStorage.
  `hydrateLibrary` skips entries marked private.
- **The phone Search page field writes `?q=` into the URL as you type** (`SearchView.tsx:315`,
  `replaceState`), with no Enter handler. **Decision:** give it an Enter handler (unlock first),
  and write `q` to the URL only once results come back non-empty.
- **`/private lock-all` has no admin API to talk to.** **Decision:** the store holds a `sessions_epoch`.
  `lock-all` bumps it in `private.bin`. The server re-reads the store when the file's mtime
  changes and drops sessions from an older epoch. The same reload picks up `reset`.
- **CLI is `Fire(serve)`** with tests pinning that (`tests/test_cli_default_command.py`).
  **Decision:** `main()` branches on a leading `private` before the `Fire(serve)` call.

### 14.1 PRs

Each PR leaves `main` shippable: features hide behind "no passphrase set" until PR 6. Every PR
runs `./tests.sh`, `./precommit.sh` and, if it touches `frontend/`, the Windows build.

**PR 1 · The store** (`private.py`, CLI)
- *How this serves the goal:* nothing private can be hidden until there is somewhere encrypted to
  keep it, and a way back in if the passphrase is lost.
- *What to build:*
  - **Data key:** Windows DPAPI via `ctypes` (`crypt32.CryptProtectData`/`CryptUnprotectData`).
    Elsewhere a 0600 key file in `$SESTUDIO_KEY_DIR`, using the `vault._write` pattern (`vault.py:36-44`).
  - **Encryption:** AES-256-GCM (`cryptography.hazmat.primitives.ciphers.aead.AESGCM`, used for
    decryption in `sites/bflix.py:105`). Pad the plaintext to 256 KiB buckets and write with an
    atomic replace.
  - **Store helpers:** `load()` (cached on mtime) and `save()`.
  - **Passphrase:** `set_passphrase()` (scrypt via `hashlib.scrypt`, stdlib), `verify()` with a
    dummy run when unset, and `search_tag()` HMAC.
  - **Sessions:** `sessions_epoch`, plus `ensure()` called from `app._lifespan` (`app.py:133`) to
    write the dummy store at first start.
  - **CLI:** `cli.main()` branch for `sestudio private reset` (`getpass` ×2) and `private lock-all`.
- *Verify:* `tests/test_private_store.py` covers:
  - round trip and wrong key failing closed;
  - fresh vs used store being the same size;
  - reset keeping records;
  - lock-all bumping the epoch.

  `test_cli_default_command.py` stays green.
- *Don't:* add a dependency (no `keyring`, no `pywin32`), put the verifier outside the
  ciphertext, or store the key in `config_dir()`.

**PR 2 · Unlock API, search short-circuit, log hygiene**
- *How this serves the goal:* the passphrase becomes usable from Search without ever reaching a
  site, a log line or a response that tells it apart from a normal search.
- *What to build:*
  - **Router** `web/routes/private.py`, registered in `create_app` (`app.py:313-338`):
    - `GET /state`;
    - `POST /unlock` sets the cookie `sst_p` (HttpOnly, SameSite=Strict, Secure on https, no
      Max-Age), rate-limited to 5/min per IP with the same 401;
    - `POST /lock`;
    - `POST /passphrase` (change, session only).
  - **Session check:** `private.session(request)` validates the session; only a page in use
    keeps it (§3.3).
  - **Search short-circuit:** `/api/search` (`search.py:44`), `/api/videos/search`,
    `/api/channels/search`, `/api/tmdb/people` and `/api/tmdb/suggest` compare
    `search_tag(q)` first and return their normal empty shape on a match.
  - **Log scrubbing:**
    - `LogBuffer.emit` (`logging_config.py:47`) and a `uvicorn.access` filter drop `?…` from
      search paths and drop `/api/private/*` lines.
    - `cli.serve` adds the filter to the `uvicorn.access` logger.
- *Verify:* `tests/web/test_private_mode.py`:
  - with `httpx_mock`, the passphrase as `q` makes zero site requests and returns the same body
    as an empty search;
  - unlock/lock/state;
  - the 401 is identical when unset vs wrong;
  - the log buffer holds no passphrase (pattern: `tests/web/test_server_log.py:49`).
- *Don't:* return a different status or shape for a matching `q`, or log request bodies.

**PR 3 · Private storages on the server**
- *How this serves the goal:* this is where a storage actually becomes invisible without a
  session, and visible with one, on every route.
- *What to build:*
  - **Registry:**
    - `storage.all_storages(private: bool = False)` merges `private.storages()` only when asked.
    - A helper `storage.visible(request)` passes `private=private.session(request)`.
    - Thread it through every caller listed in discovery item 1. The callers that answer
      clients are in `routes/downloaded.py`, `routes/storages.py` and `routes/health.py`;
      `share/video` never shows private storages.
    - Server jobs (`download_service`, `worker`, `transfers`) use `private=True`.
  - **Private-storage plumbing:**
    - The listing cache (`_keep`/`_kept`) and secrets (`vault`) for private ids go to the store.
    - `downloaded_files` rows for private keys go to the store.
  - **Routes:**
    - `POST /api/private/storages` adds a private storage.
    - `POST /api/storages/{id}/private` and `/public` make a storage private or public: they
      move the record, secrets, listing, rows and `.upnp.json`, then `VACUUM`, and keep it
      video-only.
    - The `pt=` token covers `/downloaded/file|tv|hls|segment|tracks|subtitle|thumb`.
  - **Leak filters** in the routes from 14.0: transfers, cast status, TMDB in-memory for private
    titles, log redaction at the 3 lines named.
- *Verify:*
  - **Leak suite:** make a storage private, then grep `config.json`, `secrets.json`,
    `library.db`, `storage/`, `tmdb_cache.json` and the log buffer for its label, path, a file
    name and its id: none.
  - **Per-route parity:** private id without a session == unknown id.
  - **Cast:** a `pt=` URL plays with no cookie and fails for another key.
- *Don't:* add a `private` column to existing tables (§10 "ask first"), or let `reconcile` see
  private storages.

**PR 4 · Watching, Home and downloading privately**
- *How this serves the goal:* what you watch and download from a private storage stays as
  private as the storage itself.
- *What to build:*
  - **Watch progress:** `PUT/DELETE /api/private/watch/{key}` (session only). `get_snapshot`
    callers (`library.py` route :45, `home.py:32,197`) merge the private watch entries when the
    session is live.
  - **Downloads:**
    - `DownloadItem.storage` (`api.ts:396` + the server model) and `DownloadJob.storage_id`.
    - `queue_download` targets that storage when it is private and the request has a session.
    - `GET /downloads` hides private jobs without a session.
- *Verify:*
  - Home with vs without a session.
  - The queue row is hidden from a second client.
  - A download in flight keeps going after lock, and its record lands in the store.
- *Don't:* write private progress to `watch_state`, even transiently.

**PR 5 · Front: unlock, lock, no trace** (`frontend/src/privateMode.ts`, `components/private/`)
- *How this serves the goal:* this is the user's whole interaction: Enter in Search, `/private`,
  the lock glyph, and a device that forgets everything on lock.
- *What to build:*
  - **Mode store:** `privateMode.ts`, a module store like `pageHeader.ts` `setBell`/`useBell`,
    with:
    - `usePrivateOpen()`, `tryUnlock(term)`, `lock()`;
    - a focus check on `/api/private/state` (there is no fetch wrapper to catch 401s);
    - a 30 min idle timer, held off by playback, and 5 min in the background (§3.3);
    - `pagehide` → leaving (§3.3).
  - **Enter interception, before the existing branches:**
    - `DesktopSearch.tsx:75` (before :77);
    - `DiscoverMenu` submit (`SourcePicker.tsx:216-223`);
    - a new Enter handler in `SearchBar.tsx`;
    - `/private` opens `PrivateSheet` (`ResponsiveModal` + `useModalBack`, `ConfirmDownloadModal.tsx:68`
      as the pattern) in Set, Enter or Change mode.
  - **`SearchView.tsx:315`:** write `q` only once the results are non-empty.
  - **`LockButton`** (L1, `GLASS_BUTTON`) goes in:
    - `AppShell.tsx:237-243` beside the search;
    - `PageHeader.tsx:172-173` trailing, shown on back pages too;
    - the default phone card at `AppShell.tsx:209`.
  - **F1:** no toast.
  - **Memory-only while unlocked:** `watchState.persist`, `storageChoice.setStorageChoice`,
    `deviceDownloads.recordDeviceCopy`, `useTmdb.persist` and `hydrateLibrary` skip private
    entries. On lock, drop them and `location.reload()`.
- *Verify:* vitest `src/privateMode.test.ts`:
  - Enter with the passphrase never calls `rememberSearch`, `navigate` or `patchParams`;
  - after lock, localStorage holds no private id or name;
  - `/private` opens the sheet.

  Then the Windows build, and the preview at 390×844 and 1440×900.
- *Don't:* add a toast, a banner or a coloured chrome state. Don't widen vitest to `.tsx`
  without fixing `ActivityBell.test.tsx` in the same PR.

**PR 6 · Front: private storages everywhere** (M2)
- *How this serves the goal:* once unlocked, you see and manage your private storages in the
  places storages already live.
- *What to build:*
  - **Switcher:** `StorageSwitcher.tsx` adds the "Unlocked" group between :76 and :77, reusing
    the divider at :77.
  - **Settings › Storage (`Storage.tsx`):**
    - a Private mode block before :517 (row look identical locked or unset; expanded: cards,
      *Add private storage* via `AddStorage`, *Change passphrase*, *Lock now*);
    - *Make private* and *Make public* in the `DiskCard` ⋯ menu (:191-210), with the confirm
      sheet from the mockup.
  - **Downloads:** a *Save to* choice in `ConfirmDownloadModal.tsx:146-159`, private mode only
    (radiogroup pattern `TransferPicker.tsx:131`).
- *Verify:* the preview on phone and desktop matches `.impeccable/mocks/private-mode/`, and the
  impeccable detector shows no new findings.
- *Don't:* mark private titles in Home, history or search (§3.7a, M2 is for storage lists only).

**PR 7 · Android: closing the app locks**
- *How this serves the goal:* on the phone, "closes the app" must really end the session.
- *What to build:* `MainActivity.kt`: `CookieManager.getInstance().removeSessionCookies(null)` in
  `onDestroy` (:449) and in a new `onStop` when `isFinishing`.
- *Verify:* sestudio-dev build (`test-android-as-sestudio-dev` memory): unlock, swipe the app
  away, reopen, and the lock glyph is gone.
- *Don't:* clear all cookies, or touch the release package.

> Since 2026-12-26 each private cast asks for the passphrase, and the `pt=` token is a one-cast
> pass: see [SPEC-private-cast](SPEC-private-cast.md), which wins over what follows.

**Casting is a must-have** (user, 2026-12-21: "I want also the capacity to cast"). A private
file casts like any other file, to all four targets the app supports:
- **LG / DLNA:** `/cast/dlna/play` → `/downloaded/tv` with `pt=`.
- **Chromecast:** `/cast/plan` → `/downloaded/hls` and `/segment` with `pt=` on every URL the
  playlist lists.
- **AirPlay:** same as Chromecast.
- **The TV station page:** `/?tv`, which only plays what it is cast.

While casting, the remote shows title, progress and tracks only on devices with a live session.
Others see "Something is playing" with transport controls and no title. The cast keeps playing
after the device that started it locks. Its token lives 12 h or until the cast session ends. The
cast-progress watch entry goes to the private store. PR 3 adds `/cast/tracks`, `/cast/live`,
`/media/options` and `/media/playhead` to its parity and token tests.

**PR 8 · Verify**
- *How this serves the goal:* proves the success criteria of §11 on a real setup, not only in
  unit tests.
- *What to build / check:*
  - Run the leak suite against a copy of a real config dir with two private storages.
  - Time Enter-to-glyph (< 500 ms).
  - Playwright headless on desktop and phone for the unlock, lock and idle flows.
  - `rg` for `logger.*(path|label|name)` near private code.
  - Confirm that a fresh install has `private.bin` and the key.
  - **Real cast:** on the cast test instance (memory `cast-testing-setup`: `D:\sestudio-cast-test`,
    LG OLED over DLNA, Freebox Player POP as Chromecast), unlock on the phone and cast a private
    file to each. Then lock the phone: playback continues, and a second device's remote shows no
    title.
- *Ask first:* anything run against the live server's config directory.
