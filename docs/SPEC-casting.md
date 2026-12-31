# Spec: casting, Send to TV and the casting panel (V1)

Status: implemented 2026-12-27, not yet tried on a real TV or Chromecast; approved the same day (design A3, "On the picture"), with online frames and the DLNA speed added the same day

Mockups: `.impeccable/mocks/cast-redesign/timeline.html` (A3 and the timeline's states) and
`index.html` in the same folder (A's Send to TV, resting bar and problem states, kept with A3).
Both pages are made by `node build.js` there, too large to be kept in the repository.
Finding numbers (F1 to F28) are those of the critique,
`.impeccable/critique/2026-12-27T13-58-20Z__frontend-src-components-watch-outputswitcher-tsx.md`.

Changes the "Unchanged" line of [SPEC-playback-faces.md](SPEC-playback-faces.md): Send to TV and the
casting bar no longer keep the rows of `VoicePickers`. [SPEC-private-cast.md](SPEC-private-cast.md)
stays as it is.

## Objective

Casting looks and answers like the Playback panel. The TV is drawn, with the picture near where the
film is, and the AI timeline lies over the bottom of that picture.

1. I see which TV I am sending to, and what it will show, before I press Play.
2. While it plays, one look tells me the TV, the episode, the time left, and whether all is well.
3. I see how far ahead the AI frames and the voices are, on the TV itself.
4. I change the picture or the sound, and what is shown as picked is what the TV really plays.
5. When something goes wrong, I read what happened and have the button that fixes it, without
   scrolling. The remote never disappears while the TV is still playing.

Success is the list under "Success criteria": every critique finding closed.

## Assumptions

- The picture on the drawn TV is **not live**. It is the nearest of ten frames
  spread over the film, so up to a twentieth of its length away (about a minute for an episode of
  24), for a stored file and for an online video alike.
- No new dependency. The server changes in three places: what it says about a DLNA TV, how fast it
  draws for one, and a frame of an online video.
- "Bring it back here" has three names today. It becomes **Watch here** everywhere, the mockup's
  "Watch here instead" included.

## Send to TV

A bottom sheet on phone, a 780 px dialog on desktop with the TV on the left and the choices on the
right. Top to bottom on phone:

1. **Header.** "Send to TV", look again, close.
2. **The TV.** Large, with the frame the player stopped on, drawn once from the `<video>`. Under it
   its name in full (two lines at most) and "Used last time" when it was. The last TV used is
   selected as soon as it is found.
3. **The other TVs**, each a small TV with its name. Chromecast is one of them, reading "Chromecast"
   (no "or AirPlay"). Where it can't be used: "Needs HTTPS", as now. The Safari AirPlay note stays.
4. **Picture and Sound.** Two rows with what is picked ("1080p, 48 fps"). A row opens in place on the
   choices of the Playback panel, with their cost. One is open at a time.
5. **Footer, always in view.** The verdict, then one full-width button: "Play on LG webOS TV".

| When | Verdict | Button |
|---|---|---|
| Looking for TVs | "Looking for TVs", the last TV shown at once, dimmed | off |
| None found | "No TV found". Under it: "It must be on, and on the same network." | Look again |
| The search itself failed | "Could not look for TVs", and why in plain words | Look again |
| A TV picked | "Ready to play" | Play on *TV* |
| Voices and frames too heavy together | "This graphics card can't do both" | French voices, 48 fps (two equal buttons, no Play until one is picked) |
| Another episode is on that TV | "Replaces *episode* on this TV" | Play on *TV* |
| Sending | dark TV, "Waiting for the TV to start", the seconds after 15 s | Cancel |
| It did not start | "The TV did not start the video", and what to try | Try again, and Play at 24 fps when AI frames were asked |

- UPnP codes never reach the screen: one sentence in plain words, the code in the server's log.
- "Replaces…" shows only when what is on the TV is not this episode.
- After a start past 0 that the TV did not follow: "Started from the beginning", with "Go to 9:32".
- A private video keeps its lock, its two steps and the green "Allowed for this cast".

## The resting bar

Desktop: 800 × 74 px. Phone: on the dock, as now. Small TV with the picture; "Bleach, episode 1";
"On LG webOS TV, 9:32 left" (phone: "On LG webOS TV"); pause; chevron; progress as a 3 px line. Desktop
adds back 10 s, forward 10 s and Watch here.

- The TV's name comes from the server when this page did not start the cast. Unknown: "On your TV".
- The second line gives way to trouble: "LG webOS TV isn't answering", "48 fps is too heavy".
- The bar opens on a click or on Enter, never on hover. It then stays until closed.
- The AI light round the bar stays, and goes round the open panel too.

## The casting panel

An opaque surface, no glass. Phone: a sheet up to 800 px tall, modal. Desktop: 800 px wide, in the
bar's place, 16 px from the bottom, not modal: the page behind can still be used, and moving to
another page leaves it open. Escape or the chevron closes it and gives focus back to the bar.

**Phone**, top to bottom. Only the tabs' content scrolls:

1. **Header.** The TV's name, under it "Bleach, season 1, episode 1" (opens the episode), close.
2. **The TV**, 352 px wide, with the timeline over its picture.
3. **One line**: "Frames 18 s on the TV, drawn at 1.6× · Voices 83 s made". When something is wrong it is the verdict
   instead, with its button. Always two lines tall, so nothing under it moves.
4. **Seek bar**, with the time and "9:32 left".
5. **Remote.** Back 1 min, back 10 s, pause (68 px), forward 10 s, forward 1 min. Then the volume:
   mute, minus, slider, plus, number.
6. **Picture | Sound** tabs, each with its name and what is picked.
7. **Footer, always in view.** Watch here; apart from it, Stop, outlined in red.

**Desktop**, two columns. Left, 420 px: the TV, seek bar, remote, volume. Right: the verdict, the
line of seconds, the tabs, the footer.

A window under 700 px tall (a small or turned phone) scrolls the remote with the rest; the header and
footer stay. Turned, it takes the two columns.

**Tabs.** The two faces of the Playback panel, for this TV: the same components, texts, costs and
dimming. Picture: quality, frame rate, then, last and folded under "Details", the server's processor, graphics
card and memory as Playback's metric rows. Sound: language, subtitles, balance. Balance wraps instead
of overflowing.

"Smooth held drawings" leaves the panel: it is a setting of the whole server, and stays in Settings
and in the Playback panel.

## The timeline over the picture

The next 30 s, over the lower part of the picture, on a dark shade. From top to bottom: the hill of AI
frames, the white track of video sent to the TV, a pill for each phrase, a dash for each subtitle, and
the axis Now, 10, 20, 30 s. "Now" is a white line. Colours and shapes are the Playback panel's.

What it can know differs with the TV. On DLNA there is no outline because there is nothing to outline:
frames go to the TV as soon as they are drawn.

| | Chromecast | DLNA TV |
|---|---|---|
| White track | seconds loaded | seconds sent to the TV |
| Hill | solid where sent, outline where drawn and not sent | solid up to what was sent, no outline |
| Phrases, subtitles | yes | yes |
| Speed of the AI frames | yes | yes, measured as it draws |

States:

| When | The timeline |
|---|---|
| Starting | shade and axis, "Drawing the first frames" |
| No AI | white track only, "Original frames" |
| The TV plays the file itself | no timeline, the whole picture; the line says "The TV plays the file itself" |
| A live stream | no timeline; the line says "Live" |
| Voices late | the phrases heard in the original language are grey |
| Paused | stands still, and keeps filling while the server draws ahead |
| The TV stopped answering | frozen and dimmed, under a grey picture |

- Drawn by the strips of the Playback panel (`AiHill`, `AiPhrases`), in WebGL. Position is counted on
  between two answers of the TV; a correction under 1 s is eased, over it jumps.
- Nothing is drawn while the panel is closed or the page is hidden.
- With reduced motion, it moves once a second.
- It is not a control. A screen reader reads the line of seconds, not the drawing.

**The picture**, first that exists: the nearest of the ten frames; the episode's still; the poster; a
dark screen. A frame that comes in replaces the still in place, with a 180 ms fade. A private video shows its frames only while the session is
unlocked, else a lock and "Something is playing".

**Ten frames of an online video.** The same ten moments as for a stored file. Each is fetched only when the
film gets near it, so a cast played to its end asks for ten, and one stopped early for one or two:

- One at a time, at the source's lightest quality, reading only what the first picture needs.
- The film comes first: none is fetched while the TV or the server holds less than 10 s ahead.
- A source that refuses, or is too slow (10 s), twice in a row is not asked again for this video: the still stays.
- Kept in the server's memory, never on disk, and forgotten with the cast.
- A live stream has none.
- An MP4 link over 40 min has none until the owner says otherwise. Aim: under 3 s and 3 MB a frame. Measured
  2026-12-27: uqload 0.2 s, 0.3-1.1 MB; kisskh 0.1 s, 1.2 MB; voe 0.5 s, 0.6-1.2 MB; YouTube 0.9 s, 0.1-0.3 MB;
  uniquestream 0.9 s, 0.1-0.2 MB. An MP4 link misses it: 3 s, 5.2-6.2 MB for a 95 min film, as its index is read
  again for each frame.

## Verdict

The Playback panel's `verdictOf`, fed by the cast. First that applies:

| When | Headline | Under it | Button |
|---|---|---|---|
| No answer from the TV | *TV* isn't answering | Trying again. It may still be playing. | none for 15 s, then Watch here |
| A change was refused | Still at 1080p | The TV refused 720p. | Try again |
| Paused | Paused | 1080p at 48 fps | |
| Clash | This graphics card can't do both | | French voices, 48 fps |
| Starting | Drawing the first frames | | |
| Frames fell behind | 48 fps is too heavy | Playing at 24 fps instead. | Use 24 fps |
| Little left to send | The server can't keep up | 3 s ready | the lighter choice |
| Voices late | as in the Playback panel | | Keep Japanese, with French subtitles |
| Else | Playing smoothly | 1080p at 48 fps, with AI frames and French voices | |

It says nothing of dropped frames or of the connection: a TV does not report them.

## What is picked is what plays

- A press marks the choice as "changing" at once. It is shown as picked only when the server says it
  is so.
- Refused or failed: the mark goes back to what plays, and the verdict says so. No change fails in
  silence: quality, frame rate, audio, subtitles, voices, balance, and each key of the remote.
- A TV shows a change after what it already holds: "On the TV in about 18 s".
- One change at a time per tab; a second press while one runs replaces it.
- The volume follows the finger; the TV is sent at most five values a second, and always the last.
- Moving the seek bar by keyboard sends the jump 400 ms after the last key; by finger, on release.
- The tracks are asked for again when the TV moves to another episode.

## When the TV stops answering

One missed answer changes nothing. From the second (about 4 s) the panel and bar say so and the remote
stays, usable. It leaves only when the server says there is no cast any more. The page's own lost
connection is treated the same, reading "The server isn't answering".

## Keyboard, focus, sizes

- Closed, the panel is `inert`: none of its controls takes focus.
- In a modal sheet or dialog, Tab stays inside. This is fixed in `BottomSheet` and `useDialog`, so
  the phone's Playback sheet gains it too.
- Tabs, choices and sliders use the arrow keys, as in the Playback panel. Focus is always visible.
- Targets: 44 px on phone, 32 px on desktop. Text: 4.5:1 at least, 11 px at least. The volume's plus
  is an icon.
- Opening, closing and tab changes: 180 ms at most, content there from the first frame.

## Unchanged

- The private cast protection, and the bar of a locked next episode ("is locked", "Play next").
- Autoplay of the next episode, the queue, and progress saved while casting.
- The rules on when a DLNA TV has started, and the 30 s limit.
- **Music** and **audio files of Media** on a TV. They take the new bar, frame and remote, with their cover in place
  of the TV, and keep what is theirs: Next, "Listen here", "Back to the words", no seek for
  the music station. No timeline and no tabs for music; the Sound tab only for audio files.
- Cast from the phone app, and a cast started by another device: same bar, same panel.

## Server

`GET /api/cast/dlna/status` gains:

- `device`: the TV's name.
- `answering`: false when there is a cast and the TV did not answer. Today it says `connected: false`,
  the same as no cast. `connected` stays true then, with the last known state.
- `quality`, `fps`: what the TV is sent.
- `fallen`: whether AI frames gave way because they fell behind.

`GET /api/media/metrics` without a `url` (the DLNA TV) gives `ai_speed`: seconds of film drawn per second of
work over the last 5 s or so, the waits for the source left out; null when nothing is drawn. The question of the clash
between voices and frames uses it too, where it assumes 1× today.

`GET /api/media/frame?n=0…9`, `url` required: that frame of an online video as a
JPEG; 202 while it is being made, 204 when there is none. It is guarded as the video itself is, and answers `no-store`.

`GET /api/cast/dlna/renderers` answers 502 when every search failed, where it gives an empty list today.

A private cast seen without a session still gives no title, no media, and none of the above but
`answering`. A page still open from before the update ignores the new fields.

## Structure

```
frontend/src/components/cast/
  CastPanel.tsx       new: the panel, phone and desktop
  CastBar.tsx         new: the resting bar
  TvPicture.tsx       new: the drawn TV, its picture and what lies over it
  CastTimeline.tsx    new: AiHill and AiPhrases fed by a cast
  NowCastingBar.tsx   keeps the wiring (which cast, which controls), loses its markup
  CastTracks.tsx, CastPerformance.tsx   removed
frontend/src/castState.ts     new: pure rules (reconnecting, what plays, verdict's input)
frontend/src/dlnaControl.ts   commands report failure, missed answers are counted
frontend/src/components/watch/
  OutputSwitcher.tsx  Send to TV
  PlaybackPanel.tsx   its choices move out, to be shared; it looks the same
src/sestudio/web/routes/cast.py   the status, the metrics, the frame
src/sestudio/web/tv.py            the speed
src/sestudio/web/stream_frames.py new: the frames of online videos
```

`VoicePickers`, `PlaybackPickers`, `PerformancePanel` and `FrameRateDropdown` are removed: nothing used them any more.

Style: as the code around it. Function components, Tailwind with the theme's tokens, texts in plain
English, comments only for a why. Rules are pure functions beside the components:

```ts
/** What the page says of a cast after `missed` status polls without an answer. */
export function reachOf(missed: number): 'ok' | 'lost' {
  return missed < 2 ? 'ok' : 'lost'
}
```

## Commands

```
scripts/heavy.sh npm --prefix frontend test
scripts/heavy.sh npm --prefix frontend run lint
scripts/heavy.sh npm --prefix frontend run build       after every change under frontend/
scripts/heavy.sh uv run pytest tests/<the cast tests>.py
```

## Tests

- **Vitest**: `castState` (missed answers, refused change, verdict order, hill from the seconds sent),
  `dlnaControl` (a refused command is reported, one lost poll keeps the remote, volume at most five a
  second), and the four existing cast tests stay green.
- **Pytest**: the status when the TV does not answer, with its name and settings, and for a private
  cast without a session.
- **Browser**, on a fake DLNA TV and a fake Chromecast, at 390 × 844, 390 × 667, 844 × 390 and
  1440 × 900: each state of the tables above, keyboard only, no overflow, target sizes, contrast.
- **Speed**: with the panel open the timeline adds no task over 50 ms; closed, it draws nothing.
- **By hand, with the user**: the LG, the Freebox Player, a Chromecast, the phone. Not done by the
  agent.

## Boundaries

- **Always**: build every line of this spec; rebuild `frontend/dist`; check phone and desktop;
  stop every server and browser started.
- **Ask first**: dropping or changing a line of this spec; restarting the live server; using the real
  graphics card or a real TV; a new dependency.
- **Never**: touch the private library in tests; weaken the private cast's rules; show a choice as
  picked when the TV does not play it.

## Success criteria

1. **What is said is true** (F2, F3, F4, F11, F18, F20, F21, F24, F25): each refused command and
   change is said on screen and the mark goes back; the bar names the TV, also after a reload; a failed
   search never reads "No TV found"; the tracks are those of the current episode; the button is named
   "Watch here" everywhere.
2. **The remote stays** (F5): with the TV silent for 60 s the panel is still there and says so; when it
   answers again all is back within one poll.
3. **Everything has its place** (F6, F7, F8, F9, F10, F12, F13, F16, F19, F22, F27): opaque; at 390 × 844
   remote, verdict and footer are in view without scrolling; every choice shows its cost; no Play in a
   clash; names are not cut below two lines; nothing overflows.
4. **It works by keyboard and finger** (F1, F14, F15, F17, F23, F26, F28): the arrow keys seek; no focus in a
   closed panel or behind a modal one; targets and contrast as above; a drag of the volume over 1 s sends
   six values at most.
5. **The timeline is honest**: on a Chromecast it shows the same seconds as the Playback panel for the
   same video; on DLNA the white track is within 2 s of what the server has sent, and
   the speed is above 1× when the frames keep up and below it just before they give way.
   The picture of an online video changes as the film goes on, and fetching it never makes the TV wait.
6. **Nothing is lost**: private casts, the locked next episode, music, audio files, autoplay and
   progress work as before.

## Out of scope (deferred)

- A live picture of the TV: the server would have to decode the film a second time.
- The outline of the hill on DLNA: it would need frames drawn further ahead than they are sent.
- The ten frames of a file on another machine's storage: it keeps the still.
- Real AirPlay from Send to TV.
- Casting to two TVs at once.

## Decided with the user (2026-12-27)

1. The picture is not live: the nearest of the ten frames, for online videos too, or the episode's still
   when there is none.
2. Music and audio files take the new frame with their cover in place of the TV, without mockups first.
3. On desktop the panel stays open while other pages are browsed; a click elsewhere does not close it.
4. The speed of the AI frames is shown on DLNA TVs as well.
