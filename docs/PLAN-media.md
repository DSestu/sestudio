# Plan: Media, for watching and for managing files

## Primary goal

The owner opens Media and at once sees everything they own under its right name: one tap continues
a show, and the files that take the space are found and deleted together. Private libraries work the
same way and send nothing outside.

Spec: [SPEC-media.md](SPEC-media.md). One PR per phase, in order: each uses the one before.

## Phase 0: what exists (allowed APIs)

**How this serves the primary goal:** every phase below reuses these instead of inventing them.

| Need | Use | Where |
|---|---|---|
| Files of a storage | `storage.files_of`, `refresh` + `last_files`, `changed` | `src/sestudio/storage.py` |
| Files of a folder | `downloaded.files_in`; browse-only: `transfers.browse` | `downloaded.py`, `transfers.py` |
| Key of a file | `media_key`, `_split`, `private.cache_key` | `routes/downloaded.py`, `private.py` |
| Private gates | `media_gate`, `session_gate`, `private.session`, `private.ids` | same |
| Private data | `private.load`, `private.update` (sealed `private.bin`) | `private.py` |
| Length | `downloaded.duration_of` | `downloaded.py` |
| Still | `tv_encode.thumbnail`, `cached_thumbnail` | `tv_encode.py` |
| TMDB | `tmdb` client's search; not `enrich`, which falls back to the first result | `tmdb.py` |
| Tables | `library.py`, migrations tested in `tests/test_library_migrations.py` | `library.py` |
| Copy, move | `TransferPicker`, `canSendFrom` | `components/storage/`, `transfers.ts` |
| Progress | `watchKey`, `fileKey`, `fileProgress`, `useWatchState` | `watchState.ts` |
| Play a folder | `onPlayFile`, `onPlayFolder` | `App.tsx`, `folderSeason.ts` |

Not available, do not use: jsdom or a component test library (tests mock React or render to a
string); `git add -A` (untracked files hold private data).

Running the Python tests from WSL needs a `PATH` without `/mnt/*`: each lookup of ffmpeg walks it.

## Phase 1: the library shows at once (§3)

**How this serves the primary goal:** nothing else matters if the page first says it is empty.

- What: `local` is answered from its kept listing like the other storages; one walk per storage in
  the background; `X-Listing`; `storage.changed` after a download, transfer or delete; the client
  asks again every 2 s and says "Checking for new files" or "Reading your files".
- Check: `tests/web/test_listing.py` (a disk that takes until told to be read),
  `frontend/src/downloadedListing.test.ts`.
- Guard: a walk begun before a change must not bring the old state back.

## Phase 2: private titles stay here (§8)

**How this serves the primary goal:** private libraries can only join Media once nothing leaks.

- What: no page or route sends a private title to TMDB; private stills sealed with the store's key
  and sent `no-store`; plain ones already on disk are deleted.
- Check: a recorder on the TMDB client sees no request; no readable JPEG and no name under the
  config folder; 404 when locked. Generated clips in a temporary storage only.
- Guard: never open, list or picture the owner's private library.

## Phase 3: stills at one third, and lengths (§5)

**How this serves the primary goal:** pictures replace posters where there are none, and Length is
one of the sort modes.

- What: the one-third rule with its fallbacks, a versioned key, old stills deleted once; a table of
  lengths keyed by `cache_key`; an idle pass, 2 at a time; `duration` in the listing.
- Check: a generated clip whose colour changes with time gives the colour of its third; the pass
  stops while something plays, encodes or downloads.
- Guard: a browse-only storage gets no pass.

## Phase 4: right names and grouping (§4)

**How this serves the primary goal:** a shelf of release names is not a library.

- What: `media_names.py` (pure rules), `identify.py` (background pass, kept answers), `meta`, `kind`
  and `was` in the listing; progress read through `was`.
- Check: a table of about 60 public film names; numbered folders; no progress lost.
- Guard: a miss is better than a wrong poster; never rewrite progress in bulk.

## Phase 5: Watch mode (§6, §8)

**How this serves the primary goal:** this is where the owner chooses what to watch.

- What: `components/media/` shelves, walls, find, filters, title sheet; private shelves; Continue
  starts the right episode from every entry point.
- Check: the Continue rule and shelves as pure functions; measured on phone and desktop sizes.
- Guard: new files must not move what is in view; motion 180 ms at most.

## Phase 6: Files mode (§7)

**How this serves the primary goal:** this is where the owner manages the space.

- What: the views, the list with only the rows on screen, `fileSort.ts`, selection, Downloads in
  place of Queue.
- Check: the five modes, rows without a value last both ways, 3,000 files under 100 ms.
- Guard: `?tab=queue` and the notification links still open the downloads.

## Phase 7: delete together, extra versions (§7)

**How this serves the primary goal:** one summary frees the space.

- What: `POST /api/downloaded/delete` answered per file, the summary, Retry; Extra versions by
  number and length within 5%.
- Check: one failure among several; refused when the setting is off; a private file needs a session.
- Guard: nothing ticked in advance; tests delete only files they made.

## Phase 8: fix a title, clean up, measure (§4, §9, §15)

**How this serves the primary goal:** a wrong name is corrected once, and the old layouts go.

- What: `FixTitle` with and without search; the four old layouts and their files removed.
- Check: every success criterion of §15, with the critique's measuring script on the public library.
- Guard: search for each removed name before deleting it.

## Final verification

**How this serves the primary goal:** it proves the outcome on the real library, not on samples.

1. Every criterion of §15, with its number, before and after.
2. The full Python and frontend suites, the linters, the build.
3. What needs a real phone, TV or private library is listed as not checked.
