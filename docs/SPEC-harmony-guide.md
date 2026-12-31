# Harmony guide (spec)

How the theory in `docs/THEORY-harmony.md` becomes the in-app Harmony guide, and the
app- and DJ-specific harmony material that does not belong in a writing reference.

Mockup: `.impeccable/mocks/harmony-theory/index.html` (untracked; copy on D: in the main
checkout).

## 1. Cards come from units

Every unit of the theory doc (P0.1 … P8.4) is one card. Appendix units (A1–A10) are not
cards; they feed the "Why" folds and the Theory level.

| Unit field | On the card |
|---|---|
| Takeaway | headline |
| Plain | body (≤ 60 words) |
| Why | first fold ("Why does it sound like this?") |
| Write it | second fold ("Write with it") |
| Examples in C | the demo, played by the app's piano synth |
| Library rule | "In your library": tracks that match, with Play |
| Songs (to verify) | hidden until each song is verified |
| Needs | order in the card list; "read first" link |

### Theory levels (Settings › Music › Harmony)

| Level | What a card shows |
|---|---|
| Plain | Takeaway, Plain, demo, library examples. No jargon. |
| Plain, theory on tap | as Plain; Why and Write it as closed folds; terms underlined, tap to define |
| Theory | folds open; real terms, ratios and links to appendix units |

## 2. Where the guide opens from

1. **Mood word** on a track row (desktop popover, phone bottom sheet): two sentences from
   the mode's unit (P2.4–P2.10), "Hear it", link to the card.
2. **Join dot** between two tracks: what the move is (§4 below), "Hear the join", link.
3. **Unsure mode:** the reason in words, linking to P2.14 (five-note track), P2.15 (no
   third) or P2.16 (distortion), whichever applies.
4. **Settings › Music › Harmony › Harmony guide:** the full list with progress.

No new nav tab.

## 3. Card list and demos

Order follows the theory doc. Demos marked *built* are working in the mockup.

| Part | Cards | Demo | State |
|---|---|---|---|
| 0 | P0.1 Intervals | interval wheel with overtone dots | built (C1) |
| 0 | P0.3 Major and minor | overtone series of each triad, implied root | built (C2) |
| 0 | P0.2, P0.4 | play a dissonance and its resolution; 2×2 stability × colour grid | specced |
| 1 | P1.1 Home, P2.2 Same notes | same notes over two drones | specced |
| 1 | P1.2 A scale is seven notes | a seven-note window on the line of fifths | specced |
| 1 | P1.4 Notes that lean | dots sized by stability, arrows to where they lean | built (C4) |
| 2 | P2.1 Mood ladder | stack of fifths with sliding home; notes coloured by job | built (C3) |
| 2 | P2.4–P2.10 Modes | per mode: drone + confirming-chord loop + melody | specced (from C3) |
| 2 | P2.15, P2.16 | distortion on fifth vs thirds | built (C5) |
| 4 | P4.1 Root motion | each motion against I with shared-note dots | built (F2) |
| 4 | P4.5 Loops | four-slot loop builder, presets, smooth voicing, tension curve | built (F1) |
| 5 | P5.2 Section shapes | verse / pre-chorus / chorus with moving tension dot | built (F4) |
| 6 | P6.2 Notes outside the chord | suspension, then resolution | built (F3) |
| 7 | P7.1, P8.4 | key map: feel vs notes | built (C6) |
| 8 | P8.1–P8.3 Maps | flow graph, circle of fifths (follows the loop), Tonnetz | built (G1–G3) |

Mockup card numbers to unit IDs (the mockup still uses the old numbers):

| Mockup card | Unit |
|---|---|
| 1 Notes and octaves, 2 The fifth, 3 Intervals | P0.1 |
| 4 Major and minor | P0.3 |
| 5 A scale is 7 notes | P1.2 |
| 6 Home | P1.1, P2.2 |
| 7 The mood ladder, 14 The fifth stack | P2.1 (A6) |
| 8 Pull and release | P4.3 |
| 9 Moving between tracks | §4 here |
| 10 Lifts | P7.3 |
| 11 Exotic scales | P2.11, P2.12 |
| 12 Why Camelot isn't enough | §5 here |
| 13 Notes that lean | P1.4 |
| 15 No third | P2.15, P2.16 |
| 16 How far is far? | P7.1, P8.4 |
| 17 Other worlds | A9 (no card; a line beside "Exotic") |
| 18 Why chords move | P4.1 |
| 19 Build a loop | P4.5 |
| 20 Shape a section | P5.2 |
| 21 Suspensions | P6.2 |
| 22 Chord maps | P8.1–P8.3 |

### Library examples

- Use only tracks whose reading is sure (`unsure == False`) and whose mode matches the
  card's library rule.
- Fall back to the built example in C when none matches.
- Cards needing two tracks (joins) fall back to built examples, never to a single real
  track.

### In-context copy (draft)

- Mood word: "Phrygian · −2 · like minor, with a dark half-step above home (♭2)."
- Join: "Next door: one note changes (F → F♯), home moves with it."
- Clash: "Only 4 of 7 notes shared. Cut on a downbeat or filter one side."
- Unsure: "This track rarely plays its 2nd and 6th notes, so Aeolian and Phrygian both
  fit."

## 4. App vocabulary and the theory behind it

| App term | Meaning | Theory unit |
|---|---|---|
| Mood word (Floating … Unstable) | the mode's rung on the ladder | P2.1 |
| Brightness +3 … −3 | rung number | P2.1 |
| Exotic | harmonic minor, Phrygian dominant | P2.11, P2.12 |
| Same key | same notes, same home | — |
| Pivot | same 7 notes, different home | P2.2 |
| Modal shift | same home, one rung up or down (one note changes) | P2.1 |
| Next door | the seven-note window moved one fifth (one note changes), home moves with it | P1.2 |
| Lift / Drop | the same scale moved up or down | P7.3 |
| Clash | 5 or fewer shared notes | P1.2 table |

**Modal shift and Next door are the same note change.** One rung darker on the same home
is the note set moved one fifth flatward; they differ only in whether home stays.
Explaining both with one picture (two windows on the line of fifths plus a home marker)
removes a source of confusion.

**Shared notes vs felt distance.** Join scores count shared notes. Listeners also weigh a
shared home: the parallel minor (4 of 7 notes) feels nearly as close as next door (6 of
7) (P7.1). Separate welcome sliders for Pivot and Modal shift in Harmony moves are the
product's answer to that.

## 5. DJ and mixing material

### Camelot and Open Key

The Camelot wheel relabels the circle of fifths: 12 hours, B = major, A = relative minor
(8B = C major, 8A = A minor). Same code, ±1 hour, or A ↔ B at the same hour are "safe".

| Camelot move | In note terms |
|---|---|
| ±1 hour | Next door, 6/7 |
| A ↔ B | Pivot (relative), 7/7 |
| +2 hours ("energy boost") | a whole tone up, 5/7: a Lift |
| +7 hours | a semitone up, 2/7: a Lift |

What it cannot say:
- It knows only Ionian and Aeolian. A D Dorian track has C major's notes; Camelot calls it
  D minor (7A), one note different, so it sends modal tracks to wrong neighbours.
- It ignores mood: 8B → 8A is "perfect" but goes from brightness +2 to −1.
- It has no place for harmonic minor or Phrygian dominant, common in bass music.

The app keeps Camelot only as a fallback label (`SPEC-key-transposition.md`).

### Harmony in a mix

- Sub bass and pads clash during an overlap; drums do not. A Clash is harmless over a
  drums-only intro.
- Two sub-bass notes a semitone apart beat and sound muddy; swap the bass with EQ at the
  join.
- Energy is not mood: a Phrygian track can be the most intense of a set. Brightness and
  energy are separate axes (`SPEC-blend.md`).

### Tempo changes pitch

Without key lock, speeding a track up raises its pitch: +6 % is about +1 semitone. Two
tempo-matched tracks can then be in different keys from the ones shown. (Not yet handled
in the app.)

## 6. Detection notes

- **Key profiles:** Krumhansl–Kessler (1982), Temperley (1999), Aarden (2003); neural
  models such as S-KEY (`keynet.py`) output 24 major/minor keys, and `modes.py` reads the
  mode on top.
- **Why modes are hard:** neighbouring modes on one home differ by one note. If that note
  is rare (neuro often avoids ^2 and ^6), the reading is honestly unsure.
- **Common causes of unsure readings:** a five-note track (P2.14), power-chord and riff
  tracks with no third (P2.15), distorted layers (P2.16), maqam-style neutral intervals
  folded onto semitones (A9).
- **Locrian** readings should be rare and are often wrong (P2.10).

## 7. Open items

1. Verify every song in the theory doc's "Songs (to verify)" lines before any appears in
   a card.
2. Check every citation in Appendix B, and the Krumhansl–Kessler minor profile used in
   P7.1 and the key map.
3. Re-number the mockup's cards to unit IDs.
4. Specced demos still to build: P0.2, P0.4, P1.1/P2.2, P1.2, P2.4–P2.10 per-mode
   recipes, P3.x chord cards, P4.2–P4.4 and P4.6–P4.12, P5.1, P5.3, P5.4, P6.1, P6.3,
   P6.4, P7.2–P7.4.
5. Seventh chords in the loop builder (needed for ii–V–I and the jazz unit P4.9).
