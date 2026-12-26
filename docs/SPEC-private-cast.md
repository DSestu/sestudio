# Spec: cast protection for private videos

Status: built 2026-12-26 on autopilot. Extends [SPEC-private-mode](SPEC-private-mode.md) and
replaces its cast token (§14.0). Mockup: `.impeccable/mocks/private-cast/index.html`, look 1
("The TV").

## Objective

A video on a private storage never reaches a TV unless the owner says so, for that video, that
time. Private mode being open is not enough: someone holding the unlocked phone, a mistaken tap or
autoplay must not put it on the living-room TV.

## What the user sees

1. **Locked.** On a private video, Send to TV is red with a lock. Nothing about TVs has opened and
   no TV is searched for.
2. **Confirm.** Pressing it asks "Cast this private video?".
3. **Passphrase.** Then the passphrase. Wrong: "That's not it."
4. **Pick the TV.** The Send to TV window opens, marked "Allowed for this cast". Closing it locks
   again. A send that fails can be tried again from the open window.
5. **On the TV.** Pause, seek, volume, quality, voices, stop and Bring it back here never ask.
6. **Next episode.** Autoplay stops. The casting bar says "Sintel S01E02 is locked", Play next asks
   both steps again, then plays on the same TV.

Settings › Storage › Private mode has **Cast protection**, on by default. Turning it off asks for
the passphrase; turning it on does not.

Colours: red is locked, green is allowed for one cast, blue is on the TV, amber is protection off.

## Rules the server keeps

The app only shows the lock. The server holds it:

- **A pass.** A TV has no cookie, so `pt=` on the URL is the only thing that opens a private file to
  one. A pass is random, kept in memory, and good for one file. `POST /api/private/cast` is the only
  way to get one: it needs an open session and, with protection on, the right passphrase. Attempts
  are limited with those of unlocking.
- **No pass, no plan.** `/media/plan` for a Chromecast, `/cast/plan` and `/cast/dlna/play` answer 403
  for a private file without one, whatever the session.
- **One cast.** The DLNA route refuses the pass of the cast already running. Changing the quality,
  the frame rate or the tracks of that cast keeps its pass.
- **It ends with the cast.** Stop, another cast, the video finishing, or the TV stopped for a minute
  end it. Unused, it lasts 10 minutes and dies with the session. In use, it outlives the lock (the
  cast goes on) and dies 6 hours after the TV's last request.
- **Protection off** skips the passphrase, not the pass.

`private=` was a query parameter of `/cast/dlna/play` by accident: anyone on the network could cast
a private file with `?private=true`. It is gone, with a test.

In the player, the browser's own cast and AirPlay are off for private videos.

## Limits

- Mirroring a whole screen or tab to a TV is the browser's or the phone's: a page cannot stop it.
- A Chromecast plays without the server knowing which one it is, so "one cast" is kept by the app
  there: it drops the pass once sent. If every page is closed before the film ends, the pass lasts
  until 6 hours after the last request.

## Tests

`tests/web/test_private_cast.py` (server), `frontend/src/castLock.test.ts` (dialog and autoplay).
