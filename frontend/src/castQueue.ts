import { useSyncExternalStore } from 'react'
import type { PlayableEpisode } from './providers'
import { askCast } from './castLock'
import { castProtected, isPrivateUrl } from './privateMode'
import { getCastSession, updateCastEpisode } from './playbackSession'
import { setWatched } from './watchState'

// A cast "playlist" so autoplay can advance to the next episode when the
// current one finishes on a cast device. It lives outside React (the cast
// modal may be closed) and is driven by the persistent controllers, which
// detect end-of-media and call castEnded(). The actual cast is injected as
// `cast` so this module needs no knowledge of DLNA vs Chromecast.

interface CastQueue {
  episodes: PlayableEpisode[]
  index: number
  autoplay: boolean
  /** *pt*: the pass its private file goes with (see `askCast`), else ''. */
  cast: (ep: PlayableEpisode, pt: string, file: string | undefined) => Promise<void>
  /** The file on disk an episode is sent from, if there is one. */
  fileUrl?: (ep: PlayableEpisode) => string | undefined
}

let queue: CastQueue | null = null
let advancing = false

// The next episode, private, waiting for its passphrase: the TV has stopped.
let locked: PlayableEpisode | null = null
const listeners = new Set<() => void>()
function setLocked(ep: PlayableEpisode | null) { locked = ep; listeners.forEach(l => l()) }

export const useLockedNext = () => useSyncExternalStore(
  cb => { listeners.add(cb); return () => { listeners.delete(cb) } },
  () => locked,
)

/** What an episode is called where one name has to do: "Sintel S01E02". */
export function episodeName(ep: PlayableEpisode): string {
  const two = (n: number) => String(n).padStart(2, '0')
  return ep.season ? `${ep.series_name} S${two(ep.season)}E${two(ep.number)}` : ep.title
}

export function startCastQueue(q: CastQueue) { queue = q; setLocked(null) }
export function clearCastQueue() { queue = null; setLocked(null) }
/** The active cast playlist (for pull-back to the browser player). */
export function getCastQueue(): { episodes: PlayableEpisode[]; index: number } | null {
  return queue ? { episodes: queue.episodes, index: queue.index } : null
}

/** Called by a controller when the current cast media ends. Advances if able. */
export async function castEnded(): Promise<void> {
  if (!queue || advancing) return
  // The episode that just finished counts as watched regardless of autoplay.
  setWatched(queue.episodes[queue.index], true)
  if (!queue.autoplay) return
  const ep = queue.episodes[queue.index + 1]
  if (!ep) return
  // Every private cast asks: this one waits in the casting bar.
  if (castProtected() && isPrivateUrl(queue.fileUrl?.(ep))) return setLocked(ep)
  await playNext()
}

/** Send the next episode to the same TV, once its pass is given if it is private. */
export async function playNext(): Promise<void> {
  const q = queue
  const ep = q?.episodes[q.index + 1]
  if (!q || !ep || advancing) return
  advancing = true
  let pt: string | null = ''
  try {
    const url = q.fileUrl?.(ep)
    if (url) pt = await askCast({ url, name: episodeName(ep), tv: getCastSession()?.device })
    // Not allowed, or another cast began meanwhile.
    if (pt === null || queue !== q) return
    setLocked(null)
    q.index++
    // Advance the cast session to the next episode (same target).
    updateCastEpisode(ep)
    await q.cast(ep, pt, url)
    if (queue === q) updateCastEpisode(ep, Date.now())
  } catch {
    // It did not start: its pass is asked for again.
    if (pt) { q.index--; setLocked(ep) }
    // leave the session as-is; the controller keeps showing current state
  } finally {
    advancing = false
  }
}
