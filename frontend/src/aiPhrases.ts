import type { Phrase, VoicesState } from './api'
import type { Poured } from './aiHill'

// The Playback panel's voices and subtitles lanes (docs/SPEC-playback-score.md):
// one mark a phrase, on the hill's 30 seconds.

const part = (x: number) => Math.max(0, Math.min(1, x))

/** The marks of *lane*: outlined where made, filled where the browser holds it
 *  (its buffer ends at *bufferEnd*; subtitles come to it as soon as made). Where
 *  nobody can say when people speak, one mark over all that is *ready*. */
export function marks(
  speech: Phrase[] | undefined, lane: 'dub' | 'sub', bufferEnd: number, ready: { from: number; until: number } | null,
): Poured[] {
  if (!speech?.length) {
    return ready && ready.until > ready.from
      ? [{ start: ready.from, end: ready.until, drawn: 1, held: lane === 'sub' ? 1 : part((bufferEnd - ready.from) / (ready.until - ready.from)) }]
      : []
  }
  return speech.map(({ a, b, dub, sub, late }) => {
    const made = lane === 'dub' ? dub : sub
    const end = Math.max(b, a + 0.3)
    return { start: a, end, drawn: made ? 1 : 0, held: !made ? 0 : lane === 'sub' ? 1 : late ? 0 : part((bufferEnd - a) / (end - a)) }
  })
}

/** What there is from *position* on: seconds of voices made, and of those the
 *  browser holds, *client* seconds being buffered. */
export function voicesAhead(state: VoicesState | null, position: number, client: number): { made: number; held: number } {
  if (!state || state.until == null || state.starts == null) return { made: 0, held: 0 }
  const from = state.starts > 1 ? position + state.starts : position
  const without = state.speech?.find(p => p.dub && p.late && p.b > position)?.a ?? Infinity
  return {
    made: Math.max(0, state.until - from),
    held: state.plain ? 0 : Math.max(0, Math.min(state.until, position + client, without) - from),
  }
}
