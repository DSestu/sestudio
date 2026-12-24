import { useSyncExternalStore } from 'react'
import { loadPlayerPrefs, savePlayerPrefs } from './playerPrefs'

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

// The same two for a TV, shared by its two pickers: both 0 for the source's own.
let tvFps = loadPlayerPrefs().tvFps ?? 0
let tvQuality = loadPlayerPrefs().tvQuality ?? 0

export function setTvFps(next: number): void {
  tvFps = next
  savePlayerPrefs({ tvFps: next || undefined })
  listeners.forEach(l => l())
}

export function setTvQuality(next: number): void {
  tvQuality = next
  savePlayerPrefs({ tvQuality: next || undefined })
  listeners.forEach(l => l())
}

export function useTvFps(): number {
  return useSyncExternalStore(
    cb => { listeners.add(cb); return () => listeners.delete(cb) },
    () => tvFps,
  )
}

export function useTvQuality(): number {
  return useSyncExternalStore(
    cb => { listeners.add(cb); return () => listeners.delete(cb) },
    () => tvQuality,
  )
}
