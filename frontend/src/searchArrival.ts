import type { SeasonCard } from './api'

// A search shows what each source found as it answers. For a moment the quick
// ones may still reorder the page; after that a slow source only adds below
// what is already there, so nothing moves under a finger about to tap.

/** How long the first results may still be reordered by the next ones. */
export const SETTLE_MS = 1000

/** `shown` with the cards only `all` has added at the end. */
export function appendNew(shown: SeasonCard[], all: SeasonCard[]): SeasonCard[] {
  const ids = new Set(shown.map(c => c.newsid))
  return [...shown, ...all.filter(c => !ids.has(c.newsid))]
}

/** Every listing merged into a result: itself, its mirrors, its folded seasons. */
function listings(card: SeasonCard): SeasonCard[] {
  return [card, ...(card.alts ?? []), ...(card.seasons ?? []).flatMap(listings)]
}

/** Merged results split into those with a listing that was already on screen,
 *  and those only the late sources brought. */
export function splitLate(cards: SeasonCard[], early: ReadonlySet<string> | null): [SeasonCard[], SeasonCard[]] {
  if (!early) return [cards, []]
  const wasShown = (c: SeasonCard) => listings(c).some(l => early.has(l.newsid))
  return [cards.filter(wasShown), cards.filter(c => !wasShown(c))]
}
