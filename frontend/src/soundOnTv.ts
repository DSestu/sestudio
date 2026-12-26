import { castLive, dlnaPlay, mediaPlan } from './api'
import {
  castPlayPause, castReplaceMedia, castSeek, castStop, castToChromecast, getCastState, onCastState,
} from './cast'
import { dlnaPause, dlnaResume, dlnaSeek, dlnaStarted, dlnaStop, getDlnaState, onDlnaState } from './dlnaControl'
import { castMediaBase } from './serverLan'
import type { CastTarget } from './playbackSession'

// An audio file on a TV or a speaker, whichever way it is reached
// (docs/SPEC-media-listen.md §7). What plays there is `listenPlayer`'s to know.

export interface Screen {
  on: CastTarget
  /** Its name, as picked. */
  device: string
  /** A DLNA TV's id. */
  udn?: string
}

export interface OnScreen {
  connected: boolean
  /** The address of what it plays, '' when it does not say. */
  media: string
  playing: boolean
  /** It has nothing more to play. */
  stopped: boolean
  at: number
  length: number
}

export function screenState(on: CastTarget): OnScreen {
  if (on === 'dlna') {
    const s = getDlnaState()
    return { connected: s.connected, media: s.mediaUrl, playing: !s.isPaused && !s.stopped, stopped: s.stopped, at: s.position, length: s.duration }
  }
  const s = getCastState()
  return { connected: s.connected, media: s.mediaUrl, playing: !s.isPaused && !!s.mediaUrl, stopped: !s.mediaUrl, at: s.currentTime, length: s.duration }
}

export function onScreens(changed: () => void) {
  onDlnaState(changed)
  onCastState(changed)
}

/** A DLNA TV is only sent elsewhere in what it has begun to load. */
async function seekDlna(at: number) {
  await new Promise(r => setTimeout(r, 1500))
  await dlnaSeek(at)
}

/** Play the file at *url* there from *at*, with the sound *ask* wants of it. */
export async function sendSound(
  to: Screen, url: string, { title, folder, ask, at, onStep }: { title: string; folder: string; ask: string; at: number; onStep?: (text: string) => void },
): Promise<void> {
  if (to.on === 'dlna') {
    await dlnaPlay(to.udn ?? '', url, title, 'audio', null, 0, 0, ask)
    dlnaStarted()
    if (at > 1) await seekDlna(at)
    return
  }
  const [base, plan] = await Promise.all([castMediaBase(), mediaPlan({ url, screen: 'chromecast', quality: 0, fps: 0, ai: ask })])
  const plain = plan.untouched
  await castToChromecast(
    `${base}${plan.url}`, plan.mime, title, [], onStep, undefined, folder,
    plain && { url: `${base}${plain.url}`, mime: plain.mime }, true, at,
  )
}

/** Another sound of the same file, from where it is. */
export async function changeSound(on: CastTarget, ask: string, at: number): Promise<void> {
  if (on === 'dlna') {
    await castLive('dlna', 0, 0, ask)
    dlnaStarted()
    await seekDlna(at)
  } else {
    await castReplaceMedia(await mediaPlan({ url: getCastState().mediaUrl, screen: 'chromecast', quality: 0, fps: 0, ai: ask }), 0)
  }
}

export function playThere(on: CastTarget, play: boolean) {
  if (on === 'dlna') void (play ? dlnaResume() : dlnaPause())
  // It only has one command for both.
  else if (getCastState().isPaused === play) castPlayPause()
}
export const seekThere = (on: CastTarget, at: number) => { if (on === 'dlna') void dlnaSeek(at); else castSeek(at) }
export const stopThere = (on: CastTarget) => { if (on === 'dlna') void dlnaStop(); else castStop() }
