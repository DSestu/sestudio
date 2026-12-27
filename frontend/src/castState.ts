import { useSyncExternalStore } from 'react'
import type { AiPiece, PlayMode } from './api'
import { verdictOf, type Fix, type Situation } from './perfMatrix'

// What the page may say of a cast (docs/SPEC-casting.md): pure rules, and the
// one line on the last thing the TV did not do.

/** Polls in a row without an answer before the TV is said not to answer. */
const MISSES = 2
export type Reach = 'ok' | 'tv' | 'server'
/** Whether the TV can still be told things, after *missed* polls in a row went
 *  unanswered by *who*. */
export const reachOf = (missed: number, who: 'tv' | 'server'): Reach => missed < MISSES ? 'ok' : who

/** Seconds two clocks may differ by before the shown one jumps to the other. */
const JUMP = 1
/** The position to show *dt* seconds after *shown*, for one heard to be at
 *  *real*: it goes on by itself between two answers and is eased onto them. */
export function follow(shown: number | null, real: number, dt: number, playing: boolean): number {
  if (shown === null) return real
  const next = shown + (playing ? dt : 0)
  return Math.abs(real - next) >= JUMP ? real : next + (real - next) * Math.min(1, dt * 2)
}

/** The hill of a DLNA TV: its frames are sent as soon as drawn, so all there
 *  are is one piece, up to the last one sent. */
export function piecesSent(mode: PlayMode | null, position: number, ahead: number | null): AiPiece[] {
  return mode === 'ai' && ahead ? [{ start: position, end: position + ahead, sent: true, drawing: null }] : []
}

/** Which of a video's ten frames lies nearest *position* (`frame_moments` on the server). */
export function nearestFrame(position: number, duration: number): number {
  return duration > 0 ? Math.max(0, Math.min(9, Math.round((position / duration - 0.05) * 9 / 0.85))) : 0
}

/** A picture for the TV on the page: a whole one, or the frame *at* (0 to 9) of ten side by side. */
export interface TvImage { src: string; at: number | null }
/** What is on the TV drawn on the page, first that exists. Of a private video
 *  nobody may see here, nothing but that it is one. */
export function pictureOf({ locked, frame, still, poster }: {
  locked: boolean; frame?: TvImage | null; still?: string; poster?: string
}): TvImage | 'lock' | null {
  if (locked) return 'lock'
  const src = still || poster
  return frame ?? (src ? { src, at: null } : null)
}

/** *send* at most once every *ms*, and always the last value. */
export function paced<T>(send: (value: T) => void, ms: number): (value: T) => void {
  let last = -Infinity
  let timer: ReturnType<typeof setTimeout> | null = null
  let waiting: T
  const go = () => { timer = null; last = Date.now(); send(waiting) }
  return value => {
    waiting = value
    if (timer !== null) return
    const left = last + ms - Date.now()
    if (left <= 0) go()
    else timer = setTimeout(go, left)
  }
}

/** A verdict's button: a choice to pick, or something to do. */
export type CastFix = Exclude<Fix, { to: 'source' }> | { to: 'here' } | { to: 'again' } | { to: 'place'; at: number } | { to: 'subs' }
export interface CastVerdict {
  kind: string
  tone: 'ok' | 'warn' | 'ai' | 'rest'
  title: string
  line: string
  fix?: CastFix
}

/** How the cast goes and what to do about it: `verdictOf`, behind what only a
 *  TV can do. The first that is true is said. */
export function castVerdict(s: {
  /** The TV's name. */
  tv: string
  reach: Reach
  /** It has not answered for a while. */
  long: boolean
  /** What the TV did not do, just now. */
  notice: string | null
  /** Where it should have gone on from, after a start or a restart. */
  place: number | null
  refused: { asked: string; still: string } | null
  /** Accepted, and shown once the TV has played what it holds. */
  changed: { to: string; secs: number | null } | null
  /** What it waits for before there is anything on it. */
  waiting: 'tv' | 'frames' | null
  /** × real time its AI frames are drawn at, while they still are. */
  slow: number | null
  /** Whether AI's subtitles can stand in for voices that are late. */
  subtitles: boolean
  playing: Situation
}): CastVerdict {
  const { playing } = s
  if (s.reach !== 'ok') {
    return {
      kind: 'silent', tone: 'warn', title: `${s.reach === 'tv' ? s.tv : 'The server'} isn’t answering`,
      line: 'Trying again. It may still be playing.', fix: s.long ? { to: 'here' } : undefined,
    }
  }
  if (s.place !== null) return { kind: 'place', tone: 'warn', title: 'Started from the beginning', line: 'The TV did not jump.', fix: { to: 'place', at: s.place } }
  if (s.refused) return { kind: 'refused', tone: 'warn', title: `Still ${s.refused.still}`, line: `The TV refused ${s.refused.asked}.`, fix: { to: 'again' } }
  if (s.notice) return { kind: 'notice', tone: 'warn', title: s.notice, line: 'Everything else goes on as before.' }
  if (s.changed) {
    const { to, secs } = s.changed
    return { kind: 'changed', tone: 'rest', title: `Changed to ${to}`, line: secs && secs >= 1 ? `On the TV in about ${Math.round(secs)} s.` : 'On the TV in a moment.' }
  }
  // Behind, the server has little ready too: the frames are what to change.
  const v = verdictOf(playing.behind ? { ...playing, serverAhead: null } : playing)
  if (v.kind === 'paused' || v.kind === 'clash') return { ...v, fix: undefined }
  if (s.waiting) {
    return s.waiting === 'tv'
      ? { kind: 'starting', tone: 'rest', title: 'Waiting for the TV to start', line: 'This can take half a minute.' }
      : { kind: 'starting', tone: 'ai', title: 'Drawing the first frames', line: `${Math.round(playing.sourceFps)} fps until then.` }
  }
  if (v.kind === 'gpu') {
    return {
      ...v, line: s.slow !== null ? `Drawn at ${s.slow.toFixed(1)}×, slower than it plays.` : v.line,
      fix: v.fix as CastFix ?? { to: 'rate', rate: playing.sourceFps },
    }
  }
  if (playing.voices?.say?.behind && v.kind === 'voices-warn' && s.subtitles) return { ...v, fix: { to: 'subs' } }
  return v as CastVerdict
}

let place: number | null = null
/** The TV plays from the start, not from *at* seconds in as asked. */
export function sayLostPlace(at: number | null): void { place = at; listeners.forEach(l => l()) }

let notice: string | null = null
let clearing: ReturnType<typeof setTimeout> | undefined
const listeners = new Set<() => void>()
/** Say *text* of the cast for a while: a command the TV did not take. */
export function sayOfCast(text: string | null): void {
  clearTimeout(clearing)
  notice = text
  if (text) clearing = setTimeout(() => sayOfCast(null), 8000)
  listeners.forEach(l => l())
}
export const castNotice = () => notice
const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l) } }
export const useCastNotice = () => useSyncExternalStore(subscribe, castNotice)
export const useLostPlace = () => useSyncExternalStore(subscribe, () => place)
