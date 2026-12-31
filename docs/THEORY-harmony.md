# Harmony for writing music

A reference on pitch: intervals, scales, modes, chords, progressions, melody and key
changes, ordered by the tasks of writing. It is the source for the Harmony guide cards
in the app (`docs/SPEC-harmony-guide.md`): **one unit = one card**.

Examples centre on electronic and bass music, pop and rock songs, and film and ambient
writing. Rhythm, form and arrangement are out of scope except where they change harmony.

## How to read a unit

```
### P2.8 Phrygian              ← stable ID; cards and links use it
Takeaway   one line: the card headline
Plain      ≤ 60 words, no jargon: the card body
Why        1–3 sentences; the mechanism, science only where it explains a choice
Write it   what to do with it (chords, melody, bass, what to avoid)
Examples   in C (built, playable by the app) · songs (to verify) · library rule
Deeper     appendix units that go further
Needs      units to read first
```

- **Examples in C** are built so the app can play them. Home is C unless stated.
- **Songs (to verify)** are candidates commonly cited for the idea. None may appear in
  the app until each has been checked.
- **Library rule** says which of the user's own tracks may illustrate the unit. The app
  spec owns how they are picked.
- Notation: Roman numerals for chords (upper case major, lower case minor, ° diminished,
  + augmented); ^1 … ^7 for scale degrees; ♭ and ♯ relative to the major scale.
- Facts marked ✓ were computed by script (interval counts, shared notes, tuning errors,
  correlations).

## Contents

- **Part 0. Hear the raw material:** P0.1 Intervals · P0.2 Consonance and dissonance ·
  P0.3 Major and minor · P0.4 Stability is not colour
- **Part 1. Set a home:** P1.1 Home · P1.2 A scale is seven notes · P1.3 Scale degrees ·
  P1.4 Notes that lean · P1.5 Drones and pedal points
- **Part 2. Choose a mood:** P2.1 The mood ladder · P2.2 Same notes, different home ·
  P2.3 Pick a mode by feeling · P2.4–P2.10 the seven modes · P2.11 Harmonic minor ·
  P2.12 Phrygian dominant · P2.13 Melodic minor · P2.14 Pentatonic and blues ·
  P2.15 Chords without a third · P2.16 Distortion and thirds
- **Part 3. Build chords:** P3.1 Triads · P3.2 Seventh chords · P3.3 The chords of each
  mode · P3.4 The chord that confirms a mode · P3.5 Extended and sus chords ·
  P3.6 Inversions and the bass line
- **Part 4. Connect chords:** P4.1 Root motion · P4.2 Function · P4.3 Why V goes to I ·
  P4.4 Cadences · P4.5 Loops · P4.6 Substitution · P4.7 Borrowed chords ·
  P4.8 Secondary dominants · P4.9 Tritone substitution · P4.10 Voice leading ·
  P4.11 Chromatic mediants and one-note moves · P4.12 Minor-key progressions
- **Part 5. Shape tension:** P5.1 Tension levers · P5.2 Section shapes ·
  P5.3 Harmonic rhythm · P5.4 Builds
- **Part 6. Melody over harmony:** P6.1 Chord tones on the beat · P6.2 Notes outside the
  chord · P6.3 Placing the characteristic note · P6.4 Contour against the bass
- **Part 7. Change key:** P7.1 How far is another key · P7.2 Ways to modulate ·
  P7.3 Lifts · P7.4 Do keys have characters?
- **Part 8. Maps:** P8.1 Flow graph · P8.2 Circle of fifths · P8.3 Tonnetz · P8.4 Key map
- **Appendix A. Why it works:** A1 Harmonic series · A2 Tuning · A3 The diatonic scale ·
  A4 Consonance research · A5 Emotion research · A6 The stack of fifths ·
  A7 Timbre and consonance · A8 Pitch-class sets · A9 Other musical systems ·
  A10 Key-distance models
- **Appendix B. Sources**

---

# Part 0. Hear the raw material

### P0.1 Intervals

**Takeaway.** Every distance between two notes has its own feeling.

**Plain.** An interval is the distance between two notes, counted in semitones (one key
to the next on a keyboard). Twelve semitones make an octave. Some distances blend
smoothly, some rub, and each has a recognisable character: the fifth sounds strong and
open, the minor second grinds.

**Why.** Each interval is heard as a simple frequency ratio. The simpler the ratio, the
more overtones the two notes share and the smoother they blend (A1, A4).

| Semitones | Name | Ratio | Equal temp. error ✓ | Kind | Character |
|---|---|---|---|---|---|
| 0 | unison | 1:1 | 0 | perfect | one note |
| 1 | minor 2nd | 16:15 | −11.7 ¢ | sharp dissonance | grinding, pressing, menace |
| 2 | major 2nd | 9:8 | −3.9 ¢ | mild dissonance | a step; motion, open |
| 3 | minor 3rd | 6:5 | −15.6 ¢ | soft consonance | soft, shaded, sad |
| 4 | major 3rd | 5:4 | +13.7 ¢ | soft consonance | bright, settled |
| 5 | perfect 4th | 4:3 | +2.0 ¢ | perfect (unstable over the bass) | open, hollow |
| 6 | tritone | 45:32 | — | strongest dissonance | unstable; wants to resolve |
| 7 | perfect 5th | 3:2 | −2.0 ¢ | perfect | strong, empty, stable |
| 8 | minor 6th | 8:5 | −13.7 ¢ | soft consonance | dark, yearning |
| 9 | major 6th | 5:3 | +15.6 ¢ | soft consonance | warm, sweet |
| 10 | minor 7th | 16:9 | +3.9 ¢ | mild dissonance | bluesy, relaxed tension |
| 11 | major 7th | 15:8 | +11.7 ¢ | sharp dissonance | strains toward the octave |
| 12 | octave | 2:1 | 0 | perfect | the same note, higher |

**Write it.**
- **Together or one after the other.** Played together, a semitone grinds. Played in
  sequence, it is the smoothest move there is (P1.4). The same interval does opposite
  jobs in harmony and melody.
- **Inversion.** Flip an interval (C up to E is a major 3rd; E up to C is a minor 6th) and
  the two add to 12: major becomes minor, perfect stays perfect.
- Fifths and fourths survive any register; thirds get muddy low down (P2.16).

**Examples.** In C: C+G (fifth), C+F♯ (tritone), C+D♭ (minor second), C+E vs C+E♭.

**Deeper.** A1, A2, A4. **Needs.** —

### P0.2 Consonance and dissonance

**Takeaway.** Dissonance is not wrong; it is energy waiting to move.

**Plain.** Consonant intervals sound at rest (octave, fifth, fourth, thirds, sixths).
Dissonant ones sound restless (seconds, sevenths, the tritone). Music moves by creating
dissonance and resolving it into consonance.

**Why.** Dissonance comes from overtones close enough to beat against each other
(roughness). The ranking holds for harmonic sounds; distorted or metallic timbres shift
it (A4, A7).

**Write it.**
- Put dissonance on the way, consonance at the arrival.
- Resolve a dissonance by moving one note a step: a semitone resolution is the strongest.
- A held dissonance is tension you control: the longer you hold, the bigger the release
  (P5.1).

**Examples.** In C: B+F (tritone) → C+E; F held over a G chord → E.

**Deeper.** A4, A7. **Needs.** P0.1

### P0.3 Major and minor

**Takeaway.** Minor isn't tense, it's darker.

**Plain.** A major chord and a minor chord use the same three distances, stacked the
other way round. The major chord sounds clear and settled; the minor chord sounds
shaded. Both are at rest.

**Why.** Major (C E G) is overtones 4, 5 and 6 of C, so it fuses into one sound whose root
is in the chord. Minor (C E♭ G) sits at overtones 10, 12, 15 of A♭, a root that is not in
the chord, so the root is less clear. Minor intervals are also smaller and lower, like a
subdued voice. Learning does the rest: children link minor to sadness at about 5–6 (A5).

**Write it.**
- To brighten without changing key, raise the third (borrow a major chord, P4.7).
- To darken a major passage for one bar, use the minor iv (Fm in C, P4.7).
- The third decides the colour; leave it out and the chord has none (P2.15).

**Examples.** In C: C E G then C E♭ G, same voicing.

**Deeper.** A1, A5. **Needs.** P0.1

### P0.4 Stability is not colour

**Takeaway.** Bright or dark is one dial; calm or tense is another.

**Plain.** Two separate questions describe any chord or passage: is it at rest or does
it want to move (stability), and is it bright or dark (colour)? Minor chords are dark
but stable; a dominant seventh is bright but tense.

|  | Bright | Dark |
|---|---|---|
| **Stable** | major triad | minor triad |
| **Tense** | augmented triad, dominant 7th | diminished triad |

**Why.** Colour comes from the third (P0.3); tension comes from dissonant intervals in
the chord, especially the tritone, and from notes that lean (P1.4).

**Write it.** Choose the colour with the mode (Part 2) and the tension with chord order
and dissonance (Parts 4–5). A dark, calm verse and a dark, tense build are different
jobs with the same mode.

**Examples.** In C: C (bright, stable), Cm (dark, stable), C+ (bright, tense), C°
(dark, tense).

**Deeper.** A5. **Needs.** P0.2, P0.3

---

# Part 1. Set a home

### P1.1 Home

**Takeaway.** Home is where the music rests; you decide where that is.

**Plain.** Every key has a home note (the tonic). Listeners find it from the bass, from
the notes that last longest, from the downbeats and from where phrases end. If you don't
make home clear, the same notes can sound like a different key.

**Why.** The ear guesses home from repetition and emphasis, and from the bass, whose
note it hears as the root of everything above (A1). In loop-based music there is often
no cadence at all: home is simply the note the bass returns to.

**Write it.**
- Put home in the bass on the first downbeat, and return to it.
- End phrases on ^1 (or ^3, ^5 for a softer close).
- Hold home longer than other notes.
- Before you introduce colour notes, give the listener a bar or two of plain home.

**Examples.** In C: the same notes C D E F G A B over a C bass, then over an A bass: the
second sounds minor.

**Library rule.** Any track with a sure tonic.

**Deeper.** A1. **Needs.** P0.1

### P1.2 A scale is seven notes

**Takeaway.** A key is a choice of seven notes.

**Plain.** Stack fifths: F C G D A E B. Those seven notes are the C major scale (the
white keys). Slide the choice one fifth along (drop F, add F♯) and you get the next key,
G. Every key is seven neighbours on the circle of fifths.

**Why.** Seven consecutive fifths make the diatonic scale. Sliding the window one step
changes exactly one note, so neighbouring keys share six of seven notes ✓ (A3).

| Moved by | Fifths away | Shared notes ✓ |
|---|---|---|
| nothing | 0 | 7 |
| a fifth or a fourth | 1 | 6 |
| a whole tone | 2 | 5 |
| a minor third | 3 | 4 |
| a major third | 4 | 3 |
| a semitone | 5 | 2 |
| a tritone | 6 | 2 |

**Write it.** The key signature is the window's position: each step clockwise adds a
sharp, anticlockwise a flat. Neighbouring keys are the easy places to go (P7.1).

**Examples.** In C: C major, then G major (F → F♯), then F major (B → B♭).

**Deeper.** A2, A3. **Needs.** P0.1

### P1.3 Scale degrees

**Takeaway.** Every note of a scale has a job.

**Plain.** Number the notes of a scale from home: ^1 to ^7. Home (^1) is the most
restful. The fifth and the third are restful too. The others lean toward a restful
neighbour, and the seventh leans the hardest.

| Rank | Degrees | Job |
|---|---|---|
| Most stable | ^1 | home, the end of a phrase |
| Stable | ^5, ^3 | the rest of the home chord; places to pause |
| Less stable | ^2, ^4, ^6 | passing; lean to a neighbour |
| Least stable | ^7, notes outside the key | pull hard to a neighbour |

**Why.** Listener ratings of how well each note fits a key put them in this order
(Krumhansl & Kessler 1982). The feeling of a degree is learned expectation: ^7 feels like
it points to ^1 because it nearly always went there (Huron 2006; A5).

**Write it.** Land on ^1, ^3, ^5 when you want rest; stop on ^2, ^4, ^7 when you want
the listener to wait for more.

**Examples.** In C: a phrase ending on C, then the same phrase ending on B.

**Deeper.** A5, A10. **Needs.** P1.1

### P1.4 Notes that lean

**Takeaway.** A semitone next to a stable note pulls into it.

**Plain.** Some notes want to go somewhere. In major, the seventh rises to home and the
fourth falls to the third. The smaller the step to a restful note, the stronger the pull.

| Tendency | In C | Direction |
|---|---|---|
| ^7 → ^1 (leading tone) | B → C | up a semitone, the strongest pull |
| ^4 → ^3 | F → E | down a semitone |
| ^2 → ^1, ^6 → ^5 | D → C, A → G | down a step |
| ♭6 → ^5 (minor) | A♭ → G | down a semitone: the "sigh" of minor |
| ♭2 → ^1 (Phrygian) | D♭ → C | down a semitone onto home |
| ♯4 → ^5 (Lydian) | F♯ → G | up a semitone into the fifth |

**Why.** A semitone is the smallest step the ear tracks, so it is the clearest "almost
there". ^7 → ^1 and ^4 → ^3 together resolve the tritone B–F (P4.3).

**Write it.**
- To create pull, place a leaning note on a strong beat and delay its resolution.
- Where each mode puts its semitones explains its mood (Part 2): Ionian has one below
  home (pull home), Phrygian one above home (press on home), Lydian one below the fifth
  (lift away from home).

**Examples.** In C: B over a C drone, held, then C. Then D♭ over the drone, then C.

**Deeper.** A5. **Needs.** P1.3

### P1.5 Drones and pedal points

**Takeaway.** Hold one note and every other note becomes a colour against it.

**Plain.** A drone (a note held under everything) or a pedal point (a bass note held
while chords change above) makes home certain. Over a drone, each scale note is heard as
an interval against home, so modes become obvious.

**Why.** With home sounding constantly, the ear never has to guess the tonic, and every
melody note is judged against it (P0.1). This is how raga and much ambient and
electronic music make a mode clear without any chord changes (A9).

**Write it.**
- **Tonic pedal** (^1): certainty, calm; good for intros and outros.
- **Dominant pedal** (^5): tension that wants to resolve; good for builds (P5.4).
- Change chords above a pedal and the pedal holds them together.

**Examples.** In C: a C drone with the melody walking C D E F♯ G (Lydian becomes obvious).

**Library rule.** A track whose bass holds one note for at least 8 bars.

**Deeper.** A9. **Needs.** P1.1

---

# Part 2. Choose a mood

### P2.1 The mood ladder

**Takeaway.** Each step down the ladder darkens one note.

**Plain.** Keep the same home note and change which notes surround it. The seven modes
form a ladder from brightest to darkest. Each step down lowers exactly one note by a
semitone.

| Mode | On C | Brightness | Mood | Note that changed |
|---|---|---|---|---|
| Lydian | C D E F♯ G A B | +3 | floating | — |
| Ionian | C D E F G A B | +2 | bright | ♯4 → 4 |
| Mixolydian | C D E F G A B♭ | +1 | warm | 7 → ♭7 |
| Dorian | C D E♭ F G A B♭ | 0 | smooth | 3 → ♭3 |
| Aeolian | C D E♭ F G A♭ B♭ | −1 | dark | 6 → ♭6 |
| Phrygian | C D♭ E♭ F G A♭ B♭ | −2 | menacing | 2 → ♭2 |
| Locrian | C D♭ E♭ F G♭ A♭ B♭ | −3 | unstable | 5 → ♭5 |

**Why.** Each rung is the seven-note window (P1.2) moved one fifth flatward while home
stays put: C Lydian uses G major's notes, C Ionian C major's, C Mixolydian F major's, and
so on to C Locrian with D♭ major's. The sum of the steps above home drops by one per rung
(39 down to 33 ✓): brightness is literally how high the notes sit. Equivalently, the
brighter the mode, the lower home sits in the stack of fifths (A6). Listeners rate the
modes' happiness in roughly this order, except that Lydian, being unfamiliar, rates below
Ionian (Temperley & Tan 2013; A5).

**Write it.** Move one rung for a subtle mood change without changing home; move two or
three for a clear one. Dorian sits in the middle: its step pattern is symmetric, so it is
neither bright nor dark.

**Examples.** In C: a drone on C with a melody walking the seven rungs, the changed note
flagged each time.

**Library rule.** One sure track per rung, if available.

**Deeper.** A5, A6. **Needs.** P1.2, P0.3

### P2.2 Same notes, different home

**Takeaway.** Where the music rests changes the mood, even with the same notes.

**Plain.** The seven white keys can sound major (rest on C), minor (rest on A), Dorian
(rest on D) and so on. The notes don't change; home does. These are the relative modes.

| Home | Mode with the white keys |
|---|---|
| C | Ionian |
| D | Dorian |
| E | Phrygian |
| F | Lydian |
| G | Mixolydian |
| A | Aeolian |
| B | Locrian |

**Why.** Mood depends on the intervals above home (P0.1). Moving home re-measures every
note.

**Write it.** Two sections can share every note and still contrast: verse resting on A
(dark), chorus resting on C (bright). The relative major/minor switch is the classic
version.

**Examples.** The white keys over a C drone, then over an A drone, then over an E drone.

**Deeper.** A3. **Needs.** P1.1, P2.1

### P2.3 Pick a mode by feeling

**Takeaway.** Choose the feeling first; the mode follows.

**Plain.** Each mode has a characteristic feeling. Start from what you want the listener
to feel.

| You want | Mode | Because |
|---|---|---|
| Wonder, lift, hanging in the air | Lydian | major home; ♯4 hangs and never asks to resolve |
| Triumph, closure, clarity | Ionian | everything points home and lands |
| Groove, swagger, warmth | Mixolydian | major home with no leading tone; never quite lands |
| Cool, smooth, mysterious but not sad | Dorian | dark home chord with one bright note |
| Sadness, calm, resignation | Aeolian | dark home, a soft downward sigh, at rest |
| Threat, heat, foreboding | Phrygian | a semitone pressing on home |
| Disorientation, unease | Locrian | the home chord itself is broken |

**Why.** See each mode's unit (P2.4–P2.10).

**Write it.** A mode is heard only if you (1) establish home, (2) state the
characteristic note early, on a strong beat, held, (3) use the chord that contains it
(P3.4), and (4) avoid the note that turns it into its neighbour.

**Needs.** P2.1

### P2.4 Lydian

**Takeaway.** Bright, and the tension never asks to land.

**Plain.** Lydian is major with a raised fourth (F♯ in C). It sounds like wonder or
weightlessness: bright, but hanging in the air.

**Why.** The home chord is major and stable. F♯ is a tritone from home, but it sits a
semitone under G and leans up into the fifth, away from home. The scale's tension points
away from home, so it never demands a return. Every note lies above home in the stack of
fifths, so nothing competes with it (A6).

**Write it.**
- *Chords:* C – D (I – II) is the signature: the D major chord holds the F♯. Cmaj7 – D;
  Cmaj7♯11.
- *Melody:* land on F♯ over a C chord, hold it, step up to G. Leap from ^1 to ♯4.
- *Bass:* pedal on C; F♯ over it is the sound.
- *Avoid:* F natural and the F major chord (Ionian); G7 – C cadences.

**Examples.** In C: C – D loop with F♯ in the melody. *Songs (to verify):* The Simpsons
theme; John Williams, "Flying" (*E.T.*).

**Library rule.** Sure Lydian reading.

**Deeper.** A6. **Needs.** P2.1, P1.4

### P2.5 Ionian (major)

**Takeaway.** Everything points home and lands.

**Plain.** The major scale. Bright and settled. Its tension always resolves back home,
so it feels finished and clear.

**Why.** B leans up a semitone to C and F leans down a semitone to E, both into the home
chord. The scale's only tritone (F–B) sits outside the home chord and resolves into it
(P4.3). Unrest is the setup; home is the payoff.

**Write it.**
- *Chords:* I – IV – V – I; I – V – vi – IV. V (or V7) is the engine; it holds B, the
  leading tone.
- *Melody:* approach C from B or D; end phrases on ^1, ^3, ^5. Delay with ^2 or ^7.
- *Avoid:* ♭7 over a held major chord if you want closure (it becomes Mixolydian).

**Examples.** In C: I – IV – V – I with the melody E – F – D – C.

**Library rule.** Sure Ionian reading.

**Needs.** P2.1, P1.4

### P2.6 Mixolydian

**Takeaway.** Major that never snaps shut.

**Plain.** Major with a lowered seventh (B♭ in C). Warm, groovy, rolling forward: bright,
but it never quite lands.

**Why.** The lowered seventh is a whole step under home, so nothing pulls the final
snap into C. The home chord with its seventh (C E G B♭) contains a tritone (E–B♭) that
wants to move to F, not stay on C: the music leans forward.

**Write it.**
- *Chords:* C – B♭ (I – ♭VII); C – B♭ – F – C; a C7 vamp. ♭VII is the confirming chord.
- *Melody:* ^1, ^5, ♭7 as pillars; end a phrase on ♭7 and leave it hanging.
- *Avoid:* B natural and G7: they snap back to Ionian.

**Examples.** In C: C – B♭ – F – C. *Songs (to verify):* "Norwegian Wood" (verse);
"Sweet Home Alabama".

**Library rule.** Sure Mixolydian reading.

**Needs.** P2.1

### P2.7 Dorian

**Takeaway.** A dark chord with one bright note.

**Plain.** Minor with a raised sixth (A natural in C minor). Cool and smooth: dark, but
not sad.

**Why.** The home chord is minor and stable. The raised sixth removes the semitone
♭6 → 5 (the sigh of natural minor) and puts a bright major sixth over the dark chord.
Its step pattern is symmetric, the middle of the ladder.

**Write it.**
- *Chords:* Cm7 – F7 or Cm – F (i – IV): the major IV holds the A natural.
  Also i – ♭VII – IV.
- *Melody:* circle ^5 – ^6 – ♭7; leap ^1 – ^6. Minor-pentatonic runs sound Dorian over i.
- *Avoid:* A♭ and the minor iv (Fm): they pull into Aeolian.

**Examples.** In C: Cm7 – F7 loop. *Songs (to verify):* "Scarborough Fair"; "Eleanor
Rigby"; Miles Davis, "So What".

**Library rule.** Sure Dorian reading.

**Needs.** P2.1

### P2.8 Aeolian (natural minor)

**Takeaway.** Dark, and at rest.

**Plain.** The natural minor scale. Sad and calm. Its tension is mild; it settles
softly.

**Why.** Minor home chord, stable. A♭ sits a semitone above G and sinks onto it, a small
constant sigh. No leading tone: B♭ is a whole step under C, so the landing is soft. The
tritone (D–A♭) is far from home.

**Write it.**
- *Chords:* i – ♭VI – ♭VII (Cm – A♭ – B♭); i – ♭VII – ♭VI; i – iv. ♭VI and ♭VII
  confirm it.
- *Melody:* sigh from ♭6 to ^5; hang on ♭3 for a sad half-close.
- *Avoid:* B natural, unless you want harmonic minor's stronger cadence (P2.11).

**Examples.** In C: Cm – A♭ – B♭ – Cm. *Songs (to verify):* "Losing My Religion".

**Library rule.** Sure Aeolian reading.

**Needs.** P2.1

### P2.9 Phrygian

**Takeaway.** Something heavy presses on home.

**Plain.** Minor with a lowered second (D♭ in C). Menacing and hot: a semitone sits just
above home and pushes down on it.

**Why.** The home chord is minor and stable, but D♭ sits a minor second above C, the
harshest interval, against the note meant to be at rest, and it wants to sink onto C. The
scale's tritone (D♭–G) also reaches the home chord's fifth: home is pressed from two
sides.

**Write it.**
- *Chords:* Cm – D♭ (i – ♭II) is the signature. Cm – D♭ – B♭ – Cm.
- *Melody:* a half-step riff around the root (C D♭ C B♭ C), repeated. Phrygian works by
  repetition.
- *Bass:* low sub on C with D♭ above; the low register makes the semitone grind.
- *Avoid:* D natural: the scale becomes Aeolian and the menace goes.

**Examples.** In C: Cm – D♭ loop with the C D♭ C riff. *Songs (to verify):* flamenco
(the Phrygian cadence); metal and neurofunk riffs.

**Library rule.** Sure Phrygian reading.

**Needs.** P2.1, P1.4

### P2.10 Locrian

**Takeaway.** The home chord itself is broken.

**Plain.** Every note lowered except the fourth. The home chord is diminished, so there
is nowhere to rest. Unsettling; rarely used for a whole piece.

**Why.** The home chord (C E♭ G♭) has a lowered fifth, and C–G♭ is the scale's tritone,
inside the home chord. There is no stable fifth, and D♭ presses from above as in
Phrygian. The ear tends to hear the stable major chord a semitone up (D♭, home of the
relative major) as the real centre.

**Write it.**
- *Chords:* Cdim – D♭ (i° – ♭II); a ♭II chord over a C pedal. Keep it short.
- *Melody:* short phrases; resolve ♭5 down to ^4.
- *Avoid:* G natural: it becomes Phrygian.
- Use it for a passage, a transition or a riff.

**Examples.** In C: C pedal under D♭ – C°. *Songs (to verify):* Björk, "Army of Me".

**Library rule.** Sure Locrian reading (expect very few).

**Needs.** P2.9

### P2.11 Harmonic minor

**Takeaway.** A dark scale with a bright pull home.

**Plain.** Natural minor with the seventh raised (B natural in C minor). It keeps the
dark minor chord but gains a strong pull home, and the gap between A♭ and B gives it an
"exotic" sound.

**Why.** Raising ^7 gives a leading tone and a major V chord (G B D), so minor can end
with a real V – i cadence (P4.3). The side effect is an augmented second (A♭ → B, three
semitones). Its interval content ⟨3 3 5 4 4 2⟩ ✓ has two tritones, so it carries more
tension than the major scale.

**Write it.**
- *Chords:* i – iv – V – i; the V is major. vii°7 for extra pull.
- *Melody:* use the A♭–B leap for the exotic colour; resolve B up to C.
- Mix with natural minor: loop in natural minor, save the major V for the end.

**Examples.** In C: Cm – Fm – G – Cm, with the melody A♭ – B – C.

**Library rule.** Sure harmonic-minor reading.

**Needs.** P2.8, P4.3

### P2.12 Phrygian dominant

**Takeaway.** The sound of the minor key's V, held as home.

**Plain.** Phrygian with a major third (G A♭ B C D E♭ F on G). Hot and exotic: flamenco,
Middle Eastern music, many dubstep and neuro riffs.

**Why.** It is the fifth mode of harmonic minor: the same notes as C harmonic minor,
resting on G. The ♭2 presses on home as in Phrygian, but the major third makes the home
chord bright and tense at once. Its lower four notes are the Arabic Hijaz unit (A9).

**Write it.**
- *Chords:* G – A♭ (I – ♭II); the descending fall Cm – B♭ – A♭ – G (Andalusian, P4.5)
  lands on it.
- *Melody:* ♭2 – 3 leap (A♭ → B), then down to home.

**Examples.** On G: G – A♭ – G with the melody A♭ – B – G.

**Library rule.** Sure Phrygian-dominant reading.

**Deeper.** A9. **Needs.** P2.9, P2.11

### P2.13 Melodic minor

**Takeaway.** Minor at the bottom, major at the top.

**Plain.** Minor third, but sixth and seventh raised (C D E♭ F G A B). Smooth and
modern, jazz's main minor scale.

**Why.** It keeps the minor colour from the third and the strong pull home from the
leading tone, without harmonic minor's augmented second. Interval content ⟨2 5 4 4 4 2⟩ ✓.
Its modes include Lydian dominant (♯4 and ♭7) and the altered scale.

**Write it.** Over a minor chord with a major-7th (CmMaj7) or a minor 6th chord. The app
does not detect this scale yet.

**Needs.** P2.7, P2.11

### P2.14 Pentatonic and blues

**Takeaway.** Five notes, nothing clashes.

**Plain.** The major pentatonic (C D E G A) is the major scale without its two leaning
notes. Nothing rubs and nothing pulls, so it fits over many chords. The minor pentatonic
uses the same notes resting on A. The blues scale adds a flat fifth.

**Why.** Dropping F and B removes every semitone and the tritone (interval content
⟨0 3 2 1 4 0⟩ ✓). The five notes fit inside three different major scales (C, G, F), which
is why pentatonic melodies sit on so many keys, and also why a five-note track has no
single clear mode.

**Write it.**
- Pentatonic melodies over almost any diatonic chord in the key.
- Blue notes (♭3, ♭5, ♭7) over a major chord: neither major nor minor (A9).

**Examples.** In C: C D E G A over C, then over F, then over Am.

**Library rule.** A track whose mode is unsure because ^4 and ^7 are rare.

**Needs.** P1.2

### P2.15 Chords without a third

**Takeaway.** Without a third, a track has a home but no mood.

**Plain.** Leave out the third and a chord is neither major nor minor. Power chords
(root + fifth), sus chords (third replaced by the second or fourth) and stacked fourths
all work this way. The mood then comes only from the melody, or stays open.

**Why.** The third alone decides major or minor (P0.3). Root + fifth gives the strongest
sense of home with no colour at all.

**Write it.**
- *Power chords:* weight and certainty, any mood.
- *sus4* wants to fall to the third; *sus2* floats. Trance pads use them to suit both
  major and minor melodies.
- *Stacked fourths* (D G C F): open, modern, ambiguous root.
- To keep a riff track's mode clear, play the characteristic note in a clean layer
  (lead, pad, vocal).

**Examples.** In C: C5 power chord, then Csus2, Csus4 → C.

**Library rule.** A track with a sure tonic but an unsure mode.

**Needs.** P0.3

### P2.16 Distortion and thirds

**Takeaway.** Distortion keeps fifths clean and turns thirds to mud.

**Plain.** Distortion adds new tones to whatever you play. Over a fifth they reinforce
the root; over a third they rub and blur. That is why heavy bass and guitars use power
chords and leave the colour to cleaner sounds.

**Why.** Distortion adds intermodulation tones at f₂ − f₁, 2f₁ − f₂, 2f₂ − f₁ … For a
fifth (3:2) every new tone lands on the same overtone series, and equal temperament's
fifth is only 2 ¢ off. For a tempered major third the new tones miss by up to about 67 ¢ ✓
and beat. A minor third's difference tone is a note a major third below the root, not
in the chord (A7).

**Write it.** Distort roots and fifths. Put thirds, sevenths and colour notes in clean
layers above about 200 Hz.

**Examples.** E2 + B2 distorted vs E2 + G♯2 distorted.

**Deeper.** A7. **Needs.** P2.15, P0.2

---

# Part 3. Build chords

### P3.1 Triads

**Takeaway.** A chord is two thirds stacked; their order decides its character.

**Plain.** Stack two thirds on a root and you get a triad. Four kinds exist: major and
minor are stable; diminished and augmented are tense.

| Triad | Stack | On C | Feel |
|---|---|---|---|
| Major | major 3rd + minor 3rd | C E G | stable, bright |
| Minor | minor 3rd + major 3rd | C E♭ G | stable, dark |
| Diminished | minor 3rd + minor 3rd | C E♭ G♭ | tense; holds a tritone |
| Augmented | major 3rd + major 3rd | C E G♯ | tense, unresolved, dreamlike |

**Why.** Two equal thirds leave the middle note with no clear side, which sounds tense;
major and minor are the two ways out (Cook & Fujisawa 2006; A5).

**Write it.** Most music is built from major and minor triads; diminished and augmented
are passing chords that lead somewhere (vii° → I; C+ → F or Am).

**Examples.** In C: C, Cm, C°, C+.

**Needs.** P0.3, P0.4

### P3.2 Seventh chords

**Takeaway.** A fourth note adds a colour or a push.

**Plain.** Add another third on top and you get a seventh chord. Each kind has a clear
job.

| Chord | On C | Feel | Typical use |
|---|---|---|---|
| maj7 | C E G B | dreamy, soft | Lydian and Ionian pads; film, lo-fi |
| m7 | C E♭ G B♭ | smooth, cool | Dorian vamps, deep house, liquid DnB |
| dominant 7 | C E G B♭ | tense, pulls to F | the V7 engine (P4.3); Mixolydian I7 |
| m7♭5 | C E♭ G♭ B♭ | unstable | ii in minor; Locrian home |
| dim7 | C E♭ G♭ A | maximum tension, symmetric | leads anywhere a semitone away |

**Why.** The dominant 7th holds a tritone (E–B♭ in C7), so it wants to resolve. maj7 and
m7 have no tritone, so they colour without pushing.

**Write it.** Use maj7 and m7 for atmosphere, dominant 7 for direction.

**Examples.** In C: Cmaj7, Cm7, C7, Cm7♭5.

**Needs.** P3.1

### P3.3 The chords of each mode

**Takeaway.** Each mode has its own seven chords.

**Plain.** Build a triad on each note of a scale, using only that scale's notes, and you
get the mode's seven chords. Roman numerals name them by position.

| Mode | I | II | III | IV | V | VI | VII |
|---|---|---|---|---|---|---|---|
| Ionian | I | ii | iii | IV | V | vi | vii° |
| Aeolian | i | ii° | ♭III | iv | v | ♭VI | ♭VII |
| Harmonic minor | i | ii° | ♭III+ | iv | **V** | ♭VI | **vii°** |
| Dorian | i | ii | ♭III | **IV** | v | vi° | ♭VII |
| Phrygian | i | **♭II** | ♭III | iv | v° | ♭VI | ♭vii |
| Lydian | I | **II** | iii | ♯iv° | V | vi | vii |
| Mixolydian | I | ii | iii° | IV | v | vi | **♭VII** |

**Why.** The bold chords contain each mode's characteristic note (P3.4).

**Write it.** Learn the bold chord of each mode; it is the fastest way to make the mode
audible.

**Needs.** P3.1, P2.1

### P3.4 The chord that confirms a mode

**Takeaway.** One chord makes a mode audible.

**Plain.** Each mode has one chord that contains its special note and none of the
neighbouring mode's. Loop it with the home chord and the mode is unmistakable.

| Mode | Characteristic note | Confirming chord | Loop in C |
|---|---|---|---|
| Lydian | ♯4 | II | C – D |
| Mixolydian | ♭7 | ♭VII | C – B♭ |
| Dorian | ^6 | IV | Cm – F |
| Aeolian | ♭6 | ♭VI | Cm – A♭ |
| Phrygian | ♭2 | ♭II | Cm – D♭ |
| Harmonic minor | ^7 | V | Cm – G |

**Why.** A repeated chord does more than a passing melody note: it holds the
characteristic note on every beat and adds the chord's other notes as context.

**Write it.** Start a modal loop with home and the confirming chord, then add others.

**Needs.** P3.3, P2.3

### P3.5 Extended and sus chords

**Takeaway.** Stack enough thirds and a chord becomes a whole mode.

**Plain.** 9ths, 11ths and 13ths add colour notes above a seventh chord. A 13th chord
holds all seven notes of a scale. Sus chords replace the third with the 2nd or 4th.

**Why.** Once all seven notes sound, the chord *is* a mode: this is jazz's chord-scale
idea (Dm7 → D Dorian, G7 → G Mixolydian, Cmaj7♯11 → C Lydian). A note a semitone above a
chord tone clashes (F over Cmaj7): an "avoid note".

**Write it.**
- A pad with a 9th and an ♯11 already tells you the mode.
- Leave out avoid notes in sustained chords; use them only in passing.
- sus chords: see P2.15.

**Examples.** In C: Cmaj9, Cmaj7♯11, Cm11.

**Needs.** P3.2, P2.1

### P3.6 Inversions and the bass line

**Takeaway.** The bass note decides the line the listener follows.

**Plain.** A chord can have any of its notes in the bass. Root in the bass is solid;
third in the bass (first inversion) is lighter; fifth in the bass (second inversion) is
unstable. Choosing inversions lets the bass walk smoothly while the chords change.

**Why.** The bass is heard as the root of everything above it (A1), so moving it by step
connects chords that are otherwise far apart.

**Write it.**
- *Stepwise bass:* C – G/B – Am – Em/G – F – C/E – Dm – G (bass C B A G F E D G).
- *Second inversion before V:* C/G – G – C, the "cadential 6/4".
- *Slash chords:* F/C, Am7/E keep a changing harmony on a constant bass.

**Examples.** The stepwise bass above, played with and without inversions.

**Needs.** P3.1, P1.5

---

# Part 4. Connect chords

### P4.1 Root motion

**Takeaway.** Roots that fall a fifth feel inevitable; roots a third apart feel smooth.

**Plain.** How a chord's root moves to the next chord's root shapes the feel of the
change. Falling by a fifth drives forward; moving by a third is gentle because two notes
stay; moving by a step changes everything.

| Root moves | Example in C | Shared notes ✓ | Feel |
|---|---|---|---|
| down a fifth / up a fourth | V → I, ii → V | 1 | strongest, inevitable |
| down a third | I → vi, vi → IV | 2 | smooth, gentle |
| up a third | I → iii, IV → vi | 2 | smooth, a little lifted |
| up a fifth / down a fourth | I → V, I → IV | 1 | open, easy |
| up a step | I → ii, IV → V | 0 | moves forward; every note changes |
| down a step | V → IV, I → vii° | 0 | weak, retreating |

**Why.** Falling-fifth motion repeats the strongest overtone relation (A1); thirds share
two notes, so little moves (P4.10).

**Write it.** Chains of falling fifths for drive (vi – ii – V – I); falling thirds for
flow (I – vi – IV – ii).

**Needs.** P3.1

### P4.2 Function: tonic, predominant, dominant

**Takeaway.** Chords have jobs: rest, lean away, pull back.

**Plain.** In a key, chords fall into three jobs. Tonic chords rest. Predominant chords
move away. Dominant chords pull back home. A phrase usually goes rest → away → pull →
rest.

| Job | Chords in C | Feel |
|---|---|---|
| Tonic | I, vi, iii | home, rest |
| Predominant | IV, ii | moving away |
| Dominant | V, vii° | tension, wants home |

Usual moves in major (Piston 1941):

| From | Usually to | Sometimes to |
|---|---|---|
| I | IV, V | vi, ii, iii |
| ii | V | vi |
| iii | vi | IV |
| IV | V | I, ii |
| V | I | vi, IV |
| vi | ii, V | iii, IV |
| vii° | I | iii |

**Why.** The table is drawn from classical practice. Rock and pop also use IV → I, V → IV
and ♭VII freely (de Clercq & Temperley 2011).

**Write it.**
1. Choose the goal (the chord at bar 4 or 8).
2. Work backwards: V before I, ii or IV before V.
3. Fill the start with tonic chords.

Example: I – vi – ii – V (→ I).

**Needs.** P4.1

### P4.3 Why V goes to I

**Takeaway.** Tension wants to land, and V7 → I lands hardest.

**Plain.** The chord on the fifth note (V) pulls strongly back to home (I). Three things
combine: the bass falls a fifth, the seventh note rises a semitone to home, and the
chord's clashing pair of notes closes in on home's notes.

**Why.**
1. Root motion down a fifth (P4.1).
2. The leading tone B → C (P1.4).
3. G7 holds the tritone B–F; B rises to C and F falls to E, both by a semitone, in
   opposite directions. Because the major scale has only one tritone, that tritone also
   names the key (A3).

**Write it.**
- V7 for a full stop; V without the 7th for a lighter one.
- Delay it: hold V for an extra bar, or land elsewhere (P4.4).
- Modes without a leading tone end differently: ♭VII → I (Mixolydian), IV → i
  (Dorian), ♭II → i (Phrygian), II → I (Lydian).

**Examples.** In C: G7 → C; then D♭ → Cm (the Phrygian ending, falling from above).

**Deeper.** A1, A3. **Needs.** P1.4, P4.2

### P4.4 Cadences

**Takeaway.** How a phrase ends tells the listener what comes next.

**Plain.** A cadence is the chord move at the end of a phrase. Some feel final, some like
a comma, some like a surprise.

| Cadence | Chords | Feel |
|---|---|---|
| Authentic | V → I | full stop |
| Plagal | IV → I | soft "amen" |
| Half | … → V | a comma; a question waiting for an answer |
| Deceptive | V → vi | the expected I replaced; surprise, the phrase goes on |
| Phrygian half | iv⁶ → V (minor) | the bass falls a semitone onto ^5 |
| Modal | ♭VII → I, IV → i, ♭II → i, II → I | an ending without a leading tone |

**Why.** V sets up a strong expectation of I; meeting it feels final, breaking it feels
like surprise (Huron 2006).

**Write it.** Half cadence at the end of a verse or pre-chorus; authentic at the end of a
chorus; deceptive when you want to extend a phrase by four more bars.

**Needs.** P4.3

### P4.5 Loops

**Takeaway.** In a loop, every chord is a legitimate step from the last.

**Plain.** Much popular and electronic music repeats a 2–4 chord loop instead of heading
to a cadence. A loop has no strong ending, so home is set by weight: which chord gets the
downbeat, the bass and the most time.

| Loop | In C (or C minor) | Where |
|---|---|---|
| I – V – vi – IV and its rotations | C G Am F | pop |
| I – vi – IV – V | C Am F G | 50s, nostalgic |
| I – ♭VII – IV – I | C B♭ F C | rock (Mixolydian) |
| i – ♭VI – ♭III – ♭VII | Cm A♭ E♭ B♭ | pop and EDM minor |
| i – ♭VII – ♭VI – ♭VII | Cm B♭ A♭ B♭ | rock, trance |
| i – ♭VII – ♭VI – V (Andalusian) | Cm B♭ A♭ G | flamenco, film, dark pop |
| i – ♭II | Cm D♭ | neurofunk, dubstep, metal |
| i – IV | Cm F | funk, deep house, liquid DnB |
| I – II | C D | film, ambient |
| I – ♭VI (chromatic mediant) | C A♭ | film, epic |

**Why.** With no V → I to demand an ending, a loop can repeat indefinitely. The same loop
can even be heard with different homes: C Am F G stressed on Am sounds A minor (P2.2).

**Write it.** Choose the loop for the mode (P3.4), then make home clear with the bass and
the downbeat. Vary the loop by changing one chord at section boundaries.

**Examples.** Each loop above, playable.

**Needs.** P3.4, P1.1

### P4.6 Substitution

**Takeaway.** Chords that share two notes can stand in for each other.

**Plain.** Swap a chord for another with the same job and most of the same notes. The
progression keeps its direction but changes colour.

- **vi for I** (shares C, E): a softer landing.
- **ii for IV** (shares F, A): both lead to V; ii makes the root fall a fifth.
- **iii for I or V:** a gentle tonic.
- **vii° for V:** holds the leading tone and the tritone; an incomplete V7.
- **♭II7 for V7** (P4.9).

**Write it.** Replace one chord per repeat of a loop to keep it fresh without changing
its shape.

**Needs.** P4.2

### P4.7 Borrowed chords

**Takeaway.** Borrow one chord from the parallel mode for a moment of its colour.

**Plain.** A song in C major can borrow chords from C minor while keeping C as home:
Fm, A♭, B♭, E♭. One borrowed chord darkens a bar; the reverse (a major chord in a minor
song) brightens one.

**Why.** Borrowing is a temporary modal shift: home stays, one or two degrees move
(P2.1).

**Write it.**
- **iv → I** (Fm → C): the bittersweet ending.
- **♭VI → ♭VII → I** (A♭ → B♭ → C): heroic, triumphant.
- **Picardy third:** end a minor piece on a major I.
- One step outside the key's arc on the circle of fifths is usually safe; more is a key
  change (P8.2).

**Examples.** In C: C – F – Fm – C; C – A♭ – B♭ – C.

**Needs.** P2.1, P4.2

### P4.8 Secondary dominants

**Takeaway.** Any chord can have its own V for a moment.

**Plain.** Take any major or minor chord in the key and put its dominant before it. For a
moment, that chord sounds like a new home.

**Why.** A secondary dominant brings a leading tone from outside the key (C♯ in A7 → Dm),
so the target gets the pull usually reserved for I. This is called tonicisation.

**Write it.**
- In C: D7 → G (V of V), A7 → Dm (V of ii), E7 → Am (V of vi), C7 → F (V of IV).
- Chain them for the jazz and Baroque engine: E7 – A7 – D7 – G7 – C.

**Examples.** In C: C – A7 – Dm – G7 – C.

**Needs.** P4.3

### P4.9 Tritone substitution

**Takeaway.** Two dominant chords a tritone apart share the same tension.

**Plain.** D♭7 contains the same clashing pair (F and C♭ = B) as G7, so it can replace G7
and still resolve to C. The bass slides down a semitone instead of falling a fifth.

**Why.** The tritone (F–B) is what makes a dominant pull; both chords hold it.

**Write it.** Dm7 – D♭7 – Cmaj7 for a chromatic bass line D – D♭ – C. Jazz and neo-soul.

**Needs.** P4.3

### P4.10 Voice leading

**Takeaway.** Move each note as little as possible.

**Plain.** When chords change, each note of the first chord should move to the nearest
note of the next. Keep shared notes, move the rest by a step, and avoid moving the bass
and the top line in parallel fifths or octaves.

**Why.** We hear separate lines when they move by small steps (Huron 2001). Parallel
fifths and octaves fuse two voices into one (A1), so the texture loses a part; power-chord
rock does exactly that on purpose.

**Write it.**
1. Keep common tones.
2. Move other voices by the smallest step.
3. Prefer contrary motion between bass and melody.
4. Resolve leaning notes (P1.4).

C → A♭ (C stays, E → E♭, G → A♭) moves only two semitones in total: chords far apart in
key can be close in movement.

**Examples.** In C: I – vi – IV – V in close voicings, each moving the fewest semitones.

**Needs.** P4.1, P1.4

### P4.11 Chromatic mediants and one-note moves

**Takeaway.** Change one note and you reach a chord outside the key that still sounds
smooth.

**Plain.** From any major or minor chord, three chords are one note away:

- **P (parallel):** C ↔ Cm (E ↔ E♭)
- **R (relative):** C ↔ Am (G ↔ A)
- **L (leading-tone):** C ↔ Em (C ↔ B)

Chaining these moves, or jumping to a major chord a third away (C → E, C → A♭), gives the
bright, cinematic shifts of film scores.

**Why.** Each move keeps two notes and moves one by a step or semitone, so it sounds
connected even when it leaves the key (Cohn 1998; Tymoczko 2011).

**Write it.**
- **Chromatic mediants:** C → E, C → A♭, C → E♭ for a sudden lift.
- **Chains:** C → Cm → A♭ → A♭m … (P then L then P) for slow, drifting film harmony.
- Use the Tonnetz map (P8.3) to plan them.

**Examples.** In C: C – A♭ – C; C – E – C.

**Needs.** P4.10, P0.3

### P4.12 Minor-key progressions

**Takeaway.** In minor, decide whether you want the leading tone.

**Plain.** Natural minor has no leading tone, so it loops softly. Raising the seventh
(harmonic minor) gives a major V and a strong cadence. Many songs loop without it and save
the major V for the end.

- *With the leading tone:* i – iv – V – i; i – ii° – V – i.
- *Without:* i – ♭VII – ♭VI – ♭VII; i – ♭VI – ♭III – ♭VII; i – iv – ♭VII – ♭III.
- *Andalusian:* i – ♭VII – ♭VI – V, a falling bass with a borrowed major V.
- *Picardy third:* end on a major I.

**Write it.** Loop in natural minor; bring in the major V once, at the cadence, so it
lands as an event.

**Needs.** P2.8, P2.11

---

# Part 5. Shape tension

### P5.1 Tension levers

**Takeaway.** Tension is delay; release is arrival.

**Plain.** You create tension by holding back home and release it by returning. Several
levers raise or lower tension inside a progression without changing the key.

- **Delay home:** stay on the predominant or dominant longer; land on a "wrong" chord
  (V → vi).
- **Raise the pull:** add the 7th to V (V7), add a ♭9, put a secondary dominant before a
  chord (P4.8).
- **Hold a dissonance:** suspend a note over the next chord before it resolves (P6.2).
- **Move the bass up** step by step; a falling bass releases.
- **Take the root away:** invert the home chord or drop the bass, so home feels less
  settled until the root returns.
- **Speed up the chord changes** toward the cadence (P5.3).

**Why.** Expectation: the longer a strong expectation is held without being met, the
stronger the feeling when it is (Huron 2006).

**Write it.** Pick one or two levers per section. Using all of them at once just sounds
busy.

**Needs.** P4.2, P0.4

### P5.2 Section shapes

**Takeaway.** The verse rests, the pre-chorus asks, the chorus answers.

**Plain.** Across a song or track, each section has a harmonic job. Stable sections sit
on home; build sections move away and end on a question; arrival sections land.

| Section | Job | Harmony |
|---|---|---|
| Verse / intro | stable, tells the story | home-heavy loop; low tension |
| Pre-chorus / build | builds | moves to the predominant and ends on V (a half cadence) |
| Chorus / drop | arrival | starts on I or the most stable chord; the loop at its fullest |
| Bridge / breakdown | contrast | a borrowed chord (♭VI, iv) or a new key area, then back through V |
| Outro | close | tonic pedal, plagal ending or the loop repeated |

**Why.** A half cadence leaves an expectation open; the next section meets it (P4.4).

**Write it.** In loop-based tracks, keep the same loop and change the bass or add the
confirming chord at the drop. Electronic drops often land on the home chord with the
fullest voicing after a build that ended on V or on a dominant pedal (P5.4).

**Examples.** In C: verse I – vi – IV – I; pre-chorus IV – ii – IV – V; chorus
I – V – vi – IV.

**Needs.** P4.4, P5.1

### P5.3 Harmonic rhythm

**Takeaway.** How often chords change is a tension dial.

**Plain.** Harmonic rhythm is the rate of chord change. One chord for eight bars feels
static and lets rhythm and sound lead; a chord every beat feels urgent.

**Why.** Each chord change is an event the ear tracks; more events per bar means more
motion.

**Write it.**
- Slow harmonic rhythm in verses and drops (electronic music often holds one chord for
  4–8 bars).
- Speed up toward a cadence: two bars per chord, then one, then two per bar.

**Needs.** P4.2

### P5.4 Builds

**Takeaway.** Hold the bass, move above it, and let it go at the drop.

**Plain.** A build raises tension until a release. In harmony that means a pedal (often
on ^5), chords or a bass line rising above it, and an arrival on home.

**Why.** A dominant pedal sustains the strongest pull (P4.3) for as long as you hold it;
a rising line adds expectation (P5.1).

**Write it.**
- **Dominant pedal:** G in the bass for 8 bars under changing chords, then C.
- **Rising bass:** C – D – E – F – G over the last bars.
- **Tension chord at the top:** V7sus4 → V7, or a held ♭VI → ♭VII → I.
- Keep the build's last chord unresolved until the drop.

**Examples.** In C: G pedal under C/G – F/G – G7sus4 – G7 → C.

**Needs.** P1.5, P5.1

---

# Part 6. Melody over harmony

### P6.1 Chord tones on the beat

**Takeaway.** Put chord notes on the strong beats.

**Plain.** A melody sounds connected to its chords when the notes on the strong beats
belong to the chord (root, third, fifth or seventh). Between beats, step freely through
other notes.

**Why.** The strong beats are where the ear checks the melody against the harmony; a
chord tone confirms, a non-chord tone asks for resolution (P6.2).

**Write it.** Write the strong-beat notes first, from the chords; then connect them by
step.

**Examples.** In C over C – G: E on beat 1, D on beat 1 of the G bar, passing notes in
between.

**Needs.** P3.1

### P6.2 Notes outside the chord

**Takeaway.** A clash that resolves is a tension you control.

**Plain.** Notes outside the chord create small tensions that resolve by step.

| Type | What it does | Example in C |
|---|---|---|
| Passing tone | steps between two chord notes | E – **F** – G over C |
| Neighbour tone | steps away and back | E – **F** – E over C |
| Suspension | held from the previous chord, clashes, steps down | C held over G, then B |
| Appoggiatura | accented, reached by a leap, resolved by step | **F**♯ – G over G, on the beat |
| Anticipation | the next chord's note arrives early | C arriving before the C chord |

**Why.** Each is a short dissonance followed by its resolution (P0.2); suspensions and
appoggiaturas sit on the beat, so they are the most expressive.

**Write it.** Suspensions at cadences (4 – 3 over V: C → B over G); appoggiaturas for
emotional peaks.

**Examples.** In C: G chord with C on top, then B (the suspension).

**Needs.** P6.1, P0.2

### P6.3 Placing the characteristic note

**Takeaway.** Put the mode's special note where it is heard.

**Plain.** The note that makes a mode (♯4 in Lydian, ♭2 in Phrygian …) should appear in
the melody on a strong beat, held, ideally over the chord that contains it.

**Why.** A characteristic note in a fast run is heard as a passing note; on a strong
beat, held, it is heard as part of the key.

**Write it.**
- Over Dorian's IV chord, aim at ^6.
- Over Phrygian's ♭II, lean on ♭2 and resolve down to ^1.
- Over Lydian's II, hold ♯4 and step up to ^5.

**Needs.** P3.4, P6.1

### P6.4 Contour against the bass

**Takeaway.** Melody and bass moving apart opens the sound; together, it settles.

**Plain.** A rising melody over a falling bass widens the space and sounds expansive. Both
falling sounds like settling. Both rising in parallel builds energy.

**Why.** Contrary motion keeps the voices independent (P4.10) and changes the register
span, which the ear reads as size.

**Write it.** Contrary motion at the chorus; parallel rising lines in a build; both
falling at the end.

**Needs.** P4.10

---

# Part 7. Change key

### P7.1 How far is another key

**Takeaway.** Count the shared notes, and remember that the same home counts too.

**Plain.** Keys that share more notes are easier to move between. But a key with the same
home note feels close even when many notes change: C minor feels nearly as close to
C major as G major does.

| From C major to | Shared notes ✓ | Listener closeness ✓ |
|---|---|---|
| A minor (relative) | 7 | 0.65 |
| G or F major (next on the circle) | 6 | 0.59 |
| E minor | 6 | 0.54 |
| C minor (parallel) | 4 | 0.51 |
| D major (a tone up) | 5 | 0.04 |
| D♭ major (a semitone up) | 2 | −0.50 |
| F♯ major (a tritone) | 2 | −0.68 |

**Why.** Closeness is the correlation of the two keys' listener-rated profiles
(Krumhansl & Kessler 1982; A10). Two axes matter: shared notes and shared home.

**Write it.** Next-door keys and relative keys for smooth changes; parallel keys for a
mood change that keeps home; distant keys for drama.

**Deeper.** A10. **Needs.** P1.2, P2.2

### P7.2 Ways to modulate

**Takeaway.** Change key through a chord that belongs to both, or just jump on a strong
downbeat.

**Plain.** Four main ways to change key:

| Method | How | Feel |
|---|---|---|
| Pivot chord | a chord in both keys changes meaning (Am is vi in C, ii in G) | smooth |
| Common tone | one held note links two distant chords (C → A♭ via C) | magical |
| Chromatic mediant | jump to a major chord a third away (C → E) | cinematic lift |
| Direct | start in the new key at a section boundary | clean cut |

**Why.** A pivot chord makes the change before anything new sounds; a common tone
gives the ear one thread to hold; a direct change relies on the section boundary to
explain it.

**Write it.** Pivot for subtle changes inside a section; direct for a new section;
common tone or chromatic mediant for a scene change in film music.

**Examples.** In C: C – Am – D7 – G (pivot Am); C – A♭ (common tone C).

**Needs.** P7.1, P4.11

### P7.3 Lifts

**Takeaway.** Same shape, new height: energy, not harmony.

**Plain.** Moving the whole song up a semitone or a tone for the last chorus raises the
energy. The notes barely overlap, but the shape is identical, so the ear accepts it.

**Why.** A semitone lift shares only 2 of 7 notes ✓, but the listener hears the same
melody higher, which reads as intensity rather than a new key.

**Write it.** Lift at a section boundary, usually after a pause or a drum fill; a whole
tone is bolder than a semitone. Use a V of the new key before the lift to smooth it.

**Examples.** In C: last chorus in D♭ or D.

**Needs.** P1.2

### P7.4 Do keys have characters?

**Takeaway.** On modern instruments, the key name carries no mood; mode and register do.

**Plain.** D minor is not sadder than E minor in today's tuning. Every key has the same
intervals. Differences come from register (higher sounds brighter), instruments (open
strings, the range of a voice) and habit.

**Why.** In older tunings, keys really differed (A2). In equal temperament they are
identical up to transposition. Tests find little consistent key–mood link once register
is controlled (Powell & Dibben 2005).

**Write it.** Choose the key for register and the instrument's comfort: bass music often
sits around F–G because the sub fundamental is then 43.7–49 Hz ✓, low enough to feel and
high enough for club systems.

**Deeper.** A2. **Needs.** P2.1

---

# Part 8. Maps

### P8.1 Flow graph

**Takeaway.** Follow the bold arrows to stay safe; leave them to surprise.

**Plain.** Chords drawn in three columns by job (rest, lean, pull), with arrows for the
usual next chord.

**How to read it.** Bold arrows are the usual moves (P4.2); the selected chord's
"sometimes" moves show dashed; no arrow means unusual.

**How to use it.** Write backwards from the goal chord, or go forward along bold arrows
and leave them where you want a surprise.

**What it hides.** It describes classical major-key practice; rock and modal music break
it. It says nothing about smoothness.

**Needs.** P4.2

### P8.2 Circle of fifths

**Takeaway.** The chords of a key form one arc; distance is how far they stray.

**Plain.** Major chords around the outside, their relative minors inside, in fifths
order. A key's chords always light up as one connected arc.

**How to read it.** Neighbours on the ring are a fifth apart; the arc's middle is home.

**How to use it.** Neighbouring cells make smooth, safe steps. A cell just outside the arc
is a borrowed chord (P4.7); three or more cells away is a key change.

**What it hides.** Direction, function, and how many notes two chords share.

**Needs.** P1.2

### P8.3 Tonnetz

**Takeaway.** Chords that touch share two notes.

**Plain.** A grid of triangles: each triangle is a chord (major or minor), and touching
triangles share an edge, two notes.

**How to read it.** Notes run in fifths along one axis and thirds along the others. Each
chord's three neighbours are its P, L and R moves (P4.11).

**How to use it.** Walk across touching triangles to plan progressions where only one
note moves; jumps across the grid are the bold moves.

**What it hides.** Function: it doesn't know which chord is V or I. Use it beside the
flow graph.

**Needs.** P4.11

### P8.4 Key map

**Takeaway.** Keys close by feel can be far by notes.

**Plain.** All 24 keys around C major, coloured by how close listeners feel them to be.

**How to read it.** Keys run round the circle of fifths in one direction and link to
their relative and parallel keys in the other: a doughnut (torus).

**How to use it.** Find where a key change will feel smooth even with few shared notes
(the parallel minor) and where it will feel far.

**What it hides.** Chord-level detail; it is about keys only.

**Deeper.** A10. **Needs.** P7.1

---

# Appendix A. Why it works

Deeper material that units link to. Not card text: it backs the "Why" lines.

### A1 The harmonic series

A vibrating string or a saw wave sounds at a fundamental *f* and at 2*f*, 3*f*, 4*f* …
Folded into one octave, the first partials give the octave (2:1), the fifth (3:2), the
fourth (4:3), the major third (5:4) and the minor third (6:5). Partial 7 is a "blue"
minor seventh, 31 ¢ flat of B♭ ✓.

- The fifth is the simplest ratio that makes a new note, so it is the strongest interval
  after the octave: the root of fifths-based scales and of dominance.
- The major triad is partials 4:5:6; the minor triad (10:12:15) is the same shape built
  downward from undertones (1/6 : 1/5 : 1/4 ✓), Riemann's dualism.
- The ear hears the lowest strong partial pattern as the pitch ("virtual pitch",
  Terhardt 1974): the bass is heard as the root of what is above it.

### A2 Tuning

- **Stacking pure fifths:** 12 fifths overshoot 7 octaves by the Pythagorean comma, about
  23.5 ¢ ✓.
- **Pythagorean tuning** (pure fifths): major thirds are 81:64 = 407.8 ¢ ✓, 21.5 ¢ wider
  than a pure 5:4 (the syntonic comma, 81:80 ✓). Fine for fifths, harsh for triads.
- **Quarter-comma meantone** (c. 1520–1700): fifths narrowed to 696.6 ¢ ✓ so four make a
  pure third; the leftover "wolf" fifth is about 737.6 ¢ ✓, unusable.
- **Well temperaments** (Werckmeister III 1691, Vallotti, Young): every key usable, but
  keys near C have purer thirds than remote keys. Bach's *Well-Tempered Clavier* (1722)
  was written for this kind of tuning.
- **Equal temperament:** every fifth 700 ¢ (−2 ¢), every major third 400 ¢ (+13.7 ¢); all
  keys identical up to transposition. Under the older tunings keys really had characters
  (Schubart 1784 catalogued them); under equal temperament they don't (P7.4).

### A3 Why the diatonic scale is special

- **Generated** by one interval (the fifth); **maximally even**: its seven notes are
  spread as evenly as seven can be in twelve (Clough & Douthett 1991).
- **Well-formed:** every step size comes in exactly two sizes (seconds of 1 or 2
  semitones, thirds of 3 or 4), so position is audible (Carey & Clampitt 1989).
- **Deep scale:** interval content ⟨2 5 4 3 6 1⟩ ✓ has every count different, and only
  one tritone (F–B in C), which points to one key (Browne 1981).
- **Graded neighbours:** shared notes fall by one per fifth moved (P1.2 table ✓).

### A4 Consonance research

- Consonance follows from overtones close enough to beat, roughly within a quarter of a
  critical band (Helmholtz 1863; Plomp & Levelt 1965).
- The usual ranking: unison, octave, fifth, fourth, major third and sixth, minor third and
  sixth, then seconds, sevenths and the tritone.
- Preference for consonance is partly learned: the Tsimane' of Bolivia, with little
  Western music exposure, show none (McDermott et al. 2016).

### A5 Emotion research

Why major sounds relaxed and minor shaded, from physics to culture:

1. **Root clarity:** major fuses with its root in the chord; minor's implied root (A♭ for
   C minor) is outside it (Terhardt 1974; Parncutt 1988).
2. **Mirror image:** minor is major built downward (A1).
3. **Triad tension:** chords of two equal intervals are tense; major and minor are the
   two resolutions (Cook & Fujisawa 2006). A proposal, not settled.
4. **Speech:** minor intervals are smaller and lower, like subdued speech (Bowling et al.
   2010; Huron & Davis 2012).
5. **Learning:** Western children link major with happy and minor with sad at about 5–6
   (Gerardi & Gerken 1995; Dalla Bella et al. 2001).

Modes: listeners rate Ionian happiest, then Mixolydian, Lydian, Dorian, Aeolian,
Phrygian (Temperley & Tan 2013). Lydian rates below Ionian because the ♯4 is unfamiliar.

Scale degrees: Huron (2006, ch. 9) found that the feeling of each degree matches how
often it is followed by each other degree: the feeling is the learned expectation.

### A6 The stack of fifths (Russell)

Write the C major set as fifths, F C G D A E B. Each mode's home sits at a different
place: F (bottom) is Lydian, C Ionian, G Mixolydian, D Dorian (middle), A Aeolian,
E Phrygian, B (top) Locrian. The lower home sits, the more of the scale lies above it by
fifths, and the brighter the mode. Russell (1953) called this tonal gravity and argued
Lydian is the natural scale. His acoustic argument (the 11th partial, 551.3 ¢ ✓, "close to"
♯4) is weak; the stack picture itself is the clearest explanation of the ladder (P2.1).

### A7 Timbre and consonance

Consonance depends on the sound's overtones (Sethares 2005). For harmonic sounds the
smooth intervals are the familiar ones. For inharmonic sounds (bells, metal bars, gamelan,
FM tones) the smooth intervals move, and a different scale fits. Odd-partial sounds
(square waves) weaken the octave and favour the twelfth (3:1).

Distortion adds intermodulation tones (f₂ − f₁, 2f₁ − f₂, 2f₂ − f₁ …). Measured against
each interval's own overtone grid, the tempered fifth's new tones fall on it; the major
third's miss by +67, −23 and +23 ¢ ✓; the minor third adds a bass note outside the chord
(P2.16).

### A8 Pitch-class sets

- A pitch-class set is a set of numbers 0–11. Sets related by transposition or inversion
  form a set class (Forte 1973; Rahn 1980).
- Forte numbers: major/minor triad 3-11, diminished seventh 4-28, pentatonic 5-35,
  whole-tone 6-35, diatonic 7-35, harmonic minor (and harmonic major) 7-32, melodic minor
  7-34, octatonic 8-28.
- Counts ✓: 4096 subsets of 12; 352 classes under transposition (66 with seven notes);
  224 under transposition and inversion (38 with seven notes). Seven-note sets are never
  symmetric, so there are 462 seven-note modes in principle.
- Complement: a set and its complement have interval contents differing by a constant:
  diatonic minus pentatonic = ⟨2 2 2 2 2 1⟩ ✓.
- Z-relation: {0,1,4,6} and {0,1,3,7} share ⟨1 1 1 1 1 1⟩ ✓ but are different chords.
- Double harmonic (1 ♭2 3 4 5 ♭6 7) has ⟨4 2 4 5 4 2⟩ ✓: four semitones, the most
  "exotic" common seven-note scale.

### A9 Other musical systems

- **Arabic maqam:** modes built from small units (ajnas), with neutral intervals about a
  quarter tone between Western ones (Rast, Bayati). Hijaz (1 ♭2 3 4) is the lower half of
  Phrygian dominant; Nahawand ≈ harmonic minor; Kurd ≈ Phrygian; Hijaz Kar = double
  harmonic. A 12-note keyboard cannot play the neutral intervals.
- **Indian raga:** a scale with ascending and descending forms, important notes,
  characteristic phrases and a drone on ^1 and ^5. Bhatkhande's parent scales include the
  church modes: Bilawal = Ionian, Kalyan = Lydian, Khamaj = Mixolydian, Kafi = Dorian,
  Asavari = Aeolian, Bhairavi = Phrygian; Bhairav is double harmonic.
- **Gamelan:** slendro (five roughly equal steps of about 240 ¢ ✓) and pelog (seven
  unequal); inharmonic metallophones tuned in detuned pairs that beat. Sethares showed
  slendro fits those spectra.
- **Blues:** ^3 and ^7 bent between minor and major; partial 7 (A1) is one physical story
  for the blue seventh.

### A10 Key-distance models

- **Krumhansl & Kessler (1982):** listeners rated how well each note fits after a key was
  set. Major profile on C: 6.35 2.23 3.48 2.33 4.38 4.09 2.52 5.19 2.39 3.66 2.29 2.88.
  Correlating the 24 key profiles gives the closeness numbers in P7.1 ✓; scaled into a
  map, the keys lie on a torus (P8.4). The minor profile values are from memory and need
  checking.
- **Lerdahl (2001):** distance δ(x → y) = i + j + k, with *i* the steps between keys on
  the circle of fifths, *j* the steps between chord roots, *k* the new notes in y's
  "basic space" (root, fifth, triad, scale, chromatic). I → V in C: 0 + 1 + 4 = 5. It
  predicts tension ratings well (Lerdahl & Krumhansl 2007).
- **Tymoczko (2006, 2011):** chords as points in a space where distance is total
  voice-leading movement. Near-even chords and scales have many close neighbours; each
  diatonic scale is one semitone move from two others.

---

# Appendix B. Sources

Citations are from memory and have not yet been checked against the originals. Check
each before any of it is quoted in the app.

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
- Temperley, D. & Tan, D. (2013). "Emotional connotations of diatonic modes." *Music
  Perception* 30(3).
- Terhardt, E. (1974). "Pitch, consonance, and harmony." *JASA* 55.
- Tymoczko, D. (2006). "The geometry of musical chords." *Science* 313.
- Tymoczko, D. (2011). *A Geometry of Music.* OUP.
- Free, readable overviews: Open Music Theory (openmusictheory.com), the chapters on
  modes, harmonic functions and Neo-Riemannian theory.
- Schoenberg, A. (1954). *Structural Functions of Harmony.* Norton. (Chart of regions.)
