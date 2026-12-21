import type { SeasonCard } from './api'
import { normalizeTitle } from './normalizeTitle'

// Which result, if any, is clearly the one a search was after, so the page can
// show it big with Play next to it. Better no hero than a wrong one: anything
// short of a clear winner returns null and the page starts with its rows.

const ARTICLES = /^(?:the|a|an|le|la|les|l|un|une|des)\s+/

/** A title reduced to what has to match: no accents, case, punctuation or
 *  leading article, so "Le Seigneur des anneaux" and "seigneur des anneaux"
 *  are the same title. */
export function matchKey(text: string): string {
  return normalizeTitle(text)
    .replace(/['’`]/g, ' ')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
    .replace(ARTICLES, '')
}

const YEAR = /\b(19\d{2}|20\d{2})\b/

/** "dune 1984" → { title: "dune", year: 1984 }. */
export function splitYear(query: string): { title: string; year: number } {
  const m = query.match(YEAR)
  if (!m) return { title: query, year: 0 }
  return { title: query.replace(m[0], ' ').replace(/\s+/g, ' ').trim(), year: Number(m[1]) }
}

export interface TopMatchInput {
  /** The results as shown (kind, dates and sources already applied). */
  cards: SeasonCard[]
  query: string
  /** TMDB vote count and year per card key (`newsid`), when known. */
  votes: Map<string, number>
  years: Map<string, number>
  /** TMDB id per card key, when known: exact matches sharing one id are the
   *  same title listed several times (per site, or seasons left unmerged). */
  ids?: Map<string, number>
  /** Match keys of titles that are on disk, and of titles being watched. */
  onDisk: Set<string>
  watching: Set<string>
}

/** How many times the runner-up's votes the leader needs to be a clear winner. */
export const VOTE_LEAD = 3

export function pickTopMatch({ cards, query, votes, years, ids, onDisk, watching }: TopMatchInput): SeasonCard | null {
  const { title, year } = splitYear(query)
  const want = matchKey(title)
  if (!want) return null
  let exact = cards.filter(c => matchKey(c.series_name) === want)
  // A year in the query decides between remakes.
  if (year) exact = exact.filter(c => (years.get(c.newsid) || c.year || 0) === year)
  if (!exact.length) return null
  if (exact.length === 1) return exact[0]

  const v = (c: SeasonCard) => votes.get(c.newsid) ?? 0
  const byVotes = (list: SeasonCard[]) => [...list].sort((a, b) => v(b) - v(a))

  // One TMDB id across every exact match: one title, so no tie to break. The
  // card with the most seasons folded in opens it, as the fullest listing.
  const idSet = new Set(exact.map(c => ids?.get(c.newsid)))
  if (idSet.size === 1 && !idSet.has(undefined)) {
    return [...exact].sort((a, b) => (b.seasons?.length ?? 0) - (a.seasons?.length ?? 0))[0]
  }

  const [first, second] = byVotes(exact)
  // A title you are watching or already have is the one you meant; on disk and
  // in watch state it is known by name only, so it can't tell remakes apart,
  // and the most-voted version stands in without needing a clear lead.
  if (watching.has(want) || onDisk.has(want)) return first
  return v(first) > 0 && v(first) >= VOTE_LEAD * v(second) ? first : null
}

/** How well a title answers the query: 0 the exact title, 1 starts with it,
 *  2 contains it as whole words, 3 anything else the sites returned. */
export function matchTier(seriesName: string, query: string): number {
  const want = matchKey(splitYear(query).title)
  const have = matchKey(seriesName)
  if (!want) return 3
  if (have === want) return 0
  if (have.startsWith(`${want} `)) return 1
  return ` ${have} `.includes(` ${want} `) ? 2 : 3
}

/** "Best match": results by tier, keeping the sites' own order inside each
 *  tier. A year in the query lifts that year's listing to the top of its tier. */
export function rankByMatch<T extends { series_name: string; year?: number }>(cards: T[], query: string): T[] {
  const { year } = splitYear(query)
  const score = (c: T) => matchTier(c.series_name, query) * 2 + (year && c.year === year ? 0 : 1)
  return cards
    .map((card, i) => ({ card, i, s: score(card) }))
    .sort((a, b) => a.s - b.s || a.i - b.i)
    .map(r => r.card)
}
