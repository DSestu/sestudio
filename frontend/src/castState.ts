import { useSyncExternalStore } from 'react'
import type { AiPiece, PlayMode } from './api'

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
export const useCastNotice = () => useSyncExternalStore(l => { listeners.add(l); return () => { listeners.delete(l) } }, castNotice)
