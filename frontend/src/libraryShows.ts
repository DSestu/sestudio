import type { TmdbMeta } from './api'
import { WEB_SOURCE } from './api'
import type { CollectionEntry, Edits } from './collections'
import { refKey } from './collections'
import { LISTEN_SOURCE } from './listen'
import { normalizeTitle } from './normalizeTitle'
import type { WatchEntry, WatchingItem } from './watchState'

// The rules of the Library's three tabs (docs/SPEC-library.md): one card per show,
// what it is, and where it goes. Pure, so they are tested without a page.

export type Kind = 'series' | 'films' | 'videos'

const VIDEO_SOURCES = new Set(['youtube', 'twitch', WEB_SOURCE, LISTEN_SOURCE])

export const kindOf = (e: { season: number; source?: string }): Kind =>
  VIDEO_SOURCES.has(e.source ?? '') ? 'videos' : e.season > 0 ? 'series' : 'films'

/** What names a show, whichever of its seasons it is met by. Two folders of audio can share a name. */
export const showKey = (e: { series: string; season: number; source?: string; page_url: string }) =>
  `${kindOf(e)}|${e.source === LISTEN_SOURCE ? e.page_url : normalizeTitle(e.series)}`

/** A show under way: the season played last, and the others that would come back without it. */
export interface Going extends WatchingItem {
  key: string
  kind: Kind
  seasons: WatchingItem[]
}

/** *items* with one entry per show, in the order they came (last watched first). */
export function goingShows(items: WatchingItem[]): Going[] {
  const shows = new Map<string, Going>()
  for (const item of items) {
    const key = showKey(item)
    const show = shows.get(key)
    if (show) show.seasons.push(item)
    else shows.set(key, { ...item, key, kind: kindOf(item), seasons: [item] })
  }
  return [...shows.values()]
}

const DAY = 86_400_000

export interface Ages<T> { today: T[]; week: T[]; month: T[]; older: T[] }

/** *items* by when they were watched last: since midnight, in 7 days, in 30, before. */
export function byAge<T extends { updatedAt: number }>(items: T[], now = Date.now()): Ages<T> {
  const midnight = new Date(now).setHours(0, 0, 0, 0)
  const ages: Ages<T> = { today: [], week: [], month: [], older: [] }
  for (const i of items) {
    const age = now - i.updatedAt
    ages[i.updatedAt >= midnight ? 'today' : age < 7 * DAY ? 'week' : age < 30 * DAY ? 'month' : 'older'].push(i)
  }
  return ages
}

/** A saved show: every season of it that was saved, and what was watched of it. */
export interface Saved {
  key: string
  name: string
  film: boolean
  /** Last saved first. */
  entries: CollectionEntry[]
  state: 'new' | 'started' | 'finished'
  /** 0..1 of the film, or of the season played last. */
  progress?: number
  /** When it was watched last, and which season. */
  watchedAt?: number
  lastSeason?: number
  /** Marked as watched on its card, rather than by watching it. */
  marked: boolean
  next?: number
  order?: number
  addedAt: number
  lang: string
  poster_url: string
}

const most = (values: (number | undefined)[]) => values.reduce<number>((a, b) => Math.max(a, b ?? 0), 0)
const least = (values: (number | undefined)[]) => values.reduce((a, b) => (b === undefined || (a !== undefined && a < b) ? a : b), undefined)

/** Whether every episode of *season* was watched, as far as its length is known. */
function seasonDone(seen: WatchEntry[], season: number): boolean {
  const here = seen.filter(e => e.season === season)
  const length = most(here.map(e => e.seasonEpisodes))
  return length > 0 && here.filter(e => e.watched).length >= length
}

/** The list's shows, the last saved first. */
export function savedShows(entries: CollectionEntry[], watch: Record<string, WatchEntry>): Saved[] {
  const seenOf = new Map<string, WatchEntry[]>()
  for (const e of Object.values(watch)) {
    if (!e.watched && !(e.position > 0)) continue // offered again from its start
    const key = showKey(e), known = seenOf.get(key)
    if (known) known.push(e)
    else seenOf.set(key, [e])
  }
  const shows = new Map<string, CollectionEntry[]>()
  for (const e of [...entries].sort((a, b) => b.addedAt - a.addedAt)) {
    const key = showKey(e), known = shows.get(key)
    if (known) known.push(e)
    else shows.set(key, [e])
  }
  return [...shows].map(([key, own]): Saved => {
    const seen = seenOf.get(key) ?? []
    const last = seen.reduce<WatchEntry | undefined>((a, b) => (a && a.updatedAt >= b.updatedAt ? a : b), undefined)
    const film = own[0].season === 0
    const seenAt = most(own.map(e => e.seenAt))
    const marked = seenAt > 0 && seenAt >= (last?.updatedAt ?? 0)
    const done = marked || (film ? seen.some(e => e.watched) : seen.length > 0 && own.every(e => seasonDone(seen, e.season)))
    const lang = own.find(e => e.lang)?.lang ?? ''
    return {
      key, name: own[0].series, film, entries: own, marked,
      state: done ? 'finished' : last ? 'started' : 'new',
      progress: done ? 1 : last && progressOf(last, seen),
      watchedAt: last?.updatedAt,
      lastSeason: last?.season,
      next: least(own.map(e => e.next)),
      order: least(own.map(e => e.order)),
      addedAt: own[0].addedAt,
      lang, poster_url: own.find(e => e.poster_url)?.poster_url ?? '',
    }
  })
}

function progressOf(last: WatchEntry, seen: WatchEntry[]): number {
  const at = !last.watched && last.duration > 0 ? last.position / last.duration : 0
  if (last.season === 0) return at
  const here = seen.filter(e => e.season === last.season)
  const length = most(here.map(e => e.seasonEpisodes))
  return length ? Math.min(1, (here.filter(e => e.watched).length + at) / length) : at
}

export type RowId = 'next' | 'film' | 'anime' | 'series' | 'began' | 'seen'

const byWatched = (a: Saved, b: Saved) => (b.watchedAt ?? b.addedAt) - (a.watchedAt ?? a.addedAt)

/** Where each saved show stands on the Watchlist. */
export function watchlistRows(shows: Saved[], metas: ReadonlyMap<string, TmdbMeta>): Record<RowId, Saved[]> {
  const rows: Record<RowId, Saved[]> = { next: [], film: [], anime: [], series: [], began: [], seen: [] }
  for (const s of shows) {
    rows[s.next !== undefined ? 'next'
      : s.state === 'finished' ? 'seen'
      : s.state === 'started' ? 'began'
      : s.film ? 'film'
      : metas.get(s.key)?.anime ? 'anime' : 'series'].push(s)
  }
  rows.next.sort((a, b) => a.next! - b.next!)
  rows.began.sort(byWatched)
  rows.seen.sort(byWatched)
  return rows
}

/** The favourites in their own order; what was saved since it was set comes first. */
export const inOrder = (shows: Saved[]): Saved[] =>
  [...shows].sort((a, b) => (a.order ?? -1) - (b.order ?? -1) || b.addedAt - a.addedAt)

/** What gives *shows* the ranks 0, 1, 2… in *field*, and takes it from the shows of *all* left out. */
export function ranked(shows: Saved[], all: Saved[], field: 'next' | 'order'): Edits {
  const rank = new Map(shows.map((s, i) => [s.key, i]))
  const edits: Edits = {}
  for (const s of all) {
    for (const e of s.entries) {
      if (e[field] !== rank.get(s.key)) edits[refKey(e)] = { ...e, [field]: rank.get(s.key) }
    }
  }
  return edits
}

/** The same change on every season of *shows*; null takes them out of the list. */
export const onEach = (shows: Saved[], change: Partial<CollectionEntry> | null): Edits =>
  Object.fromEntries(shows.flatMap(s => s.entries).map(e => [refKey(e), change && { ...e, ...change }]))

/** How many posters of a favourites wall stand before the panel of the one at *index*: it opens
 *  under its row. The first poster is two rows high, so nothing can come between those two. */
export function panelAfter(index: number, count: number, columns: number): number {
  const top = 1 + (columns - 2) * 2
  if (index < top) return Math.min(count, top)
  return Math.min(count, top + (Math.floor((index - top) / columns) + 1) * columns)
}
