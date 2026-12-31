# Spec delta: browse folders only, folder seasons, shuffle — V1

Status: approved (2026-12-21), including F and S

## Objective

You can mark any video storage **Browse folders only**. sestudio then never scans it, never
matches its files on TMDB, and shows it as plain folders you open one at a time. It is asked
for every storage, and private storages benefit most: there is no listing to keep in
`private.bin`, and no title of a private file ever reaches TMDB.

It also adds two things that work on **every** storage, browse-only or not:

- **Folder as a season.** Any folder plays as one season: its videos in name order, with Up
  next and autoplay.
- **Shuffle.** Any season, a folder season included, plays in a random order.

## Current behaviour

- Every video storage is walked in full (`downloaded._scan_uncached`). Its listing is kept on
  disk (`storage/<id>.json`, or `private.bin` for private storages) and refreshed every 60 s
  (10 s for `local`).
- Titles are grouped from folder names. When TMDB is configured, posters and ratings are looked
  up (`DownloadedLibrary.tsx` `useTitlesMeta`).
- The Tree view (`downloadedFolders.ts` `buildFolders`) is rebuilt from that full listing, not
  browsed on demand.
- See SPEC-storage §8 and SPEC-private-mode §14.

## Stories

**B1. Turn it on.** In Settings › Storage, a storage card's ⋯ menu has *Browse folders only*,
a checkmark item. When adding a storage, the same choice is a checkbox. For a private storage
it is ticked by default.

**B2. Open the storage.** In Media, picking that storage in the switcher shows its top folder.
Each row is a folder or a video file, with its name as it is on disk, its size and date. There
are no posters and no grouping into titles.

**B3. Go in and out.** Tapping a folder lists that folder only, fetched when you tap it. A
breadcrumb goes back up, and phone back goes up one level.

**B4. Play, cast, resume.** Tapping a file plays it, and casting works like any other file (a
private one uses its `pt` link). A file I stopped half way shows a progress line on its row and
offers *Resume*.

**B5. Manage a file.** The row's ⋯ menu offers what other files offer: download to this device,
copy or move, delete.

**B6. It stays out of the rest.** Its files are not in the Library titles, Home rows, Recently
added, or Downloaded search. The "All storages" view shows a row "*Label* · folders only" that
opens it.

**B7. Away.** If the storage is offline, opening it says so. There is no old listing to fall
back on.

**B8. Turn it off.** Unticking it makes the storage a normal one again: scanned on the next
visit, titles grouped, TMDB as configured.

**F1. Play a folder.** A folder row (Tree view of any storage, or a browse-only folder) has
*Play* and *Shuffle*. *Play* opens the watch page on the folder's first video, with the
folder's videos as the episode list, numbered 1 to N in name order.

**F2. Big folders.** A folder of 300 files plays the same way. The episode list scrolls, and
Up next and autoplay go to the next file.

**F3. Subfolders.** *Play* takes only the folder's own videos: one directory listing, the
same cost as opening the folder, however much sits below it. Each subfolder plays as its own
season from its own row. A folder with no videos of its own shows no *Play*.

**F4. Resume a folder.** Reopening a folder I played offers *Resume* on the file I stopped in.

**S1. Shuffle on.** The watch page's episode list has a shuffle toggle beside Autoplay. With
it on, Up next and autoplay pick a random unplayed episode, and each episode plays once until
all have played.

**S2. Shuffle anywhere.** It works for scraped seasons, downloaded titles and folder seasons,
in the browser and on a cast (TV and Chromecast). The cast queue follows the same order.

**S3. Shuffle stays.** The toggle is remembered per device. Turning it off goes back to the
next episode in order after the current one.

## Decisions (defaults; change here if wrong)

- **Setting.** `browse_only: bool` on the storage dict. In `config.json` for public storages,
  in `private.bin` for private ones. Default false, except a new private storage defaults to
  true. Editable through `PATCH /api/storages/{id}`.
- **Kinds.** Allowed on folder, FTP, SFTP and SMB storages (they can list a directory today).
  Not offered for another sestudio, a UPnP server or a bridged share in V1.
- **No scan.** `storage.files_of` returns `[]` for it, `_keep` writes nothing, and turning it
  on deletes the kept listing. `downloaded_files` records stay (they belong to downloads).
- **Browse route.** `GET /api/storages/{id}/browse?path=` returns
  `{folders: [name], files: [{name, size, mtime, path}]}` for one directory: video files only,
  hidden names skipped, sorted by name.
  - It uses the same path guard as `transfers.folders`.
  - A private storage follows the session rules of SPEC-private-mode §3.5.
  - An offline storage answers 409 "offline".
- **No TMDB.** The browse view requests no metadata. Nothing from a browse-only storage is
  sent to TMDB.
- **Playing.** Files play through the existing `/api/downloaded/file|hls|tv` routes with
  `path` and `storage`.
- **Watch progress.** Keyed per file as `file|<storage_id>|<path>`, instead of the
  series/season/episode key, since there are no titles. A private storage's entries go to the
  private store (SPEC-private-mode PR 4 path).
- **Folder season.** A stand-in page URL `folder:<storage>|<path>`, beside today's
  `downloaded:<series>|<season>`.
  - A new route `GET /api/downloaded/folder-season?storage=&path=` returns the same shape as
    `/downloaded/season`: one episode per video file, numbered in natural name order
    (`2` before `10`), titled by file name.
  - Played from Media's Files, it takes the order the folder is listed in there. The order
    is part of the address (`folder:<storage>,-added|<path>`, `-` when flipped), and the
    client numbers the videos by it (`folderOrder.ts`). Last watched is the exception: it
    plays by name, since playing a video would move it.
  - Continue Watching and the TV open it at a file, not at a number, which moves.
  - It lists that one folder, not what is below it, and only when *Play* is pressed. That
    holds in browse-only mode too: no walk, no background scan.
  - Watch progress for a folder season is kept per file (the same key as browse rows), so
    adding a file to the folder doesn't move anyone's progress.
  - A browse-only file opened from its row plays as the folder season of its own folder,
    starting at that file.
- **Shuffle.** Client side only.
  - The order is a random permutation drawn when shuffle turns on or a season opens. It is
    kept for the session in memory (not localStorage while private mode is open).
  - Watched episodes are skipped first; once all are watched it plays the rest.
  - The setting `video.shuffle` sits in localStorage next to `video.autoplay`.
  - The cast queue (`castQueue.ts`) takes the shuffled order, so the TV follows it.
- **Phone and desktop.** The same list:
  - Desktop shows it in the Media content area, with the breadcrumb under the header.
  - Phone shows a full-width list, with the breadcrumb as the page header's back and title.
  - Mockups come before code.

## Success criteria

1. A browse-only storage with 10,000 files is never walked. A server log of a visit shows only
   the directories that were opened, and no `storage/<id>.json` exists for it.
2. Opening a folder of 500 entries answers in under 300 ms on a local disk.
3. No TMDB request is made while browsing it. A test records zero TMDB calls.
4. Library titles, Home and Downloaded search hold none of its files.
5. Play, cast (including a private file through `pt`), resume, download to device, copy or
   move, and delete all work from a browse row.
6. Unticking it restores the old behaviour on the next visit.
7. A folder of 300 videos plays as one season. Autoplay goes 1 → 2 → … in natural order, and
   adding a file doesn't change the progress kept for the others.
8. With shuffle on, 20 autoplays in a 20-episode season play 20 different episodes, in the
   browser and on a cast.

## Boundaries

- Inherits SPEC-private-mode §10 and SPEC-storage boundaries.
- **Never** cache a browse-only listing on disk, and never call TMDB for it.

## Out of scope (deferred)

- Search inside a browse-only storage: it would need the scan this mode avoids.
- Thumbnails or stills on browse rows: possible later from the existing thumb route, if wanted.
- Remote sestudio, UPnP and bridged shares in browse-only mode.
- Playing a folder together with everything below it: it needs a walk of the whole tree,
  slow on big shares. Could come later as an explicit *Play all inside* with a progress line.

## Settled

- **Q1.** Private storages are browse-only by default, and can be turned off (user, 2026-12-21).
- **Q2.** Progress per file is accepted (user, 2026-12-21).
- **Q3.** A folder season is the folder's own files only, so *Play* never walks a big tree
  (user worried about time on large folders, 2026-12-21).
- **Q4.** Shuffle plays unwatched episodes first (user, 2026-12-21).
- **Mockups** (`.impeccable/mocks/browse-only/index.html`), user picked "both" (2026-12-21):
  - **P1 + P2:** a folder row shows Play and Shuffle icons on hover (desktop) *and* has
    *Play as one season* / *Shuffle* at the top of its ⋯ menu. Phone: the ⋯ sheet leads with
    them; a browse-only folder's header card has Play N and Shuffle buttons.
  - **S-a + S-b:** the shuffle toggle sits beside "Autoplay next" in the Playback panel
    (desktop) and Playback sheet (phone), *and* as a button on the episodes rail under Next.
    Both drive the same `video.shuffle` setting.
  - **Copies:** a folder season keeps every file, `.ia` and plain copies alike: one episode per
    file, no de-duplication.

## Build plan

**Primary goal.** A storage can be opened folder by folder with no scan and no TMDB. Any
folder plays as one season. Any season plays shuffled, in the browser and on the TV.

### Phase 0: discovery (done 2026-12-21)

**Allowed APIs (server, `src/sestudio`):**
- Storage edits
  - `storage._edit(id, change, private)` (`storage.py:263`), with `rename` / `set_roles` as patterns.
  - `PATCH /api/storages/{id}` is `edit_storage` (`web/routes/storages.py:208`), body `StorageEdit` (`:69`).
  - `config._clean_storage` (`config.py:337`) keeps unknown keys.
- Adding a storage: `NewStorage` (`storages.py:30`), `add_storage_row`, `POST /api/private/storages` (`routes/private.py:79`).
- Scanning
  - `storage.files_of(s)` (`storage.py:883`), `_keep` (`:807`), `_forget(id)` (`:923`).
  - `downloaded.video_storages` (`routes/downloaded.py:62`), `_scanned` (`:81`), `_listing` (`:99`).
  - `share_listing` (`downloaded.py:940`) is another reader of `files_of`.
- Listing one folder
  - `transfers.folders(id, rel, private)` (`transfers.py:262`): path guard, FOLDER via `downloaded.resolve`, NETWORK via `remotefs.top(s).joinpath`.
  - `RemoteFile.iterdir()` / `.stat()` (`remotefs.py:186/175`) return size and mtime with no extra round trip.
  - `_VIDEO_SUFFIXES` (`downloaded.py:63`).
- Seasons and playback
  - `downloaded_season` (`routes/downloaded.py:188`): the payload shape to copy.
  - `media_key`, `media_gate` (`:252/:276`).
  - Play routes `/downloaded/file|tv|hls` take `path` + `storage`.
- TMDB is never called by the server for files. Matching is client-side: `useTitlesMeta`, which calls `/api/tmdb/enrich`.

**Allowed APIs (front, `frontend/src`):**
- Downloaded library and storage choice
  - `DownloadedTree.tsx`: `Folder` `:46`, folder `<summary>` with `TransferMenu` `:68-101`, file rows `:110-151`.
  - `downloadedFolders.ts`: `buildFolders`, `sortedChildren` (natural order).
  - `DownloadedLibrary.tsx:105`, layout branches `:463/:473`.
  - `storageChoice.ts`: `useStorageChoice`, `setStorageChoice`, `onStorage`.
  - `StorageSwitcher.tsx:32`.
- Settings
  - `views/settings/Storage.tsx`: ⋯ toggle item pattern at `:200-204`, `storagesApi.edit`.
  - `AddStorage.tsx`: checkbox `:247-250`, `submit` `:143-172`.
  - `api.ts`: `StorageInfo` `:1145`, `storagesApi.edit` `:1288`, `getSeason` stand-in branch `:916`, `downloadedPageUrl` `:908`.
- Watch page
  - `WatchView.tsx`: `toPlayable` `:481`, `playlist` `:505`, `nextEp = playlist[index+1]` `:515`, `advance` `:518`, `autoplayToggle` `:1062`, `playbackControls` `:1115` (desktop `:1470`, phone sheet `:1558`).
  - `PlaylistRail.tsx`: Playing/Next `:89-103`.
- Cast and watch state
  - `castQueue.ts`: `startCastQueue`, `castEnded` (`index + 1`). Its only caller is `OutputSwitcher.tsx:264`.
  - `watchState.ts`: `watchKey` `:54`, `keyOf` `:58`, `saveProgress`, `setWatched`, the `privateOpenNow` guard in `persist`.
- Shuffle: `shuffled<T>()` in `components/music/adding.ts:43` (Fisher–Yates).

**Anti-patterns:**
- Do not invent a server TMDB path to switch off.
- Do not write a new shuffle; reuse `shuffled`.
- No localStorage writes for private data while private mode is open. The `video.shuffle` preference is not private data.
- Do not walk subfolders for a folder season (Q3).
- Do not de-duplicate `.ia` copies.
- `WatchView`'s Autoplay is not persisted today. Leave it as it is; only Shuffle persists.

### PR 1: server, browse-only storages (B1, B6, B7, B8)
*How this serves the goal:* it stops the scan and gives the client the one-folder listing it browses with.

**What to implement**
- `browse_only` setting
  - Add it to `StorageEdit` and `NewStorage`.
  - Add `storage.set_browse_only(id, on, private)` modelled on `rename`. Turning it on calls `_forget(id)` and drops `st["listings"][id]` for a private id.
  - A new private storage gets `browse_only: True` unless the body says otherwise.
- Skip browse-only storages in `video_storages` (and so in `_scanned`, `_listing`, `share_listing`), and make `files_of` return `[]` for them as a backstop.
- `transfers.browse(id, rel, private) -> {"folders": [...], "files": [{name, size, mtime, path}]}`.
  - Copy the guard and kinds from `transfers.folders`.
  - Keep video suffixes only, skip dot-names, sort naturally.
  - Offline raises `Invalid`, which becomes 409 "offline".
- Route `GET /api/storages/{id}/browse?path=`, copied from `list_folders` with the same session rules.

**Tests** (copy fixtures from `tests/web/test_private_storages.py`, `test_storages_route.py`, `tests/test_transfers.py`)
- PATCH toggles the flag.
- No `storage/<id>.json` is written, and the file is deleted when the flag is turned on.
- `/api/downloaded` holds no files from the storage.
- Browse lists one level only.
- `..` is refused.
- A private id without a session answers like an unknown id.
- Unticking scans again.

**Verify:** `uv run pytest -q --deselect tests/web/test_music_station.py::test_a_real_browser_delivers_pictures`, plus ruff.

### PR 2: server, folder seasons (F1–F3)
*How this serves the goal:* any folder becomes an episode list the watch page already knows how to play.

**What to implement**
- `GET /api/downloaded/folder-season?storage=&path=` returns `downloaded_season`'s shape.
  - Episodes are the folder's own videos, from `transfers.browse`, numbered 1..N in natural name order, titled by file stem.
  - Each episode carries a `path` (the file's path in its storage), so the client pairs files without `fileFor`.
  - `.ia` and plain copies each become an episode.
- It works on any storage kind `transfers.browse` supports, browse-only or not.

**Tests:** natural order (`2` before `10`), subfolders ignored, a folder with no videos answers 404, the private session rule, and a 300-file folder.

### PR 3: front, browse-only setting and browse view (B1–B8, scenes 1–2)
*How this serves the goal:* it is the visible half of "open a storage folder by folder".

**What to implement**
- `api.ts`: `StorageInfo.browse_only?`, `storagesApi.edit({browse_only})`, `browseFolder(id, path)`.
- Settings ⋯: add a *Browse folders only* checkmark item, using the toggle pattern at `Storage.tsx:200`. Show a `Folders only` tag and "Not scanned".
- `AddStorage`: a checkbox, ticked when `priv`.
- A new `components/downloaded/FolderBrowse.tsx`.
  - `DownloadedLibrary` renders it instead of the title tools when the chosen storage is `browse_only`.
  - Breadcrumb; folders open in place; phone back pops one level (history state).
  - File rows show size and date, a progress line, Resume, and a ⋯ with download to device, copy or move, and delete (reuse `TransferMenu` and the existing delete).
- Offline message.
- `StorageSwitcher`: the row reads "· folders only". In "All storages" it is one row that opens the browse view.
- No `useTitlesMeta` call for it.

**Verify:** `npm run build` via `cmd.exe`, `npx vitest run`, eslint. Playwright desktop and phone shots against a scratch server.

### PR 4: front, folder seasons with P1 + P2 (F1–F4, scene 3)
*How this serves the goal:* one click turns a folder into a season with Up next and autoplay.

**What to implement**
- `api.ts`: `folderPageUrl(storage, path)` builds `folder:<storage>|<path>`. `getSeason` gets a branch beside `DOWNLOADED_SOURCE` that calls `/downloaded/folder-season`. Add a `FOLDER_SOURCE` constant.
- `App.tsx`: `openFolderSeason(storage, path, {shuffle, file?})` navigates to `watch` with `src=folder`.
- `WatchView.toPlayable`: for folder seasons, play `episode.path` on its storage.
- Watch progress is per file: an optional `PlayableEpisode.file_key` = `file|<storage>|<path>`, which `keyOf` prefers. The watch entry keeps the folder name as `series_name` for display.
- `DownloadedTree` folder rows
  - P1: hover icons Play and Shuffle before `TransferMenu`, only when the folder has its own videos.
  - P2: *Play as one season* and *Shuffle* at the top of the row's ⋯.
  - Phone: the ⋯ sheet leads with both.
- `FolderBrowse` header: Play N and Shuffle. A file row opens its folder season at that file.

**Tests:** `watchState.test.ts`-style test of `file_key` (adding a file keeps other files' progress); `getSeason` folder branch.

### PR 5: front, shuffle with S-a + S-b (S1–S3, scene 4)
*How this serves the goal:* any season, a folder season included, plays in a random order everywhere.

**What to implement**
- `shuffleOrder.ts` (pure)
  - `shuffleOrder(episodes, watchedOf, current)` returns indices: unwatched first, each group passed through `shuffled()`, the current episode first.
  - `nextInOrder(order, index)`.
- `useShuffle()` persists `video.shuffle` in localStorage, like `useVideoNext`.
- `WatchView`
  - The order is drawn when a season opens or shuffle turns on, and held in memory.
  - `nextEp` comes from it when shuffle is on, otherwise `index + 1`.
  - S-a: a Shuffle toggle beside `autoplayToggle` in `playbackControls`, on desktop and in the phone sheet, with "unwatched first · N left".
  - S-b: a shuffle button under Next in `PlaylistRail`. The dot grid outlines the shuffled next pick.
- Cast: `OutputSwitcher` passes `episodes` already in shuffled order to `startCastQueue`, so `castEnded` (`index + 1`) follows it and `castQueue.ts` stays as it is.
- Shuffle off: Next becomes `index + 1` in name order.

**Tests:** `shuffleOrder.test.ts`
- 20 episodes give 20 distinct picks.
- Unwatched come first.
- Current comes first.
- Once all are watched, it plays the rest.

### PR 6: verify (success criteria 1–8)
*How this serves the goal:* it proves the three features on real files before the live server gets them.

- Scratch server (temp config, port 18090).
  - A browse-only folder of 10,000 dummy files: no `storage/<id>.json`, the server log shows only the opened directories, and zero `/api/tmdb/enrich` calls (Playwright request log).
  - A 500-entry folder opens in under 300 ms.
- Play a 300-file folder season. Autoplay order and added-file progress (criterion 7). Shuffle 20 autoplays (criterion 8).
- Phone and desktop Playwright shots of scenes 1–4.
- Cast with shuffle, on the cast test instance only with the user's OK (it plays on the household TV).
- Grep for anti-patterns:
  - no new Fisher–Yates
  - no `localStorage.setItem` for private data under `privateOpenNow`
  - no `files_of` call that skips the browse-only check
