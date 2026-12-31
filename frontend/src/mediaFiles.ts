import type { DownloadedFile, DownloadedTitle } from './api'
import { UNKNOWN_LANG, versionName } from './downloadedLibrary'
import type { FolderNode } from './downloadedFolders'
import { count, fileProgressIn, progressOf, type Copy, type MediaItem } from './mediaItems'
import { matchKey } from './topMatch'
import { parentOf, relOf } from './transfers'
import { fileKey, type WatchEntry } from './watchState'

// Media's Files mode, as rules (docs/SPEC-media.md §7): what a row says of a file
// or a folder, which rows a view holds, and the five orders they can be in.

export type SortBy = 'name' | 'added' | 'size' | 'length' | 'watched'
export interface FileSort {
  by: SortBy
  /** Chosen a second time: the other way round. */
  flip: boolean
}

export const FILE_SORTS: { by: SortBy; label: string; first: string; flipped: string }[] = [
  { by: 'name', label: 'Name', first: 'A to Z, episode 2 before 10', flipped: 'Z to A' },
  { by: 'added', label: 'Date added', first: 'Newest first', flipped: 'Oldest first' },
  { by: 'size', label: 'Size', first: 'Largest first', flipped: 'Smallest first' },
  { by: 'length', label: 'Length', first: 'Longest first', flipped: 'Shortest first' },
  { by: 'watched', label: 'Last watched', first: 'Oldest first, to clean up', flipped: 'Latest first' },
]

/** *next* chosen while *now* is on. */
export const chooseSort = (now: FileSort, next: SortBy): FileSort => ({ by: next, flip: now.by === next && !now.flip })
/** Whether the first row holds the greatest value: the way the arrow points. */
export const downwards = ({ by, flip }: FileSort): boolean => (by === 'name' || by === 'watched') === flip

/** One line of the list: a file, or a folder and all that is in it. */
export interface FileRow {
  key: string
  name: string
  /** One of several versions: only its file's name tells it from the others. */
  version?: boolean
  /** Under the name: the file's own name, or what the folder holds. */
  detail: string
  /** Where it opens; undefined for a file. */
  folder?: string
  copies: Copy[]
  /** What it is, when it is one thing. */
  item?: MediaItem
  size: number
  mtime: number
  /** Seconds, of everything in it; undefined while none is known. */
  length?: number
  /** When it was last watched, of everything in it. */
  watchedAt?: number
  /** How many of its files are watched. */
  done: number
  /** A file under way. */
  entry?: WatchEntry
  /** What a folder's card shows, three pictures at most. */
  pictures?: Picture[]
}

/** A title's poster, or a frame of a file. */
export type Picture = { poster: string } | { path: string }

/** What the rows are read with. */
export interface Reading {
  itemOf: Map<string, MediaItem>
  watched: Record<string, WatchEntry>
  /** A file's seconds, when they are known. */
  secondsOf: (file: DownloadedFile) => number | undefined
}

const natural = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' })
const fileName = (f: DownloadedFile) => relOf(f).split('/').pop()!

/** What a file is called: its film, or its episode, with the show's name when the rows are of several. */
export function nameOfFile({ title, file }: Copy, item: MediaItem | undefined, several: boolean): string {
  if (!item) return fileName(file).replace(/\.[^.]+$/, '')
  if (item.kind === 'film') return file.disc ? `${item.name} · part ${file.disc}` : item.name
  if (file.recorded) {
    const day = new Date(file.recorded).toLocaleDateString([], { day: 'numeric', month: 'short', year: 'numeric' })
    return `${item.name} · ${day}`
  }
  if (!file.number) return file.title || fileName(file)
  const code = title.season ? `S${title.season} E${file.number}` : `E${file.number}`
  if (several) return `${item.name} · ${code}`
  // A file named by its show and its number alone says nothing more.
  const own = file.title.toLowerCase().replace(item.name.toLowerCase(), '')
  return !/^[\s._-]*(?:e|ep|episode|épisode)?[\s._-]*\d*$/i.test(own) ? `${code} · ${file.title}` : code
}

export function fileRow(copy: Copy, reading: Reading, several: boolean): FileRow {
  const { file } = copy
  const item = reading.itemOf.get(file.path)
  const entry = fileProgressIn(copy, reading.watched)
  return {
    key: file.path,
    name: nameOfFile(copy, item, several),
    detail: fileName(file),
    copies: [copy],
    item,
    size: file.size,
    mtime: file.mtime,
    length: reading.secondsOf(file) || undefined,
    watchedAt: entry?.updatedAt,
    done: entry?.watched ? 1 : 0,
    entry,
  }
}

/** The posters of three titles, in name order, then frames of its other files. One
 *  title is its poster and a single, wide frame (§7, Cards). */
function picturesOf(copies: Copy[], items: Set<MediaItem | undefined>, itemOf: Reading['itemOf']): Picture[] {
  const posterOf = (i: MediaItem | undefined) => (i && !i.private && i.poster) || ''
  const posters = [...new Set([...items].filter(i => posterOf(i)).sort((a, b) => natural.compare(a!.name, b!.name)).map(posterOf))].slice(0, 3)
  const others = copies.filter(c => !posters.includes(posterOf(itemOf.get(c.file.path))))
  const room = items.size === 1 && posters.length ? 1 : 3 - posters.length
  return [...posters.map(poster => ({ poster })), ...(others.length ? others : copies).filter(c => c.file.kind !== 'audio').slice(0, room).map(c => ({ path: c.file.path }))]
}

/** Whether files stand as 2:3 posters: when most are films, and one of them has a poster. */
export const asPosters = (files: FileRow[]): boolean =>
  files.filter(r => r.item?.kind === 'film').length * 2 > files.length && files.some(r => r.item?.poster)

/** Every file under a folder. */
export const copiesIn = (node: FolderNode): Copy[] => [...node.files, ...[...node.folders.values()].flatMap(copiesIn)]

/** "133 episodes", "3 films", "749 files". */
function holds(copies: Copy[], items: Set<MediaItem | undefined>): string {
  const [only] = items
  if (items.size === 1 && only?.kind === 'show' && only.files.length === copies.length && only.episodes.length === copies.length) return count(copies.length, 'episode')
  if (items.size === copies.length && [...items].every(i => i?.kind === 'film')) return count(copies.length, 'film')
  return count(copies.length, 'file')
}

export function folderRow(node: FolderNode, reading: Reading): FileRow {
  const copies = copiesIn(node)
  const items = new Set(copies.map(c => reading.itemOf.get(c.file.path)))
  let mtime = 0, done = 0
  let length: number | undefined, watchedAt: number | undefined
  for (const c of copies) {
    mtime = Math.max(mtime, c.file.mtime)
    const s = reading.secondsOf(c.file)
    if (s) length = (length ?? 0) + s
    const e = fileProgressIn(c, reading.watched)
    if (!e) continue
    if (e.watched) done++
    watchedAt = Math.max(watchedAt ?? 0, e.updatedAt)
  }
  // A folder named after what is in it is shown by it: "Matrix", with its three films.
  const named = matchKey(node.name)
  const [first] = items
  const one = items.size === 1 || (named && [...items].every(i => i && matchKey(i.name).includes(named)))
  return {
    key: `folder|${node.path}`, name: node.name, detail: holds(copies, items), folder: node.path, copies,
    item: one ? first : undefined, size: node.size, mtime, length, watchedAt, done,
    pictures: picturesOf(copies, items, reading.itemOf),
  }
}

const manyItems = (copies: Copy[], reading: Reading) =>
  new Set(copies.map(c => reading.itemOf.get(c.file.path)?.key)).size > 1

/** What a file nobody listed as a title stands in: one of a storage opened folder by folder. */
export const NO_TITLE = { key: '', series: '', season: 0, is_film: true, langs: [], files: [] } as unknown as DownloadedTitle

/** What is in one folder. */
export const rowsIn = (node: Pick<FolderNode, 'folders' | 'files'>, reading: Reading): FileRow[] => {
  const several = manyItems(node.files, reading)
  return [
    ...[...node.folders.values()].map(f => folderRow(f, reading)),
    ...node.files.map(l => fileRow(l, reading, several)),
  ]
}

/** What *query* names under a folder, however deep: its folders, and its files by title or file name. */
export function rowsFound(node: FolderNode, reading: Reading, query: string): FileRow[] {
  const want = matchKey(query)
  const rows: FileRow[] = []
  const walk = (at: FolderNode) => {
    for (const f of at.folders.values()) {
      if (matchKey(f.name).includes(want)) rows.push(folderRow(f, reading))
      walk(f)
    }
    for (const l of at.files) {
      const item = reading.itemOf.get(l.file.path)
      if (matchKey(`${item?.name ?? ''} ${l.title.meta?.original ?? ''}`).includes(want) || matchKey(fileName(l.file)).includes(want)) {
        rows.push(fileRow(l, reading, true))
      }
    }
  }
  walk(node)
  return rows
}

/** Every file of a view, on its own. */
export const flatRows = (copies: Copy[], reading: Reading): FileRow[] => copies.map(c => fileRow(c, reading, true))

/** What nobody could name: one row for each thing, whatever number of files it is in.
 *  One in several files opens the folder *folderOf* its first. */
export function unknownRows(items: MediaItem[], reading: Reading, folderOf = (f: DownloadedFile) => parentOf(relOf(f))): FileRow[] {
  return items
    .filter(i => !i.private && i.episodes.every(e => e.copies.every(c => !c.title.meta && !c.file.recorded)))
    .map(item => {
      const copies = item.episodes.flatMap(e => e.copies)
      if (copies.length === 1) return fileRow(copies[0], reading, true)
      const node: FolderNode = { name: item.name, path: '', folders: new Map(), files: copies, count: copies.length, size: item.size }
      return { ...folderRow(node, reading), key: `item|${item.key}`, item, folder: folderOf(copies[0].file) }
    })
}

/** Two files are versions of one another when their lengths are this close: files
 *  numbered wrongly share a number, not a length. */
const SAME_LENGTH = 1.05

/** The files of one episode or film that are versions of one another, the largest
 *  first. One whose length nobody knows is in none. */
function versionsIn(copies: Copy[], secondsOf: Reading['secondsOf']): Copy[][] {
  const timed = copies.flatMap(c => {
    const s = secondsOf(c.file)
    return s ? [{ c, s }] : []
  }).sort((a, b) => a.s - b.s)
  const groups: (typeof timed)[] = []
  for (const one of timed) {
    const group = groups.at(-1)
    if (group && one.s <= group[0].s * SAME_LENGTH) group.push(one)
    else groups.push([one])
  }
  return groups.filter(g => g.length > 1).map(g => g.map(t => t.c).sort((a, b) => b.file.size - a.file.size))
}

/** What is there in more than one version: a row per file, those of one thing together,
 *  ordered as a whole, and where they are when it is not in one place. *extra* is the
 *  room taken past the largest of each. */
export function extraRows(items: MediaItem[], reading: Reading, sort: FileSort, placeOf = (id: string) => id): { rows: FileRow[]; extra: number } {
  const rowsOf = new Map<string, FileRow[]>()
  const groups: FileRow[] = []
  let extra = 0
  for (const item of items) {
    for (const ep of item.episodes) {
      if (ep.copies.length < 2) continue
      versionsIn(ep.copies, reading.secondsOf).forEach((copies, i) => {
        const apart = new Set(copies.map(c => c.file.storage ?? 'local')).size > 1
        const alike = new Set(copies.map(c => fileName(c.file))).size < copies.length
        const rows = copies.map(c => {
          const row = fileRow(c, reading, true)
          const lang = c.file.lang && c.file.lang !== UNKNOWN_LANG && c.file.lang.toUpperCase()
          return {
            ...row,
            version: true,
            name: [row.name, lang, versionName(c.file)].filter(Boolean).join(' · '),
            detail: [apart && placeOf(c.file.storage ?? 'local'), alike && parentOf(relOf(c.file)), row.detail].filter(Boolean).join(' · '),
          }
        })
        const key = `${item.key}|${ep.key}|${i}`
        const past = copies.slice(1).reduce((n, c) => n + c.file.size, 0)
        extra += past
        rowsOf.set(key, rows)
        groups.push({
          ...rows[0], key, name: nameOfFile(copies[0], item, true), copies, size: past,
          mtime: Math.max(...rows.map(r => r.mtime)),
          watchedAt: rows.reduce<number | undefined>((at, r) => (r.watchedAt ? Math.max(at ?? 0, r.watchedAt) : at), undefined),
        })
      })
    }
  }
  return { rows: sortRows(groups, sort).flatMap(g => rowsOf.get(g.key)!), extra }
}

/** One thing some files are of, in the summary before they are deleted. */
export interface Going {
  key: string
  name: string
  poster: string
  /** A file of it, for its still. */
  first: DownloadedFile
  size: number
  says: string
  warns?: string
}

/** What deleting *files* takes away, the largest first: a line per title, with what is not watched yet. */
export function whatGoes(files: DownloadedFile[], items: MediaItem[], watched: Record<string, WatchEntry>): Going[] {
  const going = new Set(files.map(f => f.path))
  const named = new Set<string>()
  const lines: Going[] = []
  for (const item of items) {
    const episodes = item.episodes.filter(e => e.copies.some(c => going.has(c.file.path)))
    if (!episodes.length) continue
    const its = episodes.flatMap(e => e.copies.map(c => c.file)).filter(f => going.has(f.path))
    its.forEach(f => named.add(f.path))
    const seen = episodes.filter(e => progressOf(e, watched)?.watched).length
    const whole = episodes.filter(e => e.copies.length > 1 && e.copies.every(c => going.has(c.file.path))).length
    lines.push({
      key: item.key, name: item.name, poster: item.poster, first: its[0], size: its.reduce((n, f) => n + f.size, 0),
      says: `${its.length > 1 ? count(its.length, 'file') : fileName(its[0])} · ${episodes.length > 1 ? `${seen} of ${episodes.length} watched` : seen ? 'Watched' : 'Not watched yet'}`,
      // Clearing out versions is meant to leave one; a show that goes as a whole is no surprise.
      warns: !whole ? undefined : item.kind === 'film' ? 'No version of it is left'
        : its.length < item.files.length ? `No version is left of ${count(whole, 'episode')}` : undefined,
    })
  }
  // A folder that is never scanned has no titles: each file says for itself.
  for (const f of files) {
    if (named.has(f.path)) continue
    const entry = watched[fileKey(f.storage ?? 'local', relOf(f))]
    lines.push({ key: f.path, name: f.title, poster: '', first: f, size: f.size, says: entry?.watched ? 'Watched' : 'Not watched yet' })
  }
  return lines.sort((a, b) => b.size - a.size)
}

/** The rows in an order. Folders stay above files; what has no value is last, both ways round. */
export function sortRows(rows: FileRow[], sort: FileSort): FileRow[] {
  const value = (r: FileRow): number | undefined =>
    sort.by === 'added' ? r.mtime : sort.by === 'size' ? r.size : sort.by === 'length' ? r.length : r.watchedAt
  const way = downwards(sort) ? -1 : 1
  return [...rows].sort((a, b) => {
    if ((a.folder === undefined) !== (b.folder === undefined)) return a.folder === undefined ? 1 : -1
    if (sort.by !== 'name') {
      const x = value(a), y = value(b)
      if (x === undefined || y === undefined) {
        if (x !== y) return x === undefined ? 1 : -1
      } else if (x !== y) return (x - y) * way
      return natural.compare(a.name, b.name)
    }
    return natural.compare(a.name, b.name) * way || natural.compare(a.detail, b.detail)
  })
}

/** "26 Dec 2026", of a file's date in seconds. */
export const dayOf = (mtime: number) => new Date(mtime * 1000).toLocaleDateString([], { day: '2-digit', month: 'short', year: 'numeric' })

/** "1:34", "0:23". */
export function clockOf(seconds: number): string {
  const min = Math.max(1, Math.round(seconds / 60))
  return `${Math.floor(min / 60)}:${String(min % 60).padStart(2, '0')}`
}
