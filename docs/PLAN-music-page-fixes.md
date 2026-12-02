# Plan: Music page fixes

Spec: [`docs/SPEC-music-page-fixes.md`](SPEC-music-page-fixes.md) (approved 2026-12-02). Mockups:
[`docs/assets/music-page-fixes/index.html`](assets/music-page-fixes/index.html). One phase = one PR;
each phase can run in a fresh context from this file plus the spec section it names. Paths are under
`frontend/src/` unless they say otherwise.

## Primary goal

On a phone or a desktop, the Music page always says what is playing and what it is loading, a tapped
track plays in two taps, every control is readable and usable by keyboard and screen reader, and the
music words explain themselves where they appear.

## Phase 0: Documentation discovery (done 2026-12-02)

> **How this serves the primary goal:** every later phase copies an existing pattern instead of
> inventing one, so the fixes look and behave like the rest of the app.

### Allowed APIs and patterns (verified by reading the code)

| Need | Use | Where |
|---|---|---|
| Track title lookup | `useTrackInfo(q)` → `(id) => TrackInfo \| undefined`; non-hook `trackInfo(id)` | `musicQueue.ts:447,450`; `TrackInfo` type `:403` |
| Library tracks outside MusicView | `useDownloadedLibrary()` + `useLibraryTracks()` + `albumsOf()` | `downloadedLibrary.ts:44`, `musicLibraries.ts:169`, `musicLibrary.ts:67`; pattern in `mix/Popover.tsx:2–4` |
| Phone sheet / dialog | `ResponsiveModal({ onClose, boxClassName, children })` + `useModalBack(open, onClose)`, portalled | `components/ResponsiveModal.tsx:15`, `useModalBack.ts:50`; copy `QueueActions.tsx:21,54–83` |
| Swipe | helpers in `components/music/swipe.ts` (tested in `swipe.test.ts`) | read before use |
| Toast with Undo | `toast(text, undo?)` | `components/music/toast.ts:15`; example `adding.ts:37–56` |
| Playlist edits with Undo | `removeItems(node, itemIds)` → `edit()` already toasts Undo | `library/playlistEdit.ts:51–70,88` |
| Tooltip starting point | `BlendMark.tsx:101–129` (hover + focus, portalled, phone sheet) | no shared tooltip exists |
| Popover with Esc / outside / focus return | `library/RailPopover.tsx:20–40` | |
| Persisted fold | `Section` with `sestudio.explorer.folded` | `library/Explorer.tsx:232–258` |
| Segmented control | `Seg` from `library/TapeBar.tsx:17–25` (the one to standardise on) | also `crates/build/Seg.tsx`, `mix/Popover.tsx:40` (to retire) |
| Analysis status | `librariesApi.analysisStatus()` → `{done,total,running,modes}` | `musicLibraries.ts:183–191`; polling example `views/settings/Music.tsx:16` |
| Summaries store | `useSummaries(ids)` → `{get, v}`; internal `wanted`, `missedAt`, `busy` | `musicMeta.ts:34–37,41–59,148–157` |
| Signed BPM wording | `dt === 0 ? 'same BPM' : \`${signed(dt)} BPM\`` | `BlendMark.tsx:20` |
| Bell | `ActivityBell()` badge `:40`; AppShell knows `view` | `components/PageHeader.tsx:28–43`, `AppShell.tsx:76,209,242` |
| Page title | `PageHeader` → `CardTitle` renders `h2` | `components/PageHeader.tsx:100–103,138` |
| Tests | Vitest 4, **node env, `*.test.ts` only, no jsdom** → test pure helpers | `vite.config.ts:18–23`; copy `library/playlistEdit.test.ts` |

### Facts that adjust the spec (no change of intent)

- Removal already has Undo everywhere (`adding.ts:37–41`, `playlistEdit.ts:63–66`). F6's work is
  only: drop Backspace at `Queue.tsx:93` and the button changes in Phase 5.
- The server has no duplicate-name error (`src/sestudio/music/playlists.py:122–126`): the save
  dialog checks names on the client against `usePlaylists()`.
- `ToastBar`'s `role="status"` mounts with its text, so it is not a reliable live region: Phase 8
  adds one persistent region.
- The draft Queue is already filtered out of Playlists (`musicPlaylists.ts:157`). The "Queue 46"
  in the explorer is likely a saved playlist named "Queue": Phase 9 checks the data and leaves a
  real playlist alone (asks the user if so).
- `useSummaries` can't tell "not fetched yet" from "no summary": Phase 2 adds an export for that.
- Queue items carry `title`/`artist` only for online tracks (`musicQueue.ts:18–28`), so Phase 1's
  fallback must reach the library tracks too.

### Anti-patterns (all phases)

- No new dependency (no testing-library, jsdom, tooltip or sheet library): spec §8 says ask first.
- No `.tsx` test files (vitest only includes `*.test.ts`).
- No new colours, fonts or greys: DESIGN.md hue-240 ramp, Signal Blue for the one active thing.
- Don't invent API routes; nothing in this plan needs a backend change.
- Rebuild `frontend/dist` after every phase (`npm run build` in `frontend/`; main checkout on WSL:
  `/mnt/c/Windows/System32/cmd.exe /c "npm run build"`).

### Every phase's verification baseline

`cd frontend && npx vitest run && npm run lint && npm run build`, plus headless screenshots of
`#/music` at 1440×900 and 390×844 compared with the mockups. axe runs from Phase 8 on (script
pattern `/tmp/critique-music/b/axe.py`, Playwright with
`~/.cache/ms-playwright/chromium_headless_shell-1248/.../chrome-headless-shell`; the live server
needs the plain-HTTP proxy pattern from `/tmp/critique-music/proxy.py`, or use the worktree preview).

---

## Phase 1: Player bar (F2, F3, F20, F21, F28)

> **How this serves the primary goal:** the bar is the one thing visible on every screen; after this
> it always names the playing track and its buttons do only what they say.

**Implement**
1. Title fallback inside `useTrackInfo` (`musicQueue.ts:450–461`) so all six callers benefit
   (`NowCastingBar.tsx:66`, `player.ts:146,178`, `Transport.tsx:46`, `Layer.tsx:74`, `PlayerBar`):
   order = loaded `tracks` map → queue item's own `title/artist` → library track. Extract the pick as
   a pure `pickTrackInfo(...)` and test it. Also catch `loadTracks()` failures and retry (the
   uncaught reject at `:426` leaves the map empty until the queue changes).
2. `PlayerBar.tsx:86–150`: the outer `div` loses `role="button"`, `tabIndex`, `aria-label`,
   `onKeyDown`. The swatch + title block becomes a `<button>` "Open the player: <title>" with the
   same `onClick` (keep the drag handlers on the outer div). Play, SendToTv, Close, Expand stay as
   siblings.
3. Stop → Close: ✕ icon, `aria-label="Close the player"`, `text-base-content/70`, same
   `stopFromBar` call.
4. Phone (`max-md:`): a 32×4 px grabber at the top edge (`aria-hidden`); raise the glass opacity
   behind the bar so the page doesn't read through (check the `glass` utility in `index.css`; add a
   bar-only modifier, don't change `glass` globally).

**Verify**: `pickTrackInfo` test (loaded / online item / library fallback / nothing); Enter on Play
toggles only play; Enter and Space on the title block open the player; phone screenshot shows the
title and no text through the bar. **Guards**: no change to drag-to-open behaviour; no red left in
the bar.

## Phase 2: Loading line (F1)

> **How this serves the primary goal:** the page says it is loading instead of saying nothing is
> analysed.

**Implement**
1. `musicMeta.ts`: export `useSummaryProgress(ids)` → `{ answered, total }`, counting ids that got
   at least one answer (summary or a miss) from the existing `known` / `missedAt` maps. Pure counter
   + test.
2. `TapeBar.tsx` `Legend` (`:66–92`): while `answered < total`, render the loading line from the
   mockup ("Reading the library's analysis…", 4 px bar in `primary`, "212 / 566"). Otherwise the
   legend as today. When `analysisStatus().running` (poll every 3 s only while the page is
   mounted, like `views/settings/Music.tsx:16`), the same line reads "Analysing {done} of {total}".
3. Tape (`sigil.ts:35–39` `trackColor`): an id not yet answered draws a neutral silhouette, not
   `UNREAD`.
4. `TrackInfo.tsx:57–61` facts: skeleton bars while not answered, "?" only when answered and
   empty. `PlaylistRows.tsx:32` "not read yet": hide while not answered.

**Verify**: counter test; headless screenshot at ~1 s shows the line, at ~15 s the legend; "Unread"
appears only for really unread tracks. **Guards**: don't change the summary fetch batching.

## Phase 3: Tape bar (F7, F8, F9, F11)

> **How this serves the primary goal:** the view settings stop crowding the page, and on a phone the
> tape and Queue come up the screen.

**Implement**
1. Desktop (`TapeBar.tsx:44–62`): two rows per mockup D1. Row 1: source chip, counts, spacer, "Add
   all to <target>" (`Queue` or the open playlist's name; pass the name from `MusicSurface.tsx:210`
   where `openList?.name` is known). Row 2: visible "Order" and "Colour" labels before their `Seg`s,
   Shape after Order when Best blend, the grouping read-back, the blend line, then `children`.
2. Phone (`!wide`): one row: source chip, "566 · 44 h", a **View** button reading "{Colour} ·
   {Order} ▾" that opens a `ResponsiveModal` sheet (copy `QueueActions.tsx:54–83`) with Order,
   Shape, Colour (`Seg` at 44 px) and Add all. TapeBar needs `wide`; MusicSurface passes it.
3. `MusicSurface.tsx:37,179`: chips without quotes; numbers render as "128 BPM", "172 BPM" (the
   query stays `128`).
4. `Seg` (`TapeBar.tsx:21`): `h-7` → `h-8`, and `pointer-coarse:h-11` (Tailwind v4 variant; check it
   exists in the build, else `@media (pointer: coarse)` in CSS).

**Verify**: screenshots against D1 and P2; the View sheet opens/closes with Back. **Guards**: keep
`Seg`'s `aria-pressed`; don't move grouping controls out of the explorer.

## Phase 4: Phone track sheet (F10, F19)

> **How this serves the primary goal:** a tapped track plays in two taps with nothing below the fold.

**Implement**
1. `MusicSurface.tsx`: on a phone, `onSelect` from the Tape opens a sheet (`ResponsiveModal` +
   `useModalBack`, portalled) with swatch, title, artist · album, Tempo / Key / Mood (from `facts`),
   **Play** (`playFrom`), **Play next** (copy `MusicView.tsx:159`'s `addTracks(..., nextIndex())`),
   **+ Queue** (or "+ <open playlist>"; reuse `toggleOne`), then "Fits next ›" and "All details ›"
   (renders today's `TrackInfo` inside the sheet). Swipe down closes (use `swipe.ts`).
2. Remove the phone's `rightColumn` render at `:242`.
3. Hint at `:232`: on phone "tap a track, then + Queue".
4. `MusicView.tsx:32–58` `LinkCard`: on error show "Couldn't read this link" + a short reason +
   **Retry** (re-run the effect via a counter key).

**Verify**: phone screenshot of the sheet against P4; Back closes it; double-tap still plays.
**Guards**: desktop selection behaviour unchanged.

## Phase 5: Right column (F6 buttons, F16)

> **How this serves the primary goal:** the playing track's facts and actions come first; graphs
> wait behind one tap.

**Implement**
1. `TrackInfo.tsx`: move the facts grid (`:56–63`) above Spectrum; actions (`:88–91`) right after
   it: Play (primary), Play next, spacer, the add/remove action as a ghost button without
   `text-error`; caller labels at `MusicSurface.tsx:158` say "Queue" when `openList.draft`, else the
   playlist's name.
2. Spectrum (`:55`), Balance (`:64–71`), Harmony (`:72–85`) become fold rows with their gist on the
   closed row; persist like `Explorer.tsx:232–244` under a new key `sestudio.trackinfo.folded`.
3. `Orbit.tsx:56`: ring labels at the left edge, outside the arcs (x = 12, `text-anchor="start"`),
   fill at ≥ 4.5:1.

**Verify**: desktop screenshot against D3; no label crossed by an arc. **Guards**: TrackInfo's props
stay the same for other callers.

## Phase 6: Tooltips (F17, F29)

> **How this serves the primary goal:** every music word explains itself where it appears.

**Implement**
1. New `components/music/Term.tsx`: wraps a trigger; shows a portalled `role="tooltip"` after 400 ms
   hover, on focus, and on 500 ms long-press (touch); Esc and pointer-leave hide; sets
   `aria-describedby`. Copy positioning and the phone fallback from `BlendMark.tsx:101–129`.
2. New `components/music/terms.ts`: one map of term → one or two plain sentences for Blend, Hand
   order, Best blend, Shape, Fits / Fits next, Orbit + rings, join score, Clash / Hold / Lift / Ease,
   rough joins, Fill from a flow, Lean / Only, Unread. "Nothing moves on its own." becomes Hand
   order's text and leaves the toolbar.
3. Wire `Term` on each place these words render (rg each word under `components/music`).
4. `PlaylistRows.tsx:38`: copy `BlendMark.tsx:20` wording ("same BPM", "+4 BPM").

**Verify**: a pure test for the long-press timer helper if one is extracted; manual hover, Tab and
long-press on three terms. **Guards**: no tooltip library; don't rename any term.

## Phase 7: Save dialog and removal keys (F5, F6)

> **How this serves the primary goal:** saving the Queue happens inside the app, and one stray key
> no longer drops a track.

**Implement**
1. `MusicView.tsx:96–100`: replace `window.prompt` with a `ResponsiveModal` (+ `useModalBack`): a
   name field prefilled with `freshName(...)`, Save disabled while empty, inline error when the name
   matches an existing playlist (client-side, case-insensitive, against `usePlaylists()`), server
   errors shown inline too. Extract `nameError(name, taken)` as a pure, tested helper.
2. `Queue.tsx:93`: Delete only (drop Backspace). Removal Undo already exists.

**Verify**: `nameError` test; save, cancel, empty, duplicate by hand. **Guards**: keep
`playlistApi.saveDraft` as the save call.

## Phase 8: Accessibility pass (F4, F12, F13, F14, F23, F24, F25, F26, F27)

> **How this serves the primary goal:** the page is readable in a dim room and usable without a
> mouse.

**Implement**
1. Contrast floor in `components/music` + `views/MusicView.tsx`: `text-[9px|10px|11px]` → `text-xs`
   (12 px) on text; `text-base-content/(30|35|40|45|50|52|55)` on text → `/65`; keep low alphas on
   non-text. Worst files first: Explorer, PlaylistRows, PlaylistBoard, TrackInfo,
   crates/PlaylistView, edit/Sources, FlowLanes, FitsNext. Bound the PR to the Music page's own
   components; leave the full-screen player for later if the diff runs past ~40 files.
2. `Tape.tsx:114`: group head `font-semibold tracking-tight`, ≥ 4.5:1.
3. `Tape.tsx:69–82` `trackKey`: Home / End, PageUp / PageDown (tracks in view), **P** to the playing
   track, type-ahead on titles (500 ms buffer). Extract the next-index logic as a pure tested
   function. Minimap (`:89–98`): `role="slider"` with `aria-valuenow/min/max`, arrows move it, drop
   `aria-hidden`.
4. `Tape.tsx:135–144`: `aria-current="true"` on the playing track; a 2 px ring as the non-colour
   marker; label "title, artist, mood, BPM"; keep `aria-pressed` for selection.
5. Reorder: Move up / Move down in the row menu (`PlaylistBoard.tsx:176–180`) and Alt+↑/↓ on a
   focused row, both through the existing reorder edit so Undo comes free; grip becomes a `<button>`
   with a 44 px touch target.
6. One persistent `aria-live="polite"` region (mount in `MusicPlayer.tsx` next to `ToastBar`) fed by
   `toast()` text and the loading line's end.
7. `PageHeader`: an `as` or `level` prop so the Music title renders `h1`; `aria-label`s on the
   explorer and right-column asides (`MusicSurface.tsx:250,252`); move `Section`'s `action` out of
   `<summary>` (`Explorer.tsx:247,253`) to sit beside it.

**Verify**: axe at 1440 and 390: 0 `color-contrast`, `nested-interactive`,
`label-content-name-mismatch`, `page-has-heading-one`, `landmark-unique`; key-logic tests; Tab
through the page. **Guards**: don't change the DESIGN.md ramp; only text alphas move.

## Phase 9: Explorer and consistency (F15, F18, F22)

> **How this serves the primary goal:** fewer competing panels and one way each control looks.

**Implement**
1. `Explorer.tsx:236–244`: Lists and Flows folded by default (a default-folded list read when the key
   is absent); the footer hint (`:197–199`) hides after the first keyboard use (localStorage).
2. Queue listed twice: check the live data first. If "Queue" is a saved playlist (not
   `draft`), leave it and tell the user; if it's a draft without the flag, fix the filter at
   `musicPlaylists.ts:157`.
3. Bell: `ActivityBell` takes `dot?: boolean`; AppShell passes `view === 'music'` at `:209,242`.
4. One `Seg`: replace `crates/build/Seg.tsx` and the local copy in `mix/Popover.tsx:40` with
   `TapeBar`'s `Seg` (add a `disabled` option if Popover needs it). One menu style: PlaylistBoard's
   menus (`:176–180,197–201`) use Explorer's `bg-base-300 shadow-xl`. Chip heights h-8 desktop,
   h-11 coarse.

**Verify**: screenshots; folds persist across reloads. **Guards**: don't change what a menu does,
only its look.

## Phase 10: Verification

> **How this serves the primary goal:** proves the page meets the spec's success criteria rather
> than assuming it does.

1. Spec §10 one by one: no "…" / "?" / false "Unread"; phone tape → playing in 2 taps; axe 0 at both
   sizes; every term reachable by hover, long-press and focus.
2. Grep guards: `rg "window.prompt" frontend/src/views/MusicView.tsx` → none;
   `rg "'Backspace'" frontend/src/components/music/Queue.tsx` → none;
   `rg "text-\[(9|10|11)px\]" frontend/src/components/music/library` → none on text;
   `rg "role=\"button\"" frontend/src/components/music/PlayerBar.tsx` → none.
3. `npx vitest run`, `npm run lint`, `npm run build`.
4. Station check (CLAUDE.md): Playwright headless on `/?tv` at 1920×1080 keeps its fps.
5. `/impeccable polish`, then a fresh `/impeccable critique` on `frontend/src/views/MusicView.tsx`:
   target ≥ 30/40.
