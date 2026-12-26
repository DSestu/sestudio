# Spec: Media, for watching and for managing files — V1

Status: approved (2026-12-26). Plan: [PLAN-media.md](PLAN-media.md). The decisions marked
**(default)** were proposed with it: change them here if wrong.

## 1. Objective

Media does two jobs equally well: choosing something to watch, and managing the files. Today it
does neither, because:

- **It opens on a false answer.** With a cold disk the page says "Nothing downloaded yet" for up
  to 14 s, then moves its content around.
- **It misreads the files.** Numbered episodes are listed as films, and raw release names are sent
  to TMDB, which knows about 25% of them. The four layouts are ways to live with that.

Media gets two modes, **Watch | Files**, in place of the Collection and Queue tabs. Private
libraries get the same two modes with no TMDB: their pictures are frames of the videos.

## 2. Stories

**Watch**
- **W1.** I continue a show at the next episode in one tap.
- **W2.** I browse what I own and have not seen.
- **W3.** I type a few letters and find a title, whatever its file is called.
- **W4.** I pick the language or the AI-frames version of an episode.
- **W5.** Recordings and rare files are as easy to find as known films.

**Files**
- **M1.** I find the biggest files, the extra versions and what I have watched, and delete them
  together: one summary to confirm, and only if *Allow file deletion* is on.
- **M2.** I copy or move a show to another storage and follow it.
- **M3.** I check a download, play it when it is done, retry it if it failed.
- **M4.** I tell Media once what a wrong or unknown title is.
- **M5.** I walk folders, sort what is inside them, and play from there.

**Both**
- **B1.** The library shows at once, even when the disk sleeps.
- **B2.** I go from a title to its files and back without losing my place.
- **B3.** I choose one storage or all of them, and see which are offline.

**Private**
- **P1.** Unlocked, a private library has the same Watch and Files modes.
- **P2.** Nothing about it is sent to TMDB.
- **P3.** Each video's picture is a frame taken one third into it, made once and kept.

## 3. Listing (B1)

- `GET /api/downloaded` answers at once from the last listing, for `local` too. Other storages
  already work this way (`storage.files_of`). The walk runs in the background, one at a time.
- The body stays a list. A header, `X-Listing: checking | fresh`, says whether a walk is running.
  While it is `checking`, the client asks again every 2 s and the switcher shows "checking for
  new files".
- A download, copy, move or delete changes the kept listing directly, so a deleted file never
  comes back on screen while the walk runs.
- "Nothing here yet" shows only when the listing is `fresh` and empty. On the very first run there
  is no listing to show, and the page says "Reading your files".
- New files join the page without moving what is already in view.

## 4. Identification (W2, W3, W5, M4), public storages only

The server names the files. The page stops asking TMDB for each title (about 1,100 requests a
visit today).

1. **Clean the name.** Drop site tags, resolution, codec, source, language and group. Keep the
   year. The file name stays visible in Files.
2. **Recognise numbered folders.** A folder of numbered files is one show. When its parent only
   holds such folders ("Saga 01", "Saga 02"), the parent is the show and they are its parts.
3. **Ask TMDB once per title,** in the background, 4 at a time. The answer is kept in
   `library.db`, misses included. A miss is asked again after 30 days, or when its name changes.
4. **Accept only a sure match.** The cleaned name must equal the French or original title, and the
   year must be within 1 when the file has one. Anything else is *Not identified*. A miss is
   better than a wrong poster. `tmdb.enrich`'s fallback to the first result is not used here.
5. **The user's answer wins (M4).** *Wrong title? Fix it* offers a TMDB search, *Keep as its own
   show*, or *Separate videos*. It is stored for the folder, or for the file when it is alone,
   and covers files added to that folder later. A walk never overwrites it.

Each title in `GET /api/downloaded` gains `meta` (title, year, poster, rating, genres; `null` when
not identified) and `kind`: `show`, `film` or `other`.

**Watch progress must survive.** Progress is keyed by series, season and number, and regrouping
changes those. Each regrouped file carries `was`, its former key. Progress is read from the new
key, then from `was`; it is written to the new key. Nothing is rewritten in bulk.

## 5. Pictures and lengths (P3, sort by Length)

**One rule for every still, public or private: the frame at one third of the video.** It replaces
the frame at 2 minutes. When the length is unknown, the still falls back to 2 minutes, then 5 s,
as today.

Tried on 24 files of the public library (4 at a time, 2026-12-26): 24 usable frames, none black,
about 9 KB each. Reading the length took 0.5 s and the frame 0.8 s (medians); the slowest was 6 s,
on a 4K file.

- Stills are made on demand for what is on screen, by the existing pool of 4, and kept in
  `thumbs/`. The key gains a version, so the rule change makes new ones.
- On the first start after the update, the old `thumbs/` files are deleted once. They are a cache,
  and nothing else is kept there.
- **Lengths** are read by the same probe and kept in `library.db` under the still's own key
  (`cache_key`), so a private path is never written in clear.
- The whole library's lengths are read once in the background, 2 at a time, and only while nothing
  plays, encodes or downloads. A browse-only storage has no such pass: only the open folder's
  files are read.
- A show's or a folder's picture is the still of the episode to watch next, else of its first
  video.

## 6. Watch mode (W1–W5): Shelves

- **Shelves, in order:** Continue, Shows, Films, Recordings and other videos. An empty shelf is
  not shown. *See all* opens that shelf as a wall, with the sort menu.
- **Continue** plays the next unwatched episode, or resumes the one in progress. One tap starts
  it. Today a title opened from disk starts at its first file (`WatchView.tsx:281`); that is
  fixed for every entry point.
- **Shows and Films** use 2:3 posters. **Recordings** and anything unidentified use 16:9 stills
  with their cleaned name, in the shelf that fits their kind.
- **Find** matches the title, the original title, the cleaned name and the file name, ignoring
  accents and case. Results replace the shelves as you type.
- **Filters:** *Not watched yet*, and Genre. On phone both are behind *Filter*.
- **A title** opens a sheet: seasons, one row per episode, one chip per version (W4), then Copy,
  Move and Delete. *Show in Files* opens its folder (B2), and Back returns to the same place.

## 7. Files mode (M1–M5): List

- **Views:** Folders, Largest, Extra versions, Watched, Not identified, Downloads. A side list on
  desktop, a menu on phone. Largest lists files across all folders.
- **Extra versions** lists episodes and films held in more than one file. Files count as versions
  of one another only when their lengths are within 5%: wrongly numbered episodes share a number,
  not a length. Nothing is ticked in advance.
- **A row** shows the picture, the title with its file name under it, and its size. A tap on a
  folder opens it. A tap on a file plays it, with its folder as the season (SPEC-browse-only).
- **Selecting:** checkboxes on desktop, *Select* or a long press on phone. The bar then shows the
  count, the size, *Copy to…*, *Move to…* and *Delete…*. Copy and Move use the existing
  `TransferMenu`.
- **Delete** shows one summary: how many files, the space freed, one line per item with what is
  not watched yet, and "The files cannot be brought back". It is absent when *Allow file deletion*
  is off, and the server refuses it too.
- `POST /api/downloaded/delete` takes `{items: [{storage, path}]}` and answers per file. If some
  fail, the others are still deleted and the page lists the failures with *Retry*.
- **Downloads** holds what Queue held: downloads, copies and moves, with Play, Retry, Cancel and
  *Clear finished*. `?tab=queue` and the notification links open it.

### Sorting (M5)

| Mode | First | Rows without a value |
|---|---|---|
| Name | A to Z, 2 before 10 | none |
| Date added | newest | none |
| Size | largest | none |
| Length | longest | last |
| Last watched | watched longest ago | last |

- Works in every folder and every view. Desktop: column titles and the sort button. Phone: the
  sort button. Choosing the active mode again reverses it.
- Subfolders stay above files, and both follow the mode. A folder counts the size and length of
  everything in it, its newest date, and its latest watch. In a browse-only storage a folder's
  totals are unknown, so folders there sort by name.
- One choice for all folders, remembered on the device. Until one is made, the top list opens by
  Size and folders open by Name.
- While the lengths of a folder are being read, the header says "Reading lengths, 120 of 644". The
  list is sorted again once, when they are all in.
- "Date added" is the file's own date. A copied file can carry an older one.

### Cards (added 2026-12-26, direction C "Fits the folder")

The same rows as the list, shown as pictures. Sorting, Find, selecting and the ⋯ menu are unchanged.

- **Switch:** *List* and *Cards*, beside the sort button; on phone, one 44 px button that shows the
  other of the two. One choice for all folders, remembered on the device. List until one is made.
- **Where:** Folders, Largest, Watched and Not identified. Extra versions and Downloads stay lists:
  one is for comparing, the other shows progress.
- **Folders** come first, as tiles of three pictures: the posters of up to three different titles
  inside, in name order, then frames of its files to fill. A folder of one title shows its poster and
  one wide frame. A folder nobody has read inside of (browse-only) shows none.
- **A folder looks like one** (added 2026-12-26, direction A "Real folder shape"): a tab, a back and
  a front in a blue of the theme, with the pictures standing between them. The tile keeps its size.
  In the list, a small folder with the poster standing in it takes the poster's place. Videos stay
  plain pictures, so the shape alone says what opens and what plays.
- **Files** all take one shape in a folder: 2:3 posters when more than half are films and at least
  one has a poster, else 16:9 frames. A film without a poster shows its own frame, cropped.
- **Text:** the name on two lines at most, then the size; a folder also says what it holds, and has
  the size bar when the list is of folders only. Sorted by Date added or Last watched, a card says
  that date too. The length sits on the picture, with a tick when watched and a bar when under way.
- **Across:** tiles 2 on phone and from 235 px on desktop; posters 3 and from 150 px; frames 2 and
  from 210 px.
- **Acting:** a tap opens or plays, as in the list. Desktop shows the checkbox and the play button
  on hover and on keyboard focus. On phone, a long press or *Select* shows the checkboxes.
- **Private libraries** show frames only, folders included: no poster, nothing asked of TMDB.
- Only the cards on screen are in the page, and only they ask for a frame. A frame not made yet
  leaves the plain card, and content never waits for it.

Tests: which shape a folder takes, and which pictures a tile shows (one title, several, none,
private). In the browser, on both sizes: under 3,000 DOM nodes with 644 files, a sort under 100 ms,
the place kept through Back, every control named, reachable by keyboard and at least 44 px on phone.

**Slideshow.** A file card that shows a frame can play ten of them, spread evenly from 5 % to 90 %
of the video (at 95 %, 3 of 7 tried showed the end credits). Posters and folder tiles stay still.

- **By itself, on phone and desktop:** half a second after the page opens, moves or stops scrolling, every
  card on screen goes through its ten frames once, 0.8 s each with a 180 ms fade, then rests on its
  cover until the next stop. A card already playing carries on through a scroll.
  All the cards change frame at the same moment, on one beat for the page; one whose frames come
  later starts at its first frame on the next beat.
  Nothing plays while selecting, under an open menu or sheet, or when the
  page is hidden.
- **With a mouse,** the card under it also plays, over and over, then goes back to the cover.
- Ten small marks at the bottom of the picture show the place; the length and the play button hide
  meanwhile, and a click still plays the file.
- With *reduce motion* on, nothing plays.
- **Making the frames:** `GET /api/downloaded/frames?path=…` gives one JPEG strip of ten 320×180
  pictures, 202 while it is being made, or 204 when there are none. It is made the first time a card plays, two at a time at most, never for the whole
  library ahead of time; a card scrolled away before its turn is passed over. It is cached beside the stills under the same name rules. Until it is there
  the cover stays. A private file's strip is sealed and never kept by the browser, as its still is.
- **One ffmpeg, ten keyframe jumps, one decoder:** a `concat` list naming the file ten times, each
  with an `inpoint` and an `outpoint` 0.05 s later, read with `-skip_frame nokey -threads 1` into
  `tile=10x1`. Nothing between the ten points is decoded, so a picture can be some seconds away from
  its exact point.
  An AVI keeps its sound ahead of its picture, which makes the list skip some points: when fewer than
  ten frames come out, ten inputs are read instead.
- **Limits:** 10 s, then the cover stays and that file isn't tried again until the server restarts or
  the file changes: a broken download has no usable index and can take 16 s. The disk is woken first,
  outside that time. Only for files in a
  folder on this machine: over a network storage each frame costs 1 to 2.5 s.

Measured on the Windows server, ten frames, seconds:

| File | One ffmpeg per frame, exact (today's still) | cv2, seek by frame number | PyAV, keyframes | Ten inputs, keyframes | **Concat, keyframes** |
|---|---|---|---|---|---|
| 0.7 GB AVI | 0.63 | 0.10 | 0.43 | 0.42 | **0.39** |
| 1.9 GB HEVC 1080p | 2.30 | 2.43 | 1.65 | 0.64 | **0.37** |
| 28 GB HEVC 4K | 6.43 | 7.84 | 0.86 | 0.96 | **0.77** |
| 26 GB HEVC 4K | 5.34 | 4.83 | 1.71 | 1.44 | **0.92** |

Decoding all of a 42-minute, 130 MB episode takes 3.76 s, against 0.15 s this way. The concat run
peaks at 150 MB of memory on 4K; ten inputs at once take 1.3 GB. It needs no new dependency.

Slideshow tests: the ten times; the list escapes a quote in a path; a broken or slow file keeps its
cover and isn't retried; a private strip is sealed and `no-store`; a locked one is refused. In the
browser: every card on screen plays once, again after a scroll, reduced motion plays
nothing.

Not included: a size slider for the cards, choosing a folder's cover, and a slideshow for files on
network storages.

## 8. Private libraries (P1–P3)

Everything in SPEC-private-mode still holds. What changes:

- **No TMDB, on any page.** The server's identification skips private storages and never reads
  their names. The pages also stop asking for private titles. Today Media (`DownloadedLibrary`)
  and the watch page (`WatchView`) both send them while unlocked. Home's suggestions
  (`routes/home.py:223`) are checked for the same.
- **Watch** has the shelves Continue, Folders and Videos, all with 16:9 stills. There are no
  ratings and no genre filter. A numbered folder is still one show, named from its folder.
- **Browse-only private storages** (the default for new ones) stay unscanned. Watch shows Continue,
  then the open folder's subfolders and videos as cards. A folder's card lists that one folder to
  find its first video, once the card is on screen. *Find* covers the open folder only. Files
  offers Folders and Downloads; the other views need a scan, so they are absent.
- **Fix a title** offers a name, *Keep as its own show* and *Separate videos*, with no search. It is
  kept in `private.bin`.
- **All storages** mixes private and public titles while unlocked. A title held on both is looked
  up from its public files only.
- **Private stills are encrypted on disk (default).** They are pictures of the private videos, and
  today they are plain JPEGs in `thumbs/`. They are sealed with the store's key, as `private.bin`
  is.
- **The browser keeps no copy (default).** They are sent with `Cache-Control: no-store`. Today the
  browser may keep them for a year, after a lock too. The server's copy keeps them quick.
- Media's last mode, sort and place are not saved while a private storage is open.

## 9. What goes away

The Details, Grid, Browse and Tree layouts of Downloaded and their toggle; `DownloadedTree`,
`DownloadedBrowser` and `DownloadedFilesModal`; the *Not on TMDB* section; `useTitlesMeta` in
Media. `FolderBrowse` becomes the Files list. The other pages keep their layouts.

## 10. Commands

```
Frontend: cd frontend && npm test && npm run lint && npm run build
Server:   uv run pytest tests/test_media_names.py tests/web/test_downloaded.py
All:      uv run pytest
```

## 11. Project structure

```
src/sestudio/media_names.py               clean a name, group numbered folders (pure functions)
src/sestudio/identify.py                  the background pass, the kept answers, the user's fixes
src/sestudio/tv_encode.py                 stills: the one-third rule, sealed when private
src/sestudio/storage.py                   listings: answer first, walk after
src/sestudio/web/routes/downloaded.py     listing with meta, bulk delete, fix a title
frontend/src/views/MediaView.tsx          the two modes
frontend/src/components/media/            Shelves, TitleSheet, FilesList, SelectionBar, FixTitle
frontend/src/fileSort.ts                  the five sort modes
```

## 12. Code style

As the code around it: a docstring says why, pure functions hold the rules, components stay thin.

```ts
/** Rows without a value go last, whichever way the list runs. */
export function byValue(value: (r: Row) => number | undefined, desc: boolean) {
  return (a: Row, b: Row) => {
    const x = value(a), y = value(b)
    if (x === undefined || y === undefined) return +(x === undefined) - +(y === undefined)
    return desc ? y - x : x - y
  }
}
```

## 13. Testing

- **pytest:** names (a table of about 60 release names of public films, with the wanted title or
  "not identified"), numbered folders, `was` keys, listing while a walk is slow, bulk delete with
  one failure and with the setting off, the one-third still, lengths.
- **Private, with generated clips in a temporary storage only:** a recorder on the TMDB client
  sees no request; no file under the config directory holds the storage's names or a readable
  JPEG; stills answer `no-store`, and 404 when locked.
- **vitest:** the five sort modes, the Continue rule, extra versions, and Media rendered with 3,000
  files (nothing renders it in a test today).
- **On the real public library, read-only:** the critique's measuring script, before and after, on
  desktop and phone sizes.
- **Never open, list or picture the owner's private library** while building or testing.

## 14. Boundaries

- **Always:** phone and desktop together; `npm run build` after a frontend change; keep the
  private-mode gates on every new route.
- **Ask first:** restarting the live server; any deletion, copy or move of real files, even as a
  test; a new dependency.
- **Never:** send anything about a private file to TMDB or a log; write an owner's titles or paths
  in this repository; delete a file without the summary; rewrite watch progress in bulk.

## 15. Success criteria

1. With a listing kept and the disk asleep, the first shelf is on screen in under 1 s, and
   "Nothing here yet" never shows for a library that holds files.
2. Layout shift is under 0.1 on desktop and phone (0.74 and 1.01 today).
3. A visit to Media makes no TMDB request from the browser (about 1,100 today).
4. No folder of numbered episodes is listed as films (23 folders, 373 files today). Of 60 sampled
   unidentified films, at least 35 are identified, and none wrongly.
5. Continue starts the right episode in one tap. All progress recorded before the update is there.
6. Files never holds more than 3,000 DOM nodes (57,820 in Tree today), and changing the sort of
   3,000 files takes under 100 ms.
7. The five sort modes work in a folder, on phone and desktop, and survive a reload.
8. Unlocked, browsing and playing a private library makes no TMDB request, and after a lock no
   private picture is left in the browser or readable on disk.
9. On a 390 px phone, the first picture starts within 300 px of the top (656 px today).
10. Every control has a name, is at least 44 px on phone, and works from the keyboard.

## 16. Build order

| PR | What it gives |
|---|---|
| 1 | The library shows at once (§3) |
| 2 | Private titles stop reaching TMDB; private stills sealed and `no-store` (§8) |
| 3 | One-third stills and lengths (§5) |
| 4 | Right names and grouping, with progress kept (§4) |
| 5 | Watch mode, public and private (§6, §8) |
| 6 | Files mode: list, sorting, selection, Downloads (§7) |
| 7 | Bulk delete and extra versions (§7) |
| 8 | Fix a title (§4); old layouts removed (§9); measures (§15) |

## 17. Out of scope (deferred)

- Sorting by size per episode, release year or picture quality: offered, not needed for the stories.
- The space map (Files B) and the single wall (Watch B): not picked. *See all* keeps the wall.
- Renaming or tidying files on disk: Media reads names, it does not change them.
- Finding a frame that is better than the one-third one (faces, brightness): the sample needs none.
- Searching a browse-only storage below the open folder: it needs the scan that mode avoids.
