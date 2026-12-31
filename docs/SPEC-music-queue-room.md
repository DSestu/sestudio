# Spec delta: room for the Queue, quiet joins

Status: built (2026-12-02). Checked against the code 2026-12-31. The list called "the Queue" here is the **Draft** since #634. Mockups: docs/assets/music-queue-room/index.html. Follows docs/SPEC-music-page-fixes.md; answers critique findings F1 and F2 of the 29/40 re-run (`.impeccable/critique/2026-12-02T21-46-20Z__frontend-src-views-musicview-tsx.md`).

## User stories (ranked)

1. **S1 Build on desktop.** Evening, at the desk, I pick 15–30 tracks from the tape into the Queue, then check and reorder them. I want to see at least 8 Queue rows while I do the second half, without scrolling a 3-row window.
2. **S2 Glance while listening.** Music is playing; I look at the page to see what comes next and how the mix flows. The Queue is the main thing, the tape is background.
3. **S3 Is my mix OK?** Before I hit Play, I want one answer: "fine" or "these 3 places are rough", not a warning on every row.
4. **S4 Fix the bad ones.** When a join is really rough I want it marked on that row and a way to fix it, or all of them at once, with Undo.
5. **S5 Phone Queue.** On the couch, the Queue page shows 6+ rows on a 390 px phone and doesn't look like an error list.

## Before this change

- The tape always takes about 45% of the centre column; the Queue shows 2–3 rows at 1440×900 (each row is double height because of its join strip).
- Every join with any problem (key clash, tempo jump, energy jump) shows a full strip: ◆ score, Clash, BPM, Hold/Lift/Ease, Fix. In a hand-ordered Queue that is nearly every join.

## New behaviour

### Tape fold (desktop, S1, S2)
- The tape folds to its bar: the tape bar (source chip, count, Order/Colour, legend) and the minimap strip stay; the sigil rows hide. A fold row under the minimap says what is hidden: "Bob Marley · 25 tracks · tape folded · **Show the tape**".
- It folds by itself the first time in a session you add a track to a Queue that already has one, and whenever you click into the Queue. It unfolds when you click the minimap, the fold row, a quick chip, or open something from the Explorer. A manual fold/unfold is remembered (`sestudio.tape.folded`).
- Folded, the Queue takes the rest of the centre column: about 9 rows at 1440×900.
- Phone: no change (the tape and the Queue are already separate screens).

### Quiet joins (desktop and phone, S3, S4, S5)
- A join's mark stays: smooth = nothing, close = a small yellow ◆ in the gap between rows, rough = red.
- Only **rough** joins show text, as one compact line in the gap: "◆ 57 Clash · Fix" (BPM and Hold/Lift/Ease move into the tooltip of a close join's ◆). Rows are single height otherwise.
- Hover or focus on a close join's ◆ shows its full detail (score, key relation, BPM, Hold/Lift/Ease) through the existing Term tooltip; on a phone, a tap on the ◆ opens it.
- The Queue's toolbar gets one summary: "**3 rough joins** · Next › · Fix all". With none: "Joins look good". Next scrolls to and focuses the next rough join.
- On a phone, Fix all first asks in a sheet ("Fix all 3 rough joins?"), since the moved rows may be off screen.
- **Fix all** applies each rough join's "better spot" (the move the Fix panel already offers), in order, as one change with one Undo toast ("Fixed 3 rough joins · Undo").

## Success criteria

- At 1440×900 with the tape folded, ≥ 8 Queue rows are visible.
- In a 92-track hand-ordered Queue, only rough joins carry text; the rest of the gaps are a ◆ or empty.
- Fix all, then Undo, returns the exact previous order.
- axe stays at 0 on `#/music` at 1440 and 390; the TV station fps is unchanged.

## Resolved questions

1. The tape folds by itself on the first add of a session (and when you click into the Queue).
2. Fix all moves tracks only (each rough join's "better spot"); it never adds bridge tracks.
3. The header's "N rough joins" count on a blend playlist moves into the summary line, so it is said once.

## Out of scope

- Renaming any term. The other critique findings (F3–F19) except those already shipped in #629.
