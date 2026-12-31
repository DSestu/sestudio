# Spec delta: the Playback panel

Status: implemented (design approved and built 2026-12-25)

Changes [SPEC-below-player.md](SPEC-below-player.md) (the Playback row and
sheet) and replaces the performance panel of 2026-12-09 (cards and matrix), whose
rules that still hold are under "What fits" and "Server". What isn't named here
stays as the first says. With AI voices or AI subtitles on offer,
[SPEC-playback-faces.md](SPEC-playback-faces.md) splits it in Picture and Sound.

The approved mockup holds captures of a real watch page, so it isn't in the repo.

## Objective

Playback is where you choose how the video looks and see why it plays the way
it does. Today it opens where you can't use it and contradicts itself:

- Desktop: 56 of 316 px are on screen when it opens under the line.
- Phone: once loaded, the sheet covers 65–77% of the video.
- "Nothing is limiting playback" can sit beside "Dropping frames".
- The matrix repeats the two pickers above it.

Stories, ranked:

1. I change quality or frame rate in one tap, still seeing the picture.
2. I pick an AI frame rate and see when it starts, and that it did.
3. I see how many seconds are loaded, and how many of them are AI's.
4. When it stutters, one sentence says why, with a button that fixes it.

## Before this change

`WatchView` shows `PlaybackPickers`, `SmoothnessReadout` and
`BrowserPerformance` (verdict, KPI cards, matrix) in a row that folds open
under the line on desktop, and in a `BottomSheet` on phone. Its open state is
remembered.

## New behavior

### Where it opens

- **Desktop (lg and up): a popover on the Playback button**, 392 px wide.
  Below the button when the whole panel fits there, else above it, over a
  corner of the video. Its edge lines up with the button's row: the right edge
  when the button is on the right (series), the left edge otherwise (video).
  Never taller than the window less 16 px; past that it scrolls inside.
- **Phone: the sheet, below the video.** Opening it scrolls the page so the
  player docks, undimmed. The sheet's top never goes above the video's bottom
  edge; past that it scrolls inside.
- It closes with its ✕, Esc, the Playback button, or a press outside. A press
  on the player doesn't close it: you can pause and seek while tuning.
- Phone: a drag down closes it too, from anywhere on the sheet while it is
  scrolled to its top. It follows the finger; let go before 30% of its height
  and it goes back, unless it was a flick. Every `BottomSheet` does this.
- Focus moves in on open and returns to the button on close. The button's
  `aria-expanded` is right on both layouts.
- It starts closed on every page. `watch.playbackOpen` goes away.

### What it holds, top to bottom

1. **Verdict.** One headline, one line under it, at most one button.
2. **Frame buffer.** One 18 px row: "Frames", `AiHill` 10 px tall over the next
   30 s, and at its end the seconds loaded (in the browser) of those drawn (on
   the server), as "16/22 s". Faint lines mark 10 s and 20 s; a white one, now.
   The grey line under the hill is the video. With no AI frames: the grey line
   alone and "Original".
3. **Quality.** One segment per choice: Auto, then heights from low to high.
   The last is "Source", untouched, with its height under the word. Past seven choices
   it takes two rows.
4. **Frame rate**, and **Smoother, drawn by AI**, side by side: the original
   rates, then AI's. Widths follow how many choices each has. While AI frames
   are on their way, the chosen segment fills up to the moment they show.
5. ~~Anime, held drawings.~~ In Settings › Playback only since 2026-12-27, as **Smooth repeated frames**: Off, 4 or 8. It is the server's, not this video's.
6. **Metrics**, 2 × 2: Source (CPU), AI speed (GPU, with the real-time mark),
   Connection (what this choice needs), Dropped frames (last minute, counted
   from when the panel opened).
7. **Audio**, for a file on disk with several tracks, as today.

A choice that doesn't fit (see "What fits") carries a triangle, and its
accessible name says why. Hovering or focusing a choice shows what it would
cost in the AI speed and Connection metrics; the others dim.

The matrix, the KPI cards' borders, "Playing now" and `SmoothnessReadout` go
away.

### What fits (`perfMatrix.ts`)

- **Connection:** `need × 1.15 ≤ link` fits, `need ≤ link` is tight, above that
  it won't fit.
- **GPU:** 1.2× real time or more fits, below that is tight. Below 1× the
  source's rate plays.
- The worse of the two decides.
- **AI speed** is the live draw speed of the setting playing, from how long drawn
  segments take to build. Before one is built, it is the server's estimate from
  its benchmark.
- **The hill** (`AiHill`), over the next 30 s from what plays now: flat at the
  source's rate, raised where the frames are AI's. Outlined is ready on the
  server, filled is in the browser. The outline pours at the GPU's pace, the fill
  in 0.7 s once a piece arrives.

### Server

- `/media/options`: `ai_speeds` (for each offered rate and height, the estimated
  × real time, null at rates not drawn), `ai` ("ready", "no_gpu", "disabled" or
  "preparing") and `drawable_rates` (the rates AI could draw above the source's).
- `/media/metrics`: `ai_speed`, the live × real time of the drawn builds, null
  when none was built lately.

### The verdict

One source of truth, first match wins. Never "smoothly" at 0 fps shown.

| When | Headline | Under it | Button |
|---|---|---|---|
| No source plays | Nothing is playing | No source answered. | Choose source |
| Paused | Paused | the setting | |
| Player isn't asking for video | Waiting for the player | Press play. | |
| Server too slow | The server can't keep up | why, with CPU or GPU | Use *lighter choice* |
| Connection too slow | Your connection is too slow | needs X, you have Y Mb/s | Use *lighter choice* |
| GPU behind | *N* fps is too heavy | Playing at *source* fps instead. | Use *best rate that fits* |
| Buffer under 5 s | Filling the buffer | *n* s so far | |
| Frames dropped in the last 10 s | This device is dropping frames | *n* in the last minute | Use *lighter choice* |
| AI chosen, not on screen | *N* fps starts in *n* s | Playing *source* until then. | |
| Otherwise | Playing smoothly | *height* at *rate*, with AI frames or same as the source | |

No button when no lighter choice fits. With nothing playing, only the verdict
shows, and Send to TV is disabled.

### Special cases

- **AI being set up:** the AI side shows the step and its progress in place of
  its choices.
- **No GPU, AI off, or nothing to draw:** no AI side; the reason
  (`Choices.noAi`) is one line under Frame rate. AI speed is left out and the
  other metrics share its place.
- **Live stream:** no pieces to place, so the flat bar without AI seconds.
- **The server can't measure the video:** the pickers for what the player
  found, and the verdict. No buffer key, no metrics.
- **TV:** see [SPEC-casting.md](SPEC-casting.md).

### The line under the player

- Phone: Playback gets its label; every button is 44 px tall.
- Download becomes a quiet button like the others.
- Pop out stays. The mockup's first rounds dropped it as a duplicate of the
  player's picture-in-picture, but only Pop out keeps captions and controls.
- Autoplay and Shuffle leave the panel. Shuffle is already in the rail and the
  episode list; Autoplay joins it in both. Videos keep theirs in Up next.

### Motion

- Popover: 140 ms, opacity and 4 px; closing 120 ms.
- `BottomSheet`, wherever it is used: 180 ms up; closing 140 ms down.
- The chosen segment slides 180 ms. The verdict fades 120 ms, only when its
  kind changes, not each second of a countdown.
- `AiHill` keeps its pour. Nothing waits on motion; reduced motion snaps.
- Nothing above or beside a choice moves when you press it.

### Settled while building

- The headline has a line to itself, with the button beside the line under it.
  The button's height is always kept, so a new verdict moves nothing below.
- AI rates too heavy for the GPU at the quality picked stay in place, marked and
  not pressable, so a change of quality moves no choice.
- The arrows move between choices without picking: each pick has the server
  start over. Enter or Space picks.
- Two headlines are not in the table: "Looking for a source" while sources are
  tested, and "Measuring…" until the first figures.
- 0 fps shown with video loaded reads "Waiting for the player, No new frames on
  screen yet."
- A phone page too short to scroll gets room at its end while the sheet is open.

## Success criteria

At 1440×900 and 390×844, on a series and a video:

- The whole panel is on screen when it opens, or scrolls inside itself.
- Phone: the sheet covers 0 px of the video.
- Opening, closing and 10 s of updates shift nothing on the page (CLS 0). Once
  it has data, the panel's height changes only when the video itself does.
- Changing quality or frame rate takes one press.
- Tab reaches every choice group; arrows move inside one. Esc closes, and focus
  returns to the button.
- Text is at least 12 px and 4.5:1. Phone targets are at least 44 px tall,
  desktop's at least 32 px.
- Every row of the verdict table has a unit test, including 0 fps shown and
  dropped frames while the server and connection are fine.
- Must not change: what the pickers save, what is requested from the server,
  the TV sheet, and Now Casting.

## Commands

From `frontend/`: `npm test`, `npm run lint`, `npm run build` (after every
change: the server serves `dist`).

## Boundaries

- Always: reuse `AiHill`, `aiHill.ts`, `perfMatrix.ts` and `playbackChoices.ts`;
  fix focus and closing once, in `BottomSheet`.
- Ask first: any server change (none is expected), a new dependency,
  restarting the live server.
- Never: animate the buffer outside WebGL, or fold the buffer or metrics away.

## Out of scope (deferred)

The rest of the 2026-12-25 critique, each its own change:

- ~~The stale "Trying…" banner, and the sources card opening off screen.~~ Fixed 2026-12-25.
- Every episode arriving ticked for download. Kept as it is (user, 2026-12-25).
- ~~The black band when the phone header hides.~~ Fixed 2026-12-25.
- ~~The wrong TMDB match for short titles ("H" shows M.A.S.H.).~~ Fixed 2026-12-25: the exact name wins, and a title of four letters or fewer shows nothing rather than a guess.
- ~~The diagonal flight of Send to TV on desktop.~~ Fixed 2026-12-25.
- ~~The On disk / Online switch: contrast, and running past the player's edge.~~ Fixed 2026-12-25.
- ~~Targets under 44 px on a phone, faint text in the episode list, a short episode list, two pop-out buttons, the failure banner's words, and motion over 180 ms under the player.~~ Fixed 2026-12-25. The episode list still scrolls in its own box, now half as tall again, so the playing episode and the download bar stay in reach.

## Not verified yet

- AI states ran on a real GPU's browser with made-up server figures, not with a
  server drawing frames. Check them on the Windows test instance before release.
- A real phone.
