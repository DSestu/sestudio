# Spec: AI voices and subtitles — V1

Status: in progress (intent approved 2026-12-26, [intent/ai-voices.md](intent/ai-voices.md);
spec and plan written on autopilot, assumptions listed below)

Mockups, phone and desktop: [proto/ai-voices/mockups.html](proto/ai-voices/mockups.html).
Plan: [PLAN-ai-voices.md](PLAN-ai-voices.md).

## Objective

On anything sestudio plays, on any screen:

- **Dub**: French or English, in the speakers' own voices.
- **Subtitles**: what is said, or its French or English translation.
- **Balance**: voices against background, from karaoke to voices only.

Success:

- An undubbed episode is dubbed within 30 s of asking, models loaded, and stays dubbed to the end.
- One prepared ahead is dubbed from its first second.
- With everything off, which is the default, nothing is downloaded, loaded or shown.

## Capability map

| Id | What it does | Needs |
|---|---|---|
| engine | Installs and runs the models in their own process | |
| sound | Voices, background, lines and dubs per video, mixed per segment | engine |
| subtitles | Lines as captions, in the player, burnt in, or as a file | sound |
| pickers | The same three rows on every screen, and what is remembered | sound, subtitles |
| cast | Chromecast and DLNA TV | pickers |
| prepare | Whole videos ahead, by hand or by itself | sound |
| live | Live streams | sound, subtitles |
| music | Lyrics, karaoke, spoken dub, then singing | sound, prepare |

## Assumptions

1. Three switches in Settings, one per capability, share one install of about 25 GB.
2. It needs an NVIDIA card with 16 GB of memory, on Windows or Linux. Elsewhere the rows are
   hidden and Settings says why.
3. The dub's settings are those the user picked by ear on ERASED, Bleach and Loki. Code around
   them may change; they do not without another listening round. What the models are told is
   the user's to change in Settings, one text per language: how the voice speaks, and what is
   translated into. Each goes back to its default (`AI_PROMPTS` in `config.py`).
4. Lines run past their time by a little rather than being cut.
5. Nothing of a private title is saved outside its own cache, and its choice isn't remembered.

## D1. The engine

- A process of its own, with its own Python environment under the config folder, so its
  packages can't disturb the server's. It starts when a video that asks for it is opened, and
  stops after 5 idle minutes. With "Keep AI voices ready" (Settings, off by default) its models
  move to the computer's memory instead, about 12 GB, and load there as the server starts.
- Packages, llama.cpp and models are pinned to exact versions.
- The voices need 13.5 GB of the card. The translator takes what is left: all of it on the
  card, part, or none. Measured for 6 lines: 0.8 s, 3.4 to 6.5 s, 14 s.
  What did not fit moves to the card once there is room.
- The speed told counts all the work on a second of video, without the models' loading.
- AI frames give their memory back when none has been drawn for 30 s.

**Done when** a server with nothing installed installs from Settings, says how far it is and
why it failed, and the card is free again 5 minutes after the last use.

## D2. The sound of a video

- A video is taken in spans of 12 to 30 s, cut where nobody speaks. A span gives a voices
  track, a background track and lines: when, who, what, and the translations asked for.
- Playback asks span by span, from where it is. The dub has one try per line when less than
  45 s ahead, two under 100 s, five beyond.
- The finished sound replaces the audio of a video segment as it is served. The picture is
  untouched, so it works with any quality and with AI frames.
- A segment whose sound isn't ready plays with the original audio, and is fetched again once
  it is. **The video never waits for the dub.**
- It is made two minutes ahead of what plays, no more.
- A pause of over a second is time to spare: once the 12 s that follow are ready, the segment
  it stopped in is made too, and all three are swapped in from memory. Playing on before that
  drops it. AI frames do the same. Browser only: a TV keeps what it was sent.
- While the dub is behind, its lines show as AI subtitles, if they are ready.
- Subtitles the video already has are used as the lines, in the dub's language first. Those
  that are only signs, songs or forced are not.
- A few of them are listened to once: when they are the very words spoken, they are only lined up
  with the sound, and nothing else is transcribed. The voice is always copied from the sound.
  YouTube gives those its creators wrote in the video's own language, never the automatic ones.
- A line spoken in the dub's language already keeps the actor's own voice: in a film in French
  and Korean dubbed to French, only the Korean is said again. Each line is listened to for that,
  as French subtitles may be of either. A word or two that cannot be told is dubbed.
- Languages in quick succession are cut apart at each pause of a tenth of a second: given two in
  one clip, the listener leaves out all that is said in one of them.
- A line that would leave the next one late is not listened to again: only its length tells
  whether it went wrong.

**Done when** Loki's opening (dialogue nearly all the time) plays dubbed for 10 minutes without
falling back, on the user's card with the translator on it.

## D3. AI subtitles

- *As spoken*, *French* and *English*. Shown line by line as they are made.
- In the browser, captions of the player, with its size and style. On a Chromecast, a caption
  track when prepared, else burnt in. On a DLNA TV, burnt in.
- Never selected by itself when the video has a real one in that language.

**Done when** a video without subtitles shows translated ones within 30 s of asking.

## D4. The rows

In the Playback panel, [SPEC-playback-faces.md](SPEC-playback-faces.md) replaces
them; Send to TV and the casting bar keep them.

Mockups 1 to 3. **Audio**, **Subtitles**, **Balance** and one line of state, in the Playback
panel, the Send to TV sheet and the casting bar.

- Real tracks first, then "Made by AI", each marked AI.
- A row shows only when its switch is on in Settings.
- The line of state says one thing: how long until it starts, how far it is ready, that it is
  behind, or what went wrong. The original plays in every case.
- Remembered per series, for the next episode and the next screen.
- When the dub and AI frames can't both run: a question with two buttons, never a silent choice.

**Done when** a dub picked on the phone is still there on the next episode, on the TV.

## D5. Casting

- Chromecast: the same segments as the browser. A segment isn't fetched twice there, so the
  server waits up to 6 s for one that is almost done.
- DLNA TV: one stream; the sound changes within it, without a restart.
- Changing a row while casting keeps the place.

**Done when** each row changes what a TV and a Chromecast play, without starting over.

## D6. Preparing ahead

Mockup 5.

- For an episode, a season or a series: French voices, English voices, subtitles, voices apart.
- One at a time, five tries per line. It waits while anyone plays a video with AI, or when
  another program fills the card.
- A video not on disk is downloaded first.
- By itself, if switched on: new episodes of a followed series whose remembered choice is an AI dub.
- Kept beside the video as `<name>.ai-fr.mka`, `<name>.ai-fr.vtt` and so on, never seen as a
  video, deleted and moved with it. Where the folder can't be written, in the config folder.

**Done when** a season prepared overnight plays dubbed from the first second, and deleting an
episode leaves none of its AI files.

## D7. Live streams

- The sound is taken as the stream comes. Playback holds 30 s behind the live edge, and says so.

**Done when** a Twitch stream in Japanese plays dubbed for 10 minutes.

## D8. Music

Mockup 6.

- Lyrics timed to the song, with a translation under each line, and the balance as karaoke.
- Songs are taken whole rather than in spans, and kept, as they're replayed.
- A podcast or other speech can be dubbed as a video is.
- Singing in another language, in the singer's voice: a separate experiment, last, shipped only
  if the user likes how it sounds.

**Done when** a song shows its translated lyrics and plays without its singer.

## Boundaries

- Always: off by default; "AI" on everything AI made; the original plays when anything fails.
- Ask first: restarting the live server, changing the approved voice settings.
- Never: send sound or text to an outside service; close another program to free the card.

## Commands

    ruff check src tests && ruff format --check src tests
    pytest
    cd frontend && npm test && npm run build

## Testing

- The engine is faked in tests: a worker that answers with known sound and lines. What is
  tested is the cutting, the order of work, the mixing, the fallback, the files and the routes.
- The real one is run on the user's card by hand with 2-minute clips of Loki, Bleach and ERASED,
  and its speed written in the plan.
- By ear only: whether a dub is good.

## Out of scope (deferred)

- Lip sync: the user wants to try it once this ships.
- Exporting sound files; dubbing into other languages; running the models on a phone or a
  small card; naming who speaks.
