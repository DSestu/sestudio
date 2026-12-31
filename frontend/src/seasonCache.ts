import type { DownloadedTitle, EpisodeDetail, SeasonDetail } from './api'
import { DOWNLOADED_SOURCE, FOLDER_SOURCE, getSeason } from './api'
import { downloadedSnapshot, refreshDownloadedLibrary } from './downloadedLibrary'
import { folderSeason } from './folderOrder'

// A season page is fetched from a content site and is slow. The playlist loads
// a season when it is opened, and switching to it afterwards asks for the same
// page again, so the answer is kept for a few minutes: the switch is then
// instant. Failures are never kept.

const TTL_MS = 5 * 60 * 1000
const cache = new Map<string, { at: number; promise: Promise<SeasonDetail> }>()

export function getSeasonCached(url: string, lang: string, source?: string): Promise<SeasonDetail> {
  if (source === DOWNLOADED_SOURCE) return downloadedSeason(url, lang)
  if (source === FOLDER_SOURCE) return folderSeason(url, lang)
  const key = `${source ?? ''}|${url}|${lang}`
  const hit = cache.get(key)
  if (hit && Date.now() - hit.at < TTL_MS) return hit.promise
  const promise = getSeason(url, lang, source)
  cache.set(key, { at: Date.now(), promise })
  promise.catch(() => { if (cache.get(key)?.promise === promise) cache.delete(key) })
  return promise
}

/**
 * A title held only on disk, built from the library listing the client already
 * has. Asking the server instead made it list every storage again (a fresh scan
 * of the download folder) before the watch page could draw anything. The
 * listing is read once more when the title is not in it (a deep link opened
 * before the listing loaded, or a file that just landed); the server's answer
 * stays the last resort, and its 404 the message for a title gone from disk.
 */
async function downloadedSeason(url: string, lang: string): Promise<SeasonDetail> {
  const [series, season = '0'] = url.replace(/^downloaded:/, '').split('|')
  const find = () => downloadedSnapshot().find(
    t => t.kind !== 'audio' && t.series === series && t.season === Number(season),
  )
  let title = find()
  if (!title) {
    await refreshDownloadedLibrary()
    title = find()
  }
  return title ? seasonFromFiles(title) : getSeason(url, lang, DOWNLOADED_SOURCE)
}

/** The files saved from one of these pages, as a season: what still plays when no
 *  site answers. Null when none of them was downloaded. */
export async function seasonOnDisk(urls: string[]): Promise<{ url: string; detail: SeasonDetail } | null> {
  const find = () => downloadedSnapshot().find(
    t => t.kind !== 'audio' && t.page_url && urls.includes(t.page_url),
  )
  let title = find()
  if (!title) {
    await refreshDownloadedLibrary()
    title = find()
  }
  return title ? { url: title.page_url, detail: seasonFromFiles(title) } : null
}

/** Same payload as the server's `/downloaded/season`: one episode per number,
 *  carrying every language it is stored in, and no embeds to resolve. */
export function seasonFromFiles(title: DownloadedTitle): SeasonDetail {
  const episodes = new Map<number, EpisodeDetail & { langs: string[] }>()
  for (const file of title.files) {
    let ep = episodes.get(file.number)
    if (!ep) {
      ep = {
        number: file.number,
        title: file.title,
        filename: file.path.split('/').pop() ?? file.path,
        providers: [],
        embed_urls: {},
        langs: [],
      }
      episodes.set(file.number, ep)
    }
    if (file.lang && !ep.langs.includes(file.lang)) ep.langs.push(file.lang)
  }
  return {
    season: title.season,
    is_film: title.is_film,
    available_langs: title.langs,
    source: DOWNLOADED_SOURCE,
    provider_order: [],
    episodes: [...episodes.values()].sort((a, b) => a.number - b.number),
  }
}

/** Forget everything (tests). */
export function clearSeasonCache(): void {
  cache.clear()
}
