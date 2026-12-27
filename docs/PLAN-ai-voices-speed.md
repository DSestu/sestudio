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

## Phase 6: verification

**How this serves the primary goal:** the same voices, sooner, is only true once checked.

- The tests of the voices, lint, types.
- On the graphics card, when it is free: the live timings before and after, and a listen.
