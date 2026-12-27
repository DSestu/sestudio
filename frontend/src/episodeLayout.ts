import { useSyncExternalStore } from 'react'

// How the watch page's episode list looks (docs/SPEC-episode-frames.md). Kept in
// this browser only: a phone and a PC each have their own.

const STORAGE_KEY = 'sestudio.episodeLayout.v1'
export const EPISODE_LAYOUTS = ['list', 'rows', 'cinema', 'grid'] as const
export type EpisodeLayout = (typeof EPISODE_LAYOUTS)[number]

export function readEpisodeLayout(): EpisodeLayout {
  try {
    const kept = localStorage.getItem(STORAGE_KEY)
    return EPISODE_LAYOUTS.find(l => l === kept) ?? 'list'
  } catch {
    return 'list'
  }
}

let layout = readEpisodeLayout()
const listeners = new Set<() => void>()

export function setEpisodeLayout(next: EpisodeLayout): void {
  layout = next
  try {
    localStorage.setItem(STORAGE_KEY, next)
  } catch {
    // ignore
  }
  listeners.forEach(l => l())
}

export function useEpisodeLayout(): EpisodeLayout {
  return useSyncExternalStore(
    cb => { listeners.add(cb); return () => listeners.delete(cb) },
    () => layout,
  )
}

/** What an episode's picture is made from: its file on disk, which can go through
 *  its frames; TMDB's picture; or neither, and the show's artwork stands in. */
export type EpisodeSource = { path: string } | { still: string } | null

/** *file*: the one on disk, *still*: TMDB's picture of the episode. */
export function episodeSource(file: { path: string; kind?: 'audio' } | undefined, still: string | undefined): EpisodeSource {
  if (file) return file.kind === 'audio' ? null : { path: file.path }
  return still ? { still } : null
}
