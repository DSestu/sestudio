# Spec Delta: every page knows what the TV plays (DLNA) — V1

Status: implemented

## Objective

A DLNA cast shows its Now Casting bar on every device: the phone that started
it, a PC opened later, a page already open, and after the server lost the
session (a Play that timed out, a server restart).

## Current behavior

- The server holds the session (`app.state.dlna_dmr`) only when
  `POST /api/cast/dlna/play` returns; a TV slow to answer Play (LG webOS answers
  once the stream started, over 5 s for an AI-drawn encode) failed it with
  `TimeoutError` while the TV went on playing.
- A page asks `/api/cast/dlna/status` on load, then only while a cast runs: a
  page already open never sees a cast started elsewhere.
- Nothing rebuilds a lost session.

## New behavior

1. **Play waits for the TV.** The play call gives the TV 60 s; every other
   call keeps 5 s, so status polls never hang on a TV gone.
2. **The server takes a lost cast back.** With no session, a status request
   starts (in the background, at most once per 30 s, never waiting on it) a
   look at the TVs already discovered, discovering them first (at most once per
   5 min) when none are known. A TV PLAYING or PAUSED a URI on this server
   (its host is this machine's address facing the TV, its port this server's
   HTTP or HTTPS port) becomes the session again, titled from the TV.
3. **An open page notices.** With no cast, a page asks for the status every
   15 s while visible (2 s while a cast runs, as now).

## Success criteria

- A fake TV answering Play after 6 s: play returns 200 and status says
  connected.
- A fake TV already playing `http://<our ip>:<our port>/api/...`, with no
  session: a status call, then a later one, reports connected with the TV's
  title.
- A TV playing another server's URI, or STOPPED, is never taken.
- `/cast/dlna/stop` then a status poll does not take the stopped TV back.
- Existing DLNA tests still pass.

## Boundaries (deltas)

- Never block a status request on discovery or a TV's answer.
- Never take a TV playing something that is not this server's.

## Out of scope (deferred)

- Quality and frame-rate changes on a taken-back cast: the cast plan
  (`dlna_play`) is not rebuilt from the URI; the bar shows play, pause, seek,
  volume and stop.
- Chromecast: the Cast SDK holds that session in each browser.
- Autoplay-next queue of a taken-back cast: it lived in the casting page.
