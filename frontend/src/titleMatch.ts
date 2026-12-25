import type { SourceListing } from './useSourceListings'

/** A name reduced to its letters and digits, so "M*A*S*H" and "M.A.S.H." meet. */
const norm = (name: string) =>
  name.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '')

/**
 * Whether a site's listing looks like a different title from the one open: BFlix
 * answering "M.A.S.H. (1972)" next to "H" to a search for H. It takes both a different name
 * and a second sign: a different year, or the same site also answering with the
 * open title's exact name. Sites name the same show differently (romaji, French
 * title) far more often than they mismatch it; a listing flagged here is only
 * folded away, never dropped.
 */
export function isOtherTitle(
  name: string, year: number, openName: string, openYear: number, siteHasExact = false,
): boolean {
  const a = norm(name)
  const b = norm(openName)
  if (!a || !b || a === b) return false
  const [short, long] = a.length < b.length ? [a, b] : [b, a]
  if (short.length >= 4 && long.startsWith(short)) return false
  if (siteHasExact) return true
  return !!year && !!openYear && Math.abs(year - openYear) > 1
}

/** Same name once punctuation and accents are set aside. */
export const sameName = (a: string, b: string) => !!norm(a) && norm(a) === norm(b)

/** `isOtherTitle`, for one site's listing among all those of the open title. */
export function isOtherListing(l: SourceListing, listings: SourceListing[], openName: string): boolean {
  return !l.current && isOtherTitle(
    l.series_name, l.year, openName, listings.find(o => o.current)?.year ?? 0,
    listings.some(o => o !== l && o.source === l.source && sameName(o.series_name, openName)),
  )
}
