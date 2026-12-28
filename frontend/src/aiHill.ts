import type { AiPiece } from './api'

/** Seconds the Player card's bar covers, from what plays now. */
export const WINDOW = 30

/** A piece on the hill: how much of it is outlined (drawn on the server) and
 *  filled (in the browser), 0..1 from its left. */
export interface Poured { start: number; end: number; drawn: number; held: number }

/** Where each piece's outline and fill are heading, *age* seconds after the
 *  server said *pieces*. The one being drawn follows the GPU at *speed* times
 *  real time, short of its end until the server says it is done. A piece sent
 *  but not in the player's buffer (up to *bufferEnd*) is still to come. */
export function targets(pieces: AiPiece[], speed: number, age: number, bufferEnd: number): Poured[] {
  return pieces.map(({ start, end, sent, drawing }) => {
    const length = end - start
    return {
      start, end,
      drawn: drawing === null ? 1 : Math.min(0.95, ((drawing + age) * speed) / length),
      held: sent ? Math.max(0, Math.min(1, (bufferEnd - start) / length)) : 0,
    }
  })
}

/** Seconds a whole piece takes to pour in once it is there. */
const POUR = 0.7

/** *shown* moved towards *to* over *dt* seconds. A piece not shown yet starts
 *  empty; one no longer listed goes. */
export function pour(shown: Poured[], to: Poured[], dt: number): Poured[] {
  const step = dt / POUR
  const near = (from: number, end: number) => from + Math.max(-step, Math.min(step, end - from))
  return to.map(t => {
    const was = shown.find(s => s.start === t.start)
    const drawn = near(was?.drawn ?? 0, t.drawn)
    // The colour never runs ahead of the outline.
    return { ...t, drawn, held: Math.min(drawn, near(was?.held ?? 0, t.held)) }
  })
}

/** Seconds from *position* until AI's frames show: at the first piece the player
 *  holds, else at the first one the server is making past what it holds
 *  (*client* seconds). Null while there is neither. Played at *speed* under 1,
 *  the piece playing is put in as soon as it is drawn, at *drawn* of its seconds
 *  a second. */
export function aiStartsIn(pieces: AiPiece[], position: number, client: number, speed = 1, drawn = 0): number | null {
  const here = speed < 1 && pieces.find(p => p.start <= position && p.end > position)
  if (here) {
    if (here.drawing === null) return 0
    return drawn > 0 ? Math.max(0, (here.end - here.start) / drawn - here.drawing) : null
  }
  const next = pieces.find(p => p.end > position && (p.sent ? p.start < position + client : p.start >= position + client))
  return next ? Math.max(0, (next.start - position) / speed) : null
}

/** What a row of the timeline says at its end, and in words: the seconds of it
 *  in the browser, of those AI made. *held* left out: nothing of it is loaded. */
export function secondsOf(how: string, made?: number | null, held?: number | null): { text: string; words: string } {
  const n = (s?: number | null) => (s == null ? '–' : String(Math.round(s)))
  return held === undefined
    ? { text: `${n(made)} s`, words: `${n(made)} s ${how}` }
    : { text: `${n(held)}/${n(made)} s`, words: `${n(held)} s loaded, ${n(made)} s ${how}` }
}
