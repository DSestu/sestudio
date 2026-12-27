import { useEffect, useMemo, useRef, useState } from 'react'
import { useVoicesOf } from './aiVoices'
import { mediaAiShown, mediaMetrics, type AiPiece, type MediaMetrics, type PlayMode } from './api'
import { useTvFps, useTvQuality } from './browserFps'
import type { BrowserPlayerControls } from './browserPlayerControls'
import { castPlayPause, castSeek, castSeekBy, castSetVolume, castStop, castToggleMute, castVolumeBy, useCastState } from './cast'
import { follow, piecesSent } from './castState'
import { usePosition } from './components/music/player'
import {
  dlnaPause, dlnaResume, dlnaSeek, dlnaSeekBy, dlnaSetVolume, dlnaStop, dlnaToggleMute, dlnaVolumeBy, useDlnaState,
} from './dlnaControl'
import { LISTEN_SOURCE } from './listen'
import { pullBackFromTv, useMusicCasting } from './musicCast'
import { queueActions, useMusicQueue, useTrackInfo } from './musicQueue'
import { choicesOf } from './playbackChoices'
import { useCastSession } from './playbackSession'
import { usePrivateOpen } from './privateMode'
import { useMediaOptions } from './useMediaOptions'

const EVERY_MS = 2000
/** How long the shown position goes on by itself past the last one heard. */
const ON_ITS_OWN_S = 3
const NONE: AiPiece[] = []

/** What a TV plays, on a Chromecast or a DLNA TV alike, and how to drive it;
 *  null while nothing is cast. What only the panel shows is asked for while it
 *  is *open*. */
export function useCastPlayback(open: boolean) {
  const cast = useCastState()
  const dlna = useDlnaState()
  const session = useCastSession()
  const unlocked = usePrivateOpen()
  // The station on the TV: this then speaks for the queue, not for a video.
  const music = useMusicCasting()
  const q = useMusicQueue()
  const track = useTrackInfo(q)(q.items[q.current]?.track_id ?? '')
  const musicPosition = usePosition(q, track?.duration ?? 0)

  // Only one target is ever connected; DLNA takes precedence if both somehow are.
  const target: 'dlna' | 'chromecast' | null = dlna.connected ? 'dlna' : cast.connected ? 'chromecast' : null
  const tv = target === 'dlna'
  const ep = session?.episode
  // A file of Media listened to: its page is where it is read and changed.
  const sound = ep?.source === LISTEN_SOURCE
  const url = !target || music ? '' : tv ? dlna.mediaUrl : cast.mediaUrl
  // Any video of this server's can be sent at another quality or rate.
  const video = !!target && !music && !sound && (tv || /\/api\/(downloaded|stream)\//.test(cast.mediaUrl))
  /** To ask the server by: what the TV was sent is the server's to know. */
  const asked = tv ? undefined : cast.mediaUrl
  const position = tv ? dlna.position : cast.currentTime
  const paused = tv ? dlna.isPaused : cast.isPaused
  const reach = tv ? dlna.reach : 'ok' as const

  // What it plays at: a DLNA TV's from the server, a Chromecast's the last it was sent.
  const saved = { quality: useTvQuality(), fps: useTvFps() }
  const quality = (tv ? dlna.quality : null) ?? saved.quality
  const fps = (tv ? dlna.fps : null) ?? saved.fps
  const options = useMediaOptions(asked, video, quality)
  const { drawn } = choicesOf(options, quality || undefined, fps)
  const mode: PlayMode | null = !video ? null : tv ? dlna.mode : !cast.liveId ? 'untouched' : drawn ? 'ai' : 'reencoded'

  const at = useRef(position)
  useEffect(() => { at.current = position })

  // A Chromecast is sent the source's frames until the drawn ones are ready: asked which it is at.
  const asks = !tv && mode === 'ai'
  const [chromecastShows, setChromecastShows] = useState(false)
  useEffect(() => {
    if (!asks) return
    let live = true
    const ask = () => mediaAiShown(cast.mediaUrl, at.current).then(shown => { if (live) setChromecastShows(shown) })
    void ask()
    const timer = window.setInterval(() => { void ask() }, EVERY_MS)
    return () => { live = false; window.clearInterval(timer); setChromecastShows(false) }
  }, [asks, cast.mediaUrl])
  // Saved in the file, they show however it is sent.
  const aiShown = video && (Boolean(options?.saved_fps) || (mode === 'ai' && (tv || chromecastShows)))

  // The light round the bar needs them too, for whether a Chromecast's GPU keeps ahead.
  const measured = video && (open || (asks && aiShown))
  const [heard, setHeard] = useState<{ of: string; from: number; m: MediaMetrics } | null>(null)
  useEffect(() => {
    if (!measured) return
    let live = true
    const ask = async () => {
      if (document.hidden) return
      const from = at.current
      const m = await mediaMetrics(asked, from)
      if (live && m) setHeard({ of: url, from, m })
    }
    void ask()
    const timer = window.setInterval(() => { void ask() }, EVERY_MS)
    return () => { live = false; window.clearInterval(timer); setHeard(null) }
  }, [measured, asked, url])
  const m = heard?.of === url ? heard.m : null
  const from = m ? heard!.from : 0
  /** Seconds the TV was sent past where it was when asked. */
  const sent = m && (tv ? m.ahead : m.sent ?? null)
  const pieces = useMemo(
    () => (!m || mode !== 'ai' ? NONE : tv ? piecesSent(mode, from, m.ahead) : m.ai_pieces ?? NONE), [m, from, mode, tv],
  )

  // The AI voices it is sent with, and how far they are: asked for as long as
  // it plays, which is what keeps them being made.
  const [voices, sendingVoices] = useVoicesOf(video ? url : '', { ask: null, live: tv ? 'dlna' : cast.liveId, position, playing: !paused })

  // The timeline moves on between two answers, and stands still while the TV
  // is paused or silent.
  const clock = useRef({ shown: null as number | null, real: position, heard: 0, last: 0, plays: false, end: 0 })
  useEffect(() => { Object.assign(clock.current, { real: position, heard: performance.now() }) }, [position, url])
  useEffect(() => { clock.current.plays = !paused && reach === 'ok' }, [paused, reach])
  useEffect(() => { clock.current.end = sent === null ? 0 : from + sent }, [sent, from])
  const controls = useMemo<Pick<BrowserPlayerControls, 'position' | 'bufferedAhead'>>(() => {
    const still = typeof matchMedia === 'undefined' ? null : matchMedia('(prefers-reduced-motion: reduce)')
    const now = () => {
      const c = clock.current, time = performance.now(), dt = (time - c.last) / 1000
      if (c.shown !== null && (dt <= 0 || (still?.matches && dt < 1))) return c.shown
      c.last = time
      const own = c.plays ? Math.min(ON_ITS_OWN_S, (time - c.heard) / 1000) : 0
      return (c.shown = follow(c.shown, c.real + own, dt, c.plays))
    }
    return { position: now, bufferedAhead: () => Math.max(0, clock.current.end - now()) }
  }, [])

  if (!target) return null
  const its = tv
    ? {
        title: dlna.title, duration: dlna.duration, volume: dlna.volume, muted: dlna.muted, canSeek: true, canControlVolume: true,
        seek: dlnaSeek, seekBy: dlnaSeekBy, playPause: () => dlna.isPaused ? dlnaResume() : dlnaPause(),
        toggleMute: dlnaToggleMute, setVolume: dlnaSetVolume, volumeBy: dlnaVolumeBy, stop: dlnaStop as () => unknown,
      }
    : {
        title: cast.title, duration: cast.duration, volume: cast.volume, muted: cast.muted, canSeek: cast.canSeek, canControlVolume: cast.canControlVolume,
        seek: castSeek, seekBy: castSeekBy, playPause: castPlayPause,
        toggleMute: castToggleMute, setVolume: castSetVolume, volumeBy: castVolumeBy, stop: castStop as () => unknown,
      }
  return {
    target, url, asked, session, ep, sound, music, video, reach, position, paused,
    device: (tv ? dlna.device : cast.deviceName) || music?.device || session?.device || '',
    ...its,
    ...(music && {
      position: musicPosition, duration: track?.duration ?? 0, paused: !q.playing, canSeek: false, title: track?.title ?? '',
      playPause: () => void queueActions.transport(q.playing ? 'pause' : 'play', { position: musicPosition }),
      stop: () => void pullBackFromTv(music),
    }),
    /** The track the station plays. */
    song: music ? { artist: q.items[q.current]?.artist || track?.artist || '', id: q.items[q.current]?.track_id ?? '' } : null,
    /** Private, and nobody may see it here. */
    locked: (tv && !dlna.mediaUrl && dlna.title === 'Something is playing') || (!!ep?.private && !unlocked),
    /** Told only that a TV plays with no length to it. */
    live: video && !!options && !options.length && !options.measuring && !(its.duration > 0) && position > 0,
    quality, fps, options, mode, drawn, aiShown, fallen: tv && dlna.fallen, stopped: tv && dlna.stopped,
    liveId: tv ? 'dlna' : cast.liveId,
    metrics: m, sent, pieces, controls, voices, sendingVoices,
    /** Whether the GPU still keeps ahead of a Chromecast; a DLNA TV is sent one
     *  stream, drawn as it goes, and there is nothing to be ahead of. */
    behind: !tv && Boolean(m?.working && m.ai_ahead !== null && m.ai_ahead < 6),
  }
}
export type CastPlayback = NonNullable<ReturnType<typeof useCastPlayback>>
