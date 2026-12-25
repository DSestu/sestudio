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

/** The Player card's figure and line: the wait until AI frames show, then how
 *  many seconds of them the browser holds. */
export function hillText(
  pieces: AiPiece[], drawn: boolean, position: number, client: number, ready: number, clientAi: number,
): { value?: string; unit?: string; sub: string } {
  if (!drawn) return { sub: 'source frame rate' }
  const next = pieces.find(p => p.sent && p.end > position && p.start < position + client)
  if (next && next.start <= position)
    return { value: `${Math.round(clientAi)} s of AI`, unit: '', sub: `${Math.round(client)} s held · ${Math.round(ready)} s ready` }
  return {
    ...(next && { value: `AI in ${Math.ceil(next.start - position)} s`, unit: '' }),
    sub: `${Math.round(clientAi)} s AI · ${Math.round(ready)} s ready`,
  }
}
