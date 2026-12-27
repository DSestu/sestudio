# Performance panel: K1 (KPI cards + quality × rate matrix)

> Replaced 2026-12-25 by [SPEC-playback-panel.md](SPEC-playback-panel.md): the cards, the
> matrix and the verdict's wording below are gone. The fit rules (Rules), the hill (Layout,
> Player card) and the server fields (Server) still hold.

Approved 2026-12-09 from three mockups: K1 animated, dots A+C, the no-AI cases.
They are the visual source of truth; this file only says what they don't.

## Scope

The Details fold under the watch page's Playback controls, for the server's
re-encodings in the browser (desktop fold and phone Playback sheet). The DLNA
TV's panel is [SPEC-casting.md](SPEC-casting.md)'s. The Quality and Frame rate
pickers stay; the matrix is a second way to pick.

## Layout

1. **Verdict**: one sentence with a status dot. The phone gets the short version.
2. **KPI cards**: Source, AI frames, Connection, Player. Each has a figure, a
   bar and, on desktop, a sub-line. The card that limits playback turns amber
   (`lim`: Source, AI) or red (`bad`: Connection, Player) and shows "limits".
   Where AI can draw, the Player card's bar is a hill over the next 30 s, from
   what plays now (the white line): flat at the source's frame rate, raised
   where the frames are AI's. Outlined is ready on the server, filled is in the
   browser. Both pour left to right: the outline at the GPU's pace, the fill in
   0.7 s once a piece arrives. The figure counts down ("AI in 7 s"), then says
   how much the browser holds ("24 s of AI"), and the sub-line stays on the
   phone. Live streams keep the plain bar: the server has no pieces to place.
3. **Matrix**: rows are qualities (low to high), columns are offered rates
   (header with an AI tag when drawn). Each cell shows a status word (Fits /
   Tight / N fps / Won't fit), two dots, and Mb/s on desktop only. A blue outline
   marks what plays. Clicking a cell plays it.
4. **Key**: "◆ AI frames card · ● Connection card · hollow: no AI at this rate".

## Dots (A + C)

- The AI dot is a diamond and the connection dot a circle, in that order (the
  cards' order). Each dot is coloured by its own status. The AI dot is hollow
  at rates not drawn.
- The same glyph, in its live status colour, sits before the AI frames and
  Connection card titles.
- Desktop hover on a cell dims Source and Player. The AI and Connection cards
  then show that cell's needs, dashed ("13.2 of 14 Mb/s · 2160p24 would need";
  "Off · not used at 24 fps").

## Rules

- Connection fit: `need × 1.15 ≤ link` fits, `need ≤ link` is tight, above
  that it won't fit.
- GPU fit: ≥ 1.2× real time fits, below that is tight. Below 1×, the cell says
  "<source> fps", because the source's rate plays.
- The cell's word comes from the worse of the two; Won't fit wins.
- AI card figure: the live draw speed of the setting playing, from how long
  drawn segments take to build. Before one is built, the server's estimate
  from its benchmark. The card limits when the live speed is under 1×.
- The verdict animates only when the limiting part or the setting changes.

## No AI on the server

- No AI rates offered: no AI card, no glyphs, no dots, no key.
- One rate only: the matrix folds into a row of quality cards with a bar of
  need against link.
- A muted line says why. A GPU is needed, or AI is turned off in Settings.
- While the AI runtime is being fetched: dashed "Getting ready" columns for
  the rates it may draw, and the AI card shows the setup step and percentage.

## Motion

- The outline slides (transform, 180 ms, ease-smooth).
- Figures count over 180 ms with ease-out cubic. In-between frames keep the end
  value's decimals, and a new count starts from the value on screen.
- Bars use scaleX over 180 ms. Card colours fade over 180 ms.
- The verdict settles in 140 ms from opacity .45 and 2 px down.
- A pressed cell scales to .96 over 100 ms.
- No delay and no stagger. Under reduced motion, spatial motion snaps and
  colours still fade.

## Server

- `/media/options` gains three fields:
  - `ai_speeds`: for each offered rate and each height, the estimated × real
    time, or null at rates not drawn.
  - `ai`: one of "ready", "no_gpu", "disabled" or "preparing".
  - `drawable_rates`: the rates AI could draw above the source's. They're shown
    as getting ready while preparing, and named in the note where none can be.
- `/media/metrics` gains `ai_speed`: the live × real time of the media's drawn
  builds, null when none was built lately.

## Known differences from the mockups

- Rates are the server's (30, 60, 70, 90, 120, 144 when the GPU keeps up), not
  the mockups' 24/30/48/60. When the columns don't fit, the matrix scrolls
  sideways and cells keep their size.
