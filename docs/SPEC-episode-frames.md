# Spec: Pictures in the episode list — V1

Status: implemented, 2026-12-27

## 1. Objective

Bring the Media slideshow (SPEC-media.md §7) to the episode list on the watch page, so an episode can
be recognised by its pictures and not only by a title such as "Episode 4".

- **S1** I see at a glance what each episode is, while another one plays.
- **S2** I choose how big the pictures are, and my phone and my PC each keep their own choice.
- **S3** A season that is partly on disk and partly online still looks like one list.
- **S4** Everything the list does today still works: play, versions, watched, Next, Shuffle, seasons.

## 2. Layouts

| Layout | An episode is | Fully in sight, desktop 1440×900 / phone 390×844 |
|---|---|---|
| **List** | today's line, unchanged; the default until another is chosen | 12 / 10 |
| **Rows** | a 144 px wide 16:9 picture; beside it number, length, title on up to two lines, versions, watched | 7 / 5 |
| **Cinema** | a full-width 16:9 card; number, title, length and watched over its bottom, versions top right | 3 / 2 |
| **Grid** | two per row; versions on the picture, number, title on up to two lines and watched below | 8 / 6 |

- The layout holds for every open season. Season tabs, folds, Next, Shuffle and Autoplay don't change.
- The list still opens on the episode playing, in every layout and after a change of layout.
- **Playing:** its picture stays still, with a "Playing" label and its progress. Rows tints the row as
  today; Cinema and Grid put a ring around the picture.
- **Next, picked by Shuffle:** the same ring and "Next" label as today, on the row or the picture.
- **Part-watched:** the progress line is along the bottom of the picture.
- **Mark watched:** in every layout; on hover with a mouse, always there on touch, always there once watched.
- **Versions:** the same buttons as today, with the same three states (exists, on disk, missing).
- **AI frames on disk:** the mist stays, around the row in Rows and around the picture in Cinema and Grid.
- An episode with no source stays dimmed and can't be played, as today.

## 3. The button

In the list's header, before the language switch: an icon of the layout in use and a small arrow; lit
in Rows, Cinema and Grid, grey in List. 32 px high on desktop, 44 px on a phone.

- It opens a panel of four **tiles**, two by two. Each is a small drawing of the layout, made with
  pictures of this show, with its name below and a ring on the one in use.
- A tile applies its layout and closes the panel. A click elsewhere or Escape closes it too.
- Keyboard: arrows move between tiles, Enter chooses, focus goes back to the button.
- The panel stays inside the list, also beside two languages and the pin.
- The choice is kept in this browser (`localStorage`, `sestudio.episodeLayout.v1`), not on the server.
- It appears wherever the list does: pinned, opened over the player by hovering the rail, and the phone's
  Episodes tab. The folded rail itself doesn't change.

## 4. What picture an episode gets

First that applies:

| Episode | Picture | Moves | Globe |
|---|---|---|---|
| File in a folder on this PC | its ten frames; its still until they are ready | yes | no |
| File on a network storage | its still, as in Media | no | no |
| Online, TMDB has its picture | that picture | no | yes |
| Anything else (none on TMDB, no key, sound file, broken file) | the show's artwork darkened, with the episode number large | no | online only |

- An episode that is both on disk and online counts as on disk, in the language on screen first.
- Artwork is the backdrop, else the poster cropped, else a plain tile with the number.
- The globe says "Online" to a screen reader and on hover.

**Slideshow.** The component and rules of SPEC-media.md §7: 0.8 s a frame, 180 ms fade, one beat for the
page, still under an open menu or sheet, still with *reduce motion*. Frames **always play**, on desktop
too. Only episodes in sight play or ask for frames, so a list of 133 asks for a handful. List asks for
nothing.

**TMDB pictures.** New `GET /api/tmdb/tv/{id}/season/{n}/stills` gives `{episode number: picture URL}`.

- One request per open season, asked for only when a season on screen has an online episode and a picture
  layout is in use. Kept six hours, like the airing dates.
- `id` is the one the page already found for the title, so the pictures match its artwork and cast.
- **A private title never asks TMDB** (SPEC-media.md §8). The page finds no `id` for one, so there is
  nothing to ask with.
- A failure or a missing key gives the artwork, with no message.

**Known limit.** Some sites number seasons differently from TMDB, mostly for anime. An episode TMDB
doesn't have in that season gets the artwork, but one numbered differently can get another episode's picture.

## 5. Commands

```
Frontend tests  scripts/heavy.sh npm --prefix frontend test
Backend tests   scripts/heavy.sh uv run pytest tests/web/test_tmdb.py
Build           scripts/heavy.sh npm --prefix frontend run build
```

## 6. Where the code goes

```
frontend/src/components/watch/EpisodeList.tsx     the four layouts share one row's data and actions
frontend/src/components/watch/EpisodePicture.tsx  new: §4, which picture, and the marks on it
frontend/src/components/watch/LayoutPicker.tsx    new: §3
frontend/src/episodeLayout.ts                     new: the kept choice, like playlistCollapsed.ts
frontend/src/components/media/files/Slides.tsx    the ten marks can be left out (Rows)
src/sestudio/tmdb.py, web/routes/tmdb.py          the season's pictures
```

Today the playing season and the others draw their lines in two separate places. Both go through the
same episode component, so a layout is written once.

## 7. Testing

- **Unit (vitest):** which picture for each line of the §4 table, a private title included; the kept
  choice, with a wrong stored value read as List.
- **Backend (pytest):** season answer to `{number: URL}`; episodes without a picture left out; no key; TMDB
  down; the second call within six hours asks nothing.
- **In the browser** (Playwright, on a test instance with made-up clips): each layout on desktop and
  phone; the panel by mouse, touch and keyboard; only episodes in sight ask for frames; the list
  opens on the episode playing.

## 8. Boundaries

- **Always:** test on public or made-up files; rebuild the frontend after a change; phone and desktop both.
- **Ask first:** restarting the live server; using the graphics card; any change to the List layout.
- **Never:** open, list or picture the private library; fetch from a streaming site to make a picture; add a
  dependency.

## 9. Done when

1. The four layouts and the panel match the approved mockups at 1440×900 and 390×844.
2. On a season of 12 files on disk, all in-sight episodes play within 3 s of choosing Rows the first time,
   and within 1 s once their frames are made (they start together, on the slideshow's 0.8 s beat).
3. On a list of 133 episodes, opening Grid asks for frames of the episodes in sight only.
4. While a video plays in the page, choosing Grid drops no more video frames than List does.
5. List looks and behaves exactly as before, and makes no new request.
6. TMDB coverage is measured on the user's own shows and reported before release. (2026-12-27: 1050 of
   1108 episodes over 84 seasons have a picture; 4 more seasons are not found on TMDB.)

## 10. Not in this version

- A slideshow for online episodes: it means opening each one on its site, which is slow and hits limits.
- A slideshow for files on a network storage: 1 to 2.5 s a frame (SPEC-media.md §7).
- Pictures in the folded rail, and in the lists beside a film or a YouTube video.
- Hiding the pictures of episodes not watched yet, against spoilers.
