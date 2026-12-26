# Spec delta: picture, voices and subtitles in the Playback panel

Status: implemented (design C, "Score", picked 2026-12-26; spec written on autopilot)

Changes [SPEC-playback-panel.md](SPEC-playback-panel.md) (the buffer, what is
under it, the metrics) and D4 of [SPEC-ai-voices.md](SPEC-ai-voices.md) (its
rows, in this panel only). What isn't named here stays as those say.

## Objective

The AI voices rows were added under the metrics as form selects: under the edge
of the sheet on phone, with their progress and their one question apart from
the verdict and the buffer. They become part of the panel.

1. I pick a dub in the same way as a frame rate, without scrolling.
2. I see on the buffer which of the next phrases are dubbed.
3. The headline says when the dub starts, that it fell behind, or that the
   graphics card can't make both, with what to press.
4. I see what the voices cost: their speed, and the graphics card.

## What it holds

With voices or subtitles to choose, top to bottom:

1. **Verdict.** Also of the voices, see below.
2. **Lanes** on the same 30 s: Picture (the hill), Voices, Subtitles, each with
   what is picked. They are tabs: a press shows a lane's choices under them.
   Picture is open first. A lane with nothing to choose isn't there.
   Under the axis, the seconds of the open lane: loaded, and made.
3. **The open lane's choices**, in a space as tall as the tallest, so nothing
   under it moves.
   - Picture: quality, frame rates, held drawings, as before.
   - Voices: the video's own beside "Dubbed by AI"; the balance; how far it is dubbed.
   - Subtitles: Off and the video's own beside "Written by AI"; the line being said.
4. **Metrics**, 3 × 2: Source, Connection, Dropped, AI frames, AI voices,
   Graphics card (load, memory).

Without AI voices the panel is as it was, one buffer and 2 × 2 metrics; the
tracks of a file with several come above the metrics.

- A phrase is a mark as long as it is spoken: grey while the original plays,
  outlined once made, filled once in the browser. Subtitles are thinner marks.
  Where the server can't say when people speak (balance alone, an older
  server), one mark from where it starts to how far it is ready.
- With nothing asked of AI, nobody listened yet: a thin line.
- The video's own choices are segments while there are two at most with short
  names, else one select.
- The balance fills from its middle, says its value, and has a Reset.

## The verdict

After "Waiting for the player": **This graphics card can't do both**, with
*Keep 48 fps* and *Keep French voices* in place of the line.
After "*N* fps starts in *n* s", first match wins:

| When | Headline | Under it | Button |
|---|---|---|---|
| Not installed, failed | AI voices could not be installed / French voices stopped | why | |
| Being installed | AI voices are being installed | how far | |
| The player gave up on them | French voices loaded too slowly | The original plays. Trying again by itself. | |
| Behind | French voices fell behind | Original voices until they catch up. | Use *source* fps, if AI draws |
| On their way | French voices start in *n* s | Original voices until then. | |

"Playing smoothly" adds "French voices" to its line.

## Server

`POST /api/voices/state` adds `speech`: the phrases from 6 s before the
position to 36 s after, `{a, b, dub, sub, late}`: whether its sound and its
subtitle are made, and whether the player was sent it without.

## Unchanged

Send to TV and the casting bar keep the rows of `VoicePickers`.
