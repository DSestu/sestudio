import { Events } from 'hls.js'

/** Least time between two swaps: a segment's length (the server's 6 s), so
 *  the first refetch has landed before a second is asked for. */
const SWAP_EVERY_MS = 6000

/** Whether to fetch again, as AI frames, what was buffered at the source's
 *  rate: *last* is when that was last done, and where the video was.
 *  *pausedAt*: where it is paused, null while it plays. Paused, once per place:
 *  hls.js may keep the next segment as it was, the server then goes on asking
 *  for it, and a long pause would fetch the same video over and over. */
export function swapDue(now: number, pausedAt: number | null, last: { when: number; at: number } | null): boolean {
  return !last || (now - last.when > SWAP_EVERY_MS && pausedAt !== last.at)
}

/** Seconds a pause lasts before the piece it stopped in is made again: a
 *  double tap on play is not one. */
export const PAUSE_SETTLES_MS = 1000

/** What of the paused piece was fetched again, and where: once per place for
 *  each, as `swapDue`. */
export interface Remade { at: number; frames: boolean; voices: boolean }

type OnBuffered = (event: string, data: { frag: { start: number; duration: number } }) => void

/** hls.js, as the player hands it over. */
export interface Hls {
  levels: { details?: { fragments: { start: number; duration: number; url: string }[] } }[]
  loadLevel: number
  manualLevel: number
  currentLevel: number
  media: HTMLMediaElement | null
  on(event: Events.FRAG_BUFFERED, heard: OnBuffered): void
  off(event: Events.FRAG_BUFFERED, heard: OnBuffered): void
  // hls.js's own loader class, whose types are not the app's to import.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  config: { loader: any; fLoader?: any }
}

/** The addresses of the piece playing at *at* and of those after it, *count* in all. */
export function piecesFrom(hls: Hls, at: number, count = 3): string[] {
  const all = hls.levels[hls.loadLevel]?.details?.fragments ?? []
  const first = all.findIndex(f => at < f.start + f.duration)
  return first < 0 ? [] : all.slice(first, first + count).map(f => f.url)
}

/** Has hls.js drop all it buffered and fetch it again from where the video is
 *  paused, or plays slowed: the level picked, asked for again, which it takes as a
 *  switch. Then has the browser go to where it is: it plays on otherwise with
 *  what it had taken out of the buffer, up to the next key frame. */
export function replaceHere(hls: Hls): void {
  const { media } = hls
  if (!media) return
  const at = media.currentTime
  const heard: OnBuffered = (_, { frag }) => {
    if (at >= frag.start + frag.duration) return
    hls.off(Events.FRAG_BUFFERED, heard)
    const now = media.currentTime
    if (media.paused ? now === at : media.playbackRate < 1) media.currentTime = now
  }
  hls.on(Events.FRAG_BUFFERED, heard)
  hls.currentLevel = hls.manualLevel
}

interface Piece { body: ArrayBuffer; took: number }

/** Fetches *urls* and has hls.js read them from memory, each once: what it
 *  drops from its buffer is then back at once, whatever the network and the
 *  server do meanwhile. */
export async function holdPieces(hls: Hls, urls: string[], signal: AbortSignal): Promise<boolean> {
  const held = new Map<string, Piece>()
  try {
    for (const url of urls) {
      const began = performance.now()
      const res = await fetch(url, { signal })
      if (!res.ok) return false
      held.set(url, { body: await res.arrayBuffer(), took: performance.now() - began })
    }
  } catch {
    return false
  }
  hls.config.fLoader = class extends hls.config.loader {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    load(context: any, config: any, callbacks: any) {
      const piece = held.get(context.url)
      if (!piece) return super.load(context, config, callbacks)
      held.delete(context.url)
      this.context = context
      // Timed as it was fetched: hls.js measures the connection by it.
      const now = performance.now()
      const { stats } = this
      Object.assign(stats.loading, { start: now - piece.took, first: now - piece.took, end: now })
      stats.loaded = stats.total = piece.body.byteLength
      queueMicrotask(() => {
        if (!stats.aborted) callbacks.onSuccess({ url: context.url, data: piece.body, code: 200 }, stats, context, null)
      })
    }
  }
  return true
}
