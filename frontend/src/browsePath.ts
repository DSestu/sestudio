import type { DownloadedFile } from './api'

// Browse-only storages (docs/SPEC-browse-only.md): a folder is a list of names
// from the storage's top, and a file the server lists is played, cast and
// deleted through the same key as any other downloaded file.

/** "Séries/South Park" -> ["Séries", "South Park"]; "" is the top. */
export const segments = (path: string): string[] => path.split('/').filter(Boolean)

export const joinPath = (parent: string, name: string): string => [parent, name].filter(Boolean).join('/')

/** The folder a file sits in: "Séries/SP/s01e01.mkv" -> "Séries/SP". */
export const folderOf = (path: string): string => parentPath(path)

export const parentPath = (path: string): string => segments(path).slice(0, -1).join('/')

/** The breadcrumb after the storage's own label: each folder, with the path that opens it. */
export function crumbsOf(path: string): { name: string; path: string }[] {
  const parts = segments(path)
  return parts.map((name, i) => ({ name, path: parts.slice(0, i + 1).join('/') }))
}

/** What `GET /storages/{id}/browse` lists for a file. */
export interface BrowseFile { name: string; size: number; mtime: number; path: string; kind?: 'audio' }

/** The key a file plays, casts and deletes by: `local` keeps its bare path, any other storage prefixes its id. */
export const mediaKey = (storage: string, path: string): string => (storage === 'local' ? path : `${storage}:${path}`)

/** The file as the rest of the app knows it. */
export function browseFile(storage: string, f: BrowseFile): DownloadedFile {
  return {
    path: mediaKey(storage, f.path),
    rel: f.path,
    storage,
    number: 0,
    title: f.name,
    lang: '',
    size: f.size,
    mtime: f.mtime,
    ...(f.kind && { kind: f.kind }),
  }
}

/** Of a folder's files, the ones a card or a player of videos can show. */
export const videosOf = (files: BrowseFile[]): BrowseFile[] => files.filter(f => f.kind !== 'audio')

/** 95 -> "1:35", 3725 -> "1:02:05": where a half-watched file resumes. */
export function clock(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds))
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const ss = String(s % 60).padStart(2, '0')
  return h ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`
}
