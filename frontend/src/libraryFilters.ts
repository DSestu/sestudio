import type { Kind } from './libraryShows'
import { normalizeTitle } from './normalizeTitle'
import type { SortKey } from './sortItems'

/** What narrows one tab of the Library, and how it is ordered. */
export interface Filters {
  find: string
  /** Any of these: 'vf', 'vostfr', 'vo'. */
  langs: ReadonlySet<string>
  /** Any of these, by their plain English names. */
  genres: ReadonlySet<string>
  kind: Kind | 'all'
  sort: SortKey
  /** What was watched over a month ago is unfolded. */
  older: boolean
}

export const NO_FILTERS: Filters = { find: '', langs: new Set(), genres: new Set(), kind: 'all', sort: 'watched.desc', older: false }

export const isFiltered = (f: Filters) => Boolean(f.find.trim()) || f.langs.size > 0 || f.genres.size > 0 || f.kind !== 'all'

/** *set* with *value* put in, or taken out. */
export function toggled<T>(set: ReadonlySet<T>, value: T): Set<T> {
  const next = new Set(set)
  if (!next.delete(value)) next.add(value)
  return next
}

/** Whether a show is left by the filters, but for its kind. Accents are ignored: "tenebres" finds "Ténèbres". */
export function passes(f: Filters, show: { name: string; langs: string[]; genres: string[] }): boolean {
  return normalizeTitle(show.name).includes(normalizeTitle(f.find))
    && (!f.langs.size || show.langs.some(l => f.langs.has(l.toLowerCase())))
    && (!f.genres.size || show.genres.some(g => f.genres.has(g)))
}
