# Plan: one playback for every stream

Spec: [SPEC-stream-fixes.md](SPEC-stream-fixes.md). Nine PRs, squash-merged in order; 1, 3 and
4 touch different files and are built side by side. The release comes last.

## Primary goal

Whatever the video and the screen, the viewer picks a quality and a frame rate, gets
them, and never sees the video stall or change colour because of it.

## Phase 0: what exists (checked)

| Need | Use | Where |
|---|---|---|
| A token for one file | `ptoken.mint` / `ptoken.ok` | `web/ptoken.py` |
| What a DLNA TV is sent | `plan_cast` | `web/routes/cast.py` |
| Rates, heights, GPU cost | `media_options`, `interpolate.sustains` | `web/routes/cast.py`, `interpolate.py` |
| Segments, drawn or not | `serve_segment`, `warm`, `RAW`, `DRAWN` | `web/hls.py` |
| Change a cast in place | `app.state.live`, `segment_settings`, `/cast/live` | `web/routes/downloaded.py`, `cast.py` |
| TV stream that changes in place | `_live_piped`, `tv_run_from` | `web/tv.py` |
| HDR to SDR | `_TV_TONEMAP` | `tv_encode.py` |

Do not invent: an ffmpeg seek on a live input, a second cache, a new setting.

## Phase 1: F1, private network storages

> **How this serves the primary goal:** these files cannot be re-encoded at all today.

- `remotefs.RELAY_SECRET` (random at import); `RemoteFile.url` adds `?pt=` when
  `storage.get("private")`. The relay accepts `pt` for `relay:{id}/{path}`.
- Verify: new cases in `tests/web/test_private_storages.py`; the leak tests unmodified.

## Phase 2: F10, F3, F5, the one rule

> **How this serves the primary goal:** one place decides, so a pick means the same everywhere.

- Server: `POST /api/media/plan` takes any form of a media URL (untouched, cut, re-encoded),
  the screen, quality, `auto`, rate, audio and captions. It answers `url`, `kind`, `mime`,
  `duration`, `mode`, `pt`. A re-encoded URL carries no quality or rate: the client adds the
  `live=` id it set them under, so later changes stay in place.
- Probe only when the answer needs it: a browser asking for nothing special waits for none.
- `StreamProbe` gains the codecs, for "the screen can play it" on a Chromecast.
- `tv_fps` takes the quality; `/media/options` without `url` judges at the TV's frame.
- `/media/options` with `url` gives no rates for a stream without a length, until phase 7.
- Frontend: `mediaPlan()` in `api.ts`; `useProviderSources`, `VideoPane`, `OutputSwitcher`
  and `NowCastingBar` ask it. `direct`, `dlna_url`, `transcode_url` and `frames_url` go.
- Verify: `tests/web/test_media_plan.py`, a table of source × screen × pick.

## Phase 3: F4, HDR

> **How this serves the primary goal:** no colour shift when AI frames start.

- The tone-map filter moves to `hls_encode`; `_encode_segment(hdr=…)`; key changes for HDR only.
- Verify: real ffmpeg on short PQ and HLG clips; SDR command unchanged.

## Phase 4: F6, `yflix`

> **How this serves the primary goal:** a source that is refused today plays.

- One `is_hls(url)` for every place testing `.m3u8`; the PNG strip beside `_sniffed`.
- Verify: `tests/web/test_stream_proxy.py`, `tests/sites`.

## Phase 5: F7, F8, qualities and the rates they allow

> **How this serves the primary goal:** a lighter quality exists for every video.

- `media_options`: own heights plus missing ladder steps, `own_heights`, `quality=`.
- The plan sends an own height as it is and re-encodes the others.
- Verify: options and plan tests with a 1080p-only master and a pretend GPU.

## Phase 6: F13, unknown length or rate

> **How this serves the primary goal:** no video is left without choices.

- Rate from the first 5 s of timestamps; length from the playlist, the last packet, or one
  read without decoding.
- Verify: a real clip with its length and rate removed.

## Phase 7: F2, live in the browser and on Chromecast

> **How this serves the primary goal:** live streams get the same choices.

- New `web/live_hls.py`: follows a source playlist while asked for; one segment in, one out,
  through a one-segment master (picture, sound, key, init segment) and `-copyts`.
- AI segments through `_draw_segment`, stamped with the raw segment's own first timestamp.
- Verify: `tests/web/test_live_hls.py` on a local playlist that advances, with an advert's
  discontinuity and slow drawing; then a real Twitch and YouTube live.

## Phase 8: F9, F11, live on DLNA and one fallback

> **How this serves the primary goal:** a TV never stalls on a busy GPU.

- A source playlist cut to start at a sequence number, read by both ffmpeg runs.
- `_live_piped` watches how far ahead of the TV it is and drops to the source's rate.
- Chromecast: one reload onto the untouched stream if the re-encoded one fails to load.
- Verify: `tests/web/test_cast_dlna.py` with slow drawing.

## Phase 9: F12, the same controls

> **How this serves the primary goal:** the choices look and behave alike everywhere.

- One `PlaybackPickers` for the watch page, cast panel and casting bar; it replaces the four
  pickers and shows what plays now and why AI is missing.
- Verify: vitest per source family; desktop and phone screenshots.

## Phase 10: verification and release

> **How this serves the primary goal:** proves the whole, then puts it in users' hands.

- Whole test suite, lint, frontend build; grep that the four removed fields are gone.
- Measure the TV station if anything under the music timeline changed (nothing should).
- Fold the spec's status to implemented, merge the release PR, check the published version.
- Not doable without the user: a real Chromecast, the real TV, 4K HDR on the Windows server,
  and restarting the live server.
