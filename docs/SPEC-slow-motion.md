# Spec: Slow motion — V1

Status: approved (design, 2026-12-28), built on autopilot.

## Objective

Slow a video down a lot and still watch it at a high frame rate: the speed is
applied *before* AI draws frames, so 0.25× at 60 fps shows 60 different frames a
second, not each source frame four times. The same choice in the download
windows makes a slowed file of any video.

It is a secondary feature: one quiet, folded line in each place, never saved.

## Decisions

| # | Decision |
|---|----------|
| S1 | Speeds: 0.1×, 0.25×, 0.5×, 0.75×, 1×. Nothing faster. |
| S2 | Sound: slowed at its normal pitch down to 0.5×, silent below. |
| S3 | Back to 1× on the next video. Never saved, never sent to another device. |
| S4 | Casting stays at 1×. |
| S5 | The player's own speed control and its `<` `>` keys are gone (#902). |
| S6 | Frame rates are what the *screen* shows. The original's chip follows the speed: 25 fps is 6 at 0.25×, 13 at 0.5×, 3 at 0.1×. AI rates (30…144) stay as they are. |

## What it looks like

**Playback panel, Picture tab.** Under the frame rate row, above the metrics: a
line "Speed … 1× ⌄", in the same grey as the labels, 36 px high (44 px on a phone).
Pressing it unfolds the five choices in place. Closed by default.

Only when slowed:

- the value turns primary and semibold;
- the headline is "Slow motion, 0.25×", then "6 real fps, 54 drawn by AI. No
  sound." ("Slowed sound." from 0.5×; "6 real fps." alone without AI). Troubles
  and the wait for AI frames still come first;
- the tabs say "720p, 60 fps, 0.25×" and, for the sound, "Silent below 0.5×" or
  "Slowed, …";
- the Playback button under the player carries "0.25×".

**Download windows** (watch page and Search). The same line, last of what
Improved changes. Original stays an untouched copy. Slowed, the text says "The
new file lasts 2 h 37 min instead of 39 min, with no sound."

**Motion**: only what the app has: fold and chevron 160 ms, `Segments` 180 ms,
`Roll` 160 ms, verdict fade 120 ms. No delay, no stagger; none with reduced motion.

## How it works

**Playing.** Everything stays in *film time*: seeking, subtitles, saved progress
and AI voices do not change. The server draws `round(screen rate / speed)` frames
per second of film (60 at 0.25× → 240) and the browser plays them at that speed.

- `POST /media/plan` and `GET /media/options` take `speed`. Options answer in
  screen rates (`fps` is the original's at that speed); the plan's `fps` is the
  film rate, which goes on the stream's URLs and to `/cast/live` as before.
- `POST /media/playhead` takes `speed`: what is drawn is due later by as much, and
  a slowed video also has the piece it is *in* drawn again and swapped in place. At
  0.1× a 6 s piece lasts a minute: waiting for the next would be too long.
- Above 144 frames per second of film, a piece is encoded at screen pace and its
  timestamps squeezed after (`setts`): H.264 has no level for 1440 fps.

**Files.** `improve` takes `speed`. The frames are read at source rate × speed, the
sound goes through `atempo` (none below 0.5×), subtitles and chapters are
stretched. The name ends in "(60 fps AI, 720p, 0.25x)".

A slowed file is a version of its video like the others, but:

- it is only played when picked, never in place of the original;
- it neither moves nor uses the video's saved progress: its times are not the film's.

## Success criteria

1. At 0.25× and 60 fps the video element shows about 60 new frames a second and
   `currentTime` moves 0.25 s per second.
2. Changing speed while AI frames play does not reload the player.
3. Another video starts at 1×; the saved "muted" is not changed by silence.
4. A file made at 0.5× lasts twice as long, with sound of the same length, and its
   subtitles and chapters fall on the same pictures. At 0.25× it has no sound.
5. Library, watch page and "next episode" never pick a slowed file by themselves.
6. At 1× nothing changes: same URLs, same cache names, same files.

## Out of scope (deferred)

- Slowing only a part (start and end marks): needs a trimming UI.
- Slow motion on a TV or Chromecast: receivers do not take a speed the same way.
- Faster than 1×.
- Live broadcasts: they would fall behind for ever, so the line is not shown.

## Plan

1. Backend, playing: `hls_encode.film_rate`, encoding above 144, `interpolate.offered`,
   plan, options, playhead and scheduling. Tests in `test_media_plan`, `test_downloaded`, `test_interpolate`.
2. Backend, files: `improve`, names and marks, download routes, listing. Tests in
   `test_improve`, `test_improve_downloads`, `test_downloaded_tracks`.
3. Frontend: speed store, player, Playback panel, downloads, versions. Tests beside each.
4. Check in Chrome at phone and desktop widths with stand-in frames (no GPU).
