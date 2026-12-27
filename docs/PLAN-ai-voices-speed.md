# Plan: AI voices, faster and quicker to react

## Primary goal

Somebody who switches a dub on, opens a video or jumps in it hears the dub sooner,
in the same voices as today.

## Phase 0: what is known

**How this serves the primary goal:** each fix below aims at a wait that was measured,
and uses only what the installed library has.

Measured in the live cache: saying the lines is 75 % of the work, 0.73 s per second of
speech at one try. One piece takes 20 s to say at the median with five tries, 50 s at
worst, and nothing can stop it. Filling the voice model with random numbers takes 10 s
of its loading, then its weights replace them.

Allowed (`voxcpm`, as installed): `VoxCPM.from_pretrained(path, load_denoiser, optimize)`,
`tts_model.optimize()`, `base_lm` / `residual_lm` `.setup_cache(batch, length, device, dtype)`,
`generate(..., max_len, retry_badcase)`.

- The cache is 8192 steps long, and each step reads all of it (upstream issue 468). A step
  is 0.16 s of speech. It raises `KV cache is full` past its end.
- `optimize=True` compiles and speaks once with the cache as it is: change it before.
- `retry_badcase` says a line again, up to three times, when it ran far too long. The app
  listens to its lines and tries again itself.

## Phase 1: timings in the log

**How this serves the primary goal:** without them no fix below can be proven, or
undone if it brings nothing.

- `worker.py`: one line in `worker.log` per request: its seconds, and for each step how
  many times and how long. The log of the run before is kept as `worker.log.old`.
- Check: a test reads the line. Not: a new field in the answers, which nobody reads.

## Phase 2: the voice model loads and speaks faster

**How this serves the primary goal:** a first dub waits for this model, and every line
goes through it.

- `voice()`: no random fill while it is made, a cache of 2048 steps, then compiled.
- `Speaker.say()`: a line that is listened to is cut off well past its room, and not
  said again by the library.
- Check: a test of the order; on the processor, the same words from the same seed with
  both cache sizes. Not: a cache under the longest sample, line and answer together.

## Phase 3: the spare line only when it is needed

**How this serves the primary goal:** each new voice made the viewer wait for a line
that is seldom used.

- `Speaker.line()` takes `first` as a function, called when a line came out wrong going
  on from the actor's own.
- Check: a test that it is not said when the first try is right.

## Phase 4: a jump, or another video, stops what is being said

**How this serves the primary goal:** the wait after a jump drops from a whole piece to
one line.

- `worker.py`: its reading thread takes `{"op": "stop", "n": <request>}`; the lines stop
  before the next try. One answer per request still: `{"stopped": true}`.
- `engine.py`: `interrupt(unless)`, at most every 10 s, so that two players of one video
  do not stop each other for ever.
- `sound.py`: `want()` calls it when the player is somewhere else, unless what is being
  said is what would come next anyway.
- Check: tests of the real worker loop, of an answer that crosses the stop, and that a
  sound running over into the next piece is kept. Not: stopping a piece being taken
  apart, whose voices would be counted twice.

## Phase 5: speak sooner

**How this serves the primary goal:** voices wait today for lines nobody needs yet.

- `TEXT_FIRST` from 20 to 14 s. Replaying the scheduler with the measured times, 250
  plays each: first dub after 37 s instead of 44 (30 instead of 34 when taking apart is
  quick), with as many holes. No wait at all makes the slow cases worse (55 s against 51).
- Check: a test that the second piece is said before a third is taken apart.

## Phase 6: heard a segment at a time

**How this serves the primary goal:** a piece of 12 to 24 s was silent until its last
line was said; its first 6 s are now heard as soon as they are there.

- `worker.py` parts a span at the first silence past each segment (`parted`), and
  `sound.py` asks for it within 30 s of what plays. Each part is a span like any other.
- The player fetches again as soon as one segment is ready, not two, unless it is about
  to play. It asks each second, not every two, until the dub is on.
- Replayed 200 times each, with a player that keeps a segment about to play: first dub
  after 31 s instead of 40 (22 instead of 31 when taking apart is quick), 86 s dubbed of
  the first 120 instead of 74, fewer holes. Parting only until the dub begins leaves
  three times the holes.
- Check: tests of where it parts, of the swap rule, and that a paused player gets the
  segment it is paused on.

## Phase 7: several lines at once

**How this serves the primary goal:** saying lines is three quarters of the work, and the
model says one at a time.

- Not with Nano-vLLM: nothing in it leaves the graphics card and comes back, which "kept
  ready" is made of; on Windows it needs a package built by hand. The model already here
  is given four lines at each step instead (`chorus.py`).
- Check: on the processor, with the real model and the same noise, each line comes out
  as it does alone. On the card, before it is merged: faster, or it is dropped.

## Phase 8: verification

**How this serves the primary goal:** the same voices, sooner, is only true once checked.

- The tests of the voices, lint, types.
- On the graphics card, when it is free: the live timings before and after, and a listen.
