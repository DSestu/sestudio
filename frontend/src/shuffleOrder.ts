import { shuffled } from './components/music/adding'

/**
 * A play order for a season (docs/SPEC-browse-only.md): `current` first, then
 * the unwatched episodes shuffled, then the watched ones shuffled. Indices into
 * the season's list; every index appears once.
 */
export function shuffleOrder(count: number, watched: (i: number) => boolean, current: number): number[] {
  const rest = Array.from({ length: count }, (_, i) => i).filter(i => i !== current)
  return [
    ...(current >= 0 && current < count ? [current] : []),
    ...shuffled(rest.filter(i => !watched(i))),
    ...shuffled(rest.filter(watched)),
  ]
}

/** The episode after `index` in `order`, or null at the end. */
export function nextInOrder(order: number[], index: number): number | null {
  const at = order.indexOf(index)
  return at < 0 ? null : order[at + 1] ?? null
}
