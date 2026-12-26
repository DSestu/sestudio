// A file of Media listened to is heard alone: starting it pauses a video or the
// music, and either of them starting pauses it.

type Player = 'video' | 'music' | 'listen'
const quiet = new Map<Player, () => void>()

/** *who* started to play. */
export function takeSound(who: Player): void {
  for (const [other, stop] of quiet) if (other !== who && (who === 'listen' || other === 'listen')) stop()
}

/** Have *stop* called when *who* is to go quiet. */
export function onTaken(who: Player, stop: () => void): () => void {
  quiet.set(who, stop)
  return () => { if (quiet.get(who) === stop) quiet.delete(who) }
}

// Every video of the page, wherever it is: `play` does not bubble, so it is caught going down.
const videos = () => [...document.querySelectorAll('video')].filter(v => !v.muted && v.volume > 0)
if (typeof document !== 'undefined') {
  document.addEventListener('play', e => {
    if (e.target instanceof HTMLVideoElement && !e.target.muted) takeSound('video')
  }, true)
  onTaken('video', () => videos().forEach(v => { if (!v.paused) v.pause() }))
}
