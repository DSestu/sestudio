# Plan: improved downloads

Spec: `docs/SPEC-improved-downloads.md` (approved 2026-12-25, autopilot).

**Primary goal.** From a video being watched, or one on disk, a person gets a new file of the
whole of it with AI frames, a lower resolution or both; the app then plays it by default and
shows that it has AI frames.

Each PR passes `uv run pytest tests -q`, ruff, and for the frontend `npm test`, lint and build.

## What exists, and is reused

| Need | Already there |
|---|---|
| Decode, draw, encode | `interpolate.run_pipeline`, `frames_at`, `ahead`, `read_frames` |
| Encoder flags, sizes, HDR to SDR | `hls_encode._h264_args`, `h264_encoder`, `ladder`, `_rung_size`, `_rung_kbps`, `TONEMAP` |
| What is in a file | `downloaded.tracks_of`, `duration_of`, `_ffmpeg_report`, `sidecar_subtitles` |
| How long drawing takes | `interpolate.realtime` |
| Queue, retries, cancel, moving to a server | `web/worker.JobStore`, `transfers.create` |
| Which file plays | `/downloaded` listing order, `downloadedLibrary.ts`, `diskShows.ts` |
| Light round the player | `AiAura`, `PictureAura`, `CastAura` |

Traps: ffmpeg reports 23.98 for 23.976 (snap to the exact fraction, or a frame repeats every
four minutes); a phone clip is stored lying down with a rotation; an untagged SD picture is
BT.601; `JobStore.cancel` deletes `output_path`, which must never be an original.

## PR 1. The engine

**Serves the goal:** makes the file. `improve.py`, `run_pipeline` with pause, progress and a
stall limit, `interpolate.live()` round every segment and TV encode, the mark in the `comment`
tag. Tests with real ffmpeg and a blend in place of RIFE: all "Done when" of D2 and D3.

## PR 2. The queue

**Serves the goal:** starts it from the app and says how far it is. `improve` and `original` on
a download request, the one-at-a-time stage, names and places (D5), room check, statuses (D4),
rates and speeds for a file in `/media/options`. API tests, each cancel state, private jobs.

## PR 3. Versions and the light, server side

**Serves the goal:** one title, the improved file first. Version in the listing by name (D6.1),
default first (D6.2), the mark in `/media/plan`, `/media/options` and `/downloaded/tracks`, no
AI frames on top of AI frames (D7.5).

## PR 4. Download dialog and queue rows

**Serves the goal:** two choices at most from the player to the file. D1 and D4 on screen, phone
and desktop.

## PR 5. Version choice, light and mist

**Serves the goal:** what was made is found, played and seen. "On disk" opens the versions,
badges, Files dialog, light from the first frame, `EpisodeMist` (Lit fog, Thin, B3) from the
approved prototype.

## Last: check in the real app

A film clip and a meme made on the real GPU, live playback during a job, both layouts looked
at. Not without asking: the live server, a release, a TV or a Chromecast.
