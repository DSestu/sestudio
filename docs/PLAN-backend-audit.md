# Plan: backend audit fixes

**Primary goal:** the sestudio server can't be turned against its own machine by another device on the network, never loses or wipes the user's files or config, never hangs on a dead disk, share or yt-dlp, and answers library, music and storage requests fast on desktop and phone. The backend code is smaller and easier to change afterwards.

Source: four read-only audits (code health, performance, reliability, security), 2026-12-02. API login (audit batch 4) is out of scope.

Each phase is one PR, branched from `origin/main`. Waves: P1 ∥ P2 → P3 ∥ P4 → P5 → P6 → P7 → P8.

## Common rules for every phase

- Branch from `origin/main`, never from the local checkout's branch.
- Test env: `export UV_PROJECT_ENVIRONMENT=/tmp/venv-audit-<phase>; uv sync --all-extras; uv run pytest -m "not exclude_ci" tests`. Lint: `uvx pre-commit run --files <changed files>`.
- Every bug fix gets one test that fails before the fix (copy the named test's style).
- Stage explicit paths only; never `git add -A` (the checkout has an untracked `~/` holding a Chrome profile).
- No new dependencies. No changes under `frontend/` unless the phase says so.
- Conventional-commit titles (`fix:`, `perf:`, `refactor:`) in plain language describing what the user gets.

---

## Phase 0: Discovery (done)

**How this serves the primary goal:** each fix targets code that was re-read and confirmed, not an audit guess.

Facts the phases rely on:
- Starlette 1.0.0 / FastAPI 0.136.1. `TrustedHostMiddleware` can't match IP literals, so a custom `@app.middleware("http")` is needed (model: `web/forward.py` middleware, `ipaddress` use in `nearby.py:43`).
- The app is reached as `localhost`, `127.0.0.1`, LAN IPv4 (cast media URLs, `cast.py:262`), Tailscale `100.x`, and in tests as `testserver`. No hostname is hard-coded; users may type a machine or MagicDNS name.
- `GZipMiddleware` excludes only `text/event-stream`; it would compress media and ranges. Compress JSON/text only.
- `load_config()` has 63 callers; several mutate the returned object and then call `save_config`. A cache must return a deep copy and be invalidated on save and on mtime/size change.
- `/storages/check` is used by the frontend (`AddStorage.tsx:83`) and must stay.
- `downloaded.py:275` maps `storages.Invalid` to 404, and `music_queue._run` maps `StaleRev` to 409. A global 400 handler must keep both.
- Atomic-write models: `vault.py:36-44`, unique tmp name pattern at `downloaded.py:772`.

## Phase 1: Safety fixes (audit batch 1)

**How this serves the primary goal:** closes the cheapest paths from another device to running a program or deleting files, and stops two data-losing transfer and download bugs.

1. `station_browser`: accept only `chrome`, `msedge`, `chromium` (and empty/None) in `web/routes/settings.py:179`; reject anything else with 422. In `music/station.py:77-90`, never pass a user value as `executable_path`. Test: `tests/web/test_settings_route.py` (copy `test_put_settings_persists`).
2. Host check middleware in `web/app.py`. Allow IP literals (v4 and bracketed v6), `localhost`, `testserver`, `*.ts.net`, `*.local`, `socket.gethostname()` (case-insensitive, with and without its domain), plus the env var `SESTUDIO_ALLOWED_HOSTS` (comma list). Anything else gets 400. For `POST/PUT/PATCH/DELETE` also reject `Sec-Fetch-Site: cross-site` with 403. Server-to-server requests send no such header and pass. Tests in a new `tests/web/test_host_guard.py`: a rebinding Host is refused, an IP host passes, a cross-site POST is refused, a same-origin POST passes.
3. `transfers.py`: refuse a transfer item whose resolved source and target are the same file (`os.path.samefile` when both exist, else resolved-path equality). Wrap the worker loop body in `_run` with `try/except Exception`, marking the current job `failed` with the error and logging it. Stop and keep the source when a sidecar `_copy_one` returns False, and delete only the sidecars that were copied. Tests: `tests/test_transfers.py` (copy `test_move_deletes_only_after_the_copy_and_carries_the_metadata` and `test_cancel_and_clear`).
4. `downloader.py:190`: pass `"--"` before the URL and refuse URLs that aren't `http(s)://`. `downloader.py:247`: drop the 5 MB floor to 64 KB and keep the retry path. Test: `tests/test_download_command.py`.

## Phase 2: Config can't be wiped (audit batch 2)

**How this serves the primary goal:** one unreadable `config.json` can no longer erase storages, servers, keys and music libraries.

1. `config.py` `load_config`: on a parse failure, copy the file to `config.json.bad-<timestamp>`, log an error, and set a module flag. `save_config` refuses to write (logs, raises `RuntimeError`) while the flag is set and the original file still exists and still fails to parse.
2. Add a module `threading.RLock` held by `save_config`, plus an `update_config(fn)` helper (load, `fn(cfg)`, save under the lock). Switch `storage._edit` and the `servers.py` and `settings.py` load-mutate-save routes to it.
3. Add `write_json_atomic(path, obj, *, mode=None)` in `src/sestudio/util.py` (create the file if missing): unique tmp name (pid + thread id), write, flush + `os.fsync`, `os.replace`. Use it in `config.save_config`, `storage._keep`, `tmdb._save_cache`, `upnpfs.py:228`, `music/libraries.py:308`.
4. Tests: `tests/test_config.py` (copy `test_partial_config`): a corrupt file is not overwritten by a following save; concurrent `update_config` calls from two threads both persist.

## Phase 3: Fast performance wins (audit batch 3)

**How this serves the primary goal:** a sleeping disk no longer freezes every request, and phones get smaller, faster responses.

1. In `web/routes/downloaded.py`, make `get_downloaded_thumb` (~1401) and `share_file` (~1494) plain `def`. In the other seven async handlers and in `cast.py` `plan_cast` (~118) and `_variants_for` (~344), call `await asyncio.to_thread(_resolved, ...)` (pattern: `downloaded.py:400`). Do the same for the sync loop in `downloads.py` `check_downloads`.
2. GZip: a small middleware in `web/app.py` (or a `GZipMiddleware` subclass) that compresses only `application/json`, `text/html`, `text/css`, `application/javascript`, `text/javascript` and `image/svg+xml` above 1 KB, and never 206 responses or responses with `Content-Range`. Test: JSON is gzipped; a ranged media response is untouched.
3. `tmdb._save_cache`: debounce. Mark the cache dirty and flush at most every 5 s from a timer thread, plus at shutdown (lifespan) and via `atexit`. Test in `tests/web/test_tmdb.py`.
4. `load_config`: cache keyed on `(path, st_mtime_ns, st_size)`, returning `copy.deepcopy`; `save_config` clears it. Tests: an edit on disk is seen; mutating a returned object doesn't leak.
5. `post_downloads` (`downloads.py:195`): first dedupe items by target path, then resolve with `asyncio.gather` under `asyncio.Semaphore(4)`. Keep the existing "already downloading" check correct, with a test that two identical items in one request queue once.

## Phase 4: No more hangs or stuck states (audit batch 5)

**How this serves the primary goal:** a dead share, Tailscale peer, ffmpeg or yt-dlp fails cleanly instead of freezing a queue forever, and a restart leaves nothing stuck.

1. `remotefs.py:371` and `:429`: `read=60` (and `write=60`) instead of `None`. In `transfers._copy_one`, fail the item if no bytes move for 120 s.
2. `downloader.py:194-222`: a watcher thread polls `cancel_event` and an inactivity deadline (no output for 10 min). On either, kill the process tree: `taskkill /T /F /PID` on Windows; a new session plus `os.killpg` on POSIX (`start_new_session=True`). `wait(timeout=10)`, then `kill()`. Close the process in `finally`.
3. Add `timeout=` to every ffmpeg `subprocess.run` in `music/analysis.py:63,182`, `mixer.py:96` and `genres.py:259` (scale with track duration; a floor of 300 s). Add a watchdog kill for the `Popen` loop at `analysis.py:145`. In `music/runner.py`, reset `_running` in a `finally`, and give each library pass in `_loop` its own `try/except`.
4. `web/worker.py` `_set_status`: never overwrite `cancelled`, and set `finished_at` on cancel.
5. Startup: in the lifespan, reset `watcher_events` rows with `download_state` `queued`/`downloading` whose job isn't in the store to `error` (a new `library` function modelled on `watcher_set_event_download`, `library.py:947`). Sweep stale `.*.<id>.part` files older than 1 h in storage destinations. On shutdown, signal cancel to running download jobs, kill their processes and shut the pool down.
6. Tests: `tests/web/test_worker.py` (cancel can't flip back), `tests/test_transfers.py` (stall fails the item), `tests/web/test_watchers.py` (reconcile), `tests/test_download_command.py` (cancel kills a silent process), `tests/test_music_analysis.py` (`_running` resets).

## Phase 5: Heavier performance work (audit batch 6)

**How this serves the primary goal:** restarts don't re-probe every track, storage checks don't serialize requests, and Fits/Bridge hovers stay fast.

1. Audio tags ride on the persisted listing. Add `genre` to `DownloadedFile`. In `_describe_audio` (`downloaded.py:305`), reuse the previous entry from `storage._kept` / `_lists[id]["files"]` when path, size and mtime match, and only run ffmpeg on new or changed files. Seed `_audio_infos`/`_audio_genres` from it.
2. Single-flight `downloaded.scan` for local storage: one scanner thread, and concurrent callers wait on it or reuse the stale result (model: `storage.files_of` scan-thread guard, `storage.py:~718-730`).
3. Run storage state checks in parallel: an `online_many(storages)` helper using a `ThreadPoolExecutor`, used in `music/libraries.py:188 folder_roots`, `web/routes/health.py _storages` and `web/routes/storages.py:95`.
4. `music/store.py`: cache `_spellings()` behind a generation counter bumped by every store write, and let `get()` reuse it. Compute it once per `web/routes/music.py _pool` and `music_flows._pool` call.
5. Tests: second scan after "restart" (clear in-memory caches) runs no ffmpeg (patch `subprocess.run` to count); two concurrent scans do one walk; `online_many` with a slow fake probe takes ~1× not N×.

## Phase 6: Cleanup, part A (audit batch 7)

**How this serves the primary goal:** less code to read and fewer copies to keep in sync, so later fixes are safer.

1. Delete `downloader.download_many` (and imports only it used), `mixes.mix_delete`, `builder.fix_set`/`FIX_STEPS` and its test. Delete routes `POST /music/analysis/renormalise`, `GET /music/analysis/unsure` (plus `store.unsure` if unused), `POST /music/proximity/bridge-path` (plus `proximity.bridge_path` if unused), `GET /music/proximity/join` (keep `proximity.join`), and `GET /notifications/unread`, with their test assertions. Keep `/storages/check`.
2. One `Invalid(ValueError)` base in `src/sestudio/errors.py`; the five domain classes subclass it. Register an `app.exception_handler(Invalid)` → 400. Delete the `_run` wrappers in `storages.py`, `music_libraries.py`, `music_playlists.py` and `music_flows.py`. Keep `music_queue._run` (409) and the 404 mapping at `routes/downloaded.py:275`.
3. One cached `_ffmpeg_report(file)` in `downloaded.py`, keyed `(media_input, size, mtime)`, feeding `tracks_of`, `duration_of` and `audio_info`, plus one `_seconds(match)` helper.
4. `library.tx()` (lock + connect + commit, rollback on error) and `library.read()` context managers; switch `music/store.py`, `mixes.py`, `playlists.py` and `queue.py` to them.

## Phase 7: Cleanup, part B: module splits

**How this serves the primary goal:** the 2.3k- and 1.5k-line files that every media change touches become modules with one job each.

1. Move the TV pipe out of `web/routes/downloaded.py` into `web/tv.py` and the HLS build scheduler into `web/hls.py`. Repoint imports (`cast.py` uses `downloaded_route.tv_sent`).
2. Move the HLS encode core of `downloaded.py` (`h264_encoder` … `stream_drawn`, plus cache pruning) to `hls_encode.py`, and the `tv_*` and thumbnail code to `tv_encode.py`. `downloaded.py` keeps scan/describe/probe. Pure moves: no behaviour change, and tests import from the new places.
3. Move the `watcher_*` functions from `library.py` to `watchers/store.py`, using `library.tx()`.

## Phase 8: Verify and release

**How this serves the primary goal:** proves the fixes hold together on `main` and ships them as a version.

1. On `origin/main`: full `uv run pytest -m "not exclude_ci" tests` and `uvx pre-commit run --all-files`.
2. Grep guards: no `read=None` in `remotefs.py`; no `executable_path=` fed from config; no `ffmpeg` `subprocess.run` without `timeout=` in `music/`; no `_run(` wrapper left except `music_queue`.
3. Merge the release-please `chore: release x.y.z` PR once its checks pass, then confirm the GitHub release exists.
