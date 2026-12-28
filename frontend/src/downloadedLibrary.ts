import { useSyncExternalStore } from 'react'
import { onOpen } from './privateMode'
import { setRenamed, watchKey, type Renamed } from './watchState'
import { downloadedPageUrl, getDownloadedLibrary, type DownloadedFile, type DownloadedTitle, type EpisodeDetail } from './api'

// What has been downloaded, held once for the whole app: the watch view reads it
// to prefer a local copy, and the library surfaces render it. A shared store
// rather than a per-caller hook, so several consumers cost one request — and so
// a delete can refresh every surface at once.

let titles: DownloadedTitle[] = []
let loaded = false
let checking = false
let again: ReturnType<typeof setTimeout> | undefined
let inflight: Promise<void> | null = null
const listeners = new Set<() => void>()

const onFocus = () => { void refreshDownloadedLibrary() }
onOpen(() => { void refreshDownloadedLibrary() })

function askAgain(ms: number) {
  clearTimeout(again)
  if (listeners.size) again = setTimeout(() => { void refreshDownloadedLibrary() }, ms)
}

/** The episodes that were listed under another key before (see `Renamed`). */
export function renamedIn(all: DownloadedTitle[]): Renamed[] {
  return all.flatMap(t => t.files.flatMap(f => (f.was ? [{
    was: f.was,
    key: watchKey(t.series, t.season, f.number),
    now: {
      series: t.series, season: t.season, number: f.number,
      page_url: downloadedPageUrl(t.series, t.season),
      seasonEpisodes: Math.max(...t.files.map(x => x.number)),
    },
  }] : [])))
}

/** Refetch the listing. Concurrent callers share the one request in flight. */
export function refreshDownloadedLibrary(): Promise<void> {
  if (inflight) return inflight
  inflight = getDownloadedLibrary()
    .then(next => {
      titles = next.titles
      setRenamed(renamedIn(titles))
      checking = next.checking
      // An empty list means nothing until the disk has been read once.
      loaded = !checking || titles.length > 0
      if (checking) askAgain(2000)
      listeners.forEach(l => l())
    })
    .catch(() => {
      // Server down: keep whatever was listed rather than blanking the view.
      if (!loaded) askAgain(5000)
    })
    .finally(() => { inflight = null })
  return inflight
}

function subscribe(cb: () => void): () => void {
  listeners.add(cb)
  // Downloads land minutes after they are queued and only the server knows
  // when, so returning to the tab is when it is worth looking again.
  if (listeners.size === 1) window.addEventListener('focus', onFocus)
  if (!loaded || (checking && listeners.size === 1)) void refreshDownloadedLibrary()
  return () => {
    listeners.delete(cb)
    if (listeners.size === 0) {
      window.removeEventListener('focus', onFocus)
      clearTimeout(again)
    }
  }
}

export function useDownloadedLibrary(): DownloadedTitle[] {
  return useSyncExternalStore(subscribe, () => titles)
}

/** Whether the listing has answered once with the disk read, so an empty list can be told from one still loading. */
export function useDownloadedLoaded(): boolean {
  return useSyncExternalStore(subscribe, () => loaded)
}

/** Whether the server is still reading the disk: what is listed may miss new files. */
export function useDownloadedChecking(): boolean {
  return useSyncExternalStore(subscribe, () => checking)
}

/** The listing outside React — for callbacks that run after a render, such as
 *  the cast queue picking the next episode. */
export function downloadedSnapshot(): DownloadedTitle[] {
  return titles
}

/**
 * The filename a title is stored under: the name with the characters a
 * filesystem rejects folded to dashes. Mirrors `sanitize_path_component`
 * server-side, and is lossy in the same way — ':' and '/' both become '-'.
 */
export function sanitizeName(name: string): string {
  // eslint-disable-next-line no-control-regex
  return name.replace(/[\u0000-\u001f<>:"/\\|?*]/g, '-').replace(/-{2,}/g, '-').replace(/^[-. ]+|[-. ]+$/g, '').trim()
}

/** Bytes as a short human size — these files run to hundreds of MB or a few GB. */
export function fmtSize(bytes: number): string {
  if (bytes >= 1e12) return `${(bytes / 1e12).toFixed(1)} TB`
  if (bytes >= 1e9) return `${(bytes / 1e9).toFixed(1)} GB`
  if (bytes >= 1e6) return `${Math.round(bytes / 1e6)} MB`
  return `${Math.max(1, Math.round(bytes / 1e3))} KB`
}

/** The downloaded title matching a series+season, by real or on-disk name. */
export function titleFor(
  all: DownloadedTitle[],
  series: string,
  season: number,
): DownloadedTitle | undefined {
  const folder = sanitizeName(series)
  return all.find(
    t => t.season === season && (t.series === series || t.series === folder),
  )
}

/** A web page's downloaded videos, numbered as the page lists them now: it gains
 *  videos, so the number in a file's name is that of the day it was saved. */
export function renumbered(all: DownloadedTitle[], series: string, season: number, episodes: EpisodeDetail[]): DownloadedTitle[] {
  const title = titleFor(all, series, season)
  if (!title) return all
  const nameOf = (file: string) => file.replace(/^.*[/:\\]/, '').replace(/^S\d+E\d+ - /, '').replace(/\.\w+$/, '')
  const numbers = new Map(episodes.map(e => [nameOf(e.filename), e.number]))
  const files = title.files.map(f => ({ ...f, number: numbers.get(nameOf(f.path)) ?? 0 }))
  return all.map(t => (t === title ? { ...t, files } : t))
}

/** The server's language for a file stored without a language folder. */
export const UNKNOWN_LANG = 'other'

/**
 * The stored file for one episode in one language, if there is one.
 *
 * A film is matched on language alone: it is the only file in its title, and
 * its name carries no episode number to match on. A file of unknown language
 * stands in for any language: a site calls the same episode "VF", and treating
 * that as a different version made the copy on disk vanish on switching sites.
 * A slowed copy only plays when *version* asks for it.
 */
export function fileFor(
  all: DownloadedTitle[],
  series: string,
  season: number,
  number: number,
  lang: string,
  version?: Version | null,
): DownloadedFile | undefined {
  const title = titleFor(all, series, season)
  if (!title) return undefined
  const episode = title.files.filter(f => title.is_film || f.number === number)
  // The server lists the version to play first (docs/SPEC-improved-downloads.md, D6.2).
  const inLang = (files: DownloadedFile[]) => files.find(f => f.lang === lang) ?? files.find(f => f.lang === UNKNOWN_LANG)
  const file = inLang(episode.filter(f => !isSlowed(f)))
  if (!version) return file
  return (file && versionsOf(title, file).find(f => sameVersion(f, version)))
    ?? (isSlowed(version) ? inLang(episode.filter(f => sameVersion(f, version))) : undefined) ?? file
}

/** What a version changed from its original, 0 for what it kept. */
export type Version = Pick<DownloadedFile, 'ai_fps' | 'height' | 'speed'>
const sameVersion = (a: Version, b: Version) =>
  (a.ai_fps ?? 0) === (b.ai_fps ?? 0) && (a.height ?? 0) === (b.height ?? 0) && (a.speed ?? 1) === (b.speed ?? 1)
/** Whether a file is a copy played slower than the video (docs/SPEC-slow-motion.md). */
export const isSlowed = (f: Version) => (f.speed ?? 1) < 1

/** The files that are the same video as *file*, itself included: beside each
 *  other, their names differing only by what was changed. */
export function versionsOf(title: DownloadedTitle | undefined, file: DownloadedFile): DownloadedFile[] {
  const stem = stemOf(file)
  return title?.files.filter(f => stemOf(f) === stem) ?? [file]
}

/** Its path without the extension, nor what a version's name adds to it. */
function stemOf(f: DownloadedFile): string {
  const name = f.path.replace(/\.\w+$/, '')
  return changed(f) ? name.replace(/ \([^()]*\)$/, '') : name
}
const changed = (f: Version) => Boolean(f.ai_fps || f.height || isSlowed(f))

/** A title's videos, each once: the version that plays. */
export function videosOf(title: DownloadedTitle): DownloadedFile[] {
  if (!title.files.some(changed)) return title.files
  const seen = new Set<string>()
  return title.files.filter(f => !seen.has(stemOf(f)) && seen.add(stemOf(f)))
}

/** "60 fps, 720p, 0.25×": what a version changed; '' for an original. */
export const versionName = (f: Version): string =>
  [f.ai_fps && `${f.ai_fps} fps`, f.height && `${f.height}p`, isSlowed(f) && `${f.speed}×`].filter(Boolean).join(', ')

/** The version a link opens at, and back; undefined for a title with only originals. */
export const versionParam = (title: DownloadedTitle, file: DownloadedFile): string | undefined =>
  title.files.some(changed) ? `${file.ai_fps ?? 0}x${file.height ?? 0}${isSlowed(file) ? `x${file.speed}` : ''}` : undefined
export function versionOf(param: string | undefined): Version | null {
  const [, fps, height, speed] = /^(\d+)x(\d+)(?:x(0\.\d+))?$/.exec(param ?? '') ?? []
  return fps ? { ai_fps: Number(fps), height: Number(height), ...(speed && { speed: Number(speed) }) } : null
}

/** Whether the watch page, given *file*'s number, language and version, plays that very file. */
export const playsAs = (title: DownloadedTitle, file: DownloadedFile): boolean =>
  fileFor([title], title.series, title.season, file.number, file.lang, versionOf(versionParam(title, file)))?.path === file.path

/** The original of a video on disk: what an improved one is made from. Its own
 *  language first, and a version only when the original is gone, never a slowed one. */
export function originalFor(
  all: DownloadedTitle[], series: string, season: number, number: number, lang: string,
): DownloadedFile | undefined {
  const title = titleFor(all, series, season)
  const files = title?.files.filter(f => (title.is_film || f.number === number) && [lang, UNKNOWN_LANG].includes(f.lang) && !isSlowed(f)) ?? []
  const best = (f: DownloadedFile) => (f.lang === lang ? 0 : 1) + (f.ai_fps || f.height ? 2 : 0)
  return files.sort((a, b) => best(a) - best(b))[0]
}

/** Languages an episode is stored in, for the playlist's downloaded badges.
 *  *current* is the language on screen, which an unknown-language file also
 *  counts as (see `fileFor`). */
export function langsFor(
  title: DownloadedTitle | undefined, number: number, current?: string,
): string[] {
  if (!title) return []
  const langs = title.files
    .filter(f => (title.is_film || f.number === number) && f.lang && !isSlowed(f))
    .map(f => f.lang)
  return current && langs.includes(UNKNOWN_LANG) && !langs.includes(current)
    ? [...langs, current]
    : langs
}
