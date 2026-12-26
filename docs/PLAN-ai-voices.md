# Plan: AI voices and subtitles

For [SPEC-ai-voices.md](SPEC-ai-voices.md). Each step is one PR, off by default, with its tests.

| # | PR | Spec | Checked by |
|---|---|---|---|
| 1 | Intent, spec, plan, mockups | | |
| 2 | Engine, its settings and Settings page | D1 | Tests with a fake; a real install in a test folder (checked with PR 3) |
| 3 | Sound of a video: spans, mixing, segments, state | D2 | Tests with a fake worker and real ffmpeg; Loki on the card |
| 4 | The rows, captions and memory in the browser | D3, D4 | Unit tests, screenshots phone and desktop |
| 5 | Chromecast and DLNA TV | D5 | Route tests, the fake TV |
| 6 | Preparing ahead, by hand and by itself | D6 | Tests on files, queue, delete and move |
| 7 | Live streams | D7 | Tests on a recorded playlist |
| 8 | Lyrics, karaoke, spoken dub | D8 | Unit tests, one real song |
| 9 | Singing, as an experiment | D8 | The user's ear, before anything ships |

Order: 2 → 3 → 4, then 5, 6, 7 in any order, then 8 and 9.

## Risks

| Risk | What is done |
|---|---|
| Too slow on dialogue. Measured on Loki: the whole chain 2.1× playback with the translator on the card, 0.95× with it on the processor | Translator on the card when there is room; the original voices with subtitles when behind |
| The card is full, and Windows then makes everything 20× slower | The free memory is asked of `nvidia-smi` before loading; AI frames give theirs back |
| A model crash takes the server with it | It runs in its own process |
| The installation breaks as packages move | Everything pinned |

## Measured before the plan (RTX 4090, Windows)

- The whole chain on Loki's opening, 120 s of dialogue: 57 s, the first 12 s after 5.7 s.
- Ready to work: 38 to 46 s, of which the voice model 21 to 28 s.
- Separation: 0.24 s for 24 s of sound. Listening: 10 s for 120 s.
- Voice: 0.32 to 0.37 s for a second of speech.
- Speakers told apart as well live as with the whole video: 2 of 93 lines wrong.
