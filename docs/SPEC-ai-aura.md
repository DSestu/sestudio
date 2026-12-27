# AI light: a light round the picture while AI frames are on it

It says, without a word, that what plays now is drawn by AI. Approved from
mockups on 2026-12-25: K1 (Draw) for the moment it starts, G (Rising glow) for
the light that stays, T1 (Light outside) for the casting controls.

## When

| Moment | Light |
|---|---|
| Normal frames | none |
| AI frames come on screen | a violet to pink ring is drawn left to right on the top and bottom edges at once (0.75 s), then melts into the light (by 2.2 s) |
| AI frames play | two wide bands of light with no edges wind slowly along the frame and fade as they rise, in the picture's own colours only; where its edge is dark, a little of its brightest colour; a black picture gives none |
| Paused | dims to 45 % and stands still; AI frames that come on in a pause play the whole ring first |
| Playback jumps | goes at once; the ring comes back 1.4 times quicker |
| The GPU falls behind (under 6 s ready) | draws down to 40 % over about 3 s |
| AI frames stop | fades in 0.4 s, no ring |
| Full screen | only in the black bars, and settles at 40 %; a film that fills the screen shows none |
| Reduced motion | the steady light, no ring |

## Where

- **Player** (`components/watch/PictureAura.tsx`): round the frame on the watch
  page, desktop and phone. Not round the mini-player nor the pop-out window.
- **Casting controls** (`components/cast/CastAura.tsx`): round the bar, the
  panel when open, and the phone dock it sits on. The film is on the TV, so the
  colours are the poster's four strongest hues (its edges are often black),
  turning slowly. No poster, or one its site won't let us read: violet to pink.

The TV is asked what it plays every 2 s, so the light there can trail by a few
seconds. Falling behind is known for a Chromecast, not for a DLNA TV: it is
sent one stream, drawn as it goes.

## How

- `aiAura.ts`: colours and timing, no drawing, tested.
- `components/AiAura.tsx`: one WebGL pass over the four sides of the frame,
  30 times a second once steady. No context is made before the first light, and
  nothing runs while it is out.
- The picture's edge is read 10 times a second from a 48 × 27 copy.
