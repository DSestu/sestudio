# Spec: Listening in Media — V1

Status: approved on autopilot (2026-12-26). The dock, the large text and the panel changed since:
[SPEC-listen-ai-state.md](SPEC-listen-ai-state.md). Plan: [PLAN-media-listen.md](PLAN-media-listen.md). The mockup is
[proto/media-audio/index.html](proto/media-audio/index.html): it plays, on desktop and phone.
Decisions marked **(default)** were not discussed: change them here if wrong.

## 1. Objective

Some Media folders hold sound: radio plays, audiobooks, lessons, podcasts. Media hides those files
today. They become playable, with the AI voices of [SPEC-ai-voices](SPEC-ai-voices.md): French and
English dubs, translated lines, and the balance between voices and background.

**It is not Music.** Music is about tracks, mixes and energy. Here the subject is *what is said*:
you read along while you listen, in two languages, and find your place by a sentence.

The picked design is **Stream, with the opening of Page**: a folder opens on the sentence where you
stopped, each file is a ribbon coloured by voice, and the ribbon stands up between the two
languages when you open a file.

## 2. Stories

1. I open a folder of radio plays and see at once where I was, as a sentence. One tap goes on.
2. I see which files have been read by the AI and which have not, and who speaks where in them.
3. I pass over a ribbon to read what is said there, without playing it.
4. I listen in French to something spoken in English, and see both languages line by line.
5. I missed a sentence: I hear it again, or hear that one line in the original.
6. I look ahead in the text, and come back to the voice in one tap.
7. I remember a phrase, not the file: I search for it and play from there.
8. The voices are too quiet under the music: I turn the background down.
9. I prepare a folder overnight, so that it is ready from its first second.
10. My machine has no graphics card, or the AI is off: I can still play the files and resume them.
11. I do all of it on my phone, with one hand.

## 3. Which audio is Media's (L1)

- **The storage decides (default).** Audio shows in Media when its storage holds *video*, and in
  Music when it holds *music*. "This PC" holds both, so its audio shows on both pages. A folder
  added as music only, such as the five music folders of today, stays out of Media.
- **Every kind of video storage counts:** folders, network shares, bridged shares, media servers
  (UPnP) and another sestudio. Today only "This PC" lists its audio, and another sestudio's audio
  is removed twice. Music must not gain files because of this change.
- **Suffixes:** those known today (.m4a .mp3 .opus .ogg .flac .wav), plus .m4b for audiobooks
  **(default)**. Chapters inside a .m4b are out of V1.
- **An audio folder** is one that holds audio and no video. It gets the page of §4. In a **mixed
  folder**, audio files are rows of the usual list, and a tap opens the page of §5 **(default)**.
- Audio is never sent to TMDB and never counted as a film, a show or "Not identified".

**Done when** the audio of each kind of video storage is listed in Files, and Music lists exactly
the same tracks as before.

## 4. The folder (L2)

From top to bottom:

1. **Header:** Back, the folder's name, "12 files · 9 h 52 · 6 not read yet", *Find what is said*
   and *Prepare 6 files*. On a phone, search is an icon and Prepare is above the list.
2. **The opening.** The last sentence heard, large, in the device's own serif font (no web font).
   Under it: Play, "Go on where you stopped", the file, "4:42 of 58:12", and that file's ribbon with
   the played part bright. Play plays in place. A tap elsewhere opens the file.
3. **The other files**, one row each: title, ribbon, length.

- **The opening's sentence** is in the language you listen in. While it plays, it follows the voice.
- **A folder never played** opens on the first sentence of its first file, with "Start listening".
  When nothing is known of the words, the file's title takes the sentence's place **(default)**.
- **A finished file** gives way to the next one: "Next: The Red-Headed League".
- **A ribbon** has one colour per voice, wider where that voice speaks more. Moving over it, or
  sliding a finger along it, shows the time and the sentence said there. On a phone the slide never
  starts playback, and a vertical move still scrolls the page.
- **A part not read yet** is a thin line. A file not read at all says "Not read yet".
- **A tap on a row** opens the file and plays it from where it stopped.
- **Managing** stays as in Files: the five sorts, selecting, *Copy to…*, *Move to…*, *Delete…*. They
  are under More, and a long press on a phone selects **(default)**.
- Subfolders come first, as in the usual list.

**Done when** opening a folder shows the sentence and Play in the first screen on a 390 px phone,
and one tap resumes within 1 s of where it stopped.

## 5. The file (L3)

- **Desktop:** the ribbon stands upright in the middle. On its right, what you hear, in large text.
  On its left, the other language, smaller. The ribbon swells with each line, and its played part
  is bright.
- **Phone:** the ribbon runs down the left edge. Each line has its translation under it.
- **The current line** takes the colour of its voice, and the page a very soft glow of it. It stays
  about a third of the way down.
- **A tap on a line** goes there. A tap on its translation plays that one line in the other
  language, then goes on in the language you were hearing.
- **Scrolling by hand** stops the page from following, until *Back to the voice* is tapped.
- **Silence** of 5 s or more **(default)** shows "Nobody speaks for 7 s" with *Skip*.
- **The dock** holds previous line, Play, next line, *Say it again*, the file's ribbon with both
  times, and one *Voices* button. On a phone Play is in the centre. The ribbon is the seek bar.
- **When a file ends**, the next one of the folder starts, as episodes do.
- **Leaving the page** keeps it playing in the app's mini player **(default)**. Starting a video or
  music stops it, and the other way round.
- **Keyboard:** Space plays and pauses, up and down change line, left and right move by 5 s, `<` and
  `>` change the speed, R says it again, Escape goes back.

### States

| State | What shows |
|---|---|
| Opened for the first time | "You can listen now. The words arrive in about 20 s." The original plays meanwhile, and the arrows move by 15 s |
| Read only in part | Lines as far as read, then "The rest is read as you listen" |
| Nobody speaks | No lines and no language. The shape of the sound fills the page |
| Something failed | The original plays, and one line says what went wrong, with *Try again* |
| AI off, or no fitting card | The shape of the sound, the arrows by 15 s, no *Voices* languages, no *Prepare*. Speed, resume and the next file all work |

**Done when** each state above can be reached and looks like the mockup, on both sizes.

## 6. Voices (L4)

One popover on desktop, one sheet on a phone:

- **You hear:** Original, French AI, English AI. The language spoken in the file is not offered as a
  dub. The mockup shows one dub only; a file in a third language has both.
- **You read:** Both languages, or What you hear. With *Both*, one side is always the language
  spoken; the other is the dub's, or the last one chosen, French at first **(default)**.
- **Background ↔ Voices**, as the balance of the video player.
- **Speed:** 0.8, 1, 1.2, 1.5, keeping the pitch.
- **One line of state:** "French ready up to 14:20", or that it is late, or what went wrong.

Each control follows its own switch in Settings: dubs, lines and balance. Balance is off there
today, so its slider will not show until it is turned on. The words show if dubs or lines are on.

Remembered **per folder**: languages, balance and speed. The place is remembered **per file**, as for
videos, and a file counts as heard at 90%.

**Done when** changing language keeps the place in the sentence, and the choice comes back in the
next file and after a reload.

## 7. The sound (L5)

- **Nothing asked:** the file is played as it is. A codec the browser cannot play is converted.
- **A dub or a balance asked:** the sound is served in pieces made by the same engine, with no
  picture. The dub path of today needs a video track, so this is new.
- **The voice never waits.** A piece that is not ready plays as the original, then changes over, as
  for videos. *Say it again* after the change plays the dub.
- **No click or gap** between pieces, nor when changing from original to dub: it is one WAV file,
  made as it is read, as for the tracks of Music (SPEC-ai-voices D8).
- **At 1.5× the dub has to be made 1.5 times as fast.** It was measured at 2.1× playback on the
  owner's card with the translator on it, and 0.95× without. When it falls behind, the state line
  says so.
- **Casting:** the button sends the sound to a Chromecast or a TV, with the dub when chosen. The
  words stay on the phone or the PC, and follow. Which TVs accept sound alone is not known yet.

**Done when** ten minutes of a dub play in Chrome and on a phone without an audible join, and a
file with nothing asked starts in under 1 s from a local disk.

## 8. What the ribbon and the words need (L6)

- **Lines carry their voice and both languages.** `POST /api/voices/state` gives one language and no
  voice today. A listening player gets `who`, the spoken text and the translation.
- **A prepared file keeps its voices.** Today every line of a prepared file comes back as the same
  voice. They are added as a `NOTE` in the `.vtt` written beside it, so moving, deleting and other
  readers of that file do not change. Files prepared before show one colour.
- **A folder asks once** for the ribbons of all its files, already reduced to about 300 points each,
  and never receives all the words of all the files.
- **Colours:** six, given in order of first appearance, readable on the page's dark ground. A
  seventh voice and beyond share a grey **(default)**.
- **Voices are not matched between files.** The orange voice of one file may be someone else in the
  next. They are never named: the mockup says "Voice 1" in search only.
- **Drawing:** the ribbon is drawn once, and progress is a mask over it. Nothing is redrawn at every
  frame. Anything that is must use WebGL (CLAUDE.md).
- A screen reader gets the lines as a list and the ribbon as a slider with its time. Colour is
  never the only sign: search also gives the voice's number.

**Done when** a folder of 50 prepared files shows its ribbons in under 1 s, and a prepared file shows
the same voices as when it was first read.

## 9. Finding what is said (L7)

- Searches the lines of every file read in the open folder and below it, in both languages, without
  regard to accents or capitals. It is a plain text search **(default)**.
- The header of the results says what was covered: "4 places in the 6 files read".
- A result gives the voice, the file, the time and the sentence. A tap plays from that sentence.
- When files are not read yet, *Prepare 6 files* is offered under the results.
- It runs on the server, on files already on disk, and stays inside sestudio.

**Done when** a word heard in one file of 50 is found in under 1 s and plays from its sentence.

## 10. Preparing (L8)

- *Prepare N files* uses the queue of today: one file at a time, waiting while something plays, shown
  in Downloads with Cancel.
- It opens the same sheet as for videos, with the folder's languages already chosen, the number of
  files and their total length. The time is given only from a speed measured on this machine.
- **Lines only** can be prepared without a dub. That is enough for ribbons, search and reading.
- *Also prepare new downloads* does not cover audio **(default)**.

**Done when** a folder of three files prepares overnight and each plays dubbed from its first second.

## 11. Watch mode (L9)

- **A shelf, Listen**, after Films: one card per audio folder. An empty shelf is absent.
- **A card's picture is its own ribbon**: that of the file to resume, else of the first file read,
  else the shape of its sound. Never a poster, and no cover fetched from anywhere.
- **Songs stay out (default).** "This PC" also receives songs saved from Music. A folder joins Listen
  when its files last 10 minutes or more on average, or once one was played from Media. Files always
  shows every folder.
- **Continue** holds audio with videos: the ribbon as picture, the sentence as subtitle, one tap to
  play. Home's Continue does the same.

**Done when** a radio play stopped halfway is in Continue, and a folder of songs is in neither.

## 12. Private libraries (L10)

SPEC-private-mode, SPEC-media §8 and SPEC-ai-voices hold unchanged:

- Audio is listed and played only while unlocked. Its lines, ribbons and search answer 404 when
  locked, and are sent with `no-store`.
- A search from a public folder never covers private files.
- The choice of voices is not remembered. No line, title or path reaches a log.

## 13. Commands

```
Frontend: cd frontend && npm test && npm run lint && npm run build
Server:   uv run pytest tests/test_voices_sound.py tests/web/test_downloaded.py tests/web/test_voices_route.py && uv run ruff check src tests
All:      uv run pytest && uv run ruff format --check src tests
```

## 14. Project structure

```
src/sestudio/downloaded.py, storage.py    audio listed for every video storage
src/sestudio/web/routes/downloaded.py     which audio is Media's
src/sestudio/voices/sound.py              voices kept with the lines, ribbon points, search
src/sestudio/web/routes/voices.py         lines with voices, ribbons of a folder, search, the sound
frontend/src/mediaItems.ts                audio folders, Listen, Continue
frontend/src/listen.ts                    new: current line, moves between lines, what is shown
frontend/src/components/media/listen/     new: Opening, Ribbon, ReadAlong, Dock, VoicesSheet, Found
docs/proto/media-audio/                   the mockup
```

Code follows what is around it: pure functions hold the rules and components stay thin.

```ts
/** The line being said at *t*, or the last one said while nobody speaks. */
export function lineAt(lines: Line[], t: number): number {
  return lines.findLastIndex((l) => l.a <= t)
}
```

## 15. Testing

- **pytest:** audio listed per kind of storage, Music's list unchanged, voices kept and read back,
  old `.vtt` files, ribbon points, search with accents, private files locked. The sound path uses a
  fake worker and real ffmpeg, and checks that joined pieces have no gap.
- **vitest:** current line, previous and next across silences, when the page follows, what each state
  shows, which folders join Listen, a folder of 500 files.
- **On the owner's card:** one public-domain radio play in English, listened to by the owner in
  French. Speed and first words are measured there.
- **Screens:** 1100 and 390 px, each state, reduced motion, against the mockup.
- **Never open, list or picture the owner's private library** while building or testing.

## 16. Boundaries

- **Always:** phone and desktop together; `npm run build` after a frontend change; targets of 44 px
  on a phone; motion of 180 ms at most that never delays content.
- **Ask first:** restarting the live server; writing beside the owner's real files; a new
  dependency; changing the approved voice settings.
- **Never:** send sound or text to an outside service; close another program to free the card;
  change what Music lists or how it plays.

## 17. Success criteria

1. From Media, two taps at most resume a radio play where it stopped, on phone and desktop.
2. On the owner's card, the first words show within 30 s of opening a file never read, and the sound
   starts at once.
3. The current line changes within 0.3 s of the voice, in the original and in the dub.
4. No audible join in ten minutes of dubbed sound.
5. A folder of 50 prepared files opens in under 1 s, and a search in it answers in under 1 s.
6. With every AI switch off, playing, resuming, speed and next file all work.
7. Music lists and plays exactly what it did before.
8. Every control has a name, is 44 px or more on a phone, and works from the keyboard.

## 18. Out of scope (deferred)

- Muting or isolating one voice, and naming voices.
- The same colour for the same person across files.
- Chapters inside an audiobook file.
- Languages other than French and English.
- Lock-screen controls on the phone.
- Searching by meaning, or in all storages at once.
- Exporting a dubbed audio file, or the text as a document.

## 19. Questions answered on autopilot

1. **Songs in "This PC":** they stay out of Listen by the 10-minute rule of §11.
2. **Where is the audio?** Not known, so every kind of video storage is covered and tested alike.
3. **Lock-screen controls:** not in V1.
