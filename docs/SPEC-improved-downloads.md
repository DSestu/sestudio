# Spec: improved downloads (AI frames and resolution, saved as a file) — V1

Status: approved and built (2026-12-25). Not yet tried on a phone, a Chromecast or a DLNA TV.

## Objective

AI frames exist only while a video plays: the server draws them, the screen shows them,
and nothing is kept. This makes them a processing tool. **Download** can give the video as
it is (**Original**) or a new file made from the whole of it (**Improved**), with AI
frames, a lower resolution, or both.

For the person running the server, on phone and desktop, with any recorded video the app
can play: films and episodes on disk, site streams, YouTube and Twitch videos, and pasted
links (`SPEC-open-links`).

What a file gives that live playback cannot:
- a rate or size too heavy to draw live, since a file has no deadline;
- a smooth video that plays without a GPU at that moment, anywhere;
- something to share, such as a meme at 60 fps.

### User stories

1. **Meme.** I paste a link, watch it at 60 fps, like it, and save that version to my
   phone in a few taps, without setting 60 fps a second time.
2. **Film.** I have a film on disk. I make a 60 fps version overnight. The next evening I
   press Play and get the smooth one, without thinking about files.
3. **Compare.** AI frames look wrong in one scene. I switch to the original and keep my place.
4. **Season.** I tick ten episodes, see roughly how long it takes, and start.
5. **Shared server.** Someone watches with live AI frames while my season is being made.
   Their playback does not stutter, and my job carries on afterwards.
6. **At a glance.** I can see that what plays has AI frames, whether they are drawn now or
   were saved in the file.

## Assumptions

1. Live broadcasts cannot be improved: they have no end. Recordings of them can.
2. Without a usable GPU, Improved offers lower resolutions only, and says why.
3. The picture is encoded as live playback encodes it at Source quality (H.264), so the
   file looks like what was watched. HDR becomes SDR, as it does live.
4. No new dependency, setting or database change.
5. Jobs live in memory, as every download does today: a server restart loses the ones
   that are not finished. They are not resumed (see Deferred).

## D1. The choice, in the download dialog

1. `ConfirmDownloadModal` gains a row: **Original** · **Improved**. Original is selected,
   and nothing else about the dialog changes for it.
2. When the player is using AI frames or a lighter quality, Improved is selected instead,
   filled in with that frame rate and quality. Auto quality counts as Source.
3. Improved shows two choices: **Frame rate** (the source's own, then the AI rates) and
   **Resolution** (the source's own, then the lighter ones). They come from
   `/api/media/options`, as the player's do.
4. Unlike the player, a rate the GPU cannot draw in real time stays available. It only
   takes longer.
5. The source's own rate at its own resolution is Original: Improved cannot be started with it.
6. The saved "Smooth repeated frames" setting (`ai_max_hold`) applies, as it does live.
7. The dialog states the time it should take, for all the ticked videos together:
   video length ÷ (`interpolate.realtime` × 0.75). Episodes whose length is unknown count
   as long as the one open. With no length at all: "Time shown once it starts".
8. Improved is not offered with **Audio only**, nor for a live broadcast.
9. A video already on disk can be improved. Today the dialog marks it "exists" and skips
   it; that applies only to a file with the same name as the one about to be made.
10. The Download button is available for a video that is only on disk, with Improved as
    its choice for the server and both choices for this device.

**Done when**
- Playing at 60 fps AI and 720p, then Download, shows Improved, 60 fps and 720p selected.
- Playing untouched shows Original selected, and the request sent is the same as today's.
- A rate refused live at 4K can be started for a file.
- Without a GPU, the AI rates are off with the reason, and 720p can be started.

## D2. Making the file

1. The job first gets the original: the file on disk if there is one, else a normal
   download (same hosts, fallbacks and retries) into a temporary folder.
2. It then goes through one pass over the whole video, `interpolate.run_pipeline`: decode,
   draw, encode. Not through playback's 6-second segments, so there are no joins, and held
   drawings and cuts are seen across the whole film. With no AI frames asked, the same
   pass only scales, so pausing works the same way.
3. Downloads run in parallel as they do today. **Improving runs one at a time**, in the
   order the originals are ready. A job waiting its turn holds none of the download workers.
4. Every audio track, text subtitle, chapter and language label is kept. Sound is copied,
   or converted to AAC when the container cannot hold it.
5. The file is an MP4. A stored MKV gives an MKV on the server, and an MP4 for this device;
   picture subtitles, which an MP4 cannot hold, are then left out and the job says so.
6. A video with a variable frame rate (common for memes and phone clips) is read at a
   constant one, so picture and sound stay together to the end.
7. A source already at the asked rate or above gets no AI frames. If nothing is left to
   change, the original is saved, and the job says so.
8. The file is written under a temporary name and renamed when complete. A failed or
   cancelled job leaves nothing behind: no partial file, no temporary original.
9. **The original on disk is never changed, moved or deleted.**
10. Room is checked before starting: the target must have at least the size of the
    original on top of the 1 GB margin downloads keep.

**Done when**
- A 10 s 24 fps clip gives 600 frames (±1) at 60 fps, with the same length (±1 frame).
- On a variable-rate clip, sound and picture are within 50 ms at the end.
- A file with two audio tracks and two text subtitles keeps all four, with their languages.
- Cancelling while drawing leaves the folder as it was, and the original's bytes unchanged.

## D3. Live playback goes first

1. While the server draws or re-encodes for a screen, the job stops at its next frame. It
   continues 10 s after the last such work, from the frame it stopped at.
2. This covers the browser, Chromecast and DLNA TVs, whoever is watching.
3. A pause can last any time and never fails the job. A pass that stops making progress
   for 10 minutes while *not* paused does fail, in place of today's fixed time limit.

**Done when**
- A live segment asked for during a job takes no more than 10% longer than with no job.
- A job paused and continued three times gives the same frames as one never paused.

## D4. Progress in the queue

1. A job reads, in order: `Downloading 40%` · `Waiting to improve` · `Improving 12%, 18 min left`
   · `Paused while someone is watching` · done.
2. The time left comes from the speed measured since it started, paused time left out.
3. Cancel works in every state.
4. A finished job for this device is handed to the browser as today, through
   `/downloads/{id}/file`. In a private storage, the job is hidden like any other.

## D5. Where it goes, and its name

1. **This device:** the browser saves it. Nothing stays on the server.
2. **Server, video on disk:** in the same folder as the original.
   **Otherwise:** where a normal download would go.
3. The name is the original's plus what changed: `Film (60 fps AI).mp4`,
   `Film (60 fps AI, 720p).mp4`, `Film (720p).mp4`.
4. On FTP, SFTP and SMB storages it is made locally, then moved there, as downloads are.
   Where the storage cannot be written to, only This device is offered.
5. The file carries a mark in its `comment` tag: that sestudio made it, the source's rate
   and the AI rate. The mark survives a rename or a copy to another storage.

## D6. Versions: one title, several files

1. Files in the same folder whose names differ only by the D5 ending are **versions** of
   one video. They are one entry in the library, in search and on Home, with a small `AI`
   badge when one has AI frames.
2. **What plays by default:** the version with AI frames, the highest rate if there are
   several. A version that is only smaller never plays by default.
3. This holds wherever the app picks a file by itself: Play, resume, next episode, the
   cast queue.
4. The watch page has a **Version** choice when there is more than one: pressing
   **On disk** opens the list of versions, as pressing Online opens its hosts (option A,
   picked 2026-12-25). Each line gives the frame rate, the AI badge and the size.
   Changing it keeps the position and the audio language. It holds until you leave the title.
5. Watched state and resume position are shared by all versions.
6. The Files dialog lists each version with its size, and deletes them one by one.
7. The Folders view keeps showing every file: it shows what is on disk.
8. A file renamed so that its ending is gone becomes a separate entry. It still gets D7.

## D7. The same AI outline as live frames

1. A file with the D5 mark lights the player as live AI frames do (`SPEC-ai-aura`): the
   ring as it starts, then the steady light. The casting controls light up too.
2. It is lit from the first frame, since nothing has to be drawn. It goes out on pause,
   seek and buffering exactly as it does live.
3. The mark is what counts, not the name: a renamed file is lit, and a file merely called
   "60 fps AI" is not.
4. The Playback panel says the frames are in the file, for example "60 fps, AI frames
   saved in this file".
5. The file plays at its own rate: the saved frame rate choice is ignored, and AI frames
   are never drawn on top of AI frames. To draw another rate live, choose the original.
   A lighter quality can still be picked, and keeps the light.

## D8. Purple mist round improved episodes

1. On the watch page, an episode with an AI version on disk has an animated, misty purple
   outline: round its square in the folded strip, and round its row in the open list, on
   desktop and phone. A version that is only smaller gives no mist.
2. The mist stays behind the text and the squares, thins out behind titles and parts behind the
   playing one: every title keeps a contrast of 4.5:1 or more. Playing, started, watched and next keep
   their own colours.
3. A narrow fog with two soft lights travelling behind it, in the violet to pink of the AI badge
   ("Lit fog", size Thin, speed B3: a light goes round a six-episode run in 7 seconds). No sparks,
   no flashes.
4. The square's tooltip, and the accessible name of both, say "60 fps, AI frames saved":
   the colour is never the only sign.
5. One WebGL canvas per list, covering only the visible part, at 30 frames a second at most.
   It stops when the list is hidden or off screen. With reduced motion the mist stands still.
6. In the open list, neighbouring improved episodes share one mist round the whole run. In
   the folded strip, each square has its own, and the mist never covers a square's face.

**Done when**
- A season with some improved episodes shows the mist on those only, in both views.
- It appears when a job finishes, and goes when the improved file is deleted, without a reload.
- Scrolling the list keeps the mist on its rows, and adds no scroll bar.

## Tech, commands and structure

Python (FastAPI, ffmpeg, ONNX Runtime) and React with TypeScript, as in the rest of the repo.

```
Tests:     uv run pytest tests -q
Lint:      uv run ruff check src tests && uv run ruff format --check src tests
Frontend:  cd frontend && npm test && npm run lint && npm run build
Preview:   .claude/skills/live-preview/preview.sh --backend
```

| Where | What |
|---|---|
| `src/sestudio/improve.py` (new) | One file in, one improved file out: D2, name and mark |
| `src/sestudio/interpolate.py` | `run_pipeline`: pause, progress, stall limit |
| `src/sestudio/web/worker.py`, `download_service.py` | The one-at-a-time stage, statuses |
| `src/sestudio/web/routes/downloads.py` | `improve: {fps, height}` on a download request |
| `src/sestudio/downloaded.py`, `web/routes/plan.py` | Reading the mark, D7.5 |
| `frontend/src/components/ConfirmDownloadModal.tsx` | D1 |
| `frontend/src/downloadedLibrary.ts`, `diskShows.ts` | Which version plays (D6.2), in one function |
| `frontend/src/components/watch/` | Version choice, light, `EpisodeMist` (new) used by `PlaylistRail` and `EpisodeList` |

Style: as the code around it. One rule in one place, a comment only for the why:

```python
def version_suffix(fps: int, height: int) -> str:
    """What an improved file's name ends with: " (60 fps AI, 720p)"."""
    parts = [f"{fps} fps AI"] if fps else []
    parts += [f"{height}p"] if height else []
    return f" ({', '.join(parts)})"
```

## Testing

- **pytest, real ffmpeg on short generated clips**, with drawing replaced by a blend so it
  runs without a GPU: every "Done when" of D2, pausing (D3), names and marks (D5).
- **pytest, API:** the request, statuses, cancelling in each state, private jobs hidden.
- **vitest:** the prefill (D1.2), which version plays (D6.2), when the light is on (D7).
- **By hand on the real GPU:** one meme and one full film; story 5 with a film playing
  live; the file on an iPhone or Android phone, a Chromecast and the DLNA TV.

## Boundaries

- **Always:** leave originals untouched; let live playback go first; mockups for phone and
  desktop before UI work.
- **Ask first:** restarting the live server; a new dependency; a database change; a release.
- **Never:** write into the live server's folders from tests; replace or delete an original;
  show a private job outside a private session.

## Success criteria

1. **Meme:** from a playing video at 60 fps, a 60 fps file is on the phone with two choices
   at most (Download, confirm) and nothing set again.
2. **Film:** a full film is made without a join, a drift or a crash; it is one library
   entry, plays improved by default, and is lit like live AI frames.
3. **Season:** ten episodes run one after another; the time announced is within 30% of the
   real one, pauses left out.
4. **Shared server:** live AI playback during a job stays as smooth as without it.

## Out of scope (deferred)

- **AI upscaling:** no model for it yet. It would be a third choice in Improved.
- **Resuming after a server restart:** needs downloads kept on disk, for every kind of job.
- **Trimming or cropping** before improving.
- **HEVC or AV1 files, and keeping HDR:** smaller or richer files, but not what live plays.
- **Improving from the library in bulk**, without opening a title.
- **Replacing the original** to save room.
- **A schedule** (only at night): D3 already protects whoever is watching.

## Open questions

None. On 2026-12-25 the user picked option A (D6.4) and the mist (Lit fog, Thin, B3), and
approved D6.2 with the rest.
