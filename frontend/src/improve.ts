import type { DownloadItem, DownloadJob, MediaOptions, PreparePart } from './api'
import { SOUND_FROM } from './frameRates'
import { choicesOf } from './playbackChoices'

/** What an improved file changes, 0 for what it keeps (docs/SPEC-improved-downloads.md). */
export interface Improve {
  fps: number
  height: number
  /** How fast it plays, 1 when left out (docs/SPEC-slow-motion.md). */
  speed?: number
}

// For a video nobody measured yet: the server leaves out what each one has already.
const RATES = [30, 60, 70, 90, 120, 144]
const HEIGHTS = [1440, 1080, 720, 480, 360, 240, 144]

/** What a video can be improved to: its own rate and height (0 while unknown),
 *  the rates AI can draw above it, and the heights below it, best first. */
export function improvesOf(options: MediaOptions | null): { fps: number; best: number; rates: number[]; heights: number[] } {
  if (!options?.fps) return { fps: 0, best: 0, rates: RATES, heights: HEIGHTS }
  const [best = 0, ...heights] = options.heights
  return { fps: options.fps, best, heights, rates: options.ai === 'ready' ? options.drawable_rates ?? [] : [] }
}

/** What the player is set to, when that is AI frames or a lighter quality: what
 *  to offer first. Auto is no choice of its own, and counts as the source. */
export function playerImprove(options: MediaOptions | null, quality: number | undefined, fps: number): Improve | null {
  const { rates, heights } = improvesOf(options)
  if (!options?.fps) return null
  const picked = choicesOf(options, quality, fps).quality
  const improve = { fps: rates.includes(fps) ? fps : 0, height: heights.includes(Number(picked)) ? Number(picked) : 0 }
  return improve.fps || improve.height ? improve : null
}

/** What Improved starts from when the player says nothing: 60 fps, or the next best. */
export function firstImprove(options: MediaOptions | null): Improve {
  const { rates, heights } = improvesOf(options)
  const fps = rates.find(r => r >= 60) ?? rates.at(-1) ?? 0
  return { fps, height: fps ? 0 : heights[0] ?? 0 }
}

/** An improved file's name: mirrors `version_suffix` on the server. */
export function improvedName(name: string, { fps, height, speed = 1 }: Improve): string {
  const parts = [...(fps ? [`${fps} fps AI`] : []), ...(height ? [`${height}p`] : []), ...(speed < 1 ? [`${speed}x`] : [])]
  return parts.length ? name.replace(/(\.[a-z0-9]+)?$/i, ext => ` (${parts.join(', ')})${ext}`) : name
}

/** Seconds of work for *seconds* of video, by the *options* at its speed; null where the speed is not known. */
export function improveTime(options: MediaOptions | null, { fps, height }: Improve, seconds: number): number | null {
  const at = height ? options?.heights.indexOf(height) ?? -1 : 0
  const speed = options?.file_speeds?.[options.drawable_rates?.indexOf(fps) ?? -1]?.[at]
  return speed && seconds ? seconds / speed : null
}

/** "25 min", "2 h 10 min": as the server says how long is left. */
export function workTime(seconds: number): string {
  const minutes = Math.round(seconds / 60), hours = Math.floor(minutes / 60)
  return hours ? `${hours} h ${minutes % 60} min` : minutes ? `${minutes} min` : 'under a minute'
}

/** What slowing a video down does to it, in a sentence; '' at its own speed.
 *  *seconds*: how long it plays, 0 when not known. */
export function slowedNote(speed: number, seconds: number, several = false): string {
  if (speed === 1) return ''
  const sound = speed < SOUND_FROM ? 'no sound' : 'slowed sound'
  const file = several ? 'The new files last' : 'The new file lasts'
  return seconds
    ? `${file} ${workTime(seconds / speed)} instead of ${workTime(seconds)}, with ${sound}.`
    : `${file} ${Math.round(10 / speed) / 10} times as long, with ${sound}.`
}

/** How long all of *items* play; one of unknown length counts as *open*, the
 *  video on screen. 0 when nothing says. */
export function totalLength(items: DownloadItem[], lengthOf: (item: DownloadItem) => number, open: number): number {
  const lengths = items.map(i => lengthOf(i) || open)
  return lengths.every(Boolean) ? lengths.reduce((a, b) => a + b, 0) : 0
}

/** What AI can prepare ahead, as the user reads it. */
export const PARTS: Record<PreparePart, string> = {
  fr: 'French voices',
  en: 'English voices',
  subs_fr: 'French subtitles',
  subs_en: 'English subtitles',
  apart: 'Voices apart from the background',
}

/** What a job past its download is doing, in words; null for any other. */
export function improveStep(job: DownloadJob): string | null {
  const parts = job.prepare?.map(p => PARTS[p]).join(', ')
  if (job.phase === 'waiting') return parts ? `${parts}: waiting for its turn` : 'Waiting to improve'
  if (job.phase === 'paused') return job.detail || 'Paused while someone is watching'
  if (job.phase !== 'improving' && job.phase !== 'preparing') return null
  return `${parts || 'Improving'} ${Math.floor(job.progress)}%${job.eta ? `, ${job.eta} left` : ''}`
}
