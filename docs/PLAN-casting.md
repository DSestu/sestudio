# Plan: casting, Send to TV and the casting panel

Spec: [`SPEC-casting.md`](SPEC-casting.md) (approved 2026-12-27). Mockups: `.impeccable/mocks/cast-redesign/`
(`timeline.html` for A3, `index.html` for Send to TV, the bar and the problem states). Each phase can run
in a fresh context from this file and the spec section it names. Paths are under `frontend/src/` unless
they say otherwise. Line numbers are those of commit `711e0dec`; no file named here differs on
`origin/main` at `69f2127e`.

**Shipping.** One phase is one commit or more on this branch, in order. While `integrator status` says
active: once the plan is approved, commit here, no push, no PR, and quick checks only. Otherwise one PR per phase, each needing the
user's "commit". Start by merging `origin/main`.

## Primary goal

While casting, the user sees on one screen which TV plays what, how far ahead the AI frames and voices
are, and whether all is well, and every control either does what it shows or says why it did not.

## Phase 0: Documentation discovery (done 2026-12-27)

> **How this serves the primary goal:** the Playback panel already says these things well for the
> browser. Knowing which of its parts take a cast as they are keeps the two the same.

### What exists, and is reused

| Need | Use | Where |
|---|---|---|
| Hill of frames, white track | `AiHill({ pieces, speed, controls, bad })`; reads only `controls.position()` and `.bufferedAhead()` | `components/watch/AiHill.tsx:74-94` |
| Phrases, subtitles | `AiPhrases({ lane, state, asked, controls, className })`; same two | `components/watch/AiPhrases.tsx:72-98` |
| WebGL with a 2D fallback | `strip(box, FS, uniforms, draw)`; `draw` returns null to draw nothing | `strip.ts:19` |
| 30 s window | `WINDOW`, `targets`, `pour`, `aiStartsIn` | `aiHill.ts` |
| Choices on offer | `choicesOf(options, quality, fps, playing)`; a TV passes `tvQuality \|\| undefined`, as 0 is "the best" there | `playbackChoices.ts:28`, `PlaybackPickers.tsx:46` |
| Costs | `cellTrouble`, `Cell`, `verdictOf`, `Situation` | `perfMatrix.ts:10-96` |
| Quality and rate rows | `Segments` with `Choice` | built in `PlaybackPanel.tsx:141-233, 300-327` |
| Sound rows, balance | `SoundChoices({ voices, can, fill })`, fed by `PanelVoices` | `components/watch/SoundChoices.tsx:59`, `aiVoices.ts:251` |
| What voices are doing | `voicesPhase`, `voicesSay`, `voicesAhead` | `aiVoices.ts:179, 218`, `aiPhrases.ts` |
| Voices of a cast, polled | `useVoicesOf(url, { ask, live, position, playing })` → `[state, sending]` | `aiVoices.ts:140`; call in `NowCastingBar.tsx:133` |
| Seconds ahead, load | `mediaMetrics(url?, position, buffered)` | `api.ts`; server `cast.py:386-427` |
| Media options | `useMediaOptions(url \| undefined, enabled, quality)`; no url = the DLNA TV | `useMediaOptions.ts:23` |
| TV's saved choices | `useTvQuality`, `useTvFps`, `setTvQuality`, `setTvFps` | `browserFps.ts:62-81` |
| Sheet, dialog | `BottomSheet({ title, open, onClose, className, heading })`, `useDialog` | `components/watch/BottomSheet.tsx:17`, `useDialog.ts:32` |
| Back to the browser | `pullBackEpisode(ep, position, duration, stop)`; `useTvNow().bringBack` | `pullback.ts:41`, `tvNow.ts:9` |
| Private pass, lock | `askCast`, `endCastPass`, `useCastProtected`, `usePrivateUrl`, `Glyph` | `OutputSwitcher.tsx:165-189` |
| Ten frames, stills | `/api/downloaded/frames` (202 being made, 204 none), `fetchSeasonStills` | `api.ts:1901, 345` |
| AI light | `CastAura({ lit, bar, panel, poster })` | `components/cast/CastAura.tsx:18` |
| A stream as ffmpeg reads it | `transcode_source(request, token, height)` → loopback proxy URL, is HLS; `stream_input_opts`, `probe_stream` | `web/routes/stream.py:238`, `downloaded.py:1162, 1199` |
| Moments, cell size | `frame_times(length)`, `_CELL`, `_KEYFRAMES` | `tv_encode.py:392, 417-421` |
| Fake DLNA TV | `FakeTv` | `tests/fake_dlna_tv.py:204` |
| Tests | Vitest in **node**, `src/**/*.test.ts` only, no DOM: test pure functions | `frontend/vite.config.ts` |

### Facts that make the spec precise (no change of intent)

1. **A dead TV answers late, not never.** `dmr.async_update()` waits up to 5 s a request
   (`src/sestudio/dlna.py:126`), so "about 4 s" needs a 3 s limit on the server's side of the status.
2. **A failed search looks like an empty one on the server too**: `discover_renderers` drops every error
   (`dlna.py:83-87`). To say "Could not look for TVs", it must raise when every search failed. That is one more
   change on the server than the spec lists.
3. **A Chromecast has no status route.** What it plays is the last change the server accepted, or the
   saved choice after a reload. `answering` is always true there: the SDK ends the session itself.
4. **`pieces` on DLNA are made up**: one piece `{ start: position, end: position + ahead, sent: true, drawing: null }`
   while `mode` is `ai`, none otherwise.
5. **`dlna.connected` is read by nine files** (`tvNow`, `musicCast`, `soundOnTv`, `AppShell`, `PlayerBar`,
   `SendMenu`, `OutputSwitcher`, `NowCastingBar`, `dlnaControl`). It keeps its meaning, "there is a cast",
   so none of them changes.

6. **How far DLNA drawing keeps up is already judged** (`_Pace.slow`, `web/tv.py:208`), but on time spent waiting for the
   encoder, which hides behind what was made while the TV was full. The speed must be timed where the frames are drawn:
   `_TvRun._feed` (`:136`).
7. **`transcode_source` always adds `cache=1`**, which fetches and keeps whole segments. A frame must read without it, or
   each costs a full segment.

### Do not

- Invent an outline on DLNA. `ai_pieces`, `ai_ahead` and `working` stay null there; `ai_speed` is phase 1's.
- Copy the panel's rows or metric markup: move them, and import them from both sides.
- Test components with a DOM library: none is installed, and none is added.
- Touch the private cast's rules, or call `/api/private/cast` elsewhere than `askCast`.

## Phase 1: The truth about the TV

> **How this serves the primary goal:** nothing on screen can be honest while a failed command and a
> silent TV are both reported as nothing at all.

Spec: "Server", "When the TV stops answering", "What is picked is what plays".

1. `src/sestudio/web/routes/cast.py:709` status: add `device`, `answering`, `quality`, `fps`, `fallen`. Keep the last good
   answer on `app.state`; when the TV fails or takes over 3 s, return it with `connected: true, answering: false`.
   Clear it wherever `dlna_dmr` is set or dropped. Private without a session: only `answering` of the five.
2. `src/sestudio/dlna.py:55`: raise when every search failed; the route answers 502 with a plain sentence.
3. New `castState.ts`, pure: `reachOf(missed)`; `pending(picked, playing)` for the three states of a choice (playing,
   changing, refused); `piecesOf(mode, position, ahead)`; `easedPosition` between two polls.
4. `dlnaControl.ts`: `post` throws when the answer is not ok; missed polls are counted and the state kept
   (`reach: 'ok' | 'lost'`, and whether it is the TV or the server); polls follow each other instead of
   overlapping; volume sent at most five times a second, the last always.
5. `cast.ts:371-398` and `castSetTextTrack` (`:214`): report failure the same way.
6. Every caller of these commands keeps working. A rejected one goes to a small `castNotice` store in
   `castState.ts`; the current bar shows it as a line until phase 5.

7. `web/tv.py`: in `_feed`, time each frame asked of `frames_at` less the wait for its source frame; `tv_speed`, beside
   `tv_draws`, holds film seconds over work seconds of the last 5 s, None when not drawing, reset with each run. `cast.py:409`
   returns it as `ai_speed`; `routes/voices.py:191` uses it for the clash instead of `1.0`.

Verify: new `castState.test.ts` and cases in `dlnaControl.test.ts` (refused command, one lost poll, two,
back again, volume over 1 s sends six at most); `tests/web/test_cast_dlna.py` (silent TV, name and settings, private,
all searches failed);
`tv_speed` with a drawer made slow, made fast, a source made slow (must not lower it) and a TV that is full (must not raise it).
No unhandled rejection in the console with the server stopped.
Guard: `connected: false` only where there is no cast.

## Phase 2: Parts of the Playback panel, shared

> **How this serves the primary goal:** the cast can only read like Playback if it is the same code.

Spec: "The casting panel" (Tabs), "Keyboard, focus, sizes".

1. From `PlaybackPanel.tsx`, move unchanged into `components/watch/`: the headline with its button and its clash
   (`:388-417`) → `VerdictHead`; tabs (`:468-495`) → `Faces`; `Metric`, `Key`, `Secs`, `Mark` (`:504-567`) →
   `panelParts.tsx`; the building of quality and rate choices (`:140-233`) → `usePictureChoices` with the
   setters passed in, and their rows (`:300-327`) → `PictureChoices`.
2. `AiHill`, `AiPhrases`: `controls` becomes `Pick<BrowserPlayerControls, 'position' | 'bufferedAhead'>`. `AiHill` takes a
   `className` for its height.
3. `useDialog`: an option that keeps Tab and Shift+Tab inside the box. `BottomSheet` always sets it, so the phone's Playback
   sheet (`WatchView.tsx:1816`, under the player with `below`) gets it as the spec says: the player above still takes touches,
   and Escape gives the keyboard back to it. `Popover` does not set it.
4. Balance wraps under 360 px of room.

Verify: `PlaybackPanel` looks the same, by screenshots before and after at 390 and 1440 px for: smooth, AI wait, clash, each
face (0 changed pixels outside the moving strips); Tab ten times past the end stays in the sheet; existing tests green.
Guard: no new option on a moved part that only one side uses, but the setters.

## Phase 3: Frames of online videos

> **How this serves the primary goal:** most of what is cast is online; without this the TV shows one still
> for the whole film.

Spec: "Ten frames of an online video", "Server".

1. **Measure first**, on one source of each kind in use (HLS with several qualities, HLS with one, MP4, YouTube): time and
   bytes for `ffmpeg -ss t -i <proxy url without cache> -frames:v 1` with `_KEYFRAMES`, `_CELL`. Aim: under 3 s and 3 MB
   a frame. If a kind misses it, tell the user with the figures before going on.
   **Measured 2026-12-27**, reading only the one segment (`_segment`): uqload 0.2 s, 0.3-1.1 MB; kisskh 0.1 s, 1.2 MB; voe 0.5 s,
   0.6-1.2 MB; YouTube 0.9 s, 0.1-0.3 MB; uniquestream 0.9 s, 0.1-0.2 MB. An MP4 link misses it: 3 s, 5.2-6.2 MB for a 95 min
   film, as its index is read again for each frame. Files over 40 min have none until the user says otherwise.
2. New `web/stream_frames.py`: `frame(media, n)` from a memory store (JPEGs, the last three videos), one worker, the last asked
   first. Length from `probe_stream`; none (live) means no frames. 10 s limit, process killed at it. Two failures
   in a row stop that video.
3. `GET /api/media/frame` in `routes/cast.py`, beside `/media/metrics`, resolving `url` or the DLNA TV's as `_media_of` does. Before
   starting one: at least 10 s ahead (`tv_sent - position`, or `RAW.ahead`), else 202.
4. `api.ts`: `mediaFrame(url | undefined, n, signal)` with the 200, 202, 204 of `downloadedFrames` (`:1898`).

Verify: `tests/web/test_stream_frames.py` on a clip served locally as HLS and as MP4: the right picture for `n` (a clip whose
colour changes with time), 202 then 200, 204 for live, two failures then silence, nothing while under 10 s ahead, no file
written, refused without a valid token. By hand: a real cast source plays on with no dip in `ahead` while a frame is fetched.
Guard: the usual proxy, so the Referer, the WARP route and the pacing of each site apply; no second fetch in parallel.

## Phase 4: The TV with its timeline

> **How this serves the primary goal:** this is the picture the user picked: the TV, and on it what is
> ready.

Spec: "The timeline over the picture". Mockup: `timeline.html`, A3 and "What the timeline shows".

1. `useCastPlayback.ts`: one hook for both targets, taking over what `NowCastingBar.tsx:98-168` works out: position,
   duration, paused, volume, commands, `mode`, `device`, `reach`, metrics every 2 s while the panel is open, voices. A
   Chromecast passes its `mediaUrl`, DLNA none.
2. `CastTimeline.tsx`: `AiHill` (36 px, desktop 46), white track, `AiPhrases` dub (12 px, desktop 14) and sub (3 px), Now line, axis.
   `controls` are `{ position: easedPosition, bufferedAhead: () => ahead }`. All states of the spec's table.
3. `TvPicture.tsx`: bezel, neck, base, in `size` large or small; the picture chain (nearest of ten frames, by
   `downloadedFrames` or `mediaFrame`; still; poster; dark; lock for a private one); children over it. 202 asks again after 3 s; the
   still shows meanwhile. The bar and the panel share one picture.
4. Reduced motion: one redraw a second.

Verify: vitest for the nearest of ten and the picture chain; both components on a temporary page fed with fixed data for the seven
states at 352 and 420 px, compared side by side with the mockup; text on the picture at 4.5:1 over a white
frame; no request and no draw while closed. Remove the temporary page.
Guard: only WebGL through `strip`; no second animation loop.

## Phase 5: The panel and the bar

> **How this serves the primary goal:** the remote, the TV's name and the trouble with its button are in
> one place that does not go away.

Spec: "The resting bar", "The casting panel", "Verdict", "Unchanged", success criteria 2, 3, 4 and 6.

1. `CastBar.tsx`: small TV, title, "On *TV*, 9:32 left", controls, 3 px line. Click or Enter opens. Trouble takes the second line.
2. `CastPanel.tsx`: phone through `BottomSheet` (opaque, no `heading`), desktop a fixed non-modal box in the bar's place.
   Header, `TvPicture` with `CastTimeline`, the two-line place for seconds or verdict, seek bar, remote, volume, footer.
   Under 700 px tall and turned phone as the spec says.
3. Seek bar: by key 400 ms after the last, by finger on release.
4. Verdict: `castVerdict` in `castState.ts`, pure, putting the cast's own rows (no answer, refused, starting) before `verdictOf`.
   `behind` is `ai_speed < 1` on both targets, or DLNA's `fallen`; `link` and `dropped` get nothing.
5. `NowCastingBar.tsx` keeps the wiring: `lockedNext` (`:172-188`) as it is, `CastAura` round bar and panel, `usePhoneStrip`,
   `--dock-top`, `--discover-lift`, `watchHere`, `openSeries`.
6. Music: cover, Next, no seek, no tabs, no timeline. Audio files: cover, "Listen here", "Back to the words", the Sound tab.
7. Until phase 6 the tabs' place holds today's `PlaybackPickers` and `CastTracks`.

Verify: vitest for `castVerdict` in the order of the spec's table; in the browser with `FakeTv` and a fake Chromecast at the four
sizes: open, close, Escape, focus back, `inert`, page change with the panel open on desktop; TV silent 60 s then back; music, an audio
file and a locked next episode. `npm run build`.
Guard: no hover to open; no glass on the panel; nothing moves when the verdict changes.

## Phase 6: Picture and Sound for the TV

> **How this serves the primary goal:** what is marked as picked is what the TV plays, and a refusal is
> said.

Spec: "Tabs", "What is picked is what plays", success criterion 1.

1. Picture tab: `PictureChoices` with the TV's setters, then the folded "Details" with the server's `Metric` rows. No
   held drawings.
2. Sound tab: `SoundChoices` fed by a `PanelVoices` made of the cast's tracks. Moves the logic of `CastTracks.tsx:37-94` into
   `useCastTracks.ts`; tracks keyed on `dlna.mediaUrl` or `cast.mediaUrl`.
3. `changeLive` (`NowCastingBar.tsx:242-274`) becomes `useCastChange`: marks the choice, sends, confirms on the server's
   word (DLNA: `quality` and `fps` of the status; Chromecast: the accepted call), or puts it back and tells the
   verdict. A second press replaces the first. "On the TV in about 18 s" comes from `ahead`.
4. A change that restarts the TV: when the jump back fails, say so and offer it.

Verify: vitest for the change's states (accepted, refused, replaced); in the browser each row on both targets, then with the server answering
500: the mark goes back and the verdict says it; next episode gives its own tracks. `npm run build`.
Guard: prefs are saved only for a change that was accepted.

## Phase 7: Send to TV

> **How this serves the primary goal:** the user sees the TV and what it will play before pressing Play,
> and what to do when it does not start.

Spec: "Send to TV", with its table. Mockup: `index.html`, A.

1. New `components/watch/SendToTv.tsx` for the sheet; `OutputSwitcher.tsx` keeps the button, the private guard, `sendTo`, `startCast`
   and the queue. Desktop 780 px.
2. Large `TvPicture` with the player's frame, drawn once to a canvas from the `<video>` (kept in memory, never
   sent or stored); the last TV first and dimmed while looking; other TVs small.
3. Picture and Sound rows opening `PictureChoices` and `SoundChoices` in place, one at a time.
4. Fixed footer: a pure `sendVerdict` for the table's nine rows, one button. Two equal buttons in a clash.
5. `describeCastError` and the DLNA errors in plain words; `Cancel` stops what was sent and drops its late answer.
6. `seekTv` (`:95`) reports a jump not taken: "Started from the beginning", "Go to 9:32".
7. The page's status lines under the button (`:522-549`) leave: the panel says it. "Replaces…" only for another
   episode. "Watch here" for "Bring it back here", everywhere (`rg "Bring it back"`).

Verify: vitest for `sendVerdict`; in the browser the nine rows, at the four sizes, keyboard only; private: locked, allowed, closed,
failed and tried again; last TV gone. `tests/web/test_private_cast.py` green. `npm run build`.
Guard: no search for a TV before a private pass is given.

## Phase 8: Verify

> **How this serves the primary goal:** each promise of the spec is checked against the built app.

1. Remove what nothing uses any more: `CastTracks`, `CastPerformance`, then `VoicePickers`, `PlaybackPickers`, `PerformancePanel`,
   `FrameRateDropdown` if `rg` finds no import.
2. The six success criteria one by one, and F1 to F28 against the critique file. Look for the three weakest points at 390 and
   1440 px and fix them.
3. `rg` for: `Bring it back`, `or AirPlay`, `UPnP` in shown text, `.catch(() => {})` in the cast's files,
   `onMouseEnter` in `components/cast/`.
4. Speed: a trace with the panel open for 30 s, no task over 50 ms; closed, no draw. The station's page (`/?tv`) is untouched.
5. Vitest whole, lint, build, the cast's pytest files; the full suite only as the project's rules allow.
6. Update `SPEC-casting.md` (implemented), the "Unchanged" line of `SPEC-playback-faces.md`, and the memory notes.
7. Hand over for the user to try, after asking: the LG, the Freebox Player, a Chromecast, the phone. The live server
   needs a restart for phases 1 and 3, which is the user's call.
