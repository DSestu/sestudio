# Plan: Listening in Media

## Primary goal

The owner opens a folder of radio plays in Media, sees the sentence where they stopped, and goes on
in one tap: listening in French or in the original, reading both, finding a phrase by typing it.

Spec: [SPEC-media-listen.md](SPEC-media-listen.md). One PR per phase, in order.

Approved on autopilot (2026-12-26), with these answers to its open questions: songs stay out of
Listen by the 10-minute rule; every kind of video storage is covered; no lock-screen controls.

## Phase 0: what exists (allowed APIs)

**How this serves the primary goal:** the sound and the words are already made; the phases below
only bring them to a file that has no picture.

| Need | Use | Where |
|---|---|---|
| Sound of a dub without a picture | `track_sound`, `wav_head`: a WAV with byte ranges, joined to the sample, that holds a piece until its dub is made | `web/voices.py` (from #845) |
| What is made of a file | `voices.stored`, `sound.take`, `Take.lines`, `Take.ready` | `web/voices.py`, `voices/sound.py` |
| Its name in caches, its place on disk | `kept.name_of`, `kept.beside`, `sound.kept_files` | `voices/kept.py` |
| How far it is, and keeping it made | `POST /api/voices/state` | `web/routes/voices.py` |
| Files of a storage | `storage.last_files`, `transfers.browse` | `storage.py`, `transfers.py` |
| Private gates | `media_gate`, `session_gate`, `private_ok`, `pstore.cache_key` | `web/routes/downloaded.py`, `plan.py` |
| Preparing | `POST /api/downloads` with `original` and `prepare` | `web/routes/downloads.py` |
| Progress | `fileKey`, `saveProgress`, `useWatchState` | `frontend/src/watchState.ts` |
| Choice of voices | `voicesPreference`, `readAsk`, `writeAsk`, `voicesLine` | `frontend/src/aiVoices.ts` |
| Place in Media, and Back | `usePlace` | `frontend/src/usePlace.ts` |

The spec's main risk, joins between pieces, is gone: the WAV of #845 is one file. No HLS is needed.

Not available, do not use: jsdom; `git add -A`; a private library, even to look.

## Phase 1: audio is listed everywhere Media looks (§3)

**How this serves the primary goal:** a file that is not listed cannot be played.

- What: `_arranged`, `_scanned`, `share_listing`, `_peer_files` and `transfers.browse` keep audio;
  `.m4b`; the track id and library only on "This PC", which is what Music reads.
- Check: pytest per kind of storage; Music's list the same before and after, `.m4b` not in it.
- Guard: an older sestudio at the other end drops audio by itself: nothing to negotiate.

## Phase 2: words with their voices, and the sound (§7, §8, §9)

**How this serves the primary goal:** the page is made of who says what, when, in two languages.

- What: speakers kept from one run of the engine to the next and in the `.vtt`; `reading` on
  `/voices/state`; `GET /voices/lines`, `/voices/ribbons`, `/voices/search`, `/voices/shape`;
  `GET /downloaded/voiced.wav`.
- Check: pytest with the fake worker and real ffmpeg; private files 404 when locked.
- Guard: ribbons and search read what is on disk; they never start the engine nor probe a file.

## Phase 3: the player and its page (§5, §6)

**How this serves the primary goal:** this is where one listens and reads.

- What: `listen.ts` (rules), `listenPlayer.ts` (one audio element, state, progress), the `listen`
  view, the ribbon upright and flat, the dock, the Voices sheet, every state, the mini bar.
- Check: vitest on the rules; Playwright on a test server with a fake worker, 1100 and 390 px.
- Guard: ribbons are drawn once; progress moves four times a second, never at every frame.

## Phase 4: the folder, search and preparing (§4, §9, §10)

**How this serves the primary goal:** the sentence where one stopped, and Play.

- What: `ListenFolder` in Files and in a storage opened folder by folder; *Find what is said*;
  *Prepare N files*; *Manage files* for the usual list.
- Check: vitest; Playwright: resume, ribbon preview, search to sentence, prepare to the queue.

## Phase 5: Watch, Continue, Home, private (§11, §12)

**How this serves the primary goal:** the radio play is where one looks first.

- What: the Listen shelf, audio in Continue here and on Home, private rules.
- Check: vitest on the 10-minute rule; pytest and Playwright on a private storage made for the test.

## Phase 6: casting (§7)

**How this serves the primary goal:** the same sound on the living room's speakers.

- What: the page's Send button, to a Chromecast and a DLNA TV, the words following here.
- Check: route tests and the fake TV. A real one stays with the owner.

## Phase 7: verification

**How this serves the primary goal:** measured on the owner's card, with a real recording.

- A public-domain recording, in a temporary storage of a test instance: first words, speed, a
  change of language, ten minutes of dub, a resume after a restart.
- Each success criterion of the spec, one by one; what could not be checked is said.
