# Plan: finding something to watch on TMDB

> Status: approved 2026-12-25 (autopilot, release at the end).
> Spec: `docs/SPEC-tmdb-discovery.md`. Mockups: `docs/proto/discovery/tmdb-discovery.html`.

## Primary goal

Opening TMDB in Discover shows good recent films and series at once. One more tap narrows them to a
genre, and every filter can be understood, changed and removed where it is shown, on phone and
desktop.

One PR per phase, in this order. Each PR covers both screen sizes, rebuilds `frontend/dist`, and
leaves `main` working.

## Phase 0: what exists (done)

**How this serves the primary goal:** the later phases copy these instead of guessing.

**Allowed APIs**

| What | Where |
|---|---|
| Discover parameters `with_original_language`, `without_genres`, `with_genres` (`,` = all, `\|` = any), `vote_count.gte`, `total_results` | developer.themoviedb.org, *Discover movie / tv*; each one tried live on 2026-12-25 |
| `GET /trending/{movie,tv}/week?page=` | developer.themoviedb.org, *Trending* |
| `FilterField`, `Catalog`, `card`, `parse_range`, `parallel`, `TtlCache` | `src/sestudio/catalogs.py` |
| `tmdb.discover`, `tmdb.genres`, `TmdbUnavailable` | `src/sestudio/tmdb.py` |
| Name rule: `_normalise`, year ±1 | `src/sestudio/watchers/criteria.py` |
| Site search with a time limit | `_search_site`, `src/sestudio/web/routes/search.py` |
| `DropCard`, `ResponsiveModal`, `useModalBack` | `frontend/src/components/`, `frontend/src/` |
| A remembered preference | `frontend/src/libraryLayout.ts`, `_PREF_KEYS` in `routes/library.py`, `library.py` |

**Facts to respect**

- TMDB stops counting at 20,001 results and serves at most 500 pages.
- An `httpx` error's text contains the API key: raise `TmdbUnavailable(...) from None`.
- `DiscoverPanel` is remounted on every visit and on Back.
- Closing a sheet steps back in history. React's dev server hides bugs there: test the built app.
- Home and the first-run page read TMDB's shelves too: they keep showing Trending.

## Phase 1: one sheet and one small menu

**How this serves the primary goal:** filters open in them, so they must work by touch and by keyboard.

- **Implement:** a shared hook gives a dialog its focus (moves in, wraps, returns) and Esc, top-most
  dialog only. `ResponsiveModal` uses it and gets `role="dialog"`. `DropCard` gets a plain variant:
  no dimming, its own width, 180 ms at most.
- **Copy from:** the Esc and outside-press handling around `sourcesOpen` in `views/WatchView.tsx`.
- **Verify:** vitest on the hook; in the browser, Esc, Tab, outside click and phone Back on a filter
  sheet and on two other sheets of the app.
- **Don't:** close two dialogs on one Esc; steal focus from a field that has `autoFocus`.

## Phase 2: the filters and their new row

**How this serves the primary goal:** this is the one-tap Good & recent, and filters you can read.

- **Backend:** `FilterField` gains `common` (options shown before "more"), `lead` (first row, not
  counted), `modifies` (Any / All → Genres), `hint`, `sets` (what a preset button sets) and options
  on a range. TMDB gets Language, recent periods and decades, minimum Score with its vote floor, the
  Good & recent preset; it loses Votes and Lowest rated. News, talk shows and soaps are left out of
  popular series unless picked. Values a link carries that no longer exist are ignored.
- **Frontend:** new row, menus and sheets in `components/discover/`, for every catalogue.
- **Verify:** pytest on the request sent for each filter; vitest on values and labels; the browser on
  criteria 2, 3, 5, 6, 13, 14 at both sizes.
- **Don't:** name TMDB in the frontend's filter code; change another catalogue's options or defaults.

## Phase 3: shelves and results

**How this serves the primary goal:** good recent titles are there before any tap, and the list says
how long it is and how to get out of a dead end.

- **Backend:** shelves per kind (Good and recent, Trending, Coming soon, six genres); pages carry
  `total` and `total_label`; trending pages; Coming soon = the 100 most popular upcoming titles, by date.
- **Frontend:** count, Clear all, Any / All above the grid; old posters dimmed while loading; ways out
  of an empty list; the count in the sheet's button.
- **Verify:** criteria 0, 1, 4, 7, 8, 10; Home still shows Trending.
- **Don't:** ask for the ways out before the list is empty; page through upcoming titles by date.

## Phase 4: Back finds your place

**How this serves the primary goal:** picking a title means opening several and coming back.

- **Implement:** opening a title stores the list and the scroll position under an id kept in
  `history.state`; a panel mounting on that same entry starts from them.
- **Verify:** criterion 9 in the built app, on the grid and on the shelves; a fresh visit starts at the top.
- **Don't:** restore on a normal visit, or keep anything after a reload.

## Phase 5: Check my sources

**How this serves the primary goal:** a good title you cannot play is not a find.

- **Backend:** `GET /api/sources/check?title=&year=&kind=`; the name rule moves to a module that the
  watchers share; 4 s per source, 10 min left out after no answer, answers kept 24 h / 6 h, its own
  thread pool.
- **Frontend:** a remembered switch, marks on on-screen posters only, four checks at a time, waiting
  checks dropped when a filter changes.
- **Verify:** pytest with fake sites, one hanging; criteria 11 and 12.
- **Don't:** search a site while the switch is off; hide or move a poster.

## Phase 6: Verify and release

**How this serves the primary goal:** proves it on the built app before it ships.

1. Every criterion (0–14) in the browser, on the production build, at 1440×900 and 390×844.
2. Full pytest, vitest, ruff, eslint and build.
3. `rg` for leftovers: `_TMDB_VOTES`, `vote_average.asc` in `catalogs.py`, "Lowest rated".
4. Merge the release PR. Restarting the live server still needs a yes.
