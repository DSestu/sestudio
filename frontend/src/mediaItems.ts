import type { DownloadedFile, DownloadedTitle } from './api'
import { UNKNOWN_LANG, versionName } from './downloadedLibrary'
import { matchKey } from './topMatch'
import { fileKey, watchKey, type WatchEntry } from './watchState'

// Media's Watch mode, as rules (docs/SPEC-media.md §6, §8): what one card stands
// for, where it picks up, and what a search or a filter leaves. The server has
// already said which files are one show; this only gathers them.

export type Kind = 'show' | 'film' | 'other'

/** One stored file, with the title row it belongs to: both are needed to play it. */
export interface Copy {
  title: DownloadedTitle
  file: DownloadedFile
}

/** One thing to watch, in every version it is stored in. The first copy is the one that plays. */
export interface MediaEpisode {
  key: string
  season: number
  /** 0 for a film, and for a file with no number. */
  number: number
  copies: Copy[]
}

/** One card: a show with all its seasons, a film, or the recordings of one programme. */
export interface MediaItem {
  key: string
  kind: Kind
  name: string
  year: number
  /** TMDB's 2:3 poster; '' when there is none, and a still is shown. */
  poster: string
  rating: number
  genres: string[]
  /** In the order they are watched; what has no number comes last. */
  episodes: MediaEpisode[]
  files: DownloadedFile[]
  size: number
  mtime: number
  storages: string[]
  private: boolean
}

type Watched = Record<string, WatchEntry>

const kindOf = (t: DownloadedTitle): Kind =>
  t.kind === 'show' || t.kind === 'film' || t.kind === 'other' ? t.kind : t.is_film ? 'film' : 'show'

/** A file's place in its card: files with the same one are versions of each other. */
function placeOf(kind: Kind, t: DownloadedTitle, f: DownloadedFile): string {
  if (kind === 'film') return `disc ${f.disc ?? 0}`
  if (kind === 'show' && f.number) return `${t.season} ${f.number}`
  // No number to tell them apart by: each file is its own video.
  return `${t.season} ${f.rel ?? f.path} ${f.storage ?? ''}`
}

/** The listing as cards, the most recently added first. */
export function itemsOf(titles: DownloadedTitle[]): MediaItem[] {
  const groups = new Map<string, DownloadedTitle[]>()
  for (const t of titles) {
    if (t.kind === 'audio' || !t.files.length) continue
    const key = t.show ?? t.key
    const group = groups.get(key)
    if (group) group.push(t)
    else groups.set(key, [t])
  }
  return [...groups].map(([key, parts]) => itemOf(key, parts)).sort((a, b) => b.mtime - a.mtime)
}

function itemOf(key: string, parts: DownloadedTitle[]): MediaItem {
  const known = parts.find(p => p.meta) ?? parts[0]
  const kind = kindOf(known)
  const places = new Map<string, MediaEpisode>()
  for (const title of parts) {
    for (const file of title.files) {
      const place = placeOf(kind, title, file)
      const ep = places.get(place)
      if (ep) ep.copies.push({ title, file })
      else places.set(place, { key: place, season: title.season, number: kind === 'show' ? file.number : 0, copies: [{ title, file }] })
    }
  }
  const files = parts.flatMap(p => p.files)
  return {
    key,
    kind,
    name: known.meta?.title || known.name || known.series,
    year: known.meta?.year || known.year || 0,
    poster: known.meta?.poster || parts.find(p => p.poster_url)?.poster_url || '',
    rating: known.meta?.rating ?? 0,
    genres: known.meta?.genres ?? [],
    episodes: [...places.values()].sort(kind === 'show' ? byNumber : kind === 'film' ? byDisc : byDate),
    files,
    size: files.reduce((n, f) => n + f.size, 0),
    mtime: Math.max(...files.map(f => f.mtime)),
    storages: [...new Set(files.map(f => f.storage ?? 'local'))],
    private: parts.every(p => Boolean(p.private)),
  }
}

const natural = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' })
const first = (e: MediaEpisode) => e.copies[0].file
const byNumber = (a: MediaEpisode, b: MediaEpisode) =>
  +!a.number - +!b.number || a.season - b.season || a.number - b.number
  || natural.compare(first(a).rel ?? first(a).path, first(b).rel ?? first(b).path)
const byDisc = (a: MediaEpisode, b: MediaEpisode) => (first(a).disc ?? 0) - (first(b).disc ?? 0)
const byDate = (a: MediaEpisode, b: MediaEpisode) =>
  (first(b).recorded ?? '').localeCompare(first(a).recorded ?? '') || first(b).mtime - first(a).mtime

/** What is known of one file: its progress as an episode, or as a file of a folder
 *  played as one season, whichever is newer. */
export function fileProgressIn({ title, file }: Copy, watched: Watched): WatchEntry | undefined {
  const a = watched[watchKey(title.series, title.is_film ? 0 : title.season, file.number)]
  const b = watched[fileKey(file.storage ?? 'local', file.rel ?? file.path)]
  return a && b ? (b.updatedAt > a.updatedAt ? b : a) : a ?? b
}

/** An episode's progress, in whichever version it was last watched. */
export function progressOf(ep: MediaEpisode, watched: Watched): WatchEntry | undefined {
  let last: WatchEntry | undefined
  for (const copy of ep.copies) {
    const e = fileProgressIn(copy, watched)
    if (e && (!last || e.updatedAt > last.updatedAt)) last = e
  }
  return last
}

export const isWatched = (item: MediaItem, watched: Watched): boolean =>
  item.episodes.every(e => progressOf(e, watched)?.watched)

/**
 * Where to pick up: what was last watched when it is not finished, else the next
 * one not watched after it. Undefined when nothing was watched, or nothing is left.
 */
export function pickUp<T>(order: T[], progress: (one: T) => WatchEntry | undefined): T | undefined {
  let at = -1
  let last: WatchEntry | undefined
  order.forEach((one, i) => {
    const e = progress(one)
    if (e && (!last || e.updatedAt > last.updatedAt)) { last = e; at = i }
  })
  if (!last) return undefined
  if (!last.watched) return order[at]
  return order.slice(at + 1).find(one => !progress(one)?.watched)
}

export interface Next {
  episode: MediaEpisode
  /** Its own progress, when it was started. */
  entry?: WatchEntry
  /** False when this show was never watched: its first episode. */
  started: boolean
}

/** The episode a card's Play starts. */
export function nextOf(item: MediaItem, watched: Watched): Next {
  // Recordings are not a series: only the one in progress is picked up.
  const episode = item.kind === 'other'
    ? item.episodes.filter(e => { const p = progressOf(e, watched); return p && !p.watched })
      .sort((a, b) => progressOf(b, watched)!.updatedAt - progressOf(a, watched)!.updatedAt)[0]
    : pickUp(item.episodes, e => progressOf(e, watched))
  if (!episode) return { episode: item.episodes.find(e => !progressOf(e, watched)?.watched) ?? item.episodes[0], started: false }
  const entry = progressOf(episode, watched)
  return { episode, started: true, entry: entry && !entry.watched ? entry : undefined }
}

export interface Continued extends Next {
  item: MediaItem
  at: number
}

/** The Continue shelf: what is under way, the last watched first. What was taken
 *  off the Watching list stays off this one too, until it is watched again. */
export function continuing(items: MediaItem[], watched: Watched): Continued[] {
  const out: Continued[] = []
  for (const item of items) {
    const next = nextOf(item, watched)
    if (!next.started) continue
    const entries = item.episodes.map(e => progressOf(e, watched)).filter(e => e !== undefined)
    const at = Math.max(...entries.map(e => e.updatedAt))
    if (at <= Math.max(0, ...entries.map(e => e.dismissedAt ?? 0))) continue
    out.push({ ...next, item, at })
  }
  return out.sort((a, b) => b.at - a.at)
}

/** The version to play: the one it was started in, else the show's language, else the
 *  first; never one on a storage that is away while another is there. */
export function copyToPlay(ep: MediaEpisode, watched: Watched, lang: string | undefined, away: Set<string>): Copy {
  const here = ep.copies.filter(c => !away.has(c.file.storage ?? 'local'))
  const from = here.length ? here : ep.copies
  const entry = progressOf(ep, watched)
  const started = entry && !entry.watched ? from.filter(c => fileProgressIn(c, watched) === entry) : []
  return started.find(c => c.file.lang === entry!.lang) ?? started[0] ?? from.find(c => c.file.lang === lang)
    ?? from.find(c => c.file.lang && c.file.lang !== UNKNOWN_LANG) ?? from[0]
}

/** The language a show was last watched in. */
export function lastLang(item: MediaItem, watched: Watched): string | undefined {
  let last: WatchEntry | undefined
  for (const e of item.episodes) {
    const p = progressOf(e, watched)
    if (p?.lang && (!last || p.updatedAt > last.updatedAt)) last = p
  }
  return last?.lang
}

/** A version whose language its name does not say. */
export const UNKNOWN = 'Unknown'

/** What each version of an episode is called: "VF", "VF · 120 fps", "Unknown". Two
 *  that would read the same say where they are, then which they are. */
export function versionLabels(ep: MediaEpisode, storage: (id: string) => string): string[] {
  const plain = ep.copies.map(({ file }) =>
    [file.lang && file.lang !== UNKNOWN_LANG ? file.lang.toUpperCase() : UNKNOWN, versionName(file)].filter(Boolean).join(' · '))
  const twice = (all: string[], one: string) => all.filter(x => x === one).length > 1
  const placed = plain.map((l, i) => {
    const where = ep.copies[i].file.storage ?? 'local'
    const elsewhere = ep.copies.some((c, j) => plain[j] === l && (c.file.storage ?? 'local') !== where)
    return elsewhere ? `${l} · ${storage(where)}` : l
  })
  const seen = new Map<string, number>()
  return placed.map(l => {
    if (!twice(placed, l)) return l
    const n = (seen.get(l) ?? 0) + 1
    seen.set(l, n)
    return n > 1 ? `${l} ${n}` : l
  })
}

const searchable = new WeakMap<MediaItem, string>()

/** Everything a card can be found by: its names and its files', without accents or case. */
function textOf(item: MediaItem): string {
  let text = searchable.get(item)
  if (text === undefined) {
    const titles = new Set(item.episodes.flatMap(e => e.copies.map(c => c.title)))
    text = [
      item.name,
      ...[...titles].flatMap(t => [t.meta?.original ?? '', t.name ?? '', t.series]),
      ...item.files.map(f => (f.rel ?? f.path).split('/').pop()!),
    ].map(matchKey).join('\n')
    searchable.set(item, text)
  }
  return text
}

/** The cards whose name, original name or file names hold *query*. Those named so come first. */
export function findIn(items: MediaItem[], query: string): MediaItem[] {
  const want = matchKey(query)
  if (!want) return items
  const hits = items.filter(i => textOf(i).includes(want))
  const named = (i: MediaItem) => (matchKey(i.name).startsWith(want) ? 0 : matchKey(i.name).includes(want) ? 1 : 2)
  return hits.sort((a, b) => named(a) - named(b))
}

/** *next* in the order *shown* already has, so that a file found while the page is
 *  open moves nothing; what is new goes last. Cards are matched by their files: a
 *  card's key changes as TMDB says what it is. */
export function keepOrder(next: MediaItem[], shown: MediaItem[]): MediaItem[] {
  if (!shown.length) return next
  const at = new Map(shown.flatMap((item, i) => item.files.map(f => [f.path, i] as const)))
  const places = new Map(next.map(i => [i, Math.min(...i.files.map(f => at.get(f.path) ?? shown.length))]))
  return [...next].sort((a, b) => places.get(a)! - places.get(b)!)
}

/** A top-level folder of a storage, for a private library's Folders shelf. */
export interface FolderCard {
  name: string
  videos: number
  /** How many folders it holds, when it holds no video of its own. */
  folders: number
  /** The card it stands for, when all it holds is one show. */
  item?: MediaItem
  files: DownloadedFile[]
}

/** The folders at the top of one storage, by name. */
export function topFolders(items: MediaItem[]): FolderCard[] {
  const dirs = new Map<string, { files: DownloadedFile[]; items: Set<MediaItem>; subs: Set<string>; own: number }>()
  for (const item of items) {
    for (const file of item.files) {
      const parts = (file.rel ?? file.path).split('/')
      if (parts.length < 2) continue
      const dir = dirs.get(parts[0]) ?? { files: [], items: new Set(), subs: new Set(), own: 0 }
      dir.files.push(file)
      dir.items.add(item)
      if (parts.length > 2) dir.subs.add(parts[1])
      else dir.own++
      dirs.set(parts[0], dir)
    }
  }
  return [...dirs].map(([name, d]) => {
    const [only] = d.items
    const files = d.files.sort((a, b) => natural.compare(a.rel ?? a.path, b.rel ?? b.path))
    return {
      name,
      videos: files.length,
      folders: d.own ? 0 : d.subs.size,
      item: d.items.size === 1 && only.kind === 'show' && only.files.length === files.length ? only : undefined,
      files,
    }
  }).sort((a, b) => natural.compare(a.name, b.name))
}

/** "1 h 12 left", "26 min left". */
export function timeLeft(entry: WatchEntry): string {
  const mins = Math.max(1, Math.round((entry.duration - entry.position) / 60))
  return `${lengthOf(mins * 60)} left`
}

/** "26 min", "1 h 12". */
export function lengthOf(seconds: number): string {
  const mins = Math.max(1, Math.round(seconds / 60))
  return mins < 60 ? `${mins} min` : `${Math.floor(mins / 60)} h ${String(mins % 60).padStart(2, '0')}`
}

export const count = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`

/** The seasons a show has, in order. */
export const seasonsOf = (item: MediaItem): number[] =>
  [...new Set(item.episodes.filter(e => e.number).map(e => e.season))].sort((a, b) => a - b)

/** Under a card's name: how much of a show there is, a film's year and languages, a recording's date. */
export function describe(item: MediaItem, watched: Watched): string {
  const n = item.episodes.length
  const done = isWatched(item, watched)
  if (item.kind === 'show') {
    const seasons = seasonsOf(item).length
    return [seasons > 1 ? count(seasons, 'season') : count(n, item.private ? 'video' : 'episode'), done && 'Watched'].filter(Boolean).join(' · ')
  }
  const [{ file }] = item.episodes[0].copies
  if (n > 1 && item.kind === 'other') return count(n, file.recorded ? 'recording' : 'video')
  const langs = [...new Set(item.files.map(f => f.lang).filter(l => l && l !== UNKNOWN_LANG))].map(l => l.toUpperCase())
  return [
    file.recorded && !(item.kind === 'film' && item.year) ? new Date(file.recorded).toLocaleDateString([], { day: 'numeric', month: 'short', year: 'numeric' }) : item.year,
    done ? 'Watched' : langs.join(', '),
    !item.poster && file.duration && lengthOf(file.duration),
  ].filter(Boolean).join(' · ')
}
