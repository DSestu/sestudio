---
version: 1
slug: "frontend-src-components-music"
primary_target: "frontend/src/components/music"
related_targets: ["docs/SPEC-music.md"]
---

# Music (stage, queue, flow)

Scope: music as an audio kind in sestudio: the player pane for audio, its queue, and the TV picture the server draws from the same renderer. Mode: experience (the stage), operate (the queue). Phones and desktop equally; the TV shows the stage only.

Job: listen on the device, or send to the TV and use the phone as the remote, with no cuts between tracks. Constraints: glass world of sestudio (DESIGN.md), dark-only, system type, Signal Blue for the one active thing. Tracks carry no artwork: covers and colour come from the audio.

## Direction contract

THESIS: The music is a lit horizon with its own sound running through it; the queue is a plain list beside it. Refuses the music-app default of a big square cover over transport buttons.

OWN-WORLD: hue-240 dark ground; one low horizon band of light tinted by the track's brightness, drifting to the next track's hue across each crossfade; the track's real waveform flowing right to left through a fixed playhead; large semibold title; glass only for what floats; the queue as flat base-200 rows, playing row in the Signal Blue pill.

STORY: You see what plays, what comes next, and the join where they will blend. You reorder or skip in the list; the flow shows the crossfade happen.

FIRST VIEWPORT: desktop: rail, header card, stage left (title bottom-left, flow across the horizon, the next track's waveform entering from the right), queue column right. Phone: stage top, title, transport, queue below.

FORM: fusion asked by the user of The Stage (queue column, dealt #3 of 7), The Running Row (flow as visualiser, challenger signals-instruments-drum-machine-step-row) and The Room (visual simplicity, challenger stagecraft-theater-lighting-cyclorama-dawn). seed:85c707d8fdad775c

FINISH: unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance
