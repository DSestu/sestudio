import type { MediaOptions, PlayMode } from './api'
import { isDrawn } from './frameRates'

/** What the playback pickers show, the same for every source and every screen. */
export interface Choices {
  /** The source's own height, 0 while unknown. */
  best: number
  /** Heights below it, best first. */
  lighter: number[]
  /** The quality picked, as it plays for this source: 'source', 'auto' or a height. */
  quality: string
  /** The source's own frame rate, 0 while unknown. */
  source: number
  /** Rates on offer besides it. */
  rates: number[]
  /** The rate picked, 0 for the source's own or one this source does not offer. */
  fps: number
  /** Whether the rate picked is drawn by AI. */
  drawn: boolean
  /** Whether any rate on offer is. */
  ai: boolean
  /** Why none is, in words; null when one is, or while unknown. */
  noAi: string | null
}

/** *quality*: undefined for the source's own, 0 for Auto, else a height.
 *  *playing*: the heights the player found, for a video the server cannot measure. */
export function choicesOf(options: MediaOptions | null, quality: number | undefined, fps: number, playing: number[] = []): Choices {
  const [best = 0, ...lighter] = options?.heights.length ? options.heights : playing
  const source = options?.fps ?? 0
  const rates = source ? options?.frame_rates ?? [] : []
  const picked = rates.includes(fps) ? fps : 0
  const ai = rates.some(rate => isDrawn(rate, source))
  return {
    best, lighter, source, rates, ai,
    quality: quality === 0 ? 'auto'
      : quality === undefined || quality >= best || !lighter.length ? 'source'
        : String(lighter.find(h => h <= quality) ?? lighter.at(-1)),
    fps: picked,
    drawn: isDrawn(picked, source),
    noAi: ai ? null : whyNoAi(options),
  }
}

function whyNoAi(options: MediaOptions | null): string | null {
  if (!options) return null
  if (options.saved_fps) return 'The AI frames are in this file. Play the original to draw others.'
  if (options.measuring) return 'Measuring this video. More choices in a moment.'
  if (!options.fps) return 'The server could not measure this video, so it plays at its own rate.'
  if (options.ai === 'disabled') return 'AI frames are turned off in Settings.'
  if (options.ai === 'preparing') return 'AI frames are being prepared.'
  if (!options.drawable_rates?.length) return null
  if (options.ai === 'no_gpu') return 'AI frames need a GPU on the server.'
  return options.ai === 'ready' ? 'AI frames are too heavy for the GPU at this quality. Pick a lighter one.' : null
}

/** What is on screen, in words. *onScreen*: AI's frames are, not the source's
 *  while those are drawn. *behind*: AI frames were picked, and given up. */
export function playingNow(mode: PlayMode, onScreen: boolean, behind = false): string {
  if (mode === 'untouched') return 'Original'
  if (mode === 'ai') return onScreen ? 'AI frames' : 'AI frames on their way'
  return behind ? 'Re-encoded: the GPU fell behind on AI frames' : 'Re-encoded'
}
