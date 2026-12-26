import type { SeasonCard } from './api'
import { listingKey } from './useAlternateSources'

interface Page { page_url: string; source: string }

/** For each page of an opened result, every page search merged with it. In memory
 *  only: after a reload the watch page looks the other sites up again. */
const merged = new Map<string, Page[]>()

/** Keep what search merged, season by season, so a season change keeps its sources. */
export function rememberPages(card: SeasonCard): void {
  for (const season of [card, ...(card.seasons ?? [])]) {
    const pages = [season, ...(season.alts ?? [])]
      .map(c => ({ page_url: c.page_url, source: c.source ?? 'fstream' }))
    for (const p of pages) merged.set(listingKey(p.source, p.page_url), pages)
  }
}

/** The other pages search merged with this one. */
export function otherPages(source: string, pageUrl: string): Page[] {
  const own = listingKey(source, pageUrl)
  return (merged.get(own) ?? []).filter(p => listingKey(p.source, p.page_url) !== own)
}
