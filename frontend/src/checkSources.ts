import { useSyncExternalStore } from 'react'
import { putPreference } from './api'

// Whether Discover says which of your sources have each title. Off until asked
// for: it searches every site. Kept like playlistCollapsed.ts, on the server so
// it follows you across devices, with localStorage as the instant cache.

const STORAGE_KEY = 'sestudio.checkSources'

function read(): boolean {
  try {
    return localStorage.getItem(STORAGE_KEY) === '1'
  } catch {
    return false
  }
}

let on = read()
const listeners = new Set<() => void>()

/** Replace from a server snapshot (startup hydration). */
export function hydrateCheckSources(value: boolean): void {
  on = value
  try {
    localStorage.setItem(STORAGE_KEY, on ? '1' : '0')
  } catch {
    // ignore
  }
  listeners.forEach(l => l())
}

export function useCheckSources(): boolean {
  return useSyncExternalStore(
    cb => { listeners.add(cb); return () => listeners.delete(cb) },
    () => on,
  )
}

export function setCheckSources(value: boolean): void {
  hydrateCheckSources(value)
  void putPreference('check_sources', value).catch(() => {})
}
