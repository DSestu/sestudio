# Spec: the download panel ("Tracks")

Status: implemented (design picked 2026-12-26: option E, "Tracks")

Replaces how the watch page downloads: the tick boxes in the episode list, the
bar under it, and the "Confirm download" dialog. What isn't named here stays as
[SPEC-below-player.md](SPEC-below-player.md) and
[SPEC-improved-downloads.md](SPEC-improved-downloads.md) say.

## Objective

On a phone the download controls are always there, even when only watching: a
tick box on every row, "Select all for download", and a bar under the list. The
button is below the fold, and the dialog it opens is mostly source ranking.

Stories, ranked:

1. I download the season I'm watching in two taps.
2. I download this episode, or what's left from here, without ticking boxes.
3. I pick a few episodes, over several seasons, and see what I picked.
4. I see what is on disk already, and what is downloading now.
5. When I only watch, nothing about downloads is in my way.

## The way in

- One **Download** button in the line under the player, after Playback: with its
  name on desktop, an icon (44 px) on a phone. The same for films and videos.
- While this title downloads, the button says "2 of 8" (a single video: "45%") and fills a thin line.
- The episode list loses its tick boxes, "Select all for download" and the bar.
  An episode on disk keeps a small yellow mark.

## The panel

A popover on the button on desktop (500 px), a sheet from the bottom on a phone.
From top to bottom:

1. **What is picked**, in words ("Season 2, episodes 3 to 8"), and how many.
2. **Quick picks**: This one, From here, Season 2, All. One season: no "Season 2".
3. **Tracks**: one per season, its episodes numbered. Picked ones that follow
   each other join into one bar. White line: playing. Yellow: on disk.
4. **Server / This device** and **Original / Improved**; Improved opens the frame
   rate and the resolution. "Video / Audio only" for YouTube, and "Save to" while
   private mode is open.
5. **Best source first**, which opens the ranking of sites and hosts in the
   panel, and the **Download** button, which says how many. It never scrolls away.

A film or a video has no 2 and 3.

### Picking

- The season on screen is picked when the panel opens (decided 2026-12-25).
  Picks stay while the title is open, also when the panel closes.
- Click or tap an episode to pick or drop it. Drag across a track to do so for
  several; on a phone, up and down still scrolls.
- The season's label picks it whole, or clears it.
- Quick picks and season labels leave out what is on disk already, unless that
  is all there is, or the copy is what is wanted: Improved, and This device.
- An episode on disk can still be picked by hand. It counts only if there is
  something to do with it.
- Keyboard: Tab reaches each track, the arrows move in it, Space picks.
- Phone: when a season has more than 12 episodes, one season is open at a time;
  tap another's label to open it.

### Downloading

- Download starts at once: there is no second dialog.
- The button then becomes **Stop · 2 of 8 done**, filling as it goes. The
  episodes under way show their progress in the track.
- Stop cancels what is not done and picks it again.
- Picking something else brings Download back, beside what is running.
- When it ends: "8 on disk", and how many failed, if any.
- An error is said in the panel, and what was refused stays picked: one more press
  tries it again.

## Where files come from

The season on screen: the best-ranked site that has the episode, as before. The
other seasons: the site being watched, whose pages the list already reads. The
server falls back on that page's other hosts, as before.

## Not changed

- Search's "Download all" keeps the dialog: it has no season on screen. The parts
  both show (Improved, Save to, the ranking) are one component each.
- The server: same routes, same data.

## Plan (one PR)

1. `downloadPicks.ts`: quick picks, season labels, dragging, words. Unit tests.
2. `useDownloadChoices.ts` and `components/download/`: what the dialog and the
   panel share, taken out of the dialog.
3. `watch/DownloadPanel.tsx` and `watch/EpisodeTracks.tsx`.
4. The watch page: the button, the panel, and the list without its boxes.
5. Checks: unit tests, lint, build, and the real page in a browser at 1440, 390
   and 360 px, with a real download on a copy of the server.
