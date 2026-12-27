# Spec delta: picture and sound in the Playback panel

Status: implemented (design B, "Two faces", picked 2026-12-26 after design C,
"Score", had shipped in its place)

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

With AI voices, subtitles or balance on offer, top to bottom:

1. **Verdict.** Also of the voices, see below.
2. **Buffer**, of both, on the same 30 s, one 18 px row each: "Frames" with the
   hill, "Voices" with a pill for each phrase and under it a dash for its
   subtitle. Each row ends with its seconds, loaded of those made: "16/67 s".
   (Picked 2026-12-27, "One row each": the first one, 142 px tall with an axis
   and a legend, was too large on phone.)
3. **Two faces**, tabs that say what is picked. Picture is shown first. They
   share one space as tall as the taller, so the panel keeps its height.
   - **Picture** is the panel as it was: quality, frame rates, held drawings,
     and Source, AI speed, Connection, Dropped frames.
   - **Sound** is its twin: the video's own voices beside "Dubbed by AI", its
     subtitles beside "Written by AI", the balance, and AI voices, Dubbed so
     far, Graphics card (load, memory), Connection.

Without AI voices the panel is as it was, one buffer and the picture's choices;
the tracks of a file with several come above the metrics.

- A pill is as long as the phrase: grey while the original plays, outlined once
  made, filled once in the browser. Where the server can't say when people
  speak (balance alone, an older server), one pill from where it starts to how
  far it is ready.
- With nothing asked of AI, nobody listened yet: an empty line and "Original".
- The video's own choices are segments while there are two at most with short
  names, else one select.
- Subtitles as spoken carry the name of the language once it is heard.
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

Send to TV and the casting bar kept the rows of `VoicePickers` until [SPEC-casting.md](SPEC-casting.md) gave them
the same Picture and Sound choices.
