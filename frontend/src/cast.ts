// Google Cast (Chromecast) Web Sender integration.
//
// The Cast framework only initialises in a *secure context* (HTTPS, or
// localhost) — over http://<lan-ip> it silently reports unavailable. When it
// works, the Chromecast fetches the media URL itself, so we hand it an absolute
// URL; Chromecast plays HLS natively (unlike most DLNA TVs).
//
// A RemotePlayer/RemotePlayerController mirrors the receiver's playback state
// (time, volume, paused) so the UI can control an active session — and, thanks
// to ORIGIN_SCOPED auto-join, that session is picked up again after a reload.

import { useSyncExternalStore } from 'react'
import { castLive, type MediaPlan, type Playable } from './api'
import { castEnded, clearCastQueue } from './castQueue'
import { paced, sayOfCast } from './castState'
import { withFps } from './frameRates'
import { castSettled, endCastSession, getCastSession } from './playbackSession'
import { endCastPass } from './privateMode'
import { saveProgress } from './watchState'

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- Cast SDK is untyped
type Cast = any

const CAST_SDK = 'https://www.gstatic.com/cv/js/sender/v1/cast_sender.js?loadCastFramework=1'

/** A sidecar subtitle to side-load with the media. */
export interface CastTextTrack {
  /** Absolute URL the *receiver* fetches — must be plain HTTP on the LAN. */
  url: string
  lang: string
  label: string
  default?: boolean
}

/** A side-loaded track as the UI sees it, once the receiver has it. */
export interface CastTrackOption {
  id: number
  label: string
  lang: string
}

export interface CastState {
  available: boolean   // SDK usable (secure context + framework loaded)
  connected: boolean   // an active receiver session exists
  title: string
  isPaused: boolean
  currentTime: number
  duration: number
  volume: number       // 0..1
  muted: boolean
  canSeek: boolean
  canControlVolume: boolean
  /** Subtitles sent with the current media; empty when it has none. */
  textTracks: CastTrackOption[]
  /** Which of them is showing, or null for off. */
  activeTextTrackId: number | null
  /** The id the server knows this load's settings by (see `castLive`),
   *  '' when it is not one of its re-encoded playlists. */
  liveId: string
  /** The URL the receiver is playing, '' when none. */
  mediaUrl: string
  /** The picked device's name, '' when none. */
  deviceName: string
}

const state: CastState = {
  available: false, connected: false, title: '', isPaused: false,
  currentTime: 0, duration: 0, volume: 1, muted: false,
  canSeek: false, canControlVolume: false,
  textTracks: [], activeTextTrackId: null, liveId: '', mediaUrl: '', deviceName: '',
}
let snapshot: CastState = { ...state }
const listeners = new Set<() => void>()

function emit() {
  snapshot = { ...state }
  listeners.forEach(l => l())
}

function subscribe(cb: () => void): () => void {
  listeners.add(cb)
  return () => { listeners.delete(cb) }
}

export const getCastState = (): CastState => snapshot
export const onCastState = subscribe

/** React hook: subscribe to the live Cast session state. */
export function useCastState(): CastState {
  return useSyncExternalStore(subscribe, () => snapshot)
}

let player: Cast = null
let controller: Cast = null

function bindRemotePlayer(w: Cast) {
  if (controller) return
  player = new w.cast.framework.RemotePlayer()
  controller = new w.cast.framework.RemotePlayerController(player)
  controller.addEventListener(
    w.cast.framework.RemotePlayerEventType.ANY_CHANGE,
    () => {
      state.connected = !!player.isConnected
      state.title = player.mediaInfo?.metadata?.title ?? ''
      state.isPaused = !!player.isPaused
      state.currentTime = player.currentTime ?? 0
      state.duration = player.duration ?? 0
      state.volume = player.volumeLevel ?? 1
      state.muted = !!player.isMuted
      state.canSeek = !!player.canSeek
      state.canControlVolume = !!player.canControlVolume
      state.mediaUrl = player.mediaInfo?.contentId ?? ''
      castPt = ptOf(state.mediaUrl) || castPt
      state.deviceName = w.cast.framework.CastContext.getInstance().getCurrentSession()?.getCastDevice?.()?.friendlyName ?? ''
      state.liveId = LADDER_URL.test(state.mediaUrl)
        ? new URL(state.mediaUrl).searchParams.get('live') ?? ''
        : ''
      emit()

      // Watch-state: persist progress (throttled) for the casting episode
      // while this cast owns the cast session.
      const session = getCastSession()
      if (session?.target === 'chromecast' && castSettled() && state.connected && state.duration > 0) {
        const now = Date.now()
        if (now - lastProgressSave >= 5000) {
          lastProgressSave = now
          saveProgress(session.episode, state.currentTime, state.duration)
        }
      }

      // Autoplay-next: fire once the media reaches IDLE after having played.
      const ps = player.playerState  // 'PLAYING' | 'PAUSED' | 'BUFFERING' | 'IDLE'
      if (ps === 'PLAYING') sawPlaying = true
      else if (sawPlaying && ps === 'IDLE' && player.isConnected) {
        sawPlaying = false
        const media = w.cast.framework.CastContext.getInstance().getCurrentSession()?.getMediaSession?.()
        if (media?.idleReason === 'FINISHED') castPass('')
        castEnded()
      }
      if (!state.connected) endCastSession('chromecast')
    },
  )
}

/** The pass the receiver reads a private file with, '' for any other video. */
let castPt = ''
const ptOf = (url: string) => /[?&]pt=([^&]+)/.exec(url)?.[1] ?? ''
/** The receiver plays something else now: the pass *before* opens nothing more. */
function castPass(pt: string, before = castPt) {
  if (before !== pt) endCastPass(before)
  castPt = pt
}

let sawPlaying = false
let lastProgressSave = 0

let castReady: Promise<boolean> | null = null

/** Load and initialise the Cast SDK once. Resolves false if unavailable. */
export function loadCast(): Promise<boolean> {
  if (castReady) return castReady
  castReady = new Promise<boolean>(resolve => {
    if (!window.isSecureContext) return resolve(false)
    const w = window as Cast
    w.__onGCastApiAvailable = (available: boolean) => {
      if (!available) return resolve(false)
      w.cast.framework.CastContext.getInstance().setOptions({
        receiverApplicationId: w.chrome.cast.media.DEFAULT_MEDIA_RECEIVER_APP_ID,
        autoJoinPolicy: w.chrome.cast.AutoJoinPolicy.ORIGIN_SCOPED,
      })
      // Binding now means an auto-rejoined session (after a page reload) is
      // reflected in state as soon as the framework restores it.
      bindRemotePlayer(w)
      state.available = true
      emit()
      resolve(true)
    }
    const s = document.createElement('script')
    s.src = CAST_SDK
    s.onerror = () => resolve(false)
    document.head.appendChild(s)
  })
  // A failed load (offline, a network change) is tried again next time
  // rather than kept for the life of the page.
  castReady.then(ok => { if (!ok) castReady = null })
  return castReady
}

/** Open the Chromecast device picker and load the media onto the chosen device. */
/**
 * Build the receiver's Track objects for our sidecar subtitles.
 *
 * Ids are assigned here (1-based) rather than taken from the source: the Cast
 * API keys `activeTrackIds` and every later edit on them, so they only have to
 * be stable within one load.
 */
function buildTextTracks(w: Cast, subs: CastTextTrack[]): Cast[] {
  return subs.map((sub, index) => {
    const track = new w.chrome.cast.media.Track(index + 1, w.chrome.cast.media.TrackType.TEXT)
    track.trackContentId = sub.url
    track.trackContentType = 'text/vtt'
    track.subtype = w.chrome.cast.media.TextTrackType.SUBTITLES
    track.language = sub.lang
    track.name = sub.label
    return track
  })
}

/**
 * Show one of the side-loaded subtitle tracks, or null to turn them off.
 *
 * Applies to the media already playing on the receiver, so it takes effect
 * without reloading and losing position.
 */
export async function castSetTextTrack(trackId: number | null): Promise<boolean> {
  // A failed edit leaves the receiver as it was, so the UI must not move.
  const took = await tell('The TV did not change its subtitles', (media, sdk, took, refused) => {
    media.editTracksInfo(new sdk.EditTracksInfoRequest(trackId === null ? [] : [trackId]), took, refused)
  })
  if (took) { state.activeTextTrackId = trackId; emit() }
  return took
}

/**
 * A Cast SDK rejection as a sentence. The SDK rejects with a bare error code
 * (`'session_error'`), not an Error, so without this every failure reads as
 * "Cast failed" and says nothing about whether waiting or retrying would help.
 */
export function describeCastError(err: unknown): string {
  // A browser's own words for a server that is not there: "Failed to fetch".
  if (err instanceof TypeError) return 'The server did not answer.'
  if (err instanceof Error) return err.message
  const code = typeof err === 'string' ? err : (err as { code?: string } | null)?.code ?? ''
  switch (code) {
    case 'cancel': return 'No Chromecast was picked.'
    case 'timeout': return 'The Chromecast did not answer. Check that it is on, and on the same network.'
    case 'receiver_unavailable': return 'No Chromecast is in reach of this browser.'
    case 'session_error': return 'Could not connect to the Chromecast. If it keeps failing, restart it.'
    case 'load_media_failed': return 'The Chromecast could not open it. It may not reach the server, or not play this format.'
    case 'channel_error': return 'Lost the connection to the Chromecast.'
    default:
      if (code) console.warn('Cast failed:', code)
      return 'The Chromecast did not say why.'
  }
}

/** Have the receiver load *request*. If it cannot, and there is the same video
 *  untouched to fall back on, that once: a video plays before it plays at the
 *  quality and rate picked. */
export async function loadOrPlain(
  session: Cast, request: Cast, plain: { url: string; mime: string } | null,
): Promise<void> {
  try {
    await session.loadMedia(request)
  } catch (err) {
    if (!plain) throw err
    request.media.contentId = plain.url
    request.media.contentType = plain.mime
    await session.loadMedia(request)
  }
}

export async function castToChromecast(
  url: string,
  contentType: string,
  title: string,
  /** Those still to come are waited for once the device is picked: its picker needs a fresh press. */
  textTracks: CastTextTrack[] | Promise<CastTextTrack[]> = [],
  /** Told each step as it starts, so a long wait reads as progress, not a hang. */
  onStep: (text: string) => void = () => {},
  /** Runs once the device is picked, before the media loads (the station starting, which must not eat the press the picker needs). */
  beforeLoad: () => Promise<void> = async () => {},
  /** Second line the TV shows under the title. */
  subtitle = '',
  /** The video untouched, loaded instead if *url* cannot be. */
  plain: { url: string; mime: string } | null = null,
  /** Whether its subtitles show from the start. */
  captions = true,
  /** Seconds in, to start from. */
  at = 0,
): Promise<void> {
  onStep('Loading the Chromecast library…')
  const ok = await loadCast()
  if (!ok) throw new Error('Chromecast is only available over HTTPS')
  const w = window as Cast
  const context = w.cast.framework.CastContext.getInstance()
  // Reuse an existing session (autoplay-next) instead of reopening the device
  // picker; only prompt when there is no active session yet.
  let session = context.getCurrentSession()
  if (!session) {
    onStep('Pick a device in Chrome’s cast window, then the TV starts its player app…')
    await context.requestSession()
    session = context.getCurrentSession()
  }
  if (!session) throw new Error('No Chromecast session')
  const device = session.getCastDevice?.()?.friendlyName || 'the Chromecast'
  await beforeLoad()
  const subtitles = await textTracks
  onStep(`${device} is loading it from the server…`)
  const mediaInfo = new w.chrome.cast.media.MediaInfo(url, contentType)
  mediaInfo.metadata = new w.chrome.cast.media.GenericMediaMetadata()
  mediaInfo.metadata.title = title
  if (subtitle) mediaInfo.metadata.subtitle = subtitle

  const tracks = buildTextTracks(w, subtitles)
  const request = new w.chrome.cast.media.LoadRequest(mediaInfo)
  if (tracks.length) {
    mediaInfo.tracks = tracks
    // Enable whichever the host marked default, else the first — the point of
    // sending them is that they show without hunting through the TV's menus.
    const wanted = subtitles.findIndex(s => s.default)
    request.activeTrackIds = captions ? [(wanted === -1 ? 0 : wanted) + 1] : []
  }
  if (at) request.currentTime = at
  const before = castPt
  await loadOrPlain(session, request, plain)
  castPass(ptOf(url), before)

  state.textTracks = subtitles.map((sub, index) => ({
    id: index + 1,
    label: sub.label,
    lang: sub.lang,
  }))
  state.activeTextTrackId = tracks.length ? (request.activeTrackIds?.[0] ?? null) : null
  emit()
}

/** What a Chromecast loads for *plan*. Re-encoded, under an id of its own: the
 *  server holds its quality and frame rate by it, so either changes later
 *  without a reload (see `castLive`). 0 leaves the quality to the receiver. */
export async function castPath(plan: MediaPlan, quality: number): Promise<string> {
  if (plan.mode === 'untouched' || plan.kind === 'audio') return plan.url
  const id = Math.random().toString(36).slice(2)
  await castLive(id, quality, plan.fps)
  return `${withFps(plan.url, plan.fps)}&live=${id}`
}

export const castMime = ({ kind, mime }: Playable) =>
  kind === 'audio' ? mime : kind === 'hls' ? 'application/x-mpegurl' : 'video/mp4'

/** Load *plan* in place of what the Chromecast plays, from the same point,
 *  keeping its title and captions. */
export async function castReplaceMedia(plan: MediaPlan, quality: number): Promise<void> {
  const w = window as Cast
  const session = w.cast?.framework?.CastContext?.getInstance()?.getCurrentSession()
  const playing = session?.getMediaSession?.()
  if (!playing) throw new Error('Nothing is casting')
  // On the address it already reads the server at.
  const url = new URL(await castPath(plan, quality), playing.media.contentId).href
  const info = new w.chrome.cast.media.MediaInfo(url, castMime(plan))
  info.metadata = playing.media.metadata
  info.tracks = playing.media.tracks
  const request = new w.chrome.cast.media.LoadRequest(info)
  request.currentTime = playing.getEstimatedTime()
  request.activeTrackIds = playing.activeTrackIds
  await loadOrPlain(session, request, plan.untouched && {
    url: new URL(plan.untouched.url, playing.media.contentId).href,
    mime: castMime(plan.untouched),
  })
}

// --- Remote controls for the active session ------------------------------- #

/** The server's re-encoded playlists, which a load's `live=` id can steer. */
const LADDER_URL = /\/api\/(downloaded|stream)\/hls\?/


/** Have the receiver do something with what it plays. The player's controller
 *  says nothing of a refusal; the media session does. False, and *failed* said
 *  on the page, when it did not take it. */
function tell(failed: string, command: (media: Cast, sdk: Cast, took: () => void, refused: () => void) => void): Promise<boolean> {
  const w = window as Cast
  const media = w.cast?.framework?.CastContext?.getInstance()?.getCurrentSession()?.getMediaSession?.()
  return new Promise<boolean>(done => {
    if (media) command(media, w.chrome.cast.media, () => done(true), () => done(false))
    else done(false)
  }).catch(() => false).then(took => { sayOfCast(took ? null : failed); return took })
}

export function castPlayPause() {
  const paused = !!player?.isPaused
  return tell(paused ? 'The TV did not start again' : 'The TV did not pause', (media, sdk, took, refused) => {
    if (paused) media.play(new sdk.PlayRequest(), took, refused)
    else media.pause(new sdk.PauseRequest(), took, refused)
  })
}
export function castToggleMute() { controller?.muteOrUnmute() }

export function castSeek(seconds: number): Promise<boolean> {
  return tell('The TV did not jump there', (media, sdk, took, refused) => {
    const request = new sdk.SeekRequest()
    request.currentTime = seconds
    media.seek(request, took, refused)
  })
}

/** Seek by *delta* seconds relative to the current position, clamped to the media. */
export function castSeekBy(delta: number) {
  if (!player) return
  void castSeek(Math.max(0, Math.min((player.currentTime ?? 0) + delta, player.duration ?? 0)))
}

const sendVolume = paced((level: number) => {
  player.volumeLevel = level
  controller?.setVolumeLevel()
}, 200)
/** Shown at once; the receiver gets at most five a second, and the last. */
export function castSetVolume(level: number) {
  if (!player) return
  state.volume = level
  emit()
  sendVolume(level)
}

/** Nudge the receiver volume by *delta* (e.g. ±0.05), clamped to 0..1. */
export function castVolumeBy(delta: number) {
  if (!player) return
  castSetVolume(Math.max(0, Math.min(1, state.volume + delta)))
}

/** Stop playback and end the session (disconnects the receiver). */
export function castStop() {
  clearCastQueue()
  castPass('')
  const w = window as Cast
  w.cast?.framework?.CastContext?.getInstance()?.endCurrentSession(true)
}
