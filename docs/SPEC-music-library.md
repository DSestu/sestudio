# Spec: the Music page as one surface (explorer · tape · set · track info)

> Agreed through interactive mockups, 2026-11-08 → 2026-11-09. The approved mockup is
> [`docs/proto/music/library/play4.html`](proto/music/library/play4.html), served from the repo root
> (`bun /tmp/sestudio-mock/serve.js .` in the mockup sessions; any static server works, the `/api`
> pass-through is only needed for live online search). Its **Tune** panel holds every value the user
> settled on; the table in §2.9 lists them, and they are the defaults to build in. Earlier rounds
> (`a-…` to `n-…`, `play.html` to `play3.html`) are history, not references. Where this text and the
> mockup disagree, this text wins.
>
> Status: built 2026-11-09 (#551 to #561). Checked against the code 2026-12-31. Playlists in blend mode
> replaced "Your set" on 2026-11-22: where this text says *the set*, read the open playlist, or the
> Draft when none is open ([SPEC-blend-playlists.md](SPEC-blend-playlists.md)). The build plan (§3, §5
> to §7) is removed; section numbers are kept because the code cites them.

## 1. Why

- **Cards.** The Music page is five tabs (Flows · Mixes · Albums · Artists · Tracks) of same-size
  cards and plain rows. Nothing shows what a track or an album *sounds* like.
- **Split up.** Browsing, searching (library and online), building a queue, ordering it and reading
  a track's analysis are five different places. The user wanted one.
- **No order help where it is needed.** Best blend exists for flows and the queue, but a search
  result, an album or a hand-made set cannot be put in its best succession, and the weights behind
  "best" are not the user's to set.

## 2. What was decided

### 2.1 Layout

| Topic | Decision |
|---|---|
| One surface | `#/music` is one page: **explorer** (left, 320px), **centre** (tape, then the open playlist or the Draft), **right column** (340px: track info, orbit, Fits after it). The five tabs go. Flows are reached from the explorer. |
| Scrolling | Desktop: the page does not scroll. Each column scrolls on its own, stops above the player bar, `overscroll-behavior: contain`, thin scrollbars. |
| Phone | Columns stack and the page scrolls. The explorer is a full-height panel sliding in from the left (**Browse** chip in a row of quick chips: lists, top artists, sound words). The right column sits under the centre. Mouse gestures (hover card, drag box, HTML5 drag) are mouse-only; touch keeps tap-to-select and the **+** buttons. |
| Header | `Music` and `N tracks`, with **New playlist**. The page's one search is the explorer's box (§2.3). |
| No cards | Groups are drawn by their tracks' **sigils** (mirrored energy silhouette in the track's colour; a group = its tracks' sigils end to end, width by length). Real artwork is never used here. |

### 2.2 Explorer (left column)

| Topic | Decision |
|---|---|
| Rail | A vertical **icon rail** on the explorer's left edge: **Folders** (default) · Album · Artist · Mood, then **More** (Genre · Tempo · Energy · Key · A–Z · Flat · **Custom**) and **Sort**. A preset sets the grouping levels: Album = `[album]`, Artist = `[artist, album]`, Genre = `[genre, artist]`, Folders = the file explorer (below), others one level, Flat = none. |
| Custom | A popover listing every level; clicking stacks them in click order (numbered badges), clicking again removes, "Flat, no levels" clears. Up to 4 levels. The header line reads back the stack ("by mood › artist"). |
| Sort | A popover: groups Natural · A–Z · Most tracks; tracks Natural · Title · BPM · Energy · Length · Bright → dark. Natural = the dimension's own order (mood ladder, tempo bands, energy levels) else count, then title. |
| Sections | **Library** (the tree for the grouping), **Lists** (playlists, smart lists), **Flows**, **Online** (YouTube Music · YouTube · SoundCloud; "type to search" until there is a query), in that order. Section headers fold; Lists and Flows start folded. |
| Node row | Chevron (expands only), icon (album sigil, person, disk, mood dot, genre dot, energy bars, "BPM", key), name, count. Hover shows **+** (adds the whole node to the open playlist, else to the queue or the Draft, as the explorer's chip says; it replaces the count) and **▶** as a flow on albums, artists, libraries and genres. **Click the name = open it on the tape** (source). A click on a track plays from it on desktop and queues it on a phone. Tracks show `title · bpm · m:ss`. Lists show 8 groups then "N more"; Mood, Tempo and Energy always show every group. |
| Folders mode | A **file explorer**: library › real folders (nested) › files, folders first, both A–Z. Files show the real file name with a type badge (MP3, M4A, OPUS…), then title when it differs, bpm, length. An **address bar** above the tree: `R: › Musique › Deadmau5 › Vexillology`, each part clickable, **↑** goes up. Shows every file. |
| Search | The explorer's one box narrows the tree in place: a group whose name matches stays whole and shut; any other group keeps only its matching tracks (title, artist, album, file name) and sub-groups, opened, matches lit. Lists and Flows keep only matching names. Name words also go online: results show under **Online**, last (per source, with thumbnails and duration). Sound words (§2.3) don't go online. A pasted link opens it. Esc or × clears. |
| Drag | Every node is draggable into the set: a track, an album, an artist, a mood, a tempo band, a list, an online result, a search-result group. A chip follows the pointer (`Vexillology · 10 tracks`). |
| Footer | One line of help, until the keyboard is first used. |

### 2.3 Search

| Topic | Decision |
|---|---|
| One box | Names and sound words together. **Mood words** (Floating, Bright, Warm, Smooth, Dark, Menacing, Unstable, Exotic) and a **tempo** (60–200) become chips inside the box; the rest matches title, album, artist, genre. BPM tolerance **±10**. |
| Scope | The library (tape + explorer) narrows live. Online is asked for the name words only, after a 550ms pause, through `GET /api/music/search?q=&source=all` (exists). Errors per source show under the Online section. |
| Online track in the set | Added with thumbnail and "analysing on add"; its joins are grey until the analysis lands (`edit/onlineAnalysis.ts` already does this for the queue). Its cost in ordering is a fixed middle value until then. |
| Duplicates | A track present in two libraries (same title, duration within 3s) shows **twice**, once per library. Only Fits skips the copy (`FitsNext.tsx`). Showing it once was planned and not built. |

### 2.4 Tape (centre, top)

| Topic | Decision |
|---|---|
| Bar | Source chip (`Whole library` / `Album: X ×`), `N tracks · h min`, **Grouped · Best blend** (+ shape Hold · Lift · Ease · Arc when Best blend), a read-back of the grouping and sort, **colour** Mood · Energy · Genre, **Play all** and **Add all to** the queue or the open playlist, and the selection chip when 2+ tracks are selected ("3 selected · drag them, or Add to set · Clear"). The **Blend by** chip (§2.7) shows when Best blend is on. |
| Legend | Under the bar: mood counts, or the energy gradient, or the top 8 genres, following the colour choice. Colour applies everywhere (tape, explorer sigils, set, orbit, minimap). |
| Minimap | A thin strip of every track in view (height = energy, colour as chosen) with the visible window; click to jump. |
| Tape | Horizontal, mouse-wheel scrolls sideways. Groups follow the explorer grouping: a header per group (level name large and dim, group name, `n · length · bpm range`), a thin divider, then tracks as sigils, **width = duration** at 0.2px/s, **narrowest 32px**, height 95px, label under each (title; `title + mood · bpm` is an option). `gap` between groups 26px. |
| Stretch | When the tracks in view do not fill the width, the zoom is solved (bisection on duration→px) so they fill it exactly, ending at the same 24px margin as the left. Proportions by length are kept. Large sets scroll as usual. |
| Grouped vs Best blend | Grouped = explorer order. Best blend = the set-ordering engine (§2.7) on the tracks in view (cap 160), with a diamond on every join (green ≥ smooth, amber, red rough) and the header `Best blend · Arc · 93 blend · 0 rough joins`. Any source (an album, an artist, a folder…) opens in **Best blend**, the whole library **Grouped**. |
| Selection | Click selects (and focuses, §2.5). Ctrl/⌘-click toggles, Shift-click selects the range, Ctrl/⌘-A selects what is in view (while the pointer is over the tape), Esc clears. Press-and-drag from empty space or an unselected track draws a **box**; the tape scrolls when the box reaches an edge. Dragging a **selected** track carries the whole selection (HTML5 drag) to the set. |
| Hover card | Mouse only, 180ms, swaps instantly between tracks: title, artist · album · library, energy curve with section labels (intro / buildup / drop / …), chips (mood + mode, key + Camelot, BPM, energy level + value, genre, length), place in the set and both joins, lists it is in, one line of hints. Online tracks: thumbnail + "not analysed yet". |
| Playing | The playing track has a dot above it on the tape; double-click plays a track. |

### 2.5 Right column

| Topic | Decision |
|---|---|
| Track info | Top of the column, for the **selected** track (else the playing one; `×` returns to playing, `^` folds to the title). Title, artist · album, full file path, **energy and sections** curve, **spectrum** (bands × time heat strip), six facts (Tempo, Key + Camelot, Mood + mode, Energy level + value with `in a → out b`, Genre, Length), **balance** bars (bass / mids / highs), **harmony** (the 12 notes with the scale lit and the tonic filled; the mode on the brightness ladder Floating … Unstable), place in the set with both joins, lists it is in, **Play** and **Add to / Remove from set**. The data is all in `/tracks/{id}/analysis` today. |
| Orbit | The focused track at the centre; every other track placed by mood (angle, in ladder order) and fit distance (radius: rings "Fits next" 0.22, "Close", "A step away", "Far"); set members outlined. Click a dot to focus it (the tape scrolls to it). |
| Fits after it | The 5 tracks that blend best after the focused one: the Blend under this device's Blend by and Harmony moves (§2.7), so harmony counts. The orbit's radius is 1 − that Blend (rings: smooth ≥ 0.83 fits next, Close to 0.58, A step away, Far). Each with **+**. *(Was tempo .25 · mood .45 · energy .25 without harmony; changed at the user's request.)* |
| Tune | The mockup's Tune panel is not shipped. Its values become constants (§2.9). |

### 2.6 Your set (replaced)

Replaced 2026-11-22 by playlists in blend mode and the Draft: see
[SPEC-blend-playlists.md](SPEC-blend-playlists.md) for the list, adding, pins, reordering, removing,
saving and the queue.

### 2.7 Ordering: Best blend, Blend by, Harmony moves

| Topic | Decision |
|---|---|
| One engine | **Best blend** is the only automatic order. It is weighted by **Blend by** and by **Harmony moves**. There is no separate harmony mode. |
| Join distance | The server's **Blend** (SPEC-blend, `music/blend.py`): one score 0..1 from the layers energy, tempo, harmony, colour (mood) and genre, tuned on the real library. **Blend by** scales the Prefer weight of a layer by `importance / default importance` (harmony → harmony, mood → colour, energy, genre; `blend.layer_weights`), so the defaults reproduce today's score exactly. **Tempo keeps its own weight** (the guard) and is not an axis. The harmony part is the **welcome** of the join's move (below), replacing `HARMONY_PART`. Distance `d = 1 − blend`. A join is **smooth** at blend ≥ 0.83, **rough** below 0.58, **close** between (`proximity.mark`). *(The mockup's own formula in `order.js` was a stand-in; the user's numbers 0.17 / 0.42 are these thresholds as distances.)* |
| Kinds | `proximity.join` as today: **same-key**, **pivot** (same notes, other tonic), **next-door** (6 shared, other tonic), **modal-shift** (6 shared, same tonic), **transposed** (same mode, tonic moved; split into **lift** up / **drop** down by `semitones`, `proximity.move_of`), **clash** (otherwise). Lift and drop are **not** clashes (SPEC-key-transposition). Welcome defaults reproduce `HARMONY_PART`: same-key 1 · pivot .8 · next-door .6 · modal-shift .6 · lift .5 · drop .5 · clash 0. |
| Blend by | Importances per axis, 0.02…1; defaults harmony .9 · mood .45 · energy .7 · genre .35 ("Harmony first"). Shown on a **radar** (one dot per axis, drag out = more), the four percentages, help line, 10 presets: Balanced, Keys first, Keys only, DJ classic, Energy flow, Energy only, Mood first, Radio, Stay in genre, Cross genres (values in `weights.js`). The active preset is highlighted; anything else reads "Custom". A live effect line: `Your set: 54 blend · 5 clashes · 2 lift/drop · 3 genre changes`. "Tempo is kept close on its own." |
| Harmony moves | A nested accordion inside Blend by, header `Harmony moves · <preset>`. A slider 0–100 per move (Same key, Same notes, Next door, One note changes, Lift, Drop, Clash: the app's `KINDS` labels) = how welcome it is; defaults are the server's (100 · 80 · 60 · 60 · 50 · 50 · 0), so "Default" is today's behaviour. Each row has a two-scale picture and the count of such joins in the set. 9 presets: Default, Same key only, Strict keys, Circle of fifths, Modal, DJ friendly, Lift the set, Bring it down, Anything goes (values to be set in PR 9 on these scales). |
| Placement | A **sticky bar** pinned to the top of the centre column whenever Best blend is on: `▮▮ Blend by · Harmony first · Harmony: Default · set 54 blend · 5 clashes ⌄`. Clicking it opens the panel **downward from the bar, over the column**, so the set stays where it was; Done / Esc / the bar closes it. The bar's summary updates live. (The "under the row" and "top of column" placements were tried and dropped.) |
| Persistence | Weights live on the device (`localStorage`) and are sent with every order / fits / bridge request. Changing them re-orders the set live (on release for drags). |
| Algorithm | `builder.order_set` (PR 1). Greedy: the opener is the free track nearest the shape's start energy (or the pinned one), then each free slot takes the free track with the lowest `d + 0.8 · |energy − wanted| / 60` (wanted energy from the shape Hold / Lift / Ease / Arc across the set's energy range); pinned tracks stay at their index. Then up to 6 passes of 2-opt reversals of free runs that cut the outer joins plus the run's shape distance (a clash weighs +3 there). Cap 200 tracks (above that: greedy only). Runs on the server; the frontend only draws. |

### 2.8 Joins, problems, fixes

How a join shows between two rows is [SPEC-music-queue-room.md](SPEC-music-queue-room.md)'s.

| Topic | Decision |
|---|---|
| Problems | **Clash** (kind clash), **tempo jump** (`tempoJump` from `proximity.join`, i.e. beyond the tempo tolerance and not across a genre change), **energy jump** (|outro − intro| > 25). |
| Fix panel | "Clash between A and B", then **Put one of these between**: the 3 best library tracks not in the list, each `sigil · title · mood · bpm · shares x and y notes` and a verdict **fixes it** / **softer · n left**, with **Insert**; then **Move B to a better spot** (the slot with the fewest problems, then smoothest) and **Keep, I like it** (the join stops counting; `Kept · undo`). Bridges come from `POST /music/proximity/bridges` with the weights. |
| Fix all | For each rough join in order, move the second track to its better spot, as one change with one Undo. It never adds a track. |

### 2.9 The values settled in the mockup (build these in as constants)

| Value | Default |
|---|---|
| Explorer width · right column width | 320px · 340px |
| Tape zoom · narrowest track · track height · group gap | 0.2 px/s · 32px · 95px · 26px |
| Tape labels · colour · headers · stretch · minimap | title · mood · on · on · on |
| Explorer: rail · groups before "more" · online per source · BPM in rows | icon rail · 8 · 5 · on |
| Search: sound words · BPM tolerance · sound words online | on · ±10 · off |
| Orbit distance · fits ring · rows | 1 − Blend (with Blend by) · 0.17 · 5 |
| Blend: tempo guard · smooth below · rough from · shape pull · default order · default shape | .3 · .17 · .42 · .8 · Best blend · Arc |
| Blend by importances h / m / e / g | .9 / .45 / .7 / .35 |
| Harmony welcome same / relative / next / mode / lift / drop / clash | 1 / .8 / .6 / .6 / .5 / .5 / 0 |
| Hover card delay · Blend by placement | 180ms · sticky bar |

### 2.10 Decided by default (the user did not object; change here if wrong)

- A source opens in Best blend and the whole library Grouped (§2.4); the other order is one click away.
- Applying an order to the queue never moves the playing track; Undo lasts until the next change.
- Ordering never adds a track by itself; only **Insert** in a Fix panel does.
- The tape and the orbit are static drawings (SVG), redrawn on change, not per frame; no WebGL
  (CLAUDE.md's WebGL rule is for per-frame animation). The one animation is the accordion.
- The library recap the user asked for at the very start is **not** in this spec beyond the legend
  counts and the `N tracks · libraries` line; a recap strip is a later, separate round.

### 2.11 Out of scope

Redesigning the flows editor, the player, casting; pitch-shifting; artwork;
touch drag-and-drop; a details/columns view of the file explorer (sizes, dates).

Anti-goals, from the harmony clean-up of 2026-11-05: a second place to build a playlist; a list of fits
with its own filters or words; a new top-level tab.

## 4. Traps (read before touching anything)

- **Scores live on the server.** The page asks
  `/music/set/order` and `/proximity/*`, and debounces: re-order on drag **release**, not on move.
  Draw the previous order while waiting; never block the pointer.
- **Two tracks can be one song.** 32 of 474 library tracks are the same file in two libraries with
  two ids. The page still shows both (§2.3). To merge them, compare (title, duration ± 3s), keep both
  ids, and add the one whose library is online.
- **Lift/drop are not clashes.** `proximity._kind` already returns `transposed`; the
  problem rule must use the kind, not `shared <= 5`.
- **Pins and Best blend.** Pinned tracks keep their *index*; the free tracks are reordered into
  the free slots. A drop pins *all* dropped tracks there as a block.
- **One accordion, re-mounted.** The Blend by panel is one element that survives re-renders
  (moved back under the sticky bar after each render), or dragging the radar loses pointer capture.
- **Old URLs.** `?al=`, `?ar=`, `?lib=` and `?genre=` are linked from Home widgets and the player: each
  opens that source in its grouping. `?tab=flows` opens Flows in the centre; any other `tab` is the whole
  library.
