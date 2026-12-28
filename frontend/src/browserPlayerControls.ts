import { useSyncExternalStore } from 'react'
import type { PlayMode } from './api'

// Bridges the in-browser player's controls to surfaces that live outside the
// watch view — namely the mini-player (issue #20), which needs play/pause and
// the paused state but doesn't own the player instance. VideoPane registers
// itself here while mounted.

export interface BrowserPlayerControls {
  /** How the video plays: as it is, re-encoded by the server, or with AI frames. */
  mode: PlayMode
  isPaused: boolean
  /** A broadcast, which nothing slows down. */
  live: boolean
  /** The light round the picture: on while AI frames are on screen, `jumped`
   *  while a jump put it out, `behind` once the GPU no longer keeps up. */
  light: { on: boolean; jumped: boolean; behind: boolean }
  playPause: () => void
  /** Seek to a position (seconds) and resume — used to hand a stopped cast's
   *  timestamp back to the local player. */
  resumeAt: (seconds: number) => void
  /** Where it plays now, in seconds. */
  position: () => number
  /** Seconds buffered past that. */
  bufferedAhead: () => number
  /** Whether it is stalled, waiting for data. */
  waiting: () => boolean
  /** The height playing, 0 until known. */
  height: () => number
  /** Heights the source plays at, best first; empty when it has one. */
  qualities: number[]
  /** The video's own subtitles, the one showing marked. */
  captions: { label: string; lang: string; showing: boolean }[]
  /** Show one of those by its place, null for none; remembered as a pick in the player is. */
  showCaption: (index: number | null) => void
  /** Frames the video has shown and dropped so far, null where the browser can't say. */
  frames: () => { total: number; dropped: number } | null
  /** Why nothing plays (no source, or the one playing died); null while it plays or is still loading. */
  failure: string | null
  /** Test the sources again, as the watch view's "Try again". */
  retry: () => void
}

let state: BrowserPlayerControls | null = null
const listeners = new Set<() => void>()

export function setBrowserPlayerControls(next: BrowserPlayerControls | null): void {
  state = next
  listeners.forEach(l => l())
}

export function useBrowserPlayerControls(): BrowserPlayerControls | null {
  return useSyncExternalStore(
    cb => { listeners.add(cb); return () => listeners.delete(cb) },
    () => state,
  )
}
