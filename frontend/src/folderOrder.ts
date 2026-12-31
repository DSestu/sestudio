import { FOLDER_SOURCE, browseFolder, folderLengths, getSeason, parseFolderUrl, type SeasonDetail } from './api'
import { browseFile, mediaKey } from './browsePath'
import { downloadedSnapshot, refreshDownloadedLibrary } from './downloadedLibrary'
import { NO_TITLE, rowsIn, sortRows } from './mediaFiles'
import { itemsOf } from './mediaItems'

/**
 * A folder as a season, numbered in the order its address names. The rows are the
 * ones Media lists, sorted by the same rule, so what is next here is the row below there.
 * With no order in the address, as the server lists it: by file name.
 */
export async function folderSeason(url: string, lang: string): Promise<SeasonDetail> {
  const detail = await getSeason(url, lang, FOLDER_SOURCE)
  const { storage, path, order } = parseFolderUrl(url)
  if (!order) return detail
  // A page opened by its address can be here before the library is.
  if (!downloadedSnapshot().length) await refreshDownloadedLibrary().catch(() => {})
  const titles = downloadedSnapshot()
  const listed = new Map(titles.flatMap(title => title.files.map(file => [file.path, { title, file }] as const)))
  const keyOf = (rel = '') => mediaKey(storage, rel)
  // A storage opened folder by folder is not in the library: its dates and sizes are asked for.
  const found = detail.episodes.every(e => listed.has(keyOf(e.path)))
    ? [] : await browseFolder(storage, path).then(f => f.files, () => [])
  const sizes = new Map(found.map(f => [f.path, f]))
  const files = detail.episodes.map(e => listed.get(keyOf(e.path)) ?? {
    title: NO_TITLE,
    file: browseFile(storage, sizes.get(e.path!) ?? { name: e.filename, size: 0, mtime: 0, path: e.path! }),
  })
  // Lengths not read yet put their files last, by name.
  const lengths = order.by === 'length' && files.some(c => c.file.duration === undefined)
    ? await folderLengths(storage, path).then(l => l.lengths, () => ({})) : {}
  const seconds = new Map(Object.entries<number>(lengths).map(([rel, s]) => [keyOf(rel), s]))
  const rows = sortRows(rowsIn({ folders: new Map(), files }, {
    itemOf: new Map(itemsOf(titles).flatMap(i => i.files.map(f => [f.path, i] as const))),
    watched: {},
    secondsOf: f => f.duration ?? seconds.get(f.path),
  }), order)
  const episodeOf = new Map(detail.episodes.map(e => [keyOf(e.path), e]))
  return { ...detail, episodes: rows.map((r, i) => ({ ...episodeOf.get(r.key)!, number: i + 1 })) }
}
