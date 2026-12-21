import { useSyncExternalStore } from 'react'

// Private mode (docs/SPEC-private-mode.md): the server holds the session in an
// HttpOnly cookie, so the client only knows {set, open} from /api/private/state.
// While open, the per-device caches stay in memory (privateOpenNow()); locking
// runs the forget hooks and reloads, so nothing private outlives the session.

interface PrivateState { set: boolean; open: boolean }
export type SheetMode = 'enter' | 'set' | 'change'

const IDLE_MS = 30 * 60 * 1000

let state: PrivateState = { set: false, open: false }
let sheet: SheetMode | null = null
const listeners = new Set<() => void>()
const forgetHooks = new Set<() => void>()
const openHooks = new Set<() => void>()
let idleTimer: ReturnType<typeof setTimeout> | undefined

const emit = () => listeners.forEach(l => l())
const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l) } }

export const usePrivateOpen = () => useSyncExternalStore(subscribe, () => state.open, () => false)
export const usePrivateSet = () => useSyncExternalStore(subscribe, () => state.set, () => false)
export const useSheetMode = () => useSyncExternalStore(subscribe, () => sheet, () => null)

/** Whether the device is in private mode right now (for non-React callers). */
export const privateOpenNow = () => state.open

/** Register a cleanup to run when private mode closes, before the reload. */
export function onForget(cb: () => void): () => void {
  forgetHooks.add(cb)
  return () => { forgetHooks.delete(cb) }
}

/** Register a refetch to run when private mode opens in this page, so what the session now shows appears without a reload. */
export function onOpen(cb: () => void): void { openHooks.add(cb) }

export const isPrivateCommand = (term: string) => term.trim().toLowerCase() === '/private'

export function openPrivateSheet(mode: SheetMode) { sheet = mode; emit() }
export function closePrivateSheet() { sheet = null; emit() }

function set(next: PrivateState) {
  const wasOpen = state.open
  state = next
  if (next.open) armIdle()
  else clearTimeout(idleTimer)
  emit()
  if (!wasOpen && next.open) openHooks.forEach(h => h())
  if (wasOpen && !next.open) {
    forgetHooks.forEach(h => h())
    if (typeof location !== 'undefined') location.reload()
  }
}

function armIdle() {
  clearTimeout(idleTimer)
  idleTimer = setTimeout(() => { void lock() }, IDLE_MS)
}

export async function refreshPrivate(): Promise<void> {
  try {
    const r = await fetch('/api/private/state')
    if (r.ok) set(await r.json() as PrivateState)
  } catch { /* offline: keep what we know */ }
}

/** Try the term as a passphrase. Never throws; false for anything but a 200. */
export async function tryUnlock(term: string): Promise<boolean> {
  try {
    const r = await fetch('/api/private/unlock', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ passphrase: term }),
    })
    if (!r.ok) return false
    set({ set: true, open: true })
    return true
  } catch {
    return false
  }
}

export async function lock(): Promise<void> {
  try { await fetch('/api/private/lock', { method: 'POST' }) } catch { /* the cookie is session-only anyway */ }
  set({ ...state, open: false })
}

/** Set or change the passphrase. Returns an error message, or null on success. */
export async function savePassphrase(passphrase: string, confirm: string): Promise<string | null> {
  try {
    const r = await fetch('/api/private/passphrase', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ passphrase, confirm }),
    })
    if (r.ok) { set({ set: true, open: true }); return null }
    const body = await r.json().catch(() => ({})) as { detail?: unknown }
    return typeof body.detail === 'string' ? body.detail : 'Could not save.'
  } catch {
    return 'Could not reach the server.'
  }
}

/**
 * Enter in a search field. `/private` opens the sheet; a term that unlocks is
 * swallowed (no search, no recent search, no URL); anything else runs `normal`.
 * `done` clears the field and closes the panel for the first two.
 */
export async function submitSearch(term: string, normal: () => void, done: () => void): Promise<void> {
  if (isPrivateCommand(term)) {
    if (!state.open) openPrivateSheet(state.set ? 'enter' : 'set')
    done()
  } else if (term.trim() && await tryUnlock(term)) done()
  else normal()
}

if (typeof window !== 'undefined') {
  void refreshPrivate()
  window.addEventListener('focus', () => { void refreshPrivate() })
  for (const ev of ['pointerdown', 'keydown'])
    window.addEventListener(ev, () => { if (state.open) armIdle() }, { passive: true })
  window.addEventListener('pagehide', () => {
    if (state.open) navigator.sendBeacon('/api/private/lock')
  })
}
