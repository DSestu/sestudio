import { useSyncExternalStore } from 'react'
import { reloadLocked, sayWaiting, showLocking, showUnlocked } from './components/private/bigLock'
import { getPiPWindow } from './pipSession'

// Private mode (docs/SPEC-private-mode.md): the server holds the session in an
// HttpOnly cookie, so the client only knows {set, open} from /api/private/state.
// While open, the per-device caches stay in memory (privateOpenNow()); locking
// covers the page at once and reloads it, so nothing private outlives the session.

interface PrivateState {
  set: boolean
  open: boolean
  /** Seconds until the server ends it, if no page in use asks again; while open. */
  left?: number
  /** Whether each cast of a private video asks for the passphrase; while open. */
  cast_protection?: boolean
  /** The private storages' ids; while open. */
  storages?: string[]
}
export type SheetMode = 'enter' | 'set' | 'change'

const IDLE_MS = 30 * 60 * 1000
/** How often an open page asks the server; less than what a closed page leaves another tab (15 s). */
const ASK_MS = 10_000

/** Left by a page that went away in private mode, for the page a refresh brings. */
const KEPT = 'sestudio.private'

function wasOpen(): boolean {
  try {
    const kept = sessionStorage.getItem(KEPT) !== null
    sessionStorage.removeItem(KEPT)
    return kept
  } catch { return false }
}

// After a refresh it counts as open before the server says so: nothing may write a
// private name to the device meanwhile. If the session is over, the page locks.
const kept = wasOpen()
let state: PrivateState = { set: kept, open: kept }
let sheet: SheetMode | null = null
const listeners = new Set<() => void>()
const openHooks = new Set<() => void>()
const lockHooks = new Set<() => void>()
let idleTimer: ReturnType<typeof setTimeout> | undefined
/** When the session ends unless a page in use asks again. */
let ends = Infinity
const soundChecks: (() => boolean)[] = []

const emit = () => listeners.forEach(l => l())
const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l) } }

export const usePrivateOpen = () => useSyncExternalStore(subscribe, () => state.open, () => false)
export const usePrivateSet = () => useSyncExternalStore(subscribe, () => state.set, () => false)
export const useSheetMode = () => useSyncExternalStore(subscribe, () => sheet, () => null)

/** Whether the device is in private mode right now (for non-React callers). */
export const privateOpenNow = () => state.open

/** Register a refetch to run when private mode opens in this page, so what the session now shows appears without a reload. */
export function onOpen(cb: () => void): void { openHooks.add(cb) }

/** Run something as private mode ends, while the page still knows what is private; the page reloads after. */
export function onLock(cb: () => void): void { lockHooks.add(cb) }

/** Neither timer runs out while *heard* answers true: a sound plays on this device. */
export function openWhile(heard: () => boolean): void { soundChecks.push(heard) }

/** The videos not paused, here or in the floating window, which has its own document. */
const running = () => [document, getPiPWindow()?.document]
  .flatMap(d => [...d?.querySelectorAll('video') ?? []]).filter(v => !v.paused)
const heard = () => soundChecks.some(c => c())

/** On the screen, in the floating window, or still playing behind another app. */
function inUse(): boolean {
  if (typeof document === 'undefined' || !document.hidden) return true
  return !!getPiPWindow() || running().length > 0 || heard()
}

/** A video stuck on an error or a dead source is not paused, but has nothing to show next. */
const playing = () => running().some(v => v.readyState > 2) || heard()

export const isPrivateCommand = (term: string) => term.trim().toLowerCase() === '/private'

export function openPrivateSheet(mode: SheetMode) { sheet = mode; emit() }
export function closePrivateSheet() { sheet = null; emit() }

function set(next: PrivateState) {
  const wasOpen = state.open
  // It ended on the server: the page still has to go.
  if (wasOpen && !next.open) { void leave(true); return }
  state = next
  if (!next.open) clearTimeout(idleTimer)
  else if (!wasOpen) armIdle()
  emit()
  if (!wasOpen && next.open) openHooks.forEach(h => h())
}

let leaving: Promise<void> | null = null

/**
 * Out of private mode: the page is covered now, whatever the server does. The state
 * stays open until the reload, so nothing writes a private name to the device meanwhile.
 */
function leave(told: boolean): Promise<void> {
  return leaving ??= (async () => {
    clearTimeout(idleTimer)
    const shut = showLocking()
    lockHooks.forEach(h => h())
    // Thumbnails and videos can hold all six connections a browser opens to the
    // server; the lock request would wait behind them.
    if (typeof window !== 'undefined') window.stop?.()
    while (!told && !(await send('POST', 'lock', {}))?.ok) {
      sayWaiting()
      await new Promise(again => { setTimeout(again, 1000) })
    }
    await shut
    reloadLocked()
  })()
}

function armIdle(ms = IDLE_MS) {
  clearTimeout(idleTimer)
  idleTimer = setTimeout(() => { void lock() }, ms)
}

export async function refreshPrivate(): Promise<void> {
  try {
    const r = await fetch(`/api/private/state${inUse() ? '' : '?away=true'}`)
    if (!r.ok) return
    const got = await r.json() as PrivateState
    if (got.left !== undefined) ends = Date.now() + got.left * 1000
    set(got)
  } catch { /* offline: keep what we know */ }
}

async function send(method: string, path: string, body: unknown): Promise<Response | null> {
  try {
    return await fetch(`/api/private/${path}`, {
      method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
    })
  } catch {
    return null
  }
}

/** Whether *url*, one of the server's media URLs, plays a file of a private storage. */
export function isPrivateUrl(url: string | null | undefined): boolean {
  if (!url || !state.storages?.length) return false
  const q = new URL(url, 'http://here').searchParams
  const on = q.get('storage')
  return state.storages.includes(on && on !== 'local' ? on : (q.get('path') ?? '').split(':')[0])
}
export const usePrivateUrl = (url: string | null | undefined) =>
  useSyncExternalStore(subscribe, () => isPrivateUrl(url), () => false)

/** Whether a private cast asks for the passphrase; on unless the server says off. */
export const castProtected = () => state.cast_protection !== false
export const useCastProtected = () => useSyncExternalStore(subscribe, castProtected, () => true)

/** A pass for one cast of the private video at *url*; null when refused. */
export async function allowCast(url: string, passphrase = ''): Promise<string | null> {
  const r = await send('POST', 'cast', { url, passphrase })
  if (r?.ok) return (await r.json() as { pt: string }).pt
  void refreshPrivate() // the session may be over, or the protection changed elsewhere
  return null
}

/** That cast is over, or never started. */
export function endCastPass(pt: string): void { if (pt) void send('POST', 'cast/end', { pt }) }

export async function setCastProtection(on: boolean, passphrase = ''): Promise<boolean> {
  const r = await send('PUT', 'cast-protection', { on, passphrase })
  void refreshPrivate()
  return !!r?.ok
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
    if (!state.open) showUnlocked()
    set({ set: true, open: true })
    void refreshPrivate()
    return true
  } catch {
    return false
  }
}

export async function lock(): Promise<void> {
  if (state.open) await leave(false)
}

/** Set or change the passphrase. Returns an error message, or null on success. */
export async function savePassphrase(passphrase: string, confirm: string): Promise<string | null> {
  try {
    const r = await fetch('/api/private/passphrase', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ passphrase, confirm }),
    })
    if (r.ok) {
      if (!state.open) showUnlocked()
      set({ ...state, set: true, open: true })
      void refreshPrivate()
      return null
    }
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
  if (state.open) armIdle()
  void refreshPrivate()
  window.addEventListener('focus', () => { void refreshPrivate() })
  // Locking one tab locks them all, so a tab that plays holds off the others' timers too.
  const tabs = new BroadcastChannel('sestudio.private')
  // Checked every ASK_MS only: it may have played until just before the next check.
  const played = () => { if (state.open) armIdle(IDLE_MS + ASK_MS) }
  tabs.onmessage = played
  // In use, asking keeps the session; in the background it only tells when it ended.
  setInterval(() => {
    if (!state.open) return
    if (playing()) { played(); tabs.postMessage('played') }
    if (!inUse() && Date.now() > ends) void lock()
    else void refreshPrivate()
  }, ASK_MS)
  // Back after too long, maybe with no script run since: covered before the server answers.
  window.document?.addEventListener('visibilitychange', () => {
    if (!document.hidden && Date.now() > ends) void lock()
  })
  for (const ev of ['pointerdown', 'keydown', 'focus'])
    window.addEventListener(ev, () => { if (state.open) armIdle() }, { passive: true })
  window.addEventListener('pagehide', () => {
    if (!state.open) return
    if (leaving) { navigator.sendBeacon('/api/private/lock'); return } // the server may not have taken it yet
    try { sessionStorage.setItem(KEPT, '1') } catch { /* a refresh starts closed until the server answers */ }
    navigator.sendBeacon('/api/private/lock?wipe=true&leaving=true')
  })
  // Back to a page the browser kept whole: its session may be over.
  window.addEventListener('pageshow', e => {
    if (!e.persisted) return
    wasOpen()
    void refreshPrivate()
  })
}
