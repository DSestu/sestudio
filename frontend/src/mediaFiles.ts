import type { DownloadedFile } from './api'
import type { FolderNode } from './downloadedFolders'
import { count, fileProgressIn, type Copy, type MediaItem } from './mediaItems'
import { matchKey } from './topMatch'
import { parentOf, relOf } from './transfers'
import type { WatchEntry } from './watchState'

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
}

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
  }
}

const manyItems = (copies: Copy[], reading: Reading) =>
  new Set(copies.map(c => reading.itemOf.get(c.file.path)?.key)).size > 1

/** What is in one folder. */
export const rowsIn = (node: FolderNode, reading: Reading): FileRow[] => {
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

/** "1:34", "0:23". */
export function clockOf(seconds: number): string {
  const min = Math.max(1, Math.round(seconds / 60))
  return `${Math.floor(min / 60)}:${String(min % 60).padStart(2, '0')}`
}
