# Harmony theory: scales, modes, fifths, dominance

Research for future in-app explanations. Each part has the theory, then **In the app**:
where the idea already lives in the code (`src/sestudio/music/modes.py`,
`frontend/src/harmony.ts`, Harmony moves, `docs/SPEC-key-transposition.md`) and an
example worth showing. Numbers marked ✓ were checked by script (interval vectors,
shared-note counts, step sums).

Pitch classes are numbered C = 0 … B = 11, as in `modes.NAMES`.

---

## 1. Where it all comes from: the harmonic series

A plucked string or a synth saw vibrates at a fundamental *f* and at 2*f*, 3*f*, 4*f*, 5*f*…
Those partials are the harmonic series. Folded into one octave, the first few give:

| Partial | Ratio to the octave below | Interval above the root | On C |
|---|---|---|---|
| 2 | 2:1 | octave | C |
| 3 | 3:2 | perfect fifth | G |
| 4 | 4:3 (from 3) | perfect fourth | C |
| 5 | 5:4 | major third | E |
| 6 | 6:5 (from 5) | minor third | G |
| 7 | 7:4 | "blue" minor seventh (31 cents flat of B♭) | ~B♭ |

Consequences that every later section uses:

- **The fifth is the strongest interval after the octave.** 3:2 is the simplest ratio
  that makes a new pitch class. Two notes a fifth apart share many partials, so they
  sound fused and stable. This is the physical root of the circle of fifths and of
  dominance (§6).
- **The major triad (4:5:6) is "in" the series**; the minor triad (10:12:15) is not as
  directly. One reason major reads as open and minor as shaded, though culture matters
  as much as acoustics (Huron, *Sweet Anticipation*, 2006).
- **The bass decides the root.** The ear hears the lowest strong partial pattern as the
  fundamental ("virtual pitch", Terhardt 1974). That is why `modes.py` gives the bass
  band (30–200 Hz) 30 % of the tonic vote.

**In the app:** a two-tone demo: play C, then C+G, then C+F♯. Show the partials of each
as dots on a ladder; the shared dots light up. The fifth lights many, the tritone almost
none.

---

## 2. Intervals: the distance between two notes, and why major relaxes and minor shades

### 2.1 The twelve intervals

An interval is the distance between two notes, counted in semitones. Each has a name,
a simple frequency ratio the ear hears it as (just intonation), and the error of the
equal-tempered version a synth actually plays ✓:

| Semitones | Name | Just ratio | Equal temp. vs just | Consonance | Character |
|---|---|---|---|---|---|
| 0 | unison | 1:1 | 0 | perfect | one note |
| 1 | minor 2nd | 16:15 | −11.7 ¢ | sharp dissonance | grinding, pressing, menace |
| 2 | major 2nd | 9:8 | −3.9 ¢ | mild dissonance | a step, motion, open |
| 3 | minor 3rd | 6:5 | −15.6 ¢ | imperfect consonance | soft, shaded, sad |
| 4 | major 3rd | 5:4 | +13.7 ¢ | imperfect consonance | bright, settled, sunny |
| 5 | perfect 4th | 4:3 | +2.0 ¢ | perfect (unstable over the bass) | open, hollow, wants to fall to the 3rd |
| 6 | tritone | 45:32 / √2 | — | strongest dissonance in the scale | unstable, splits the octave, wants to resolve |
| 7 | perfect 5th | 3:2 | −2.0 ¢ | perfect | strong, empty, stable ("power chord") |
| 8 | minor 6th | 8:5 | −13.7 ¢ | imperfect consonance | dark, yearning |
| 9 | major 6th | 5:3 | +15.6 ¢ | imperfect consonance | warm, sweet |
| 10 | minor 7th | 16:9 (or 7:4) | +3.9 ¢ (−31.2 ¢ vs 7:4) | mild dissonance | bluesy, relaxed tension |
| 11 | major 7th | 15:8 | +11.7 ¢ | sharp dissonance | strains toward the octave |
| 12 | octave | 2:1 | 0 | perfect | same note, higher |

Things to notice:

- **Simple ratio ≈ consonant.** The smaller the numbers, the more partials the two notes
  share and the fewer partials sit close enough to beat (Helmholtz 1863; Plomp & Levelt
  1965). Fifth and fourth share the most, the semitone and major 7th the least.
- **Equal temperament keeps fifths and fourths almost pure (±2 ¢) but bends thirds and
  sixths by 14–16 ¢.** Major thirds come out slightly wide and shimmer; that is the price
  of a closed circle of fifths (§3.1).
- **Inversion.** Flip an interval (C up to E = major 3rd; E up to C = minor 6th) and the
  semitones add to 12, major ↔ minor swap, perfect stays perfect. That is why the table's
  character column mirrors around the tritone.
- **Melodic vs harmonic.** Played together (harmonic), the semitone grinds. Played one
  after the other (melodic), it is the smoothest possible move: that is the leading tone's
  pull (§6.1). Same interval, opposite job.

### 2.2 Chords are stacked intervals

A triad is two thirds stacked. Four qualities exist:

| Triad | Stack (bottom → top) | On C | Feel |
|---|---|---|---|
| Major | M3 + m3 (4+3) | C E G | stable, bright |
| Minor | m3 + M3 (3+4) | C E♭ G | stable, dark |
| Diminished | m3 + m3 (3+3) | C E♭ G♭ | tense, contains a tritone |
| Augmented | M3 + M3 (4+4) | C E G♯ | tense, unresolved, dreamlike |

Major and minor contain **exactly the same three intervals** (a major 3rd, a minor 3rd
and a perfect 5th), only in the opposite order. So their sound difference cannot come
from "which intervals" alone. The next section is about where it comes from.

Sevenths add a third third: maj7 (C E G B, dreamy, soft), m7 (C E♭ G B♭, smooth, the
Dorian/deep-house chord), dominant 7 (C E G B♭, tense, pulls a fifth down because of its
tritone E–B♭), m7♭5 (C E♭ G♭ B♭, unstable, the Locrian tonic).

### 2.3 Why major sounds relaxed and minor sounds shaded

No single cause explains it. Five layers, from physics to culture, each with evidence:

1. **Fusion and root clarity (physics of the series).** C E G is 4:5:6, partials 4, 5 and
   6 of one low C. The three notes fit one harmonic series whose fundamental (C) is *in
   the chord*, so the ear fuses them into one sound with an obvious root. The minor triad
   C E♭ G is 10:12:15; the series that would contain it has its fundamental on A♭, a note
   that is *not in the chord*. The ear's root guess is less clear: the minor triad has
   more root ambiguity (Terhardt 1974; Parncutt 1988). Clear root = settled; ambiguous
   root = shaded, less resolved.
2. **Mirror image (Riemann's dualism).** 10:12:15 is 1/6 : 1/5 : 1/4 ✓: the minor
   triad is the major triad built *downward* (from undertones instead of overtones). The
   same shape, upside down: same stability by interval count, opposite direction. A nice
   visual for the app, though undertones are not physically present in sound.
3. **Triad tension (Cook & Fujisawa 2006).** Chords with two equal intervals (augmented
   4+4, diminished 3+3) sound tense, because the middle note has no clear side. Major and
   minor are the two ways out: from C E G♯, lowering G♯ to G gives major; raising C to C♯
   gives C♯ minor. Cook links "resolved by a falling semitone" to major and "by a rising
   one" to minor, and maps that onto speech: falling pitch sounds assertive, rising
   pitch sounds tentative. A proposal, not settled science, but it matches listener ratings.
4. **Speech and size (Huron; Bowling et al. 2010).** Minor intervals are a semitone
   *smaller* than major ones (♭3, ♭6, ♭7 sit lower). Sad, subdued speech is lower,
   quieter and moves in smaller steps; excited speech is higher and wider. Bowling, Gill,
   Choi, Prinz & Purves (2010) found the spectra of excited speech match major intervals
   and subdued speech minor ones. Huron & Davis (2012) showed the minor scales minimise
   average melodic step size: minor *sounds like* a lowered, quieter voice.
5. **Learning and culture.** Western children link major with happy and minor with sad
   only around age 5–6, after linking fast with happy (Gerardi & Gerken 1995; Dalla Bella
   et al. 2001). The Tsimane' of Bolivia, with little Western music exposure, show no
   preference for consonance over dissonance (McDermott et al. 2016, *Nature*). So the
   physics gives the raw material (fusion, root clarity, size) and exposure gives the
   emotional label.

**Two different axes, worth keeping apart in every explanation:**

- **Stability** (resolved vs unresolved): major and minor are *both* stable; diminished,
  augmented, the tritone, seconds and sevenths are not. Tension comes from these, not
  from minor.
- **Colour / valence** (bright vs dark): major vs minor, and the whole mode ladder.

"Minor is tense" is the common misconception; minor is *dark*, and can be fully at rest
(an Aeolian pad on one chord is calm). The app's mood words already follow the colour
axis; tension belongs with energy and clashes.

### 2.4 Intervals explain the modes

Read each mode as the 6 intervals it makes above its tonic:

| Mode | 2nd | 3rd | 4th | 5th | 6th | 7th | Raised (major/aug) count |
|---|---|---|---|---|---|---|---|
| Lydian | M | M | **A** | P | M | M | 5 |
| Ionian | M | M | P | P | M | M | 4 |
| Mixolydian | M | M | P | P | M | **m** | 3 |
| Dorian | M | m | P | P | **M** | m | 2 |
| Aeolian | M | m | P | P | m | m | 1 |
| Phrygian | **m** | m | P | P | m | m | 0 |
| Locrian | m | m | P | **d** | m | m | 0, and the 5th itself lowered |

Brightness is just how many intervals above home are on the large side. Every rung down
swaps one large interval for a small one (§4.2). The bold cell is each mode's
**characteristic interval**: the one that tells it apart from its nearest neighbour,
and the note to point at in an explanation.

The two ends get their character from the semitone:

- **Phrygian's minor 2nd above home** puts a semitone pressing down on the tonic. A
  harmonic semitone grinds (§2.1), a melodic one pulls: hence "menacing", and the
  half-step bass riffs of neurofunk and dubstep.
- **Lydian's augmented 4th** is a tritone from home, but it sits on top of a major
  triad, so it shimmers without pulling down: "floating".
- **Locrian's diminished 5th** removes the most stable interval (the fifth) from the
  tonic chord. No fifth above home, no rest: "unstable".

**In the app:**

- *Interval wheel:* a circle of 12 semitones from a tonic; tap one to hear it with the
  tonic, coloured by consonance; its ratio and partials appear underneath.
- *Major vs minor:* play C E G then C E♭ G, each drawn as a stack of partials; the major
  stack's implied root (C) sits inside the chord, the minor one's (A♭) floats outside,
  greyed. Takeaway: "Same three intervals, upside down; the major chord knows its root."
- *Stability vs colour:* a 2×2 grid (stable/tense × bright/dark) with major, minor,
  augmented, diminished placed in it, so "dark" and "tense" are never confused.
- *Mode intervals:* on the ladder, show each rung's 6 intervals as tall/short bars;
  walking down, one bar shrinks per step.

---

## 3. From fifths to scales

### 3.1 Stacking fifths

Start on F and go up by fifths: F C G D A E B. Seven fifths, folded into one octave:
**C D E F G A B**, the diatonic scale (white keys). Carry on: F♯ C♯ G♯ D♯ A♯ (E♯ B♯…).
After 12 fifths you are back near F, but not exactly:

- 12 pure fifths = (3/2)¹² ≈ 129.75; 7 octaves = 2⁷ = 128.
- The gap is the **Pythagorean comma**, about 23.5 cents (a quarter of a semitone).
- **Equal temperament** shrinks every fifth by 2 cents (700 instead of 702 cents) so
  the circle closes. That is why we can say "circle" at all, and why C♯ and D♭ are the
  same key on a synth.

### 3.2 The line of fifths and the circle of fifths

Written as a line (no enharmonic wrap):

```
… F♭ C♭ G♭ D♭ A♭ E♭ B♭ F C G D A E B F♯ C♯ G♯ D♯ A♯ E♯ B♯ …
```

Any **seven consecutive** notes on this line make a diatonic scale. Sliding the window
one step right swaps one note: F out, F♯ in (C major → G major). One step left: B out,
B♭ in (C major → F major). In 12-tone equal temperament the line wraps into the
**circle of fifths**: C G D A E B F♯/G♭ D♭ A♭ E♭ B♭ F (C).

Key signatures are just the window's position: each step clockwise adds a sharp, each
step anticlockwise adds a flat.

### 3.3 Why the diatonic scale is special

The diatonic set has properties almost no other 7-note set has (Clough & Douthett 1991,
Carey & Clampitt 1989, Balzano 1980):

- **Generated:** made from one interval (the fifth) repeated.
- **Maximally even:** its 7 notes are spread as evenly as 7 can be in 12. Only one
  shape (in all its transpositions) does this.
- **Well-formed / Myhill's property:** every generic interval ("a second", "a third")
  comes in exactly two sizes (seconds: 1 or 2 semitones; thirds: 3 or 4). This gives
  the ear two flavours of each step and makes position audible.
- **Deep scale:** its interval vector **⟨2 5 4 3 6 1⟩** ✓ (counts of semitone,
  whole tone, minor third, major third, fourth, tritone) has every entry different.
  So each interval appears a unique number of times, which means the notes are not
  interchangeable: there is only **one tritone** (F–B in C major), and it points to
  exactly one tonic. This uniqueness is what lets the ear locate "home" (Browne 1981,
  "tritone as position finder").
- **Transposition shares are graded** ✓:

  | Moved by | Fifths away | Shared notes (of 7) |
  |---|---|---|
  | 0 | 0 | 7 |
  | a fifth / fourth (±7/±5 semitones) | 1 | 6 |
  | a whole tone (±2) | 2 | 5 |
  | a minor third (±3) | 3 | 4 |
  | a major third (±4) | 4 | 3 |
  | a semitone (±1) | 5 | 2 |
  | a tritone (6) | 6 | 2 |

  Shared notes = 7 − fifths away, down to 2. A semitone up, the "closest" key by
  ear, is one of the farthest by notes. That is the exact problem
  `SPEC-key-transposition.md` solved with `lift` / `drop`.

**In the app:** the fifths span drawing. An interactive "window on the line of fifths":
drag a 7-note window along a horizontal line; the keyboard below lights the notes and
the key name updates. Then show a semitone lift as a jump of 5 windows.

---

## 4. Modes: same notes, different home

### 4.1 Rotation (relative modes)

Keep the 7 notes of C major and start the scale on each in turn:

| Start | Mode | Steps (T = tone, s = semitone) | Characteristic note vs major / minor |
|---|---|---|---|
| C | Ionian | T T s T T T s | (the major scale) |
| D | Dorian | T s T T T s T | ♮6 in a minor scale |
| E | Phrygian | s T T T s T T | ♭2 in a minor scale |
| F | Lydian | T T T s T T s | ♯4 in a major scale |
| G | Mixolydian | T T s T T s T | ♭7 in a major scale |
| A | Aeolian | T s T T s T T | (the natural minor) |
| B | Locrian | s T T s T T T | ♭5 in a minor scale (unstable tonic triad) |

These 7 are **relative** modes: one note set, 7 possible tonics. Changing which note
is home while keeping the notes is what the app calls a **Pivot** (7/7 shared).

### 4.2 Parallel modes and the brightness ladder

Now fix the tonic (say C) and compare the modes as alterations of it. Order them by how
many notes are raised:

```
Lydian      C D E F♯ G A B      +3   (Floating)
Ionian      C D E F  G A B      +2   (Bright)
Mixolydian  C D E F  G A B♭     +1   (Warm)
Dorian      C D E♭ F G A B♭      0   (Smooth)
Aeolian     C D E♭ F G A♭ B♭    −1   (Dark)
Phrygian    C D♭ E♭ F G A♭ B♭   −2   (Menacing)
Locrian     C D♭ E♭ F G♭ A♭ B♭  −3   (Unstable)
```

Three facts make this ladder more than a convention:

1. **Each step changes exactly one note**, by a semitone, in a fixed order: ♯4→4,
   7→♭7, 3→♭3, 6→♭6, 2→♭2, 5→♭5. The order of the lowered notes is itself the order
   of fifths (F♯… then B, E, A, D, G read as flats). This is the app's **Modal shift**
   (same tonic, 6/7 shared).
2. **The step-sum falls by one per rung** ✓: Lydian's steps from the tonic add up to 39,
   Ionian 38, … Locrian 33. "Brightness" is literally how high the notes sit above
   the tonic on average.
3. **The ladder is the line of fifths seen from a fixed tonic.** C Lydian uses the notes
   of G major (one sharp), C Ionian of C major, C Mixolydian of F major, … C Locrian
   of D♭ major (five flats). One rung darker = the note set one fifth flatward.
   So a modal shift and a **Next door** move are the *same note change*; they differ
   only in whether the tonic stays (modal shift) or moves with the set (next door).

That third point is worth teaching explicitly: it unifies the three harmony moves the
app already has (Pivot, Modal shift, Next door) as three ways to sit on the line of
fifths.

### 4.3 Why Dorian is the centre

Dorian is symmetric: its step pattern T s T T T s T reads the same backwards. It is the
mirror axis of the ladder (Lydian ↔ Locrian, Ionian ↔ Phrygian, Mixolydian ↔ Aeolian
are inversions of each other). That is why brightness 0 lands on Dorian and why it
reads as "neither": minor third, but a bright major sixth.

### 4.4 What each mode does in practice

| Mode | Characteristic sound | Where it shows up | Typical chord move |
|---|---|---|---|
| Lydian | ♯4: lift without pull | film scores (Williams, Elfman), dream pop | I – II (C – D) |
| Ionian | leading tone 7 → 1 | pop, trance anthems | V – I, IV – V – I |
| Mixolydian | ♭7: major without the leading tone | rock, funk, house | ♭VII – I (B♭ – C) |
| Dorian | minor with ♮6 | funk, jazz modal, deep house, liquid DnB | i – IV (Cm – F) |
| Aeolian | natural minor | most minor pop and EDM | i – ♭VI – ♭VII (Cm – A♭ – B♭) |
| Phrygian | ♭2 half-step over the tonic | metal, neurofunk, dubstep, flamenco | i – ♭II (Cm – D♭) |
| Locrian | ♭5: the tonic chord is diminished | rare; metal riffs, short passages | i° rarely sits as home |

Locrian is mostly theoretical as a key: its tonic triad (C E♭ G♭) is diminished and
contains the scale's tritone, so the ear keeps hearing the major chord a semitone above
(here D♭, the relative major's home) as the real centre. Expect true Locrian readings to be rare and often wrong.

**In the app:** `harmony.ts` `MOOD_LADDER` already holds the words and colours.
Example to show: a fixed drone on C plus a melody that walks the ladder, one note
changing at each rung, with the changed note flashing. This is the most convincing
single demo of modes there is.

### 4.5 Writing with each mode

A mode is not only a set of notes. It is a set of **expectations**: which note the listener believes is home, which notes feel like rest, which want to move, and which chords sound like they belong. You do not create a mood by picking a scale. You create it by *teaching the listener a home* and then using the one note that makes the mode different, in a place where it is heard.

#### The four tools a writer controls

1. **Establish home.** Home is heard where the music returns, rests and repeats: the bass note, the longest note, the downbeat, the end of the phrase. A drone, a pedal point or a repeated bass note makes it certain (Huron, *Sweet Anticipation*; §11.5). With no home established, any set of 7 notes just sounds like major or minor.
2. **State the characteristic note early, on a strong beat, held.** The note that separates the mode from its neighbour (§4.2) is the whole colour. Put it in the melody on a downbeat or in a chord that is repeated; do not bury it in a fast passing run.
3. **Use harmony that confirms the mode.** Each mode has one chord that *contains* its characteristic note and no note of the neighbour. Looping it with the home chord does more than any melody (§11.4).
4. **Avoid the note that dissolves it.** Each mode has a "false friend" note that would turn it into the neighbouring mode. One accidental, and the ear re-hears the neighbour.

Tension and release inside a mode are made the same way: **delay home** (hold the characteristic note or the leaning notes without resolving) and **return to home** (resolve to a stable note: ^1, ^3, ^5). The more you delay and the stronger the pull of the note you delay on (§10.2), the bigger the release.

#### Choosing a mode by the feeling you want

| You want | Mode | Because |
|---|---|---|
| Wonder, lift, hanging in the air | Lydian | major home, ♯4 hangs and never asks to resolve |
| Triumph, closure, clarity | Ionian | everything points to home and lands |
| Groove, swagger, warmth, "rolling forward" | Mixolydian | major home with no leading tone, so it never fully lands |
| Cool, smooth, mysterious but not sad | Dorian | dark home chord with one bright note (^6) |
| Sadness, calm, resignation | Aeolian | dark home, a soft downward sigh, at rest |
| Threat, tension, heat, foreboding | Phrygian | a minor chord with a semitone leaning on home |
| Disorientation, unease | Locrian | the home chord itself is broken |

#### The seven modes as a writer's recipes

Each recipe is on C as home. The "why" is the mechanism, in one or two sentences; the rest is what to do with it.

**Lydian: C D E F♯ G A B** (+3, Floating)

- **Why it sounds this way.** A major home chord is stable and bright. The F♯ would be a tritone from C, but it sits one semitone under G and leans *up toward G*, not back to C. So the tension it creates points away from home and never demands a return. The listener hangs rather than waits.
- **Chords.** C – D (I – II) is the signature: the D major chord holds F♯. Cmaj7 – D, or Cmaj7♯11 for a lush version. Keep a Cmaj7 pad as the bed.
- **Melody.** Land on F♯ over a C chord, hold it, then step up to G. Skip from ^1 up to ♯4 for the leap of wonder.
- **Bass/drone.** Pedal on C. The F♯ over a C pedal is the sound.
- **Avoid.** F natural (it is Ionian) and an F major chord. Do not end phrases on a V – I cadence with a G7 (F natural inside it).
- **Hear it.** The Simpsons theme (the ♯4 in the first phrase); Williams's "Flying" (*E.T.*). Both commonly cited; check before quoting.

**Ionian (major): C D E F G A B** (+2, Bright)

- **Why.** Everything is tied to home. B leans up a semitone to C, F leans down a semitone to E, and both land inside the C chord. The scale's only tritone (F–B) sits outside the home chord and resolves into it. Unrest is a setup, home is the payoff.
- **Chords.** I – IV – V – I, I – V – vi – IV. V (or V7) is the engine; it contains B, the leading tone.
- **Melody.** Approach C from B below or D above; end phrases on ^1, ^3 or ^5. Delay the cadence with ^2 or ^7 for tension, then land.
- **Avoid.** ♭7 over a held major chord (turns Mixolydian) if you want full closure.
- **Use it for.** Resolved endings, anthems, anything that should feel settled and expected.

**Mixolydian: C D E F G A B♭** (+1, Warm)

- **Why.** Same bright home, but the leading tone is lowered: B♭ is a whole step under C, so nothing pulls the final snap into home. The home chord with its seventh (C E G B♭) contains a tritone (E–B♭) that wants to move to F, not stay on C. The music leans forward instead of settling.
- **Chords.** C – B♭ (I – ♭VII); C – B♭ – F – C (I – ♭VII – IV – I); a C7 vamp. ♭VII is the confirming chord: the B♭ major chord holds B♭ and no B natural.
- **Melody.** Play ^1, ^5 and ♭7 as the pillars. End a phrase on ♭7 and leave it hanging, or walk ♭7 – ^6 – ^5 down.
- **Avoid.** B natural, and the V7 chord (G7 contains B): they snap back to Ionian.
- **Hear it.** "Norwegian Wood" (verses); "Sweet Home Alabama" (I – ♭VII – IV).

**Dorian: C D E♭ F G A B♭** (0, Smooth)

- **Why.** The home chord is minor (dark but stable), but the sixth is raised: A natural, not A♭. That removes the half-step press of ♭6 onto ^5 (the "sigh" of natural minor) and lays a major sixth over a minor chord. One bright note over a dark chord, so the result is neither sad nor happy.
- **Chords.** Cm7 – F7 or Cm – F (i – IV): the major IV chord holds A natural and is the confirming move. Also i – ♭VII – IV.
- **Melody.** Highlight the major 6th: circle ^5 – ^6 – ♭7, or leap from ^1 to ^6. Pentatonic runs (C E♭ F G B♭) sound Dorian over a minor chord.
- **Avoid.** A♭ and the minor iv chord (Fm contains A♭): they pull the music into Aeolian.
- **Hear it.** "Scarborough Fair"; "Eleanor Rigby"; "So What" (Miles Davis, whose first mode is D Dorian). Commonly cited.

**Aeolian (natural minor): C D E♭ F G A♭ B♭** (−1, Dark)

- **Why.** Minor home chord, stable and dark. A♭ sits a semitone above G and sinks onto it, a small constant sigh. There is no leading tone: B♭ is a whole step under C, so the landing on home is soft, not a snap. Dark and at rest: mild tension everywhere, no strong pull.
- **Chords.** i – ♭VI – ♭VII (Cm – A♭ – B♭); i – ♭VII – ♭VI (the "descending" loop); i – iv. ♭VI and ♭VII are the confirming chords, with the A♭ and B♭.
- **Melody.** Sigh from ^6 (A♭) down to ^5 (G). End on ^1, or hang on ♭3 for a sad half-close.
- **Avoid.** B natural: it makes harmonic minor and brings a strong V – i cadence, which is more dramatic, less quiet. Use it deliberately for a bigger ending.
- **Hear it.** "Losing My Religion" is commonly cited; many minor pop and EDM loops.

**Phrygian: C D♭ E♭ F G A♭ B♭** (−2, Menacing)

- **Why.** The home chord is minor and stable, but D♭ sits one semitone above C: the harshest interval (a minor second), placed against the note meant to be at rest, and it wants to sink down onto C. The scale's tritone (D♭–G) also reaches the fifth of the home chord. Home is pressed on from two sides.
- **Chords.** Cm – D♭ (i – ♭II) is the signature: the D♭ major chord a semitone over the home chord. Cm – D♭ – Cm; Cm – D♭ – B♭ – Cm. The "Andalusian" fall (Cm – B♭ – A♭ – G) is the harmonic-minor cousin (§5.2).
- **Melody.** Lean on D♭ then fall to C; a half-step riff around the root (C D♭ C B♭ C) is the whole sound. Repeat it; Phrygian works by repetition.
- **Bass/drone.** A sub-bass on C with the D♭ appearing above it. Low register makes the semitone grind (§2.1).
- **Avoid.** D natural: it turns the scale into Aeolian and the menace disappears.
- **Hear it.** Flamenco (the Phrygian cadence); metal riffs; neurofunk and dubstep. Check specific song examples before quoting.

**Locrian: C D♭ E♭ F G♭ A♭ B♭** (−3, Unstable)

- **Why.** The home chord (C E♭ G♭) is diminished: its fifth is lowered, and C – G♭ is the scale's tritone, *inside* the home chord. There is no stable fifth, and D♭ presses on home as in Phrygian. The ear tends to hear the stable major chord a semitone above (D♭, home of the relative major) as the real centre.
- **Chords.** Cdim – D♭ (i° – ♭II); a lone ♭II chord over a C pedal. Home will not hold a progression, so keep it short.
- **Melody.** Short phrases, avoid ending on ^5 (it is the unstable note). Resolve with ♭5 falling to ^4.
- **Avoid.** G natural: it turns it into Phrygian.
- **Use it for.** A passage, a transition or a riff. Hardly anything is *in* Locrian for long. Commonly cited: Björk's "Army of Me".

#### What the seven recipes show

- **The characteristic note and its chord do almost all the work.** ♯4 with II, ♭7 with ♭VII, ^6 with IV, ♭6 with ♭VI, ♭2 with ♭II. Learn the pairs and you can write any of them.
- **Brightness and tension are separate dials.** Mixolydian is bright and loose; Aeolian dark and at rest; Phrygian dark and strained; Lydian bright and unanchored.
- **Where the leading tone is.** Present (Lydian, Ionian): strong home. Absent (the rest): the music relaxes, wanders, loops. That is why loops and riffs, not cadences, are the natural form of every mode but Ionian (§11.4).

---

## 5. Beyond diatonic: the "exotic" scales

### 5.1 Harmonic minor

C D E♭ F G A♭ **B**. Natural minor with the 7th raised to a leading tone, invented so a
minor key can have a major V chord (G B D) and a real V – i cadence (§6). Side effect:
an augmented second A♭ → B (3 semitones), the "Middle Eastern" sound.

- Interval vector ⟨3 3 5 4 4 2⟩ ✓: two tritones (B–F, D–A♭), so it carries more tension
  than the diatonic set and points less uniquely to one key.
- Shares 6 notes with its relative major's set (C harmonic minor vs E♭ major) ✓ and
  5 with C major ✓. So harmonic minor sits "between" a minor key and its own dominant.

### 5.2 Phrygian dominant

The 5th mode of harmonic minor: on G, G A♭ B C D E♭ F. Phrygian with a major 3rd. It
is the sound of the V chord of a minor key, held as home: flamenco, klezmer
("Freygish"), Arabic Hijaz, lots of dubstep and neuro riffs. Same note set as C
harmonic minor, so a C harmonic minor track and a G Phrygian dominant track are a
**Pivot** of each other.

### 5.3 Melodic minor (not detected yet)

C D E♭ F G A B: minor third, everything else major. Jazz's main minor scale; its modes
include Lydian dominant (♯4 ♭7, "Simpsons" sound) and the Altered scale. Vector
⟨2 5 4 4 4 2⟩ ✓. `modes.py` notes that reading rare sets like Altered on minor tracks
was a failure mode, which is why only harmonic minor and Phrygian dominant were added.

### 5.4 Pentatonics and blues

- **Major pentatonic** C D E G A: the diatonic set minus its tritone (drop F and B).
  Vector ⟨0 3 2 1 4 0⟩ ✓: no semitones, no tritone, so nothing clashes and nothing
  pulls. It fits inside three diatonic sets (C, G, F major), which is why pentatonic
  melodies blend with so many keys.
- **Minor pentatonic** A C D E G: same notes, centred on A.
- **Blues scale**: minor pentatonic plus ♭5 (A C D E♭ E G). The "blue notes" (♭3, ♭5,
  ♭7) sit between major and minor; partial 7 of the harmonic series (§1) is one
  physical story for why ♭7 sounds natural.

For a track that only uses 5 notes, any of 3 diatonic modes fits, so the mode is truly
ambiguous. That is a likely cause of "unsure" readings (`modes.py` `UNSURE_CONTRAST`),
and the app could say so in plain words: "This track only uses 5 notes, so it fits
three scales."

### 5.5 Symmetric scales (for completeness)

Whole tone (C D E F♯ G♯ A♯), octatonic / diminished (alternating s T), augmented
(s+3 alternating). They repeat inside the octave (Messiaen's "modes of limited
transposition"), so they have no single tonic and no dominance. In EDM they show up
as tension builds and horror pads.

**In the app:** `EXOTIC` in `harmony.ts` groups harmonic minor and Phrygian dominant
off the ladder. An explanation card could place harmonic minor at "≈ −1 with a bright
leading tone": dark scale, bright pull to home.

---

## 6. Dominance: why V goes to I

### 6.1 The pull of the fifth

The fifth above the tonic (G in C) is the **dominant**; the fifth below (F) is the
**subdominant**. Three forces make V → I the strongest move in tonal music:

1. **Root motion by a falling fifth.** G → C repeats the harmonic-series relation in
   reverse: the root of the second chord is the strongest partial-relative of the first.
   Rameau (1722) called this the *basse fondamentale*; Schoenberg called falling-fifth
   root motion "strong progression".
2. **The leading tone.** B, a semitone under C, wants to rise. A semitone is the
   smallest step, so it is the clearest "almost there".
3. **The tritone resolves.** V7 (G B D F) contains B–F, the scale's only tritone. B
   rises to C and F falls to E: both voices move by a semitone, in contrary motion,
   into the tonic chord's root and third. This is the strongest voice-leading in the
   system. And since the diatonic set has one tritone only (§3.3), that tritone
   *names the key*.

Tension and release can be measured: listeners rate V7 → I as the most "final" ending
(Krumhansl 1990; Huron 2006 explains it as prediction: the ending most often heard
becomes the most expected, and meeting an expectation feels good).

### 6.2 Functions: Tonic, Subdominant, Dominant

Riemann's functional harmony groups chords by role:

| Function | Chords in C major | Feeling |
|---|---|---|
| Tonic (T) | I (C), vi (Am), iii (Em) | home, rest |
| Subdominant / predominant (S) | IV (F), ii (Dm) | moving away |
| Dominant (D) | V (G), vii° (B dim) | tension, wants home |

The basic phrase is **T → S → D → T**. Most pop loops are this cycle compressed
(I – V – vi – IV is T D T S).

### 6.3 Dominance in minor and in modes

- **Natural minor has no leading tone**: its v chord (Gm) is weak. Hence harmonic minor
  (§5.1): raise the 7th, get G major, get V – i.
- **Modes without a leading tone avoid V – I** and cadence on their characteristic
  note instead:
  - Mixolydian: ♭VII – I (B♭ – C), a "backdoor" cadence.
  - Dorian: IV – i (F – Cm), the major IV shows the ♮6.
  - Phrygian: ♭II – i (D♭ – Cm), a semitone falling into the tonic from above. This is
    the **downward leading tone**, the dark mirror of the Ionian leading tone, and
    the core of neurofunk/dubstep bass riffs.
  - Lydian: II – I (D – C), the major II shows the ♯4; the cadence floats rather than
    lands.
- **EDM tonality is often riff-based, not cadential.** Many tracks hold one tonic for
  minutes over a bass riff, with no V at all. The tonic is the note the bass returns to
  and the kick sits on (Tagg, *Everyday Tonality*, 2009; Spicer 2004 on "accumulative
  form"). That is why `modes.py` reads the tonic from the bass and from S-KEY rather
  than from chord functions.

### 6.4 Secondary dominants and tonicisation

Any major or minor chord can borrow its own V. In C: D7 → G (V/V), A7 → Dm (V/ii),
E7 → Am (V/vi). For a moment the target sounds like a tonic (tonicisation). Chained,
they make the **circle progression** E7 – A7 – D7 – G7 – C, falling fifths all the way
home, the most-used chord engine in jazz and Baroque music.

### 6.5 Tritone substitution

D♭7 (D♭ F A♭ C♭=B) holds the same tritone F–B as G7. So it can replace G7 and
resolve to C, with the bass falling by a semitone (D♭ → C). Jazz staple; in a mix it
explains why a track a tritone away can still land if a semitone bass slide connects
them (rare in practice).

**In the app:** a "Why does this feel finished?" demo: play C, then G7 → C with the
two tritone notes drawn as arrows closing onto C and E. Then the Phrygian version,
D♭ → Cm, with the downward arrow. Two cadences, bright and dark, from one idea.

---

## 7. Key relationships and modulation

### 7.1 Named relationships

| Relationship | Example from C major | Shared notes | App move |
|---|---|---|---|
| Same key | C major | 7 | Same key |
| Relative | A minor (same notes, tonic a minor third down) | 7 | Pivot |
| Any relative mode | D Dorian, G Mixolydian… | 7 | Pivot |
| Dominant / subdominant key | G major / F major | 6 | Next door |
| Parallel | C minor (same tonic, 3 notes flat) | 4 | (3 modal shifts) |
| Adjacent parallel mode | C Mixolydian / C Lydian | 6 | Modal shift |
| Whole-tone lift | D major | 5 | Lift / Drop |
| Semitone lift ("truck driver") | D♭ major | 2 | Lift / Drop |
| Tritone | F♯ major | 2 | Clash |

Note that C major → C minor (parallel) is three rungs on the ladder, so by notes it is
almost as far as a whole-tone transposition. By ear it is close because the tonic
stays. Note count and tonic distance are two separate axes; the app scores by notes
and handles the "same tonic" axis with the ladder.

### 7.2 How composers change key

- **Pivot chord:** a chord in both keys reinterprets its function (Am is vi in C and ii
  in G). Smooth because nothing new sounds until after the pivot.
- **Common-tone:** one held note links two otherwise distant chords (C → A♭ via held C).
- **Chromatic mediants:** roots a third apart, same quality (C → E, C → A♭). 1–2 common
  tones, a bright cinematic shift; the "epic trailer" sound.
- **Direct / phrase modulation:** just start in the new key at a section boundary. In DJ
  terms, a hard cut on the downbeat. Works for any distance if the cut is clean.
- **Truck-driver:** the last chorus up a semitone or tone. Pure energy lift; the notes
  barely overlap but the shape is identical, so the ear accepts it. This is the app's
  **Lift**.

### 7.3 Neo-Riemannian moves and the Tonnetz

Three operations change one note of a triad by a step and keep two:

- **P (parallel):** C major ↔ C minor (E ↔ E♭).
- **R (relative):** C major ↔ A minor (G ↔ A).
- **L (leading-tone exchange):** C major ↔ E minor (C ↔ B).

On the **Tonnetz** (Euler 1739, revived by Cohn 1998), notes sit on a triangular grid:
fifths along one axis, major thirds along another, minor thirds on the diagonal. Every
triangle is a triad; P, L and R flip a triangle across one edge. Chains like PL or LP
(C → A♭ → Fm…) explain film-score progressions that sound smooth without any key.
Tymoczko (*A Geometry of Music*, 2011) extends this to scales: diatonic scales sit on a
circle where neighbours differ by one semitone move, exactly the line of fifths, and
"voice-leading distance" between scales is the count of notes that move.

**In the app:** the shared-note count already *is* Tymoczko's scale voice-leading
distance for diatonic sets (7 − shared = notes that move). A small Tonnetz view could
illustrate a join between two tracks' tonic triads.

---

## 8. DJ systems and where they fall short

### 8.1 Camelot / Open Key

The Camelot wheel (Mark Davis, popularised by Mixed In Key) relabels the circle of
fifths: 12 hours, B = major, A = relative minor (8B = C major, 8A = A minor). Rules:
same code, ±1 hour, or switch A/B at the same hour. In note terms:

- ±1 hour = Next door (6/7).
- A ↔ B = relative = Pivot (7/7).
- "+2 hours energy boost" = a whole tone up = 5/7 shared, a Lift.
- "+7 hours" = a semitone up, 2/7 shared, also a Lift.

### 8.2 What Camelot cannot say

- **It only knows Ionian and Aeolian.** A D Dorian track has C major's notes; Camelot
  calls it D minor (7A), whose notes differ by one (B vs B♭). So Camelot sends you to
  the wrong neighbours a third of the time on modal tracks.
- **It ignores mood.** 8B (C Ionian) → 8A (A Aeolian) is "perfect", but it moves
  brightness from +2 to −1, a big emotional drop. The app's ladder makes this visible.
- **It has no place for harmonic minor or Phrygian dominant**, which are common in bass
  music.

This is the reason the app models note sets + tonic + brightness, and keeps Camelot
only as a fallback label (`SPEC-key-transposition.md` "Camelot fallback").

### 8.3 Key detection in short

- **Krumhansl–Kessler profiles** (1982): listeners rated how well each of the 12 notes
  fits after a key-setting context. Major profile (C = 0): 6.35 2.23 3.48 2.33 4.38 4.09
  2.52 5.19 2.39 3.66 2.29 2.88. Correlating a track's pitch-class profile with the 24
  rotations gives a key. Tonic, fifth and third weigh most: dominance shows up in the
  data.
- **Temperley (1999), Aarden (2003)** refined the weights from corpora.
- **Neural models** (like S-KEY in `keynet.py`) learn the same thing from audio; they
  only output 24 major/minor keys, so the mode step in `modes.py` sits on top.
- **Why modes are hard to detect:** two adjacent modes on one tonic differ by one note.
  If that note is rare in the track (neuro often avoids the 2nd and 6th, per the 46-track
  lab), the reading is unsure. That is correct, not a bug: the track does not decide.

---

## 9. Tension, consonance, and mood

- **Consonance** ranking (Helmholtz, Plomp & Levelt 1965): unison, octave, fifth, fourth,
  major third/sixth, minor third/sixth, then seconds, sevenths and the tritone.
  Dissonance comes from partials close enough to beat (roughly within a quarter of a
  critical band).
- **Brightness vs valence:** listeners link raised notes with happiness and lowered ones
  with sadness, on a near-linear scale matching the ladder (Temperley & Tan 2013,
  "Emotional connotations of diatonic modes": Ionian rated happiest, then Mixolydian,
  Lydian, Dorian, Aeolian, Phrygian). Note that Lydian came *below* Ionian there: the ♯4
  is bright but unfamiliar, so it reads as dreamy rather than happy. The app's word
  "Floating" fits that result.
- **Energy is not mood.** A Phrygian track can be the most intense of a set and an
  Ionian one the calmest. Brightness and energy are separate axes, as the Blend work
  already treats them (`SPEC-blend.md`).

---

## 10. Scale degrees and tendency tones

A mode tells you which notes are used; scale degrees tell you what each note *does*.
Degrees are numbered from the tonic with a caret: ^1 (tonic), ^2, ^3 … ^7.

### 10.1 Stable and unstable degrees

In a major or minor key the ear ranks the degrees (Krumhansl's probe-tone ratings,
§8.3, show the same order):

| Rank | Degrees | Role |
|---|---|---|
| Most stable | ^1 | home, the end of a phrase |
| Stable | ^5, ^3 | the rest of the tonic triad; places to pause |
| Less stable | ^2, ^4, ^6 | passing; lean toward a neighbour |
| Least stable | ^7 (leading tone), chromatic notes | pull hard to a neighbour |

### 10.2 Tendency tones

Unstable degrees lean toward the nearest stable one, mostly by step:

- **^7 → ^1** (B → C): up a semitone. The strongest pull in tonal music (§6.1).
- **^4 → ^3** (F → E): down a semitone. Together with ^7 → ^1 this is the tritone
  resolution of the dominant seventh.
- **^2 → ^1** and **^6 → ^5**: down a step; in minor ♭6 → 5 is a semitone and pulls
  harder (the "sigh" of minor keys).
- **♭2 → ^1** (Phrygian): the downward leading tone, mirror of ^7 → ^1.
- **♯4 → ^5** (Lydian, or a chromatic ♯4 in major): an upward leading tone into the fifth.

The rule behind them: **a semitone next to a stable note pulls into it.** That is why the
modes differ so much in feel. Count where each mode puts its semitones relative to the
tonic triad: Ionian puts one under ^1 (pull home), Phrygian one above ^1 (press down on
home), Lydian one under ^5 (lift away from home), Locrian's ^5 is itself lowered (no
stable fifth to lean on).

### 10.3 Scale-degree qualia

Huron (*Sweet Anticipation*, ch. 9) asked trained listeners to describe how each degree
feels at the end of a phrase, and compared it with how often each degree is followed by
each other in a large corpus of melodies. The two match: degrees that usually move on
(^7, ^2, ^4) are described as "unstable, pointing, restless"; ^1 as "stable, home,
pleasure, completion"; ^5 as "strong but open"; ^3 as "settled, warm". His argument:
the feeling of a degree *is* the learned expectation of what comes next. A ^7 feels like
it points to ^1 because it nearly always went there.

**Why one changed note changes the mood:** a modal shift replaces one degree with a
neighbour that has a different tendency (Ionian ^7 pulls home; Mixolydian ♭7 does not,
so the music relaxes and stops pointing). The ladder (§4.2) is a ladder of tendencies,
not only of pitches.

**In the app:** on the keyboard popover of a track, draw each scale note as a dot whose
size is its stability, with small arrows from the tendency tones to where they lean.
Switching mode moves one dot and redraws its arrow.

---

## 11. Harmonic syntax: chords in order

### 11.1 Roman numerals

Chords are named by the degree of their root; upper case = major, lower = minor,
° = diminished, + = augmented. The chords built on each degree of a scale, using only
its notes:

| Scale | I | II | III | IV | V | VI | VII |
|---|---|---|---|---|---|---|---|
| Major (Ionian) | I | ii | iii | IV | V | vi | vii° |
| Natural minor (Aeolian) | i | ii° | ♭III | iv | v | ♭VI | ♭VII |
| Harmonic minor | i | ii° | ♭III+ | iv | **V** | ♭VI | **vii°** |
| Dorian | i | ii | ♭III | **IV** | v | vi° | ♭VII |
| Phrygian | i | **♭II** | ♭III | iv | v° | ♭VI | ♭vii |
| Lydian | I | **II** | iii | ♯iv° | V | vi | vii |
| Mixolydian | I | ii | iii° | IV | v | vi | **♭VII** |

The bold chords are the ones that carry each mode's characteristic note (§4.4): use them
and the mode is audible; avoid them and the music sounds like plain major or minor.

### 11.2 Cadences: how phrases end

| Cadence | Chords | Feel |
|---|---|---|
| Authentic | V → I | full stop |
| Plagal | IV → I | soft "amen" ending |
| Half | … → V | comma; a question waiting for an answer |
| Deceptive | V → vi | the expected I is replaced; surprise, the phrase goes on |
| Phrygian half | iv⁶ → V in minor | bass falls a semitone onto ^5; Baroque slow-movement ending |
| Modal (§6.3) | ♭VII → I, IV → i, ♭II → i, II → I | ending without a leading tone |

The deceptive cadence is the textbook case of expectation (Huron 2006): V sets up a
strong prediction of I; breaking it makes a feeling of surprise that a composer can use
to extend a phrase.

### 11.3 Borrowed chords (modal interchange)

A piece in C major can borrow chords from C minor (or any parallel mode) while keeping
C as home: iv (Fm), ♭VI (A♭), ♭VII (B♭), ♭III (E♭). The borrowed chord brings its mode's
colour for a moment. Classic examples: the iv → I "sad-happy" ending (Fm → C); ♭VI → ♭VII
→ I, the "Mario cadence" (A♭ → B♭ → C) that sounds heroic. The reverse, ending a minor
piece on a major tonic chord, is the **Picardy third**.

In ladder terms, borrowing is a temporary modal shift: the tonic stays and one or two
degrees move for a bar.

### 11.4 Loop harmony in pop and electronic music

Much popular music is built on a repeated 2–4 chord loop rather than on a phrase that
heads to a cadence (Moore 1995; Biamonte 2010; Doll 2017). Loops are often modal:

| Loop | Example in A | Mode |
|---|---|---|
| i – ♭VI – ♭III – ♭VII | Am F C G | Aeolian (the "axis" loop in minor rotation) |
| i – ♭VII – ♭VI – ♭VII | Am G F G | Aeolian, rock and trance |
| i – ♭VII – ♭VI – V | Am G F E | Andalusian cadence (Phrygian/harmonic minor descent) |
| i – ♭II | Am B♭ | Phrygian; the neuro and metal riff |
| i – IV | Am D | Dorian; funk, deep house, liquid DnB |
| I – ♭VII – IV – I | A G D A | Mixolydian; rock |
| I – II | A B | Lydian; film and ambient |

A loop has no strong ending, so the tonic is decided by weight (which chord gets the
downbeat, the bass, the longest time) rather than by a V → I. Two tracks on the same loop
can even be heard with different tonics: the same Am F C G loop reads as C Ionian if the
C chord is stressed. That is a real, musical source of pivot ambiguity in the detector.

### 11.5 Harmonic rhythm, pedals and ostinato

- **Harmonic rhythm** is how often the chord changes. Fast changes push forward; slow
  ones (one chord per 8 bars, common in EDM) let rhythm and timbre take the lead.
- **Pedal point:** one note held (usually in the bass, usually ^1 or ^5) while chords
  change above it. The pedal keeps the tonic certain even when the chords wander; a
  dominant pedal (^5) builds tension before a release. EDM builds often hold a pedal
  under rising harmony.
- **Ostinato / riff:** a repeated figure that defines the key by repetition (§6.3).

**In the app:** a track's detected mode could show its characteristic chord ("this Dorian
track leans on IV") once chord detection exists. Until then, the loop table is good
explanation material on its own.

### 11.6 How chord progressions work

A progression is a path through chords. What makes a path sound *right* is mostly three things: **how the roots move**, **how many notes the chords share**, and **where the path is going** (a goal chord and the chords that lead to it).

#### Root motion and common tones

Common tones counted for diatonic triads in a major key ✓:

| Root moves | Example | Shared notes | Feel |
|---|---|---|---|
| Down a fifth / up a fourth | V → I, ii → V | 1 | the strongest, most "inevitable" motion (§6.1) |
| Down a third | I → vi, vi → IV | 2 | smooth, gentle: two notes stay put |
| Up a third | I → iii, IV → vi | 2 | smooth, a little lifted |
| Up a second | I → ii, IV → V | 0 | moves forward; every note changes |
| Down a second | I → vii°, V → IV | 0 | weak, "backwards"; sounds like retreating |
| Up a fifth / down a fourth | I → V, I → IV | 1 | open, easy; both are normal |

Two rules follow. **Falling-fifth motion drives progress** (the dominant engine). **Motion by thirds is smooth** because two notes carry over, which is why sequences of descending thirds (I – vi – IV – ii) feel flowing, not directed.

#### What goes where: the usual paths

Piston's classic table of the most common chord-to-chord moves in major (*Harmony*, 1941; drawn from common-practice classical music. Rock departs from it: it uses IV → I and the ♭VII chord far more, and V → IV freely; see de Clercq & Temperley 2011). First choice is the usual, then the less usual:

| From | Usually goes to | Sometimes goes to |
|---|---|---|
| I | IV or V | vi (also ii, iii) |
| ii | V | vi |
| iii | vi | IV |
| IV | V | I or ii |
| V | I | vi, IV |
| vi | ii or V | iii, IV |

This is the Tonic → Subdominant → Dominant → Tonic cycle (§6.2) as an actual map. The less usual moves are the ones that create surprise: use them deliberately.

#### Writing a progression by function

1. Decide the **goal**: usually the chord on bar 4 or 8 (a cadence).
2. Work **backwards** from it: V before I, ii or IV before V.
3. Fill the start with **tonic** chords (I, vi, or iii), the moves that can stay.
4. Choose a **bass line** (see 11.8); move the chords to suit it.

Example in C, four bars, goal I: I – vi – ii – V (then I). Each chord is a falling-fifth or falling-third step from the one before it except I – vi, a gentle third. Swap vi for IV (I – IV – ii – V) for a stronger subdominant.

#### Substitution

Chords with two shared notes are interchangeable in function:

- **vi for I** (shares C, E): a "deceptive" soft landing.
- **ii for IV** (shares F, A): both lead to V; ii makes a stronger V – I with the root falling a fifth.
- **iii for I or V:** a gentle tonic.
- **vii° for V:** it contains the leading tone and the tritone, so it acts as an incomplete V7.
- **Tritone substitution** (§6.5): ♭II7 for V7 (D♭7 for G7), bass slides down a semitone.

### 11.7 Progression families you can write with

All shown in C major unless marked. Use them as shapes, not as copy-paste.

| Name | Chords | What it does |
|---|---|---|
| Circle of fifths | vi – ii – V – I (or I – IV – vii° – iii – vi – ii – V – I for the full circle) | every step falls a fifth; relentless, driving to the end |
| Descending thirds | I – vi – IV – ii (or the "Pachelbel": I – V – vi – iii – IV – I – IV – V) | smooth, flowing, sequence-like |
| Four-chord pop loop | I – V – vi – IV, and its rotations vi – IV – I – V, IV – I – V – vi | a loop with no strong closure; works because every chord is a stable step from the last |
| 50s doo-wop | I – vi – IV – V | the circle, shortened; nostalgic, resolved |
| Plagal / "amen" | I – IV – I | a soft ending (§11.2) |
| Rock vamp | I – ♭VII – IV – I | Mixolydian: no leading tone, rolling groove |
| 12-bar blues | I I I I \| IV IV I I \| V IV I I (or V at the last bar) | tonic, subdominant excursion, dominant, back: the template for call-and-response |
| Jazz ii – V – I | Dm7 – G7 – Cmaj7 | the circle of fifths in seventh chords; each 7th resolves down by a semitone into the next third |
| Minor circle | Am – Dm – G – C – F – B° – E – Am | the full diatonic circle (A minor); Baroque and flamenco-adjacent |
| Andalusian | Am – G – F – E | a descending line in the bass (A G F E) with the E major as a half-close; Phrygian-flavoured |
| Chromatic mediants | I – ♭VI, I – III, I – ♭III | up or down a major/minor third with the same quality: bright, cinematic jump (§7.2) |

Why the four-chord loop works with so few rules: in a loop **every chord is a legitimate step away from every other**, and there is no V → I cadence to demand an ending. The loop itself is the form (§11.4).

### 11.8 Bass line, inversions and slash chords

The lowest note defines the **line** the listener follows. Chords are often chosen *to fit* the bass line.

- **Stepwise bass** with different chords above it gives smoothness: C – G/B – Am – Em/G – F – C/E – Dm – G is the descending-line "Pachelbel" shape (bass C B A G F E D G).
- **Inversions** (first inversion = third in the bass, written C/E; second inversion = fifth in the bass, C/G) change the *weight* of a chord without changing its harmony. First inversion is lighter and moves toward its neighbours; second inversion is unstable and usually sits just before V (the "cadential 6/4").
- **Pedal point:** one bass note held under changing chords (§11.5). Dominant pedals build tension; tonic pedals build certainty.
- **Slash chords** like F/C or Am7/E tie a changing harmony to a constant bass.

### 11.9 Minor-key progressions

The leading tone is the question (§6.3): do you want it?

- **With the leading tone (harmonic minor):** i – iv – V – i. The V is major and the cadence is forceful. Add a ii°: i – ii° – V – i.
- **Without (natural minor):** i – ♭VII – ♭VI – ♭VII; i – ♭VI – ♭III – ♭VII; i – iv – ♭VII – ♭III. Soft, looping, at rest.
- **The Andalusian fall** (i – ♭VII – ♭VI – V): the descending bass A G F E, with the V borrowed from harmonic minor to give a half-close.
- **Picardy third:** end on a major I instead of i (§11.3).
- **Mixing both:** write the loop in natural minor and save one major V for the end of the section. The surprise of the leading tone is the cadence.

### 11.10 Tension and release across a section

Progressions work at two scales: the bar-to-bar move, and the shape of a whole section.

| Section | Typical job | Harmonic shape |
|---|---|---|
| Verse | stable, tells the story | tonic-heavy loop; low tension |
| Pre-chorus | build | moves to the **predominant** (IV, ii) and ends on **V** (a half-cadence); the question |
| Chorus | arrival | starts on I (or the most stable chord), the answer; often the loop at its fullest |
| Bridge | contrast | a new key area or a borrowed/modal chord (♭VI, iv), then returns through V |
| Outro | fade or finality | tonic pedal, plagal, or the loop repeated |

Levers to control tension *inside* a progression:

- **Delay home:** hold the predominant or dominant for extra bars, or land on a "wrong" chord (deceptive V → vi).
- **Raise the stakes:** add the 7th to V (V7), the ♭9, or use a secondary dominant (A7 → Dm) so the pull is stronger.
- **Quicken the harmonic rhythm** near the cadence: one chord per two bars, then one per bar, then two per bar.
- **Move the bass up** step by step (a rising line is tension, a falling line release).
- **Remove the root:** play only the chord's top notes, or invert so the bass is off-root, so the home chord feels less settled until the root drops back.

### 11.11 Melody over the chords

- **Chord tones on strong beats.** The note of the melody on the beat is usually in the chord (^1, ^3, ^5, or a chord's 7th). Between beats, step through passing notes.
- **Non-chord tones are small tensions that resolve:**
  - *Passing tone:* a stepwise note between two chord tones.
  - *Neighbour tone:* steps away and returns.
  - *Suspension:* a note held over from the previous chord that clashes, then steps down (e.g., hold F over a G chord, then fall to E): tension then resolution, a staple of sweet cadences.
  - *Appoggiatura:* an accented non-chord tone approached by leap, resolved by step; strong emotion.
  - *Anticipation:* the next chord's note arrives early.
- **Match melody to the chord's colour.** Over a Dorian IV chord, aim at its major sixth; over a Phrygian ♭II chord, lean on the ♭2 and ^4 (§4.5).
- **Contour and chord:** a rising melody over a falling bass opens the texture and sounds expansive; both falling sounds settling.

### 11.12 A writing procedure, start to finish

1. **Choose the feeling, then the mode** (§4.5): wonder → Lydian; groove → Mixolydian; etc.
2. **Choose home** and fix it with a bass note or drone.
3. **Choose the loop or the phrase shape:** a 2–4 chord loop for a groove-based piece (11.7); a 4–8 bar phrase with a cadence for song-like writing.
4. **Include the mode's confirming chord** (♯4 → II, ♭7 → ♭VII, ^6 → IV, ♭6 → ♭VI, ♭2 → ♭II).
5. **Write the bass line** as a smooth line against the chords (11.8); change inversions where the line wants to step.
6. **Add the melody** (11.11): characteristic note on a strong beat; chord tones on the beat.
7. **Shape the section:** the verse stays low, the pre-chorus ends on V, the chorus lands on I (11.10).
8. **Colour:** add 7ths and 9ths for jazz, sus chords for open sounds, a borrowed chord for a one-bar shadow (§11.3).

Sources for this part: Piston, W. (1941). *Harmony.* Norton. De Clercq, T. & Temperley, D. (2011). "A corpus analysis of rock harmony." *Popular Music* 30(1). Aldwell, E., Schachter, C. & Cadwallader, A. (2011). *Harmony and Voice Leading* (4th ed.). Schirmer. Open Music Theory (openmusictheory.com), the chapters on harmonic function, root motion and phrase models.

---

## 12. Chords without a third, and extended chords

### 12.1 No third, no major or minor

The third is what makes a chord major or minor (§2.2). Remove it and the chord has no
colour:

- **Power chord (5):** root + fifth (C G). The default chord of rock, metal and much bass
  music. Fully stable, neither bright nor dark.
- **sus2 / sus4:** the third replaced by ^2 (C D G) or ^4 (C F G). Sus4 wants to resolve
  down to the third; sus2 is open and floats. Common in trance pads because they suit
  both major and minor melodies.
- **Quartal chords:** stacked fourths (D G C F), e.g. the "So What" chord in modal jazz.
  Ambiguous root, modern, airy.
- **Open fifths and drones:** bagpipes, medieval music, cinematic beds. The fifth fixes
  the tonic; the mode is left to the melody.

### 12.2 Why it matters for mode detection

A track whose harmony is only power chords and a sub bass on the tonic gives the
detector ^1 and ^5 and nothing else from the harmony. The mode then rests on the few
melodic notes, which in neuro and dubstep are often just ^1, ♭2, ♭3, ^4, ^5 and ♭7 (a
riff vocabulary). If ^6 and ^2 are rare, Aeolian, Phrygian and Dorian all fit (§8.3).
Calling such a track "unsure" is the right answer, not a failure. The app could say:
"Built on power chords and riffs: its home is clear (D), its mode is not."

### 12.3 Extended chords

Stacking more thirds gives 7ths, 9ths, 11ths and 13ths. A 13th chord holds all 7 notes of
a scale; at that point a chord *is* a mode, which is the idea behind jazz **chord-scale
theory**: each chord implies a scale (Dm7 → D Dorian, G7 → G Mixolydian, Cmaj7♯11 → C
Lydian). Notes that clash a semitone above a chord tone (F over Cmaj7) are **avoid notes**.
For electronic music the useful idea is the reverse: a lush pad with a 9th and 11th is
already telling you the mode.

---

## 13. Voice leading

### 13.1 The rules and why they exist

Voice leading is how each note of one chord moves to a note of the next. The classical
rules (Fux 1725; textbooks since) reduce to:

1. Keep common tones.
2. Move other voices by the smallest step possible.
3. Prefer contrary motion between bass and melody.
4. Avoid parallel fifths and octaves.
5. Resolve tendency tones (§10.2).

Huron (2001, "Tone and Voice") derived these from perception: we hear separate lines when
they move by small steps and do not fuse. Parallel octaves and fifths are banned because
those intervals fuse so strongly (§1) that two voices moving in parallel are heard as
one, and the texture loses a part. Power-chord rock does exactly that on purpose: it
wants one thick voice.

### 13.2 Smooth = few semitones moved

C major → A minor: C and E stay, G → A (one whole step). C major → F major: C stays,
E → F, G → A. Minimal movement makes chords feel connected even when their roots are far
apart: C major → A♭ major (C stays, E → E♭, G → A♭) moves only two semitones in total.
That is why chromatic mediants (§7.2) sound smooth despite sharing few scale notes.

### 13.3 The geometry (Tymoczko)

Tymoczko (2006 *Science*, 2011 book) maps chords to points in a space where distance =
total voice-leading movement. Results that matter here:

- Chords that divide the octave **nearly evenly** (major and minor triads, diatonic
  scales) have many close neighbours; perfectly even ones (augmented triad, whole-tone
  scale) sit at the centre and connect to everything.
- **Diatonic scales are each one semitone move from two others** (the neighbours on the
  line of fifths). That is the scale-level version of smooth voice leading, and the
  reason Next door and Modal shift (6/7) sound smooth.
- Voice-leading distance and shared-note count measure the same thing for scales, but
  for chords they differ: C → A♭ shares 1 note yet moves only 2 semitones. A future
  join score for chord-heavy tracks could use movement, not overlap.

**In the app:** a join animation where each note of track A's scale slides to its
nearest note in track B's; the number of notes that move is the join's distance, and a
lift shows every note sliding the same amount.

---

## 14. Tonal pitch space and key distance

### 14.1 Krumhansl: distance measured from listeners

Krumhansl & Kessler (1982) took their probe-tone profiles for all 24 keys and
correlated them. High correlation = keys that "feel" close. From their profiles ✓:

| From C major to | Correlation | Shared scale notes |
|---|---|---|
| A minor (relative) | 0.650 | 7 |
| G major / F major (dominant / subdominant) | 0.591 | 6 |
| E minor | 0.536 | 6 |
| C minor (parallel) | 0.512 | 4 |
| D major (whole tone up) | 0.041 | 5 |
| D♭ major (semitone up) | −0.501 | 2 |
| F♯ major (tritone) | −0.683 | 2 |

The parallel minor (0.512) sits close to the dominant (0.591) for listeners even though
it shares only 4 notes: **same tonic** counts for a lot. Scaled into a map
(multidimensional scaling), the 24 keys land on a **torus**: one way round is the circle
of fifths, the other way links each key to its relative and parallel keys. That doughnut
is the best single picture of "how far" two keys feel.

### 14.2 Lerdahl: a formula for distance

Lerdahl (*Tonal Pitch Space*, 2001) builds each chord-in-a-key as a **basic space** of
five levels: (a) root, (b) root + fifth, (c) triad, (d) the scale, (e) all 12 notes.
Distance from chord x to chord y:

**δ(x → y) = i + j + k**

- *i*: steps between the two keys on the circle of fifths;
- *j*: steps between the two chord roots on the circle of fifths within the key;
- *k*: notes in y's basic space that are not in x's, counted level by level.

Worked example, C major I → V (C → G) in C: i = 0, j = 1, k = 4 (G at level a, D at b,
B and D at c), so δ = 5. The model predicts listener tension ratings well (Lerdahl &
Krumhansl 2007) and gives a principled way to weigh "same tonic" (j = 0, small k at
levels a–b) against "same notes" (small k at level d).

### 14.3 What this means for the app's moves

The app's join score counts shared scale notes, which is Lerdahl's level (d) only. The
listener data add two corrections:

1. **Same tonic is worth something on its own.** Parallel and modal-shift joins feel
   closer than their note counts suggest.
2. **Relative (Pivot) is not quite "same key".** It changes the tonic and the mood
   (0.650, not 1.0).

Both are already partly in the product: Modal shift and Pivot have their own welcome
sliders in Harmony moves, so the user can weigh them separately. The torus is the theory
behind giving them separate sliders.

**In the app:** the torus as an alternative harmony map, with a track's key as a point
and the welcome of each move drawn as rings around it.

---

## 15. Russell's Lydian Chromatic Concept: brightness as position in the fifth stack

George Russell (*Lydian Chromatic Concept of Tonal Organization*, 1953) argued that
Lydian, not Ionian, is the natural scale of tonal music. His reason gives the cleanest
explanation of the brightness ladder.

Write the 7 notes of the C major set as a stack of fifths: **F C G D A E B**. Each mode's
tonic sits at a different place in that stack:

| Tonic | Position in the stack (from the bottom) | Mode | Brightness |
|---|---|---|---|
| F | 1st (bottom) | Lydian | +3 |
| C | 2nd | Ionian | +2 |
| G | 3rd | Mixolydian | +1 |
| D | 4th (middle) | Dorian | 0 |
| A | 5th | Aeolian | −1 |
| E | 6th | Phrygian | −2 |
| B | 7th (top) | Locrian | −3 |

- **The lower the tonic sits in the stack, the brighter the mode**, because more of the
  scale lies on the "sharp" side, *above* it by fifths. Lydian has all six other notes
  above its tonic in fifths; Locrian has all six below.
- Russell's **tonal gravity**: in Lydian every note is generated upward from the tonic,
  so nothing competes with it. In Ionian, ^4 (F) is a fifth *below* the tonic and acts as
  a rival centre; that is the note that has to resolve to ^3. In Locrian every note lies
  below, so the tonic is generated by nothing and is weak: the theory's version of
  "unstable".
- Dorian is the middle of the stack, which is the same symmetry as §4.3.

Russell's further claims (the harmonic series' 11th partial, 551 ¢ ✓, is "close to" ♯4,
so Lydian is natural) are weak acoustically: 551 ¢ is nearer a quarter-tone between 4
and ♯4. The stack picture itself is solid and is the best way to *show* the ladder.

**In the app:** the explanation card for the mood ladder can be literally this: seven
notes in a vertical stack of fifths, a "home" marker that slides down from Lydian to
Locrian, and the mood word changing as it goes.

---

## 16. Timbre changes consonance

### 16.1 Sethares: consonance depends on the spectrum

Everything in §1–§2 assumes **harmonic** sounds: partials at 1, 2, 3, 4… × f. Most voices,
strings, winds and saw/square synths are close to that. But consonance comes from how
partials of the two notes line up (Plomp & Levelt 1965), so if the partials move, the
consonant intervals move too.

Sethares (*Tuning, Timbre, Spectrum, Scale*, 1993/2005) computed **dissonance curves** for
many spectra:

- For harmonic spectra the curve's dips fall on simple ratios: octave, fifth, fourth,
  thirds. That is the standard Western interval set.
- For **inharmonic** spectra (bells, metal bars, gamelan metallophones, FM tones, some
  wavetable patches) the dips fall elsewhere. A bell's "consonant" intervals are not ours;
  for such sounds, a different scale is the most consonant one.
- A sound with only odd partials (square wave, clarinet) makes octaves less important
  and twelfths (3:1) more.

So "major is consonant" is true *for harmonic timbres*. A track built from metallic,
bell-like or heavily FM'd sounds can have consonance rules of its own, and its "key" is
less meaningful.

### 16.2 Distortion and intermodulation

Distortion (overdrive, saturation, wave-folding, the core of neuro and dubstep bass)
adds partials and also **intermodulation products**: for two notes f₁ and f₂, new tones at
f₂ − f₁, 2f₁ − f₂, f₁ + f₂, and so on.

- **Fifth (3:2):** f₂ − f₁ = 1 unit = the root an octave below. Every new product falls on
  the same harmonic series, and equal temperament's fifth is only 2 ¢ off (§2.1), so the
  chord stays clean and gets heavier. **This is why distorted music uses power chords.**
- **Major third (5:4):** the difference tone is the root two octaves down (good), but the
  tempered third is 13.7 ¢ sharp, so the products beat against each other: in the low
  register the chord turns rough and muddy.
- **Minor third (6:5):** the difference tone is a note a major third *below* the root (A♭
  under C–E♭), which is not in the chord; distortion adds a wrong bass note.
- **Full triads** distorted produce many products that do not line up: a muddy cluster.

Consequence for bass music: the distorted layers carry roots and fifths, and the mode
lives in the cleaner layers (pads, leads, vocal chops, or the riff notes in sequence).
This is a physical reason, beside §12.2, why neuro tracks often leave the mode open.

**In the app:** the interval wheel (§2.4) with a "distort" toggle: the fifth stays clean,
the thirds visibly sprout rough extra lines.

---

## 17. Tuning history and the character of keys

### 17.1 The tuning problem

Pure fifths (3:2) and pure major thirds (5:4) cannot both fit in a 12-note octave:

- **Pythagorean tuning** (pure fifths): major third = 81:64 = 407.8 ¢ ✓, 21.5 ¢ wider than
  a pure 5:4 (386.3 ¢). The gap is the **syntonic comma**, 81:80 = 21.5 ¢ ✓. Fine for
  medieval music built on fifths and fourths; harsh for triads.
- **Quarter-comma meantone** (c. 1520–1700): each fifth narrowed by a quarter of the
  syntonic comma to 696.6 ✓ cents, so four fifths make a pure major third. Beautiful
  triads in nearby keys; but 11 such fifths leave the 12th (usually G♯–E♭) at about
  737.6 ✓ cents, a howling **wolf fifth**. Remote keys are unusable.
- **Well temperaments** (Werckmeister III 1691, Vallotti, Young): the comma spread
  unevenly; every key usable, but keys near C have purer thirds and remote keys sharper,
  more restless ones. Bach's *Well-Tempered Clavier* (1722) was written for this kind of
  tuning, not for equal temperament.
- **Equal temperament** (standard on pianos from the 19th century): every fifth 700 ¢,
  every major third 400 ¢ (13.7 ¢ wide). All keys identical up to transposition.

### 17.2 Did keys have characters?

Under meantone and well temperaments, yes, physically: each key had its own mix of pure
and sharp thirds. Writers catalogued them (Schubart, *Ideen zu einer Ästhetik der
Tonkunst*, 1784: C major "pure, innocent", D♭ major "leering", E♭ minor "anxiety").

Under equal temperament the intervals are the same in every key, so any remaining
difference comes from elsewhere:

- **Register.** Transposing moves the whole track up or down. Higher reads brighter
  and tenser, lower darker and heavier, regardless of mode. A track in F and the same
  track in B sit a tritone apart in pitch height.
- **Instrument idioms.** Guitars favour E and A (open strings), brass B♭ and E♭.
  Bass music clusters around F to G because the sub fundamental then sits at
  43.7–49 Hz ✓ (F1 43.65, G1 49.00): low enough to feel, high enough for club systems.
- **Learned association.** Absolute-pitch listeners can tie moods to keys; tests with
  ordinary listeners find little or no consistent key-mood link once register is
  controlled (Powell & Dibben 2005).

So in the app, *the key name* (D vs E) carries no mood of its own; *the mode* does, and
*register* does. The key matters for mixing (shared notes) and for register, not for
character.

---

## 18. Pitch-class set theory: a formal view of note sets

Developed for 20th-century music (Forte, *The Structure of Atonal Music*, 1973; Rahn
1980), this is the general mathematics behind the app's "note set" model.

### 18.1 Definitions

- A **pitch-class set** is a set of numbers 0–11 (C = 0), octave and spelling ignored.
- Sets related by **transposition** (Tn, add n) or **inversion** (I, negate) belong to the
  same **set class**. The **prime form** is the most compact representative.
- **Forte numbers** label set classes by size and order: the major/minor triad is 3-11
  (major and minor are inversions of each other, so one class), the diminished seventh
  4-28, the pentatonic 5-35, the whole-tone scale 6-35, the diatonic 7-35, harmonic minor
  (and its inversion, harmonic major) 7-32, melodic minor 7-34, the octatonic 8-28.
- The **interval vector** (§3.3) is a set class's fingerprint.

### 18.2 How many scales are there?

Counted by script ✓:

| Counting | All sizes | 7-note sets |
|---|---|---|
| Subsets of 12 notes | 4096 | 792 |
| Set classes under transposition only (each "scale shape") | 352 | 66 |
| Set classes under transposition and inversion | 224 | 38 |

So there are 66 seven-note scale shapes (38 if a scale and its mirror count as one). The
detector reads 2 of them: the diatonic (7-35) and harmonic minor (7-32), in 7 + 2
rotations. Each of the 66 has 7 rotations, so in principle 462 seven-note modes exist;
almost all music uses a handful (Tymoczko's "scale-network" view, and Ian Ring's online
catalogue of every scale).

### 18.3 Useful theorems

- **Complement:** a set and its complement (the notes it leaves out) have interval vectors
  that differ by a constant. The diatonic ⟨2 5 4 3 6 1⟩ minus the pentatonic
  ⟨0 3 2 1 4 0⟩ = ⟨2 2 2 2 2 1⟩ ✓. The black keys are the white keys' complement, which is
  why the pentatonic sounds like a "purified" diatonic: same interval proportions, no
  semitones.
- **Z-relation:** two set classes can share an interval vector without being related by
  transposition or inversion: {0,1,4,6} and {0,1,3,7} both have ⟨1 1 1 1 1 1⟩ ✓ (every
  interval once, the "all-interval tetrachords"). Same interval content, different sound:
  the vector alone does not identify a scale.
- **Harmonic minor and harmonic major** share vector ⟨3 3 5 4 4 2⟩ ✓ because they are
  inversions. Double harmonic (1 ♭2 3 4 5 ♭6 7, the "Byzantine" / Hijaz Kar sound common
  in dubstep) is ⟨4 2 4 5 4 2⟩ ✓, with four semitones: the most "exotic"-sounding common
  7-note scale.

**In the app:** proximity between any two scales, including future ones (melodic minor,
double harmonic), is just the shared-pitch-class count already used; set theory is the
guarantee that the model extends without new rules.

---

## 19. Other musical systems

Western modes are one answer among several. Three systems matter most for the sounds in
electronic music.

### 19.1 Arabic and Turkish maqam

- A **maqam** is a melodic mode built from small units, **ajnas** (singular *jins*),
  of 3–5 notes, joined into a scale. Each maqam has a tonic, a set of ajnas, a typical
  path through them (*sayr*) and characteristic phrases.
- Arabic maqam uses **neutral intervals**, notes about a quarter tone between Western
  ones (a neutral third ≈ 350 ¢, between minor 300 and major 400). Maqam **Rast** has a
  neutral 3rd and 7th; **Bayati** a neutral 2nd. These cannot be played on a 12-tone
  keyboard, and a 12-bin detector folds them onto the nearest semitone, randomly.
- Maqams that do fit 12 notes map onto familiar scales: **Hijaz** jins (1 ♭2 3 4) is the
  lower half of Phrygian dominant (§5.2); **Nahawand** ≈ harmonic minor; **Kurd** ≈
  Phrygian; **Nikriz**, **Hijaz Kar** (double harmonic, §18.3). The "Middle Eastern" sound
  in Western music is almost always Hijaz: the augmented second between ♭2 and 3.

### 19.2 Indian raga

- A **raga** is more than a scale: it has ascending and descending forms that can differ,
  important and weak notes (*vadi*, *samvadi*), characteristic phrases (*pakad*), and an
  associated time of day and mood (*rasa*), all over a drone on ^1 and ^5.
- Bhatkhande's ten **thaats** (parent scales) include the seven church modes under other
  names: **Bilawal** = Ionian, **Kalyan** = Lydian, **Khamaj** = Mixolydian, **Kafi** =
  Dorian, **Asavari** = Aeolian, **Bhairavi** = Phrygian; plus **Bhairav** (double
  harmonic), **Purvi**, **Marwa** and **Todi**, which have no Western mode name.
- The drone is the key lesson: with ^1 and ^5 always sounding, every melody note is heard
  as an interval against home, so mode colour is extremely clear. This is the same
  effect as a tonic pedal in a track (§11.5), and the reason drone-based demos teach
  modes best.

### 19.3 Gamelan

- Javanese and Balinese gamelan use two tunings: **slendro**, 5 notes per octave, roughly
  equal (≈ 240 ¢ ✓ each), and **pelog**, 7 unequal notes from which 5-note modes
  (*pathet*) are drawn. Neither matches 12-tone equal temperament, and every ensemble is
  tuned slightly differently.
- The instruments are **inharmonic** metallophones, and paired instruments are detuned
  on purpose so they beat (*ombak*, "wave"), giving a shimmering sound. Sethares (§16.1)
  showed that slendro's intervals match the dissonance curve of those metal spectra: the
  tuning fits the timbre, just as Western intervals fit harmonic timbres.

### 19.4 Blues and the neutral third

African-American blues singing bends ^3 and ^7 between minor and major, often to around a
neutral third. On a keyboard this becomes the "blue note" ♭3 against a major chord
(§5.4). The result is a sound that is neither major nor minor, like the no-third chords
of §12: another reason a "minor or major?" detector meets honest ambiguity.

**In the app:** the Exotic group (`harmony.ts` `EXOTIC`) could show the maqam or raga
name next to the Western one ("Phrygian dominant · maqam Hijaz"), which is how many
listeners already know the sound.

---

## 20. Proposed explanation path for the app

Built on the existing theory levels (Plain / Plain + tap / Theory in
`harmony.ts` `Theory`). Each card is one idea, one interactive example, one sentence of
takeaway. Ordered so every card only needs the ones before.

| # | Card | Idea | Interactive example | Plain takeaway |
|---|---|---|---|---|
| 1 | Notes and octaves | 12 notes repeat | Keyboard; play C in 3 octaves | "Same note, higher." |
| 2 | The fifth | 3:2 fuses | C+G vs C+F♯ with partial dots (§1) | "The fifth is the closest friend of a note." |
| 3 | Intervals | Distance = colour; simple ratio = consonant (§2.1) | Interval wheel: tap a semitone, hear it with the tonic | "Every distance between two notes has its own feeling." |
| 4 | Major and minor | Same 3 intervals upside down; root clarity; stable vs dark (§2.3) | C E G vs C E♭ G as partial stacks, implied root inside vs outside; stability × colour grid | "Minor isn't tense, it's darker." |
| 5 | A scale is 7 notes | Line-of-fifths window (§3.2) | Drag the window, hear the scale | "A key is a choice of 7 notes." |
| 6 | Home | Tonic; same notes, different home (§4.1) | Same 7 notes over drones on C, then A | "Where the music rests changes the mood." |
| 7 | The mood ladder | Brightness (§4.2) | Drone on C, walk the 7 rungs, changed note flashes | "Each step down darkens one note." |
| 8 | Pull and release | Dominance, leading tone, tritone (§6.1) | G7 → C, then D♭ → Cm | "Tension wants to land." |
| 9 | Moving between tracks | Pivot / Modal shift / Next door are one picture (§4.2 fact 3) | Two windows on the line of fifths + a tonic marker | "Fewer changed notes, smoother join." |
| 10 | Lifts | Transposition (§3.3 table) | Same riff, up 1 and 2 semitones | "Same shape, new height: energy, not harmony." |
| 11 | Exotic scales | Harmonic minor, Phrygian dominant (§5) | Cm natural vs harmonic, hear B | "A dark scale with a bright pull home." |
| 12 | Why Camelot isn't enough | §8.2 | A Dorian track placed by Camelot vs by notes | "Two tracks can share all their notes and still have different homes." |
| 13 | Notes that lean | Tendency tones (§10) | Scale dots sized by stability, arrows to where they lean; switch mode, one arrow moves | "Some notes want to go somewhere." |
| 14 | The fifth stack | Brightness = where home sits among 7 fifths (§15) | Vertical stack F C G D A E B, a home marker slides down, mood word changes | "The lower home sits, the brighter the mode." |
| 15 | No third | Power chords, sus, distortion (§12, §16.2) | Distort toggle on a fifth vs a third; then a riff-only track marked unsure | "Without a third, a track has a home but no mood." |
| 16 | How far is far? | Key torus (§14) | Keys on a doughnut; tap one, see its neighbours by feel vs by notes | "Same home counts, even with different notes." |
| 17 | Other worlds | Maqam, raga, gamelan (§19) | Hijaz vs Phrygian dominant; a drone with a raga phrase | "The same sound has other names elsewhere." |

**Use the user's own library for examples where possible**: for each card, pick a
track whose reading is sure (`unsure == False`) and whose mode matches the card
(e.g. the most confident Phrygian track for card 7's "Menacing" rung). Fall back to
synthesised examples (WebAudio, as in `harmonyListen.ts`) when none fits.

**In-context explanations** (short, one tap away, Plain + tap level):

- On a mood word: "Phrygian · −2 · like minor, with a dark half-step above home (♭2)."
- On a join: "Next door: one note changes (F → F♯), home moves with it."
- On a Clash: "Only 4 of 7 notes shared. Cut on a downbeat or filter one side."
- On an unsure mode: "This track rarely plays its 2nd and 6th notes, so Aeolian and
  Phrygian both fit."

---

## 21. Sources

- Balzano, G. (1980). "The group-theoretic description of 12-fold and microtonal pitch
  systems." *Computer Music Journal* 4(4).
- Biamonte, N. (2010). "Triadic modal and pentatonic patterns in rock music." *Music Theory
  Spectrum* 32(2).
- Bowling, D., Gill, K., Choi, J., Prinz, J. & Purves, D. (2010). "Major and minor music
  compared to excited and subdued speech." *JASA* 127(1).
- Browne, R. (1981). "Tonal implications of the diatonic set." *In Theory Only* 5.
- Carey, N. & Clampitt, D. (1989). "Aspects of well-formed scales." *Music Theory
  Spectrum* 11(2).
- Clough, J. & Douthett, J. (1991). "Maximally even sets." *Journal of Music Theory*
  35(1/2).
- Cohn, R. (1998). "Introduction to Neo-Riemannian theory." *Journal of Music Theory*
  42(2).
- Cook, N. & Fujisawa, T. (2006). "The psychophysics of harmony perception: harmony is a
  three-tone phenomenon." *Empirical Musicology Review* 1(2).
- Dalla Bella, S., Peretz, I., Rousseau, L. & Gosselin, N. (2001). "A developmental study
  of the affective value of tempo and mode in music." *Cognition* 80(3).
- Doll, C. (2017). *Hearing Harmony: Toward a Tonal Theory for the Rock Era.* University of
  Michigan Press.
- On maqam: Farraj, J. & Shumays, S. A. (2019). *Inside Arabic Music.* OUP; and
  maqamworld.com. On raga: Bhatkhande's thaat system, as summarised in Jairazbhoy, N.
  (1971). *The Rags of North Indian Music.* Faber.
- Forte, A. (1973). *The Structure of Atonal Music.* Yale University Press.
- Fux, J. J. (1725). *Gradus ad Parnassum.*
- Gerardi, G. & Gerken, L. (1995). "The development of affective responses to modality and
  melodic contour." *Music Perception* 12(3).
- Helmholtz, H. von (1863). *On the Sensations of Tone.*
- Huron, D. & Davis, M. (2012). "The harmonic minor scale provides an optimum way of
  reducing average melodic interval size, consistent with sad affect cues." *Empirical
  Musicology Review* 7(3–4).
- Huron, D. (2001). "Tone and voice: a derivation of the rules of voice-leading from
  perceptual principles." *Music Perception* 19(1).
- Huron, D. (2006). *Sweet Anticipation: Music and the Psychology of Expectation.* MIT
  Press.
- Krumhansl, C. & Kessler, E. (1982). "Tracing the dynamic changes in perceived tonal
  organization." *Psychological Review* 89(4). Krumhansl, C. (1990). *Cognitive
  Foundations of Musical Pitch.* OUP.
- Lerdahl, F. & Krumhansl, C. (2007). "Modeling tonal tension." *Music Perception* 24(4).
- Lerdahl, F. (2001). *Tonal Pitch Space.* OUP. (Distance between keys and chords.)
- McDermott, J., Schultz, A., Undurraga, E. & Godoy, R. (2016). "Indifference to dissonance
  in native Amazonians reveals cultural variation in music perception." *Nature* 535.
- Moore, A. (1995). "The so-called 'flattened seventh' in rock." *Popular Music* 14(2).
- Parncutt, R. (1988). "Revision of Terhardt's psychoacoustical model of the root(s) of a
  musical chord." *Music Perception* 6(1).
- Piston, W. (1941). *Harmony.* Norton.
- Aldwell, E., Schachter, C. & Cadwallader, A. (2011). *Harmony and Voice Leading* (4th ed.). Schirmer.
- De Clercq, T. & Temperley, D. (2011). "A corpus analysis of rock harmony." *Popular Music* 30(1).
- Plomp, R. & Levelt, W. (1965). "Tonal consonance and critical bandwidth." *JASA* 38.
- Powell, J. & Dibben, N. (2005). "Key-mood association: a self-perpetuating myth?"
  *Musicae Scientiae* 9(2).
- Rahn, J. (1980). *Basic Atonal Theory.* Longman.
- Rameau, J.-P. (1722). *Traité de l'harmonie.*
- Riemann, H. (1893). *Vereinfachte Harmonielehre.*
- Ring, I. *A Study of Scales* (online catalogue of all 2048 scales containing a root),
  ianring.com/musictheory/scales.
- Russell, G. (1953). *The Lydian Chromatic Concept of Tonal Organization.*
- Schubart, C. F. D. (1784, publ. 1806). *Ideen zu einer Ästhetik der Tonkunst.*
- Sethares, W. (2005). *Tuning, Timbre, Spectrum, Scale* (2nd ed.). Springer.
- Spicer, M. (2004). "(Ac)cumulative form in pop-rock music." *Twentieth-Century Music* 1(1).
- Tagg, P. (2009). *Everyday Tonality.* Mass Media Music Scholars' Press.
- Temperley, D. & Tan, D. (2013). "Emotional connotations of diatonic modes." *Music
  Perception* 30(3).
- Temperley, D. (1999). "What's key for key?" *Music Perception* 17(1).
- Terhardt, E. (1974). "Pitch, consonance, and harmony." *JASA* 55.
- Tymoczko, D. (2006). "The geometry of musical chords." *Science* 313.
- Tymoczko, D. (2011). *A Geometry of Music.* OUP.
- Free, readable overviews: Open Music Theory (openmusictheory.com), the chapters on
  modes, harmonic functions and Neo-Riemannian theory.
