import { useSyncExternalStore } from 'react'
import { type EpisodeDetail, FOLDER_SOURCE, WEB_SOURCE, batchLibrary, deletePrivateWatch, putPrivateWatch, putWatchEntry } from './api'
import type { PlayableEpisode } from './providers'
import { privateOpenNow } from './privateMode'

// Watch-state store: continue-watching positions and watched flags, persisted
// in localStorage. Kept behind this small module so it can later be swapped
// for a server-backed store (cross-device sync) without touching callers.

const STORAGE_KEY = 'sestudio.watch.v1'

/** Fraction of the duration at which an episode counts as watched. */
export const WATCHED_THRESHOLD = 0.9
/** Ignore positions below this (seconds) — accidental opens aren't progress. */
const MIN_POSITION = 30

export interface WatchEntry {
  series: string
  season: number
  number: number
  title: string
  poster_url: string
  page_url: string
  lang: string
  /** Id of the content site page_url belongs to; absent means 'fstream'. */
  source?: string
  position: number
  duration: number
  watched: boolean
  updatedAt: number
  /**
   * Highest episode number in the season, when known. Lets `watching()` tell a
   * finished season from one with episodes left. For a normal 1..N season this
   * is also the episode count, which is what the UI shows as "4 of 20 watched".
   */
  seasonEpisodes?: number
  /**
   * Set when the user dismissed this series from Watching. A watermark rather
   * than a flag: later playback bumps `updatedAt` past it, so the series comes
   * back on its own without anything having to clear this.
   */
  dismissedAt?: number
  /**
   * Set when the user explicitly un-watched this episode. Honoured until
   * playback drops back below WATCHED_THRESHOLD — without it the next progress
   * tick would sit above the threshold and immediately re-mark the episode,
   * undoing the action.
   */
  watchedCleared?: boolean
  /** Played from a private storage: kept in memory and in the private store only. */
  private?: boolean
  /** Set on a folder season's or a web page's entry: its key, so removing it finds it again. */
  file_key?: string
}

export function watchKey(series: string, season: number, number: number): string {
  return `${series}|S${season}|E${number}`
}

/** Per-file key of a browse row or a folder season episode (docs/SPEC-browse-only.md). */
export function fileKey(storage: string, path: string): string {
  return `file|${storage}|${path}`
}

/** The key of an episode whose number moves as its season gains videos: the file
 *  of a folder season, the video's address on a web page (docs/SPEC-open-links.md). */
export function ownKey(e: EpisodeDetail, source: string, isFilm: boolean): string | undefined {
  if (source === FOLDER_SOURCE && e.path) return fileKey(e.storage ?? 'local', e.path)
  if (source === WEB_SOURCE && !isFilm) return `link|${e.embed_urls[WEB_SOURCE]}`
}

/** The key an episode's progress lives under: its own, else series/season/number. */
export function episodeKey(ep: PlayableEpisode): string {
  return (ep.file_key ?? watchKey(ep.series_name, ep.season, ep.number)) + (ep.slowed ? '|slowed' : '')
}

const keyOf = episodeKey

/** Where a file stopped, or undefined if it never played. */
export function fileProgress(storage: string, path: string): WatchEntry | undefined {
  return view[fileKey(storage, path)]
}

type Store = Record<string, WatchEntry>

function load(): Store {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    return raw ? (JSON.parse(raw) as Store) : {}
  } catch {
    return {} // corrupt or unavailable storage degrades to empty
  }
}

let store: Store = load()
const listeners = new Set<() => void>()

/** An episode on disk whose key changed as its folder was read better: a numbered
 *  file that used to count as a film (docs/SPEC-media.md §4). */
export interface Renamed {
  /** The key it had, which its progress may still be under. */
  was: string
  key: string
  now: Pick<WatchEntry, 'series' | 'season' | 'number' | 'page_url' | 'seasonEpisodes'>
}

let renamed: Renamed[] = []
/** What is read: the store, with progress under a former key found under the new
 *  one. The store itself keeps it where it was, until that episode plays again. */
let view: Store = store

function look(): Store {
  if (!renamed.length) return store
  const out = { ...store }
  for (const { was, key, now } of renamed) {
    const old = store[was]
    if (!old) continue
    delete out[was]
    if (!out[key]) out[key] = { ...old, ...now }
  }
  return out
}

/** Tell the store which episodes on disk had another key. */
export function setRenamed(next: Renamed[]): void {
  if (!next.length && !renamed.length) return
  renamed = next
  view = look()
  listeners.forEach(l => l())
}

function persist() {
  view = look()
  // Memory-only while private mode is open (SPEC-private-mode §3.6).
  // Private entries never reach it, even if a snapshot lands before the lock state is known.
  if (!privateOpenNow()) try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(
      Object.fromEntries(Object.entries(store).filter(([, e]) => !e.private))))
  } catch {
    // quota/unavailable — keep the in-memory state working
  }
  listeners.forEach(l => l())
}

function subscribe(cb: () => void): () => void {
  listeners.add(cb)
  return () => { listeners.delete(cb) }
}

/** React hook: re-renders when any watch-state changes. */
export function useWatchState(): Store {
  return useSyncExternalStore(subscribe, () => view)
}

/** The same outside React. */
export const watchSnapshot = (): Store => view

export function getProgress(ep: PlayableEpisode): WatchEntry | undefined {
  return view[keyOf(ep)]
}

/** How far apart the lengths of one episode's sources can be: past it, the
 *  progress is another video's, saved under this one by an older version. */
const SAME_LENGTH = 0.1

/** Saved position worth resuming from in a video *length* seconds long, or null
 *  (watched, near its end, or saved from a video of another length). */
export function resumePointFor(ep: PlayableEpisode, length?: number | null): number | null {
  const saved = getProgress(ep)
  if (!saved || saved.watched || !(saved.duration > 0)) return null
  const real = length || saved.duration
  if (Math.abs(saved.duration - real) > real * SAME_LENGTH) return null
  return saved.position < real * 0.95 ? saved.position : null
}

/** The identity fields every write carries, so the two writers can't drift. */
function identity(ep: PlayableEpisode, prev?: WatchEntry) {
  return {
    series: ep.series_name,
    season: ep.season,
    number: ep.number,
    title: ep.title,
    poster_url: ep.poster_url,
    page_url: ep.page_url,
    lang: ep.lang,
    source: ep.source,
    // A caller without the playlist to hand shouldn't erase what we already know.
    seasonEpisodes: ep.seasonEpisodes ?? prev?.seasonEpisodes,
    dismissedAt: prev?.dismissedAt,
    private: ep.private || prev?.private || undefined,
    file_key: ep.file_key,
  }
}

function commit(key: string, entry: WatchEntry): void {
  store = { ...store, [key]: entry }
  persist()
  void (entry.private ? putPrivateWatch : putWatchEntry)(key, entry).catch(() => {})
}

/**
 * Record playback progress for an episode. Positions under MIN_POSITION are
 * ignored; crossing WATCHED_THRESHOLD marks the episode watched, unless the user
 * has explicitly un-watched it and playback hasn't returned below the threshold.
 */
export function saveProgress(ep: PlayableEpisode, position: number, duration: number): void {
  if (ep.slowed || !isFinite(position) || position < MIN_POSITION) return
  const key = keyOf(ep)
  const prev = view[key]
  const atEnd = duration > 0 && position / duration >= WATCHED_THRESHOLD
  // Hold an explicit un-watch while playback is still past the threshold; once
  // it drops below, normal auto-marking resumes.
  const holdCleared = (prev?.watchedCleared ?? false) && atEnd
  commit(key, {
    ...identity(ep, prev),
    position,
    duration,
    watched: holdCleared ? false : (prev?.watched ?? false) || atEnd,
    watchedCleared: holdCleared || undefined,
    updatedAt: Date.now(),
  })
}

/**
 * Mark an episode watched or un-watched. Un-watching rewinds to the start, since
 * the point of it is to offer the episode up again.
 */
export function setWatched(ep: PlayableEpisode, watched: boolean): void {
  if (ep.slowed) return
  const key = keyOf(ep)
  const prev = view[key]
  const duration = prev?.duration ?? 0
  commit(key, {
    ...identity(ep, prev),
    position: watched ? duration : 0,
    duration,
    watched,
    watchedCleared: watched ? undefined : true,
    updatedAt: Date.now(),
  })
}

/** Replace the whole store from a server snapshot (startup hydration, #24). */
export function hydrateWatch(snapshot: Store): void {
  store = snapshot
  persist()
}

/**
 * Drops series from the Watching list until there is new activity on them, in one
 * request. The time is compared against each one's newest `updatedAt`, which is
 * kept as it was: later playback brings the series back.
 */
export async function dismissMany(series: { series: string; season: number }[]): Promise<void> {
  if (!series.length) return
  const wanted = new Set(series.map(s => `${s.series}|S${s.season}`))
  const now = Date.now()
  const previous = store

  const next = { ...store }
  const writes: { key: string; entry: WatchEntry }[] = []
  const privateWrites: Promise<void>[] = []
  for (const [key, entry] of Object.entries(view)) {
    if (!wanted.has(`${entry.series}|S${entry.season}`)) continue
    const updated = { ...entry, dismissedAt: now }
    next[key] = updated
    if (entry.private) privateWrites.push(putPrivateWatch(key, updated))
    else writes.push({ key, entry: updated })
  }
  store = next
  persist()

  try {
    await Promise.all(privateWrites)
    await batchLibrary({ watch_put: writes })
  } catch (err) {
    store = previous
    persist()
    throw err
  }
}

/**
 * Runs *change*, and returns what puts back every record it wrote. Each is taken out
 * before its former value goes in: the server keeps the newest of two, and this one is older.
 */
export async function undoable(change: () => void | Promise<void>): Promise<() => Promise<void>> {
  const before = store
  const done = change()
  const keys = Object.keys(store).filter(k => store[k] !== before[k])
  const hidden = (k: string) => (before[k] ?? store[k]).private
  const secret = keys.filter(hidden), open = keys.filter(k => !hidden(k))
  await done
  return async () => {
    const next = { ...store }
    for (const k of keys) {
      if (before[k]) next[k] = before[k]
      else delete next[k]
    }
    store = next
    persist()
    await Promise.all(secret.map(async k => {
      await deletePrivateWatch(k)
      if (before[k]) await putPrivateWatch(k, before[k])
    }))
    if (open.length) await batchLibrary({
      watch_delete: open,
      watch_put: open.flatMap(key => (before[key] ? [{ key, entry: before[key] }] : [])),
    })
  }
}

/** One series (or film) the user is working through. Derived, never stored. */
export interface WatchingItem {
  series: string
  season: number
  poster_url: string
  page_url: string
  lang: string
  /** Id of the content site page_url belongs to; absent means 'fstream'. */
  source?: string
  /** The episode to resume or start next. `title` is empty for a fresh episode,
   *  whose name isn't known until the season is opened. */
  resume: { number: number; title: string; position: number; duration: number }
  /** True when `resume` is an episode not yet started, rather than a partial one. */
  isNextUp: boolean
  /** The key of the file to resume, when its progress is kept under one. */
  file_key?: string
  /** The key of the file watched last, when the next one is what is offered. */
  after_key?: string
  /** Episodes of this series marked watched, for the "4 of 20 watched" line. */
  watchedCount: number
  /** Season length when known, the denominator of that same line. */
  seasonEpisodes?: number
  updatedAt: number
}

/**
 * The Watching list: one entry per series, resolved to whatever the user should
 * play next. Replaces the old continueWatching/nextUp split, which showed the
 * same series twice and duplicated a poster per in-progress episode.
 *
 * Per series, looking only at the most recently touched episode:
 *   dismissed (updatedAt <= dismissedAt) → omitted
 *   not watched                          → resume it
 *   watched, and a next episode exists   → offer the next one (isNextUp)
 *   watched, season finished or a film    → omitted
 *
 * "A next episode exists" is unknowable without `seasonEpisodes`, so when it is
 * absent we offer the next number anyway — the old behaviour, now the fallback
 * rather than the rule.
 */
export function watching(state: Store = view): WatchingItem[] {
  const groups = new Map<string, WatchEntry[]>()
  for (const entry of Object.values(state)) {
    // Two folders of audio, or one and a film, can share a name.
    const key = entry.source === 'listen' ? entry.page_url : `${entry.series}|S${entry.season}`
    const group = groups.get(key)
    if (group) group.push(entry)
    else groups.set(key, [entry])
  }

  const items: WatchingItem[] = []
  for (const entries of groups.values()) {
    const latest = entries.reduce((a, b) => (b.updatedAt > a.updatedAt ? b : a))
    const dismissedAt = Math.max(0, ...entries.map(e => e.dismissedAt ?? 0))
    if (latest.updatedAt <= dismissedAt) continue

    const common = {
      series: latest.series,
      season: latest.season,
      poster_url: latest.poster_url,
      page_url: latest.page_url,
      lang: latest.lang,
      source: latest.source,
      watchedCount: entries.filter(e => e.watched).length,
      file_key: latest.watched ? undefined : latest.file_key,
      after_key: latest.watched ? latest.file_key : undefined,
      seasonEpisodes: latest.seasonEpisodes,
      updatedAt: latest.updatedAt,
    }

    if (!latest.watched) {
      items.push({
        ...common,
        resume: {
          number: latest.number,
          title: latest.title,
          position: latest.position,
          duration: latest.duration,
        },
        isNextUp: false,
      })
      continue
    }

    if (latest.season === 0) continue // a film has no next episode
    const next = latest.number + 1
    if (latest.seasonEpisodes !== undefined && next > latest.seasonEpisodes) continue
    items.push({
      ...common,
      resume: { number: next, title: '', position: 0, duration: 0 },
      isNextUp: true,
    })
  }

  return items.sort((a, b) => b.updatedAt - a.updatedAt)
}
