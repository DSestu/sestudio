import { useSyncExternalStore } from 'react'
import { loadPlayerPrefs, onPrefsArrived, savePlayerPrefs } from './playerPrefs'

// The frame rate the browser player is asked for, shared between the player,
// which plays at it, and the picker under it, which sets it. 0 — the source's
// own. Saved, so the next video asks for the same.

let fps = loadPlayerPrefs().fps ?? 0
const listeners = new Set<() => void>()

export function setBrowserFps(next: number): void {
  fps = next
  savePlayerPrefs({ fps: next || undefined })
  listeners.forEach(l => l())
}

// Whether the frames on screen are AI's: the server sends the source's rate
// while those are not ready yet — after a seek, or a GPU falling behind.
let aiShown = false

export function setBrowserAiShown(next: boolean): void {
  if (next === aiShown) return
  aiShown = next
  listeners.forEach(l => l())
}

export function useBrowserAiShown(): boolean {
  return useSyncExternalStore(
    cb => { listeners.add(cb); return () => listeners.delete(cb) },
    () => aiShown,
  )
}

// The quality the browser player is asked for (see `PlayerPrefs.quality`):
// undefined the source's own, 0 Auto, else a height. Saved, as the rate is.
let quality = loadPlayerPrefs().quality

export function setBrowserQuality(next: number | undefined): void {
  quality = next
  savePlayerPrefs({ quality: next })
  listeners.forEach(l => l())
}

export function useBrowserQuality(): number | undefined {
  return useSyncExternalStore(
    cb => { listeners.add(cb); return () => listeners.delete(cb) },
    () => quality,
  )
}

export function useBrowserFps(): number {
  return useSyncExternalStore(
    cb => { listeners.add(cb); return () => listeners.delete(cb) },
    () => fps,
  )
}

// The speed the browser player plays at. For the video playing only: never
// saved, and back to 1 with the next one.
let speed = 1

export function setBrowserSpeed(next: number): void {
  if (next === speed) return
  speed = next
  listeners.forEach(l => l())
}

export function useBrowserSpeed(): number {
  return useSyncExternalStore(
    cb => { listeners.add(cb); return () => listeners.delete(cb) },
    () => speed,
  )
}

// The same two for a TV, both 0 for the source's own. Read where they are saved: a
// cast is sent with those, and on a new device they come from the server after the page.
onPrefsArrived(() => listeners.forEach(l => l()))

export function setTvFps(next: number): void {
  savePlayerPrefs({ tvFps: next || undefined })
  listeners.forEach(l => l())
}

export function setTvQuality(next: number): void {
  savePlayerPrefs({ tvQuality: next || undefined })
  listeners.forEach(l => l())
}

export function useTvFps(): number {
  return useSyncExternalStore(
    cb => { listeners.add(cb); return () => listeners.delete(cb) },
    () => loadPlayerPrefs().tvFps ?? 0,
  )
}

export function useTvQuality(): number {
  return useSyncExternalStore(
    cb => { listeners.add(cb); return () => listeners.delete(cb) },
    () => loadPlayerPrefs().tvQuality ?? 0,
  )
}
