# Spec: Music page fixes (critique of 2026-12-02) — V1

> Status: approved 2026-12-02. Source: the impeccable critique of the Music page (24/40),
> `.impeccable/critique/2026-12-02T20-21-58Z__frontend-src-views-musicview-tsx.md`, all 27 findings,
> corrected below after a second look at the live page. Mockups:
> [`docs/assets/music-page-fixes/index.html`](assets/music-page-fixes/index.html) (desktop 1440 and
> phone 390, built on screenshots of the live page; tick "Show before" to compare). Where this text
> and the mockups disagree, this text wins.
>
> The words stay (Blend, Fits, Orbit, joins, Lean/Only): the user chose tooltips, not renames.
> Out of scope: the full-screen player, the stage and the TV station.

## 1. Corrections to the critique

The critique's screenshots were taken 2.5 s after load, before the analysis summaries arrived.
After 15 s the live page shows 1 unread track, not 566, and the phone shows the Queue line and the
player bar. So:

| Finding | Was | Now |
|---|---|---|
| F1 | 566 unanalysed tracks turn the page grey (P1) | The **first load** shows "Unread 566", "?" facts and "not read yet" on every row for 3–15 s, which reads as "nothing is analysed" (P1, same fix, other wording) |
| F2 | Bar title "…" (desktop) | Desktop recovers once the track info loads; the **phone bar still shows "…" after 15 s** (P1, confirmed) |
| F8 | Phone hides what plays (P1) | Phone shows the bar and the Queue line; the Queue sits below search, chips, three toolbar rows, the legend and the tape (P2: solved by P2's shorter toolbar) |
| F28 (new) | — | The phone bar's glass lets the page text read through it (TrackInfo's title shows behind the bar's own title) (P2; verify on a real phone, SwiftShader may blur less) |
| F29 (new) | — | Queue join chips read "0 bpm" for no tempo change (P3: say "same tempo", or "+4 bpm") |

## 2. User stories (ranked)

| # | Story | Where it lands |
|---|---|---|
| S1 | On the couch with the phone: tap a track and play it, or queue it, in one more tap | P4 track sheet |
| S2 | See what's playing on any screen, title and artist, at once | P3 bar title fallback; F2 |
| S3 | Open the page and trust what I see while it loads | F1 loading line |
| S4 | Change how the tape is ordered or coloured without the controls taking the page | D1 desktop rows, P2 phone View sheet |
| S5 | Understand a word I don't know (Blend, Fits, Orbit, joins) where I meet it | D2 tooltips |
| S6 | Read the playing track's facts without scrolling past graphs | D3 folds |
| S7 | Use the whole page with a keyboard or a screen reader | §4 accessibility |
| S8 | Save the Queue as a playlist without a browser pop-up | F5 save dialog |

## 3. What was decided

| Topic | Decision | Findings |
|---|---|---|
| Loading line | While the summaries of the library's tracks are still arriving, the legend row is replaced by "Reading the library's analysis…", a thin progress bar and "212 / 566"; the tape draws neutral silhouettes (no grey "unread" colour), TrackInfo shows a skeleton instead of "?", and the per-row "not read yet" is not drawn. When `/api/music/analysis/status` says `running`, the same line reads "Analysing 12 of 85". "Unread N" keeps its place in the legend only for tracks the analysis has really not read. | F1 |
| Player bar title | Falls back to the queue item's stored title and artist, then to the library track in `all`; never a bare "…". Same on phone and desktop. | F2 |
| Player bar structure | The bar stops being a `role="button"` with buttons inside. The art + title block becomes the button that opens the player ("Open the player: <title>"); Play, Send to TV, Close and Expand sit beside it. Enter and Space on the block open the player; Enter on a control does only that control. | F3 |
| Close (was Stop) | Neutral ✕, label "Close the player", `text-base-content/70`; no red. Same action as today's Stop. | F21 |
| Phone bar | A 32 × 4 px grabber on its top edge (drag up still opens the player); glass made opaque enough that the page doesn't read through (`bg` at ≥ .92 under the blur). | F20, F28 |
| Desktop tape bar (D1) | Two rows. Row 1: source chip, count · length, spacer, **Add all to Queue** (or "Add all to <open playlist>"). Row 2: "Order" + Grouped / Best blend (+ Shape when Best blend), "Colour" + Mood / Energy / Genre, the grouping read-back, and the blend line. Labels are visible text, not only aria. | F7, F17 |
| Phone tape bar (P2) | One row: source chip, "566 · 44 h", and one **View** button that reads back the choice ("Mood · Grouped ▾") and opens a bottom sheet with the Order (and Shape) and Colour controls at 44 px; Add all moves into that sheet. The legend stays under the row. | F7, F8, F11 |
| Quick chips | No quotes; numbers read "128 BPM", "172 BPM". | F9 |
| Track sheet (P4) | On a phone, one tap on a tape track opens a bottom sheet at once: colour swatch, title, artist · album, Tempo / Key / Mood, then **Play**, **Play next**, **+ Queue** (or "+ <open playlist>"), all 44 px, then "Fits next ›" and "All details ›" (today's TrackInfo inside the sheet). Swipe down, scrim or Back closes it. Double-tap still plays. Reuse `components/watch/BottomSheet.tsx` or `ResponsiveModal`, whichever the phone sheets of the music page already use. The phone's TrackInfo block at the bottom of the page goes away. | F10, F19 |
| Right column (D3) | Order: title block, energy and sections, the six facts, then actions **Play**, **Play next**, a spacer and a ghost "− Remove from Queue" (or "Add to Queue"; it names the Queue when the target is the Queue, the playlist otherwise). Spectrum, Balance and Harmony become fold rows that show their gist on the closed row ("Bass 26 · Mids 34 · Highs 42", "G# minor · 6 neighbours"); open/closed remembered in localStorage. Orbit's ring labels move outside the arcs, left-aligned, so no label is crossed. | F6, F16, F17 |
| Tooltips (D2) | One small house tooltip: shows on hover (desktop, 400 ms) and on long-press (phone, 500 ms), on focus too, dismisses on Esc / pointer away; `aria-describedby` on the trigger. Texts, one or two plain sentences each, for: Blend, Hand order, Best blend, Shape, Fits / Fits next, Orbit (and its rings), join score, Clash / Hold / Lift / Ease, rough joins, Fill from a flow, Lean / Only, Unread. Copy lives in one file. "Nothing moves on its own." becomes the Hand order tooltip. | F17 |
| Save as playlist | `window.prompt` is replaced by a `ResponsiveModal` with a name field prefilled with `freshName(...)`, Save disabled while empty, a duplicate name shown as an inline error under the field. | F5 |
| Removing rows | In the queue/playlist rows, Backspace no longer removes; Delete does, and every removal (key, ×, Remove button) shows a toast with **Undo**, as Clear queue does. | F6 |
| Link card | A failed link lookup shows "Couldn't read this link" plus a short reason and **Retry**, not the raw error. The phone's empty hint says "tap a track, then + Queue". | F19 |
| Explorer | Lists and Flows start folded (remembered); the Queue is no longer listed under Playlists (it has its own panel); the footer key hint shows until the first keyboard use, then hides (localStorage). | F15 |
| Bell badge | On the Music page the bell shows a dot, not the count. | F22 |
| Controls | One segmented control (`Seg`), one chip, one menu style across Explorer, TrackInfo and PlaylistBoard; heights 32 px on desktop, 44 px under `pointer: coarse`. | F11, F18 |
| Join chips | "0 bpm" reads "same tempo"; others signed ("+4 bpm"). | F29 |

## 4. Accessibility

| Topic | Decision | Findings |
|---|---|---|
| Text contrast | No text below `base-content/65` or 12 px (`text-[11px]`, `[10px]`, `[9px]` → 12 px; `/30`–`/55` text → `/65` at least). `/30`–`/45` stays for non-text (rules, tracks, silhouettes) only. axe `color-contrast` must report 0 on `#/music` at 1440 and 390. | F4 |
| Group header | The tape's group head ("Bob Marley") becomes semibold, `tracking-tight`, at ≥ 4.5:1 (Tight Heading Rule). | F24 |
| Tape keyboard | Home / End, PageUp / PageDown (one screen of tracks), **P** jumps to the playing track, type-ahead on titles. The minimap becomes `role="slider"` with arrow keys. | F12 |
| Tape semantics | Playing track: `aria-current="true"` and a visible non-colour marker (a ring plus the dot). Accessible name: "title, artist, mood, BPM". Multi-selection uses `aria-selected` in a listbox pattern, single focus stays `aria-pressed`. | F13 |
| Reorder | Each row's menu gets Move up / Move down; Alt+↑ / Alt+↓ move the focused row. The grip becomes a real button with a 44 px target on touch. | F14 |
| Live regions | One polite `aria-live` region on the page announces "Ordering…", "Added 12 tracks", "Removed …", and the loading line's end. | F23 |
| Structure | The "Music" page title is the `h1`; the desktop rail and the right column get `aria-label`s; interactive children move out of the four `<summary>` elements. | F25, F26, F27 |

## 5. Commands

```
Build:   cd frontend && npm run build        (WSL main checkout: /mnt/c/Windows/System32/cmd.exe /c "npm run build")
Test:    cd frontend && npx vitest run
Lint:    cd frontend && npm run lint
Preview: .claude/skills/live-preview/preview.sh   (from a worktree)
A11y:    axe-core via Playwright on #/music at 1440x900 and 390x844 (script pattern in /tmp/critique-music/b/axe.py)
```

## 6. Where the code lives

- `frontend/src/views/MusicView.tsx`: save dialog, link card, page header.
- `frontend/src/components/music/library/`: `MusicSurface.tsx` (phone layout, quick chips, track sheet), `TapeBar.tsx`, `Tape.tsx`, `TrackInfo.tsx`, `Orbit.tsx`, `Explorer*.tsx`, `PlaylistBoard.tsx`, `PlaylistRows.tsx`.
- `frontend/src/components/music/PlayerBar.tsx`, `Queue.tsx`.
- New: one tooltip component and one copy file for the term definitions, next to the music components.

## 7. Testing

- Vitest for the logic that changes: the bar's title fallback, the tape's new keys (Home/End/Page/P/type-ahead), keyboard reorder, the save dialog's validation.
- axe on `#/music` at both sizes: 0 serious violations.
- Headless screenshots at 1440 × 900 and 390 × 844, before and after each PR, compared with the mockups.
- By hand on a real phone: P4 sheet, View sheet, bar grabber and glass (F28).

## 8. Boundaries

- Always: rebuild `frontend/dist` after each frontend change; stay on the hue-240 ramp and existing tokens (DESIGN.md); keep reduced-motion handling.
- Ask first: renaming any of the music words; anything that changes the full-screen player, the stage or the TV picture; new dependencies.
- Never: run tests that write against the live server; drop a spec line without asking.

## 9. PR plan

Each PR ships on its own and leaves the page working.

1. **Player bar**: title fallback, title block as the button, neutral Close, phone grabber and opaque glass. (F2, F3, F20, F21, F28)
2. **Loading line**: legend progress line, neutral silhouettes, TrackInfo skeleton, no "not read yet". (F1)
3. **Tape bar**: desktop two rows; phone one row + View sheet; quick chips. (F7, F8, F9, F11)
4. **Phone track sheet**: tap opens the sheet; the bottom TrackInfo goes; empty hint wording. (F10, F19)
5. **Right column**: facts first, actions, folds, Orbit labels, Remove wording. (F6 button part, F16)
6. **Tooltips**: component, copy file, wired on every term in §3; join chip wording. (F17, F29)
7. **Save dialog, removal Undo, link card**. (F5, F6, F19)
8. **Accessibility pass**: contrast floor, group header, tape keys and semantics, reorder, live region, h1/landmarks/summary. (F4, F12, F13, F14, F23, F24, F25, F26, F27)
9. **Explorer and consistency**: folds, Queue once, first-run hint, bell dot, one Seg/chip/menu. (F15, F18, F22)

Then `/impeccable polish` and a fresh critique.

## 10. Success criteria

- No screen of the page shows "…" for a playing track, "?" facts or "Unread N" for tracks the server has analysed.
- On a phone, a track goes from the tape to playing in 2 taps (tap, Play) with nothing below the fold.
- axe on `#/music`: 0 `color-contrast`, `nested-interactive`, `label-content-name-mismatch` at 1440 and 390.
- Every term in §3's tooltip list has a definition reachable by hover, long-press and keyboard focus.
- Re-run critique scores ≥ 30/40.

## 11. Out of scope (deferred)

- A first-run "analyse my library" flow (critique question 1): the loading line covers the trust problem; a guided first run is a separate spec.
- A phone page without explorer and tape (critique question 2).
- Renaming the music vocabulary.

## 12. Resolved questions (approved as proposed, 2026-12-02)

1. P2 moves **Add all** into the phone's View sheet.
2. D3: "Remove from Queue" is a quiet ghost button, not red.
3. Tape key **P** jumps to the playing track.
