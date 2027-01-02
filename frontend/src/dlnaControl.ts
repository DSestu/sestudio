import { useSyncExternalStore } from 'react'
import type { PlayMode } from './api'
import { castEnded, clearCastQueue } from './castQueue'
import { paced, reachOf, sayOfCast, type Reach } from './castState'
import { castSettled, endCastSession, getCastSession } from './playbackSession'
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
  /** Who last left the page without an answer for a while, if anyone: what is
   *  here is then the last that was said, and the TV may play on. */
  reach: Reach
  /** The TV's name, '' when unknown. */
  device: string
  /** What it is sent: a height, 0 for the best, and a rate, 0 for the source's
   *  own. Null when unknown. */
  quality: number | null
  fps: number | null
  /** AI frames gave way: they were drawn slower than they play. */
  fallen: boolean
}

const EMPTY: DlnaState = { connected: false, title: '', isPaused: false, stopped: false, position: 0, duration: 0, volume: 1, muted: false, mediaUrl: '', mode: null, reach: 'ok', device: '', quality: null, fps: null, fallen: false }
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

/** Between an answer and the next question: sooner after none came. */
const EVERY_MS = 2000
const AGAIN_MS = 1000
/** The server gives a TV 2 s to answer: past this, it is the one not answering. */
const SERVER_MS = 5000

let timer: number | null = null
/** Ask again once, some time after the last answer: never two at a time. */
function askIn(ms: number) { stopPolling(); timer = window.setTimeout(refreshDlna, ms) }
function stopPolling() { if (timer !== null) { window.clearTimeout(timer); timer = null } }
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
let missed = 0
// Each question's number: one asked later has the last word.
let asked = 0

/** Fetch current status; keeps polling while connected, stops when not. */
export async function refreshDlna(): Promise<void> {
  const mine = ++asked
  try {
    const res = await fetch('/api/cast/dlna/status', { signal: AbortSignal.timeout(SERVER_MS) })
    if (!res.ok) throw new Error(String(res.status))
    const d = await res.json()
    if (mine !== asked) return
    if (!d.connected) { missed = 0; emit(EMPTY); stopPolling(); startIdle(); endCastSession('dlna'); return }
    if (d.answering === false) {
      missed++
      stopIdle()
      askIn(AGAIN_MS)
      // Nothing known of it yet, on a page just opened: the last the server heard.
      if (snapshot.connected) return emit({ ...snapshot, reach: reachOf(missed, 'tv') })
    } else missed = 0
    const state: string = typeof d.state === 'string' ? d.state : ''
    emit({
      connected: true,
      title: d.title ?? '',
      isPaused: state.includes('PAUSED'),
      stopped: state.includes('STOPPED') || state.includes('NO_MEDIA'),
      position: Number(d.position) || 0,
      duration: Number(d.duration) || 0,
      volume: Date.now() - volumeSet < SETTLE_MS ? snapshot.volume : typeof d.volume === 'number' ? d.volume : 1,
      muted: Boolean(d.muted),
      mediaUrl: d.media ?? '',
      mode: d.mode ?? null,
      reach: reachOf(missed, 'tv'),
      device: d.device ?? '',
      quality: d.quality ?? null,
      fps: d.fps ?? null,
      fallen: Boolean(d.fallen),
    })
    if (missed) return
    stopIdle()
    askIn(EVERY_MS)
    // Watch-state: persist progress (throttled) for the casting episode while
    // this cast owns the cast session.
    const session = getCastSession()
    const position = Number(d.position) || 0
    const duration = Number(d.duration) || 0
    if (session?.target === 'dlna' && castSettled() && duration > 0) {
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
    if (mine !== asked) return
    if (snapshot.connected) {
      emit({ ...snapshot, reach: reachOf(++missed, 'server') })
      askIn(AGAIN_MS)
      return
    }
    stopPolling()
    startIdle()
  }
}

/** Have the TV do something. False, and *failed* said on the page, when it did not. */
async function post(path: string, failed: string, body?: unknown): Promise<boolean> {
  let took = false
  try {
    took = (await fetch(`/api/cast/dlna/${path}`, {
      method: 'POST',
      headers: body ? { 'Content-Type': 'application/json' } : undefined,
      body: body ? JSON.stringify(body) : undefined,
    })).ok
  } catch {
    // the server did not answer either: said below
  }
  sayOfCast(took ? null : failed)
  void refreshDlna()
  return took
}

/** Call after a successful DLNA cast to begin tracking the session. */
export function dlnaStarted() { refreshDlna() }

export const dlnaPause = () => post('pause', 'The TV did not pause')
export const dlnaResume = () => post('resume', 'The TV did not start again')
export const dlnaSeek = (seconds: number) => post('seek', 'The TV did not jump there', { seconds })
export const dlnaToggleMute = () => post('mute', snapshot.muted ? 'The TV did not unmute' : 'The TV did not mute', { muted: !snapshot.muted })
export const dlnaStop = () => { clearCastQueue(); return post('stop', 'The TV was not stopped') }

/** After a change of volume, the TV may still say the one before. */
const SETTLE_MS = 2000
let volumeSet = -Infinity
const sendVolume = paced((level: number) => { void post('volume', 'The TV did not change its volume', { level }) }, 200)
/** Shown at once; the TV gets at most five a second, and the last. */
export function dlnaSetVolume(level: number): void {
  volumeSet = Date.now()
  if (snapshot.connected) emit({ ...snapshot, volume: level, muted: false })
  sendVolume(level)
}

/** Nudge the renderer volume by *delta* (e.g. ±0.05), clamped to 0..1. */
export function dlnaVolumeBy(delta: number) {
  return dlnaSetVolume(Math.max(0, Math.min(1, snapshot.volume + delta)))
}

export function dlnaSeekBy(delta: number) {
  const max = snapshot.duration || Number.MAX_SAFE_INTEGER
  return dlnaSeek(Math.max(0, Math.min(snapshot.position + delta, max)))
}
