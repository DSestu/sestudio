# Spec Delta: one playback for every stream — V1

Status: implemented 2026-12-24 (#736 to #745). Plan: [PLAN-stream-fixes.md](PLAN-stream-fixes.md)

Fixes the five bugs found by the playback audit of v1.26.0, and brings AI frames and
re-encoded qualities to every video source on every screen, under one rule and one set
of controls (asked 2026-12-24). The routes a stream takes today are drawn in [stream-paths.html](assets/stream-paths.html).

## Objective

Whatever the source (site, live stream, stored file) and the screen (browser, phone
app, Chromecast, DLNA TV), the viewer can pick:

- another frame rate, with AI frames above the source's own;
- a lighter quality, re-encoded when the source has none at that height.

Every source and screen follows the same rule (F10), falls back the same way (F11) and
shows the same controls (F12). No route fails, stalls or changes colour because of a setting saved for another video.

| Source | Today | After |
|---|---|---|
| Own-quality streams, recorded | AI frames; only the source's own qualities | F3, F7: lighter ones too |
| Live (Twitch, YouTube) | Rates offered but broken; own qualities only | F2, F9: both work |
| BFlix `yflix` | Refused | F6: both, on every screen |
| Host streams | Both | F5 on DLNA |
| Stored files | Both, except private network ones | F1 |
| Unknown length or frame rate | No choice at all | F13: measured, then as any other |
| Any 4K source | No AI if the GPU cannot draw 4K | F8: AI at a lighter quality |

**The one limit is the machine, never the source.** AI frames need a GPU on the server
that plays the video (the server in use, when there is one), and a rate is offered only
if that GPU keeps up. Lighter qualities and lower rates work without a GPU.

## Assumptions

1. A frame rate that cannot be served falls back to the source's own, without an
   error message. The picker already works this way.
2. HDR is converted to SDR wherever the server re-encodes, as the TV stream
   already does. A video sent untouched keeps its HDR.
3. No new setting, dependency or database change.
4. The browser and the TV keep separate saved picks: a phone and a TV rarely want the
   same quality.
5. The music station is left out: it draws its own picture at its own rate.
6. 4K HDR at Source quality may re-encode slower than playback on a weak CPU (F4):
   accepted, since lighter qualities keep up.

## F1. Private network storages can be re-encoded

**Today.** ffmpeg reads a file on FTP, SFTP, SMB or another sestudio through
`/api/storages/{id}/raw/{path}`. The relay (`web/routes/storages.py:254`) looks the
storage up with the caller's session; ffmpeg has none, so a private storage
answers 400 "unknown storage".

**New.**
1. `RemoteFile.url` (`remotefs.py`) adds `?pt=<token>` when its storage is private.
   The token comes from the existing `ptoken.mint`, for that storage and that file
   only, and is made afresh each time the URL is read. It lasts 12 h, as a cast's does.
2. Its key is `relay:{storage id}/{path}`, so a cast's token does not open the relay,
   nor a relay token a cast URL. It is signed with a random secret held in
   `remotefs`, made at start.
3. The relay accepts a live private session **or** a valid `pt`. Anything else gets
   the same answer as today, so an outsider learns nothing.
4. URLs of public storages do not change.

**Done when.**
- The relay gives a private file with a valid token and no session (200, and 206 for a range).
- No token, an expired token, or another file's token: the same answer as an unknown storage.
- Tracks, an HLS segment and the TV stream of a private file on a relayed storage all work.
- Text captions inside such a file still burn in (their URL passes through a filter's escaping).
- The leak tests in `tests/web/test_private_storages.py` pass unmodified.

## F2. Live streams: any rate and quality in the browser and on Chromecast

**Today.** `/api/media/options` offers other rates for a live stream, but
`/api/stream/hls` needs a length and answers 502.

**New.** A live stream is re-encoded one source segment at a time, by the same
builder as a recorded one.

1. For media of no known length, `/api/stream/hls` answers a live playlist: no end mark,
   the source's own media sequence numbers, segment lengths and discontinuities. The
   master lists the same qualities as F7.
2. Each source segment gives one of ours. ffmpeg reads a one-segment playlist holding
   its key and init segment, keeps its timestamps, re-encodes the picture and copies the
   sound. A different sound format is re-encoded to stereo AAC.
3. AI frames are drawn from those segments as today: the drawn one if ready, else the one
   at the source's rate. **The player never waits for the GPU.** The segment after a
   discontinuity (an advert) is never used as a neighbour.
4. With AI frames, the playlist stops two segments short of the source's newest, which
   leaves time to draw. The delay behind live grows by two segments: about 4 s on a
   source with 2 s segments, more with longer ones.
5. Segments are made as the source publishes them, while a player has asked in the last
   30 s, and shared by viewers at the same settings. They are deleted once they leave the
   playlist.
6. `live=` changes the quality and rate in place, as for a recorded stream. The LIVE mark
   says whether the last segment sent was drawn; the playhead is not used.
7. At Source quality and rate, a live stream still plays untouched.

8. A sound rendition kept in a playlist of its own (YouTube) is read with the picture: the
   one-segment playlist becomes a master naming both segments, matched by their sequence
   number. If the two playlists do not number alike, they are matched by time.

**Tried.** On a synthetic 60 fps stream and on a real YouTube live (5 s segments, sound
apart): each segment re-encoded alone keeps every frame and its timestamps, with picture and
sound on one clock. 5 s of 1080p took 0.33 s down to 480p. A real Twitch live has 2 s
segments, sound included, and opens on an advert.

**Done when.**
- A live 60 fps stream plays at 30, and a 30 fps one at 60 with AI frames, in the browser
  and on a Chromecast, for 10 minutes without a reload.
- A lighter quality works on both, and changing it does not reload.
- With drawing made too slow on purpose, the stream goes on at the source's rate.
- An advert's discontinuity does not stop playback.
- 60 s after the last viewer leaves, no ffmpeg runs and no segment is left.

## F3. Chromecast uses the saved rate only when this video offers it

**Today.** `sendTo` (`components/watch/OutputSwitcher.tsx:225`) moves any YouTube,
Twitch, UniqueStream or BFlix master to the re-encoder as soon as `tvFps` is saved.

**New.** The rule of F10 decides, so a saved rate counts only if this video offers it.
The saved rate is kept for the next video. While the AI runtime is being prepared its
rates are not offered: the cast starts without them, and they can be picked once ready.

**Done when.**
- 60 saved, 60 fps source: no re-encode. 60 saved, 24 fps source, offered: AI frames.
- A rate not offered: the source's own. The next episode follows the same rule.

## F4. HDR looks the same with and without AI frames

**Today.** Only the TV stream converts HDR. An HLS segment is 8-bit but still
labelled HDR; the AI version of it is labelled SDR without being converted, so
colours shift when AI frames start.

**New.**
1. For an HDR source, `_encode_segment` (`hls_encode.py`) converts with the TV
   stream's own filter, moved to where both can use it. Order: scale, drop frames,
   convert, so a lighter quality converts fewer pixels.
2. AI segments are drawn from those, so they are right with no change of their own.
3. The segment's cache key changes for HDR sources only. Old HDR segments are never
   served again; SDR ones stay cached.
4. Stored files use `video_hdr`, streams use `probe.hdr`; both exist.

**Cost.** Measured on 8 CPU threads with x264, 3 s of synthetic 24 fps HDR video:

| Output | Without | With |
|---|---|---|
| 4K | 2.0 s | 3.7 s |
| 1080p | 0.9 s | 1.3 s |
| 720p | not measured | 1.1 s |

4K at Source quality is then slower than playback on such a CPU, one segment at a
time. Lighter qualities keep up.

**Done when.**
- A PQ and an HLG source both give segments labelled BT.709, normal and AI alike.
- The mean colour of a frame differs by less than 3 levels in 255 between the two.
- An SDR source's ffmpeg command and cache key are byte for byte those of today.
- 4K HDR segment time is measured on the Windows server and written here.

## F5. A DLNA TV is only sent AI rates the GPU sustains

**Today.** The rates offered are judged at the source's size, but the TV stream
draws at 1080p, or at the picked quality's frame. A 720p video costs 2.25 times what
was judged. The TV stream has no source-rate version to fall back on, so it stalls.

**New.**
1. `tv_encode.tv_fps` also takes the quality, and answers the source's rate when
   `interpolate.sustains` says no at `tv_frame(quality)`. Every way to start or change
   a TV stream passes there: a saved rate, a live change, the next episode.
2. `/api/media/options` without `url` judges `frame_rates` and `ai_speeds` at the TV's
   frame: the one of the quality now sent, and for `ai_speeds` the one of each
   quality. A quality the master holds itself is drawn at 1080p.
3. With `url`, nothing changes: a browser or Chromecast is sent the source's size.
4. HLS segments keep their own rule: they fall back to the source's rate by themselves.
   F11 covers a GPU that slows down once the TV is playing.

**Known limit.** Before a cast starts the picker does not know the screen, so it can
offer a rate the DLNA TV will not get. The TV then plays the source's rate, and the
casting bar shows that.

**Done when.**
- With a GPU that sustains a rate at 720p but not at 1080p, a 720p video on a DLNA TV
  is not offered that rate, and asking for it anyway sends the source's.
- Picking a heavier quality during a cast drops to the source's rate if needed.
- Without a GPU, dropping frames still works.

## F6. BFlix `yflix` plays, and can be re-encoded

**Today** (checked on the live site, 2026-12-24). Its masters are named `master.txt`, and the
app knows HLS by `.m3u8` in the URL: every `yflix` stream is refused before it is tried. The
code also notes segments hidden behind a PNG image, which hls.js skips and ffmpeg cannot
read. The one segment fetched today was plain MPEG-TS.

**New.**
1. A `yflix` master is accepted when its body is a playlist, whatever its name, and
   treated as HLS everywhere the app asks.
2. The stream proxy removes a hidden image: when a body starts with the PNG signature and
   MPEG-TS follows the image's end, only what follows is sent, as `video/mp2t`. It looks at
   the first 64 KB and streams the rest. A real image passes unchanged. The rule goes by
   content, so another host doing the same is covered.

**Done when.** A `yflix` film plays in the browser, at another rate and at a lighter quality,
and its TV stream reads. A PNG poster through the proxy is unchanged.

## F7. Lighter qualities on streams that bring their own

**Today.** Own-quality streams offer only the heights in their master. One that holds
1080p alone has no lighter choice.

**New.**
1. `/api/media/options` lists the master's heights plus every step of the server's ladder
   below its best that it lacks. A new field, `own_heights`, says which are its own.
2. Picking one of its own works as today: read alone, not re-encoded.
3. Picking another is a re-encode: the HLS builder for the browser and Chromecast, the
   TV stream for DLNA.
4. The browser's quality picker reads this list for those streams too, not just what
   hls.js reports. Auto still chooses among the source's own.
5. While an own-quality stream is re-encoded for a frame rate, the same list applies.

**Done when.**
- A 1080p-only master offers 720p down to 144p on all three screens, and each plays.
- A YouTube video holding 720p still sends its own 720p, with no encode running.
- Going from an own height to a re-encoded one and back resumes where it was.

## F8. AI rates judged at the quality picked

**Today.** By URL, rates are judged at the source's size. A 4K film offers none if the GPU
cannot draw 4K, even with 1080p picked.

**New.** `/api/media/options` takes `quality=`, the height picked, and judges `frame_rates`
there; 0 or none is the source's size. Pickers pass the current pick and ask again when
it changes. Moving to a quality that cannot carry the saved rate plays the source's rate
and keeps the saved one.

**Done when.** With a GPU that sustains 60 at 1080p but not at 4K, a 4K film offers no 60
at Source, offers it at 1080p, and plays it. Same on Chromecast.

## F9. Live streams on a DLNA TV

**Today** (from reading the code, not run).
- Changing quality or rate restarts ffmpeg with a seek to the time played, which a live
  source cannot do.
- With AI frames, picture and sound are read by two ffmpeg runs, which can join the
  live stream at different points and put sound out of step.

**New.**
1. For a live stream both runs read a playlist of the source's segments that starts at a
   given sequence number, so both start at the same one.
2. A change in place restarts from the segment being sent, without a seek.
3. The rest of the TV stream is unchanged.

**Done when.** On the real TV a live stream at 60 with AI frames keeps sound in step
(under 80 ms) for 10 minutes, and changing quality twice does not cut the stream.

## F10. One rule decides how a video is played

**Today.** The choice is made in five places with different rules: `useProviderSources`,
`VideoPane`, `OutputSwitcher`, `NowCastingBar` and the server's `plan_cast`. Sources
answer with different fields (`proxy_url`, `direct`, `dlna_url`, `transcode_url`,
`frames_url`). So at Source quality a host's stream plays untouched in the browser but is
always re-encoded on a Chromecast.

**New.** The server decides, for every source and screen, with `POST /api/media/plan`:

- **In:** the media, the screen (`browser`, `chromecast`, `dlna`), quality, rate, audio
  track, burnt captions.
- **Out:** the URL to play, its type, its length, and `mode`: `untouched`, `reencoded`
  or `ai`.

The rule, in order:

1. Nothing asked beyond the source, and the screen can play it: **untouched**.
2. Only a height the source holds itself: **that one, untouched** (re-encoded for a DLNA
   TV when it is HLS, which few TVs follow).
3. A rate above the source's that is offered (F8): **AI frames**, at the quality asked.
4. Anything else: **re-encoded**. A rate that is not offered counts as the source's own.

Then:
- `/api/stream/resolve` describes every source with the same fields: its media URL, kind
  and subtitles. The five fields above go once nothing reads them.
- `plan_cast` becomes the `dlna` case. `/api/cast/plan` stays for servers not yet updated.
- When the server in use is too old to have `/api/media/plan`, the app says to update it.

**Changes you will notice.** A Chromecast gets host streams and stored files untouched at
Source when it can play them: full quality and no encode. The first change of quality or
rate then reloads the video once, where it was, as the browser does today. Later ones are
in place.

**A Chromecast keeps every choice.** Untouched is only what it gets when nothing is picked.
For every source, live included, a lighter quality, a lower rate and AI frames can be picked
before the cast and during it, alone or together, and are kept for the next video.

**Done when.**
- On a real Chromecast, for an own-quality stream, a host stream, a live stream and a stored
  file: quality and rate are each changed before and during the cast, and both at once.
- One table-driven test covers every source family × screen × (nothing, own height, lighter
  height, lower rate, AI rate) and gives the `mode` above.
- No frontend file chooses between routes by itself.

## F11. One way to fall back

**Today.** HLS segments fall back to the source's rate by themselves; the browser can also
fall back to the untouched stream. A DLNA TV stalls.

**New.** On every screen: AI frames, else the source's rate, else the untouched stream
when the screen can play it. The video never waits for the GPU.

1. Browser and Chromecast segments: as today.
2. Chromecast also gets the last step: if the re-encoded stream fails to load, the
   untouched one is sent, once.
3. DLNA: when less than 5 s is buffered ahead of the TV and drawing runs slower than
   playback, the stream goes on at the source's rate, in place. It stays there until a
   rate is picked again or the next video starts, as in the browser.

**Done when.** With drawing made too slow on purpose, all three screens keep playing at
the source's rate and their controls say so.

## F12. The same controls everywhere

**Today.** The browser and cast pickers are separate components with their own rules
(`BrowserQuality`, `BrowserFrameRate`, `CastQuality`, `CastFrameRate`), and some
hide for some sources.

**New.** One set of controls, in the watch page, the cast panel and the casting bar:

1. **Quality:** Source, then every height, for every source. Auto in the browser only.
2. **Frame rate:** the source's own, then every rate offered, with the AI mark.
3. ~~**AI frames:** the held-drawing choice~~: in Settings › Playback only since 2026-12-27.
4. **What is playing now:** untouched, re-encoded or AI frames, from `mode` and the
   LIVE mark, so a fallback is visible.
5. When no AI rate is offered the frame rate picker says why: no GPU, being prepared,
   turned off, or too heavy at this quality.

Built from the pickers the app already has, with their look. Desktop and phone screenshots
come with the release (autopilot: no stop for mockups).

**Done when.** The three places render the same component, and a test shows the same
choices for each source family.

## F13. Unknown length or frame rate is measured

**Today.** A video whose probe gives no frame rate gets no choice of rate. One with no
length, if not live, cannot be re-encoded for the browser or Chromecast.

**New.**
1. Frame rate missing: measured from the timestamps of the first 5 s, then kept with the
   probe. A variable rate counts as its average.
2. Length missing on a recorded HLS stream: the sum of its playlist's segments.
3. Length missing on a file: the timestamp of its last packet, read from its end.
4. If its end gives none, the file is read through once, without decoding, to find it.
   It plays at the source's quality and rate meanwhile.

**Done when.** A file without a frame rate in its header, and an HLS stream without a
length in its probe, both offer rates and qualities, and play at them.

## Commands

```
Tests:     uv run pytest -m "not exclude_ci" tests
Lint:      uv run pre-commit run --all-files
Frontend:  cd frontend && npm test && npm run lint && npm run build
```

## Testing

- Each fix starts with a test that fails on v1.26.0.
- Where: F1 `tests/web/test_private_storages.py`; F5, F7, F8, F11 `tests/web/test_cast_dlna.py`;
  F3, F10, F13 a new `tests/web/test_media_plan.py`; F12 vitest; F4 `tests/test_interpolate.py` with real ffmpeg;
  F6 `tests/web/test_stream_proxy.py`; F2, F9 a new `tests/web/test_live_hls.py`, fed by a
  local fake live playlist that advances.
- By hand, on real devices: a private network film on the TV, a Twitch live with AI frames
  on each screen, an HDR film with AI frames, a `yflix` film on the TV, a 720p video on DLNA.

## Boundaries

- **Always:** keep the answers an outsider gets for a private storage identical to
  those for an unknown one; rebuild the frontend after each change to it.
- **Ask first:** restarting the live server; committing.
- **Never:** put the relay token in an answer to a client; change the bytes of an
  untouched video (F6's hidden image aside) or the picture of an SDR one.

## Order

Nine PRs, each useful alone:

1. F1: private network storages
2. F10, F3 and F5: the one rule. Until PR 7, live offers no other rate in the browser or on
   Chromecast, so nothing offered fails.
3. F4: HDR
4. F6: `yflix`
5. F7 and F8: qualities, and rates judged at them
6. F13: unknown length or rate
7. F2: live in the browser and on Chromecast (the largest)
8. F9 and F11: live on DLNA, and the one fallback
9. F12: the same controls

## Out of scope (deferred)

- **HDR kept in re-encoded video:** needs 10-bit HEVC and screens that take it.
- **AI frames without a GPU:** far slower than playback on a CPU.
- **The music station:** it draws its own picture at its own rate.
- **Rewinding a re-encoded live stream** past what the source's playlist still holds.

## Open questions

None.
