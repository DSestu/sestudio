# Spec: Library — V1

Status: approved on autopilot (2026-12-31), after three rounds of mockups. Decisions marked
**(default)** were not discussed: change them here if wrong.

## 1. Objective

Library holds three lists that answer three different questions, and showed them as one same grid.
Each tab now has its own page: **Watching** is for going on, **Watchlist** for deciding,
**Favourites** for enjoying.

### Stories

1. I go on with last night's episode in one tap, in the right language.
2. When I finish an episode, the next one is ready.
3. I get back to a YouTube video left halfway without scrolling past series.
4. I find a film I left, by its name or by roughly when I watched it.
5. I clear what I will never finish, several at once, and can undo it.
6. I choose something for tonight that I have not started, in VF or VOSTFR.
7. I see each show once, not once per season.
8. I know what is already on this PC.
9. I browse my favourites by their posters, to watch one again or to show someone.
10. I come back from a title and find everything as I left it, filters included.

## 2. Shared by the three tabs

- **Header**: tabs without counts; the status line keeps the count of the open tab. No ⋯ menu.
- **One card per show.** Seasons saved or watched apart are one card. In Watching it goes on with
  the season played last. Acting on the card acts on all its seasons, except *Mark as watched* in
  Watching, which marks the episode shown.
- **Kinds**: *Series* has a season; *Videos* comes from YouTube, Twitch or a web page (audio from
  Media counts as a video, and keeps its own picture); the rest is *Films*.
- **Find**: the name, accents ignored. **Language**: any of VF, VOSTFR, VO. **Genre**: any of the
  picked ones, from one English list (TMDB's "Action & Adventure" is Action and Adventure). Videos
  have no genre.
- **Filter** opens a sheet on a phone (Language, Genre, and in Watching Sort by and Show as, then
  *Clear* and *Show N titles*). On desktop the same choices stand in the toolbar.
- **Actions**: ⋮ or a long press opens them, in a sheet on a phone and a menu on desktop:
  *Resume* or *Watch*, *Add to Next* (Watchlist), *Add to Watchlist*, *Add to Favourites*,
  *Mark as watched*, *Select several*, *Remove from …*. No icons under cards any more.
- **Selecting** works on all tabs. Its bar holds the count, *Select all N*, *Mark watched* (not in
  Favourites), *Remove* and ✕. It only ever acts on titles that pass the filters: the
  others are neither counted nor touched. A tap ticks; nothing plays.
- **Undo**: removing and marking as watched show a toast for six seconds.
- **Coming back** from a title finds the tab, the filters, the open row and the scroll as left.
  Opening Library anew starts clean, except for the layout.
- Touch targets are 44 px on a phone. Pictures keep their place while they load.

## 3. Watching: go on

- Pills *All · Series · Films · Videos* with counts. A kind with nothing in it has no pill.
- The title watched last is a wide 16:9 card: language, "S1 E1 · 33 min left", *Resume*, progress.
- Then what was watched today, *This week* (7 days), *This month* (30 days), and *Older than a
  month · N titles*, folded. It opens by itself when nothing else is left on screen.
- A finished episode offers the next: "S1 E2 · next up".
- Phone: rows with a 16:9 picture, a title on two lines, the language and what is left. Desktop:
  cards, four across, the wide one on two rows and two columns. *Show as* swaps them, per device
  family it is one saved setting **(default: cards on desktop, rows on a phone, until chosen)**.
- *Sort by*: Last watched, Least left, Title, Rating. Any sort but the first drops the date groups
  and the wide card **(default)**.
- Pictures are TMDB's wide ones for films and series, the thumbnail for videos, else the poster.
- TMDB's score stands on the picture, coloured as in Search; with the mouse on a card, ⋮ takes its
  place. A title on this PC is looked up by what Media says it is, not by its folder's name.
- **Slideshow**: when what a press plays is a video on this PC, its ten frames go by over the picture
  (SPEC-media.md §7), also on every Watchlist card, posters included, where it is the first file of
  the title. The next file of a folder is not known here, so that card keeps its picture.

## 4. Watchlist: decide

Rows, each shown only when it holds something:

| Row | Holds | Order |
|---|---|---|
| **Next** *your order* | What was added to it, whatever its state | yours, numbered |
| **A film tonight** | Films not started, wide cards | saved last first |
| **Start an anime** | Series not started, animation in Japanese, Chinese, Korean or Thai | saved last first |
| **Start a series** | The other series not started | saved last first |
| **You began, then stopped** | Started, not finished, with its progress | watched last first |
| **Already watched** | Finished | watched last first |

- A title in Next leaves the other rows. *Edit* opens the order: drag, or ↑ ↓, and take out.
- *Finished* is: a film watched, a season whose episodes are all watched, or *Mark as watched* on
  the card. Watching it again afterwards moves it back **(default)**.
- Progress is the film's position, or the watched share of the season when its length is known.
- Cards: poster, name, ★ rating, language, and a screen icon when it is on this PC (matched by
  name). *See all* opens a row as a wall when it does not fit; Back closes it.
- Finding or filtering keeps the rows.
- Until TMDB has answered, grey cards hold the place: anime and series cannot be told apart before.
  Without a TMDB key the two are one row, *Start a series*.

## 5. Favourites: enjoy

- A tight wall of posters: 3 across on a phone, up to 9 on desktop, the first one twice as large.
  No captions, ratings or filters. *Find* appears from 100 favourites.
- In your own order: *Arrange* opens the same list as Next's *Edit*. New ones go first **(default)**.
- Tapping one opens it, in a sheet on a phone and in a panel under its row on desktop: wide
  picture, name, TMDB's score, year, kind, last watched, *Watch again* (*Watch* when it never was), a
  filled
  heart that removes it, and *More like this* from TMDB, which searches for the title.

## 6. Data

- A saved entry gains three optional fields, stored as they come by the server: `next` (its rank in
  Next), `order` (its rank in Favourites) and `seenAt` (marked as watched). No migration; an older
  client drops nothing it is not asked to write.
- `/api/tmdb/enrich` gains `anime`, by the rule of the anime catalogue. Titles are looked up once
  again after the update.
- Undo takes the changed records out and puts the former ones in, in one request: the server keeps
  the newer of two, and a former one is older.

## 7. Boundaries

- Always: reuse the app's sheet, popover, shelf, poster and toast; both widths checked.
- Ask first: restarting the live server, a new dependency.
- Never: write to the live library from a test or a preview; put a title from the history in a
  test or a picture in the repo.

## 8. Success criteria

- Selecting, then filtering, then *Remove* touches only what is on screen (test).
- Two seasons of a show give one card on every tab (test).
- Every row of §4 gets the right titles from a mixed list, and Next empties the others (test).
- Order and Next survive a reload, and Undo puts back exactly what was there (test).
- At 360 and 1440 px: no sideways scroll of the page, no cut label in the tabs or the bar.

## 9. Not in this version

- "Under 2 hours": TMDB's length is not read. Later, with the lookup of §6.
- Choosing a season from the card: the title's page does it.
- Repairing the names of folder series ("Season 01"): it belongs to Media's titles.

## 10. Plan

1. Data: `anime`, saved fields, undo, and the rules of §2–§5 as pure functions with tests.
2. Shared: toolbar, filter sheet, actions, selection bar, order sheet.
3. Watching. 4. Watchlist. 5. Favourites.
6. Look at both widths, fix the three weakest points, build.

Commands: `scripts/heavy.sh npm --prefix frontend test`, `scripts/heavy.sh npm --prefix frontend
run build`, `scripts/heavy.sh uv run pytest tests/web/test_tmdb.py tests/web/test_library_route.py`.
