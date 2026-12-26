import { useSyncExternalStore } from 'react'
import type { PlayMode } from './api'
import { castEnded, clearCastQueue } from './castQueue'
import { endCastSession, getCastSession } from './playbackSession'
import { saveProgress } from './watchState'

// Control state for an active DLNA cast session. Unlike Chromecast (which has a
// client-side RemotePlayer), DLNA state lives on the renderer, so we poll the
// backend's /cast/dlna/status while a session is active. The session is held
// server-side, so it survives a page reload as long as the server runs.

export interface DlnaState {
  connected: boolean
  title: string
  isPaused: boolean
  /** It has nothing more to play. */
  stopped: boolean
  position: number
  duration: number
  volume: number
  muted: boolean
  /** What the renderer was sent (the server's own path), '' when unknown. */
  mediaUrl: string
  /** How it is sent, null when unknown (an older server). */
  mode: PlayMode | null
}

const EMPTY: DlnaState = { connected: false, title: '', isPaused: false, stopped: false, position: 0, duration: 0, volume: 1, muted: false, mediaUrl: '', mode: null }
let snapshot: DlnaState = EMPTY
const listeners = new Set<() => void>()

function emit(next: DlnaState) {
  snapshot = next
  listeners.forEach(l => l())
}

function subscribe(cb: () => void): () => void {
  listeners.add(cb)
  return () => { listeners.delete(cb) }
}

export const getDlnaState = (): DlnaState => snapshot
export const onDlnaState = subscribe

/** React hook: subscribe to the live DLNA session state. */
export function useDlnaState(): DlnaState {
  return useSyncExternalStore(subscribe, () => snapshot)
}

let timer: number | null = null
function startPolling() { if (timer === null) timer = window.setInterval(refreshDlna, 2000) }
function stopPolling() { if (timer !== null) { window.clearInterval(timer); timer = null } }
// With no cast, look now and then: one started from another device, or one the
// server took back, shows up on a page already open.
let idle: number | null = null
function startIdle() {
  if (idle === null) idle = window.setInterval(() => { if (!document.hidden) void refreshDlna() }, 15000)
}
function stopIdle() { if (idle !== null) { window.clearInterval(idle); idle = null } }

// Track whether the current media actually started, so a STOPPED state only
// counts as "ended" (autoplay next) after it has been playing — not at startup.
let sawPlaying = false
let lastProgressSave = 0

/** Fetch current status; keeps polling while connected, stops when not. */
export async function refreshDlna(): Promise<void> {
  try {
    const res = await fetch('/api/cast/dlna/status')
    const d = await res.json()
    if (!d.connected) { emit(EMPTY); stopPolling(); startIdle(); endCastSession('dlna'); return }
    const state: string = typeof d.state === 'string' ? d.state : ''
    emit({
      connected: true,
      title: d.title ?? '',
      isPaused: state.includes('PAUSED'),
      stopped: state.includes('STOPPED') || state.includes('NO_MEDIA'),
      position: Number(d.position) || 0,
      duration: Number(d.duration) || 0,
      volume: typeof d.volume === 'number' ? d.volume : 1,
      muted: Boolean(d.muted),
      mediaUrl: d.media ?? '',
      mode: d.mode ?? null,
    })
    stopIdle()
    startPolling()
    // Watch-state: persist progress (throttled) for the casting episode while
    // this cast owns the cast session.
    const session = getCastSession()
    const position = Number(d.position) || 0
    const duration = Number(d.duration) || 0
    if (session?.target === 'dlna' && duration > 0) {
      const now = Date.now()
      if (now - lastProgressSave >= 5000) {
        lastProgressSave = now
        saveProgress(session.episode, position, duration)
      }
    }
    // End-of-media detection for autoplay: the renderer reports STOPPED /
    // NO_MEDIA while our session is still active (user-stop clears the session
    // server-side, so we wouldn't be connected here).
    if (state.includes('PLAYING')) sawPlaying = true
    else if (sawPlaying && (state.includes('STOPPED') || state.includes('NO_MEDIA'))) {
      sawPlaying = false
      castEnded()
    }
  } catch {
    emit(EMPTY)
    stopPolling()
    startIdle()
  }
}

async function post(path: string, body?: unknown) {
  try {
    await fetch(`/api/cast/dlna/${path}`, {
      method: 'POST',
      headers: body ? { 'Content-Type': 'application/json' } : undefined,
      body: body ? JSON.stringify(body) : undefined,
    })
  } finally {
    refreshDlna()
  }
}

/** Call after a successful DLNA cast to begin tracking the session. */
export function dlnaStarted() { refreshDlna() }

export const dlnaPause = () => post('pause')
export const dlnaResume = () => post('resume')
export const dlnaSeek = (seconds: number) => post('seek', { seconds })
export const dlnaSetVolume = (level: number) => post('volume', { level })
export const dlnaToggleMute = () => post('mute', { muted: !snapshot.muted })
export const dlnaStop = () => { clearCastQueue(); return post('stop') }

/** Nudge the renderer volume by *delta* (e.g. ±0.05), clamped to 0..1. */
export function dlnaVolumeBy(delta: number) {
  return dlnaSetVolume(Math.max(0, Math.min(1, snapshot.volume + delta)))
}

export function dlnaSeekBy(delta: number) {
  const max = snapshot.duration || Number.MAX_SAFE_INTEGER
  return dlnaSeek(Math.max(0, Math.min(snapshot.position + delta, max)))
}
