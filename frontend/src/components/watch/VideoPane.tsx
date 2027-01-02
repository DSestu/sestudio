import Hls from 'hls.js'
import hlsWorker from 'hls.js/dist/hls.worker.js?url'
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type VideoHTMLAttributes } from 'react'
import {
  isHLSProvider, MEDIA_KEY_SHORTCUTS, MediaPlayer, MediaProvider, TextTrack, Track, useMediaState, type MediaPlayerInstance, type VideoQuality,
} from '@vidstack/react'
import { defaultLayoutIcons, DefaultVideoLayout } from '@vidstack/react/player/layouts/default'
import '@vidstack/react/player/styles/default/theme.css'
import '@vidstack/react/player/styles/default/layouts/video.css'
import { castLive, mediaPlan, mediaPlayhead, voicesState, type MediaPlan, type StreamSource } from '../../api'
import { isDocumentPiPSupported } from '../../documentPiP'
import { useMediaOptions } from '../../useMediaOptions'
import { setBrowserAiShown, setBrowserSpeed, useBrowserFps, useBrowserQuality, useBrowserSpeed } from '../../browserFps'
import { SOUND_FROM, withFps } from '../../frameRates'
import type { PlayableEpisode } from '../../providers'
import { episodeKey, resumePointFor, saveProgress, setWatched } from '../../watchState'
import { endBrowserPlayback, sameEpisode, startBrowserPlayback, updateBrowserPlayback, useCastSession } from '../../playbackSession'
import { savedLight } from '../../aiAura'
import { isOnScreen } from './onScreen'
import { holdPieces, PAUSE_SETTLES_MS, piecesFrom, replaceHere, swapDue, type Hls as SwapHls, type Remade } from '../../aiSwap'
import { keepsUp } from '../../keepsUp'
import { LANGUAGE, pickVoices, readAsk, setVoicesState, useVoicesAsk } from '../../aiVoices'
import { dropStreamCaptions } from '../../streamCaptions'
import { setBrowserPlayerControls, type BrowserPlayerControls } from '../../browserPlayerControls'
import { loadPlayerPrefs, savePlayerPrefs } from '../../playerPrefs'
import { applySubtitleStyle } from '../../subtitleStyle'
import { subtitlesOf, useSubtitles } from '../../subtitles'
import { addLine, AI_TRACK, fillNative, isAi, LATE_TRACK, lateLines } from '../../aiTrack'
import { usePiPWindow } from '../../pipSession'
import { usePrivateUrl } from '../../privateMode'
import { useActiveServer } from '../../servers'
import PictureAura from './PictureAura'
import BufferingInfo, { bufferedAhead } from './BufferingInfo'

/** Persist progress at most every SAVE_INTERVAL ms of playback. */
const SAVE_INTERVAL = 5000
/** No cast nor AirPlay by the browser itself. */
const NO_REMOTE = { disableRemotePlayback: true, controlsList: 'noremoteplayback', 'x-webkit-airplay': 'deny' } as VideoHTMLAttributes<HTMLMediaElement>

/** The player's own keys without `<` and `>`: one stray press slowed every video. */
const SHORTCUTS = { ...MEDIA_KEY_SHORTCUTS, speedUp: undefined, slowDown: undefined }

/** Times a source is loaded again after an error before it counts as dead. */
const RELOADS = 2

/** How long a re-encoded stream may sit with nothing to play before the
 *  source's own stream plays instead. A segment takes the server a few seconds. */
const STUCK_MS = 20_000
/** Given up on that way, the AI voices are tried again in the background once
 *  ready this far ahead, each try twice as long after the last as the one before. */
const BACK_AHEAD_S = 30
const BACK_EVERY_MS = 60_000

interface Props {
  ep: PlayableEpisode
  source: StreamSource | null
  probing: boolean
  /** Why there is no source *yet*, when the wait is expected (a copy being
   *  rebuilt on the server) rather than a search that came up empty. */
  pending?: string | null
  /** The server's reason the last source failed, shown when none is left. */
  failure?: string | null
  /** Title of the episode queued after this one, if any. */
  nextTitle: string | null
  /** The next video's thumbnail: the countdown becomes a corner card over the
   *  picture instead of covering it (YouTube and Twitch videos). */
  nextThumb?: string
  autoplay: boolean
  /** The source failed even loaded again: hand it up as dead. */
  onSourceError: () => void
  /** Probe every source again, from the "no source" overlays. */
  onRetry: () => void
  onAdvance: () => void
  /** Report the live position outward (for cast handoff). */
  onPosition: (seconds: number) => void
}

/**
 * In-browser playback surface. The player element is never unmounted between
 * episodes — its `src` is swapped only once the next source is ready, so an
 * autoplay transition preserves fullscreen (the browser won't let us re-enter
 * fullscreen without a user gesture on `ended`).
 */
/** The one of *qualities* at *height*, or the closest below it (the lightest if
 *  none is). */
function closest<Q extends { height: number }>(qualities: readonly Q[], height: number): Q {
  const fits = qualities.filter(q => q.height <= height)
  return fits.length
    ? fits.reduce((a, b) => (b.height > a.height ? b : a))
    : qualities.reduce((a, b) => (b.height < a.height ? b : a))
}

/** Play *player*'s rendition closest to *height*. Setting `selected` switches
 *  without a request event. */
function pickQuality(player: MediaPlayerInstance, height: number): void {
  if (!player.qualities.length) return
  const pick = closest(player.qualities.toArray(), height)
  if (pick.selected) return
  // The one hls.js is loading already is only held to: a switch drops the
  // segment under way for the same one.
  const hls = isHLSProvider(player.provider) ? player.provider.instance : null
  const loading = hls?.levels[hls.loadLevel]?.height === pick.height
  player.qualities.switch = loading ? 'load' : 'current'
  pick.selected = true
  player.qualities.switch = 'current'
}

/** Seconds of AI frames ready past the segment playing under which the GPU is
 *  falling behind: less than a segment. */
const BEHIND_S = 6
type Light = BrowserPlayerControls['light']
const UNLIT: Light = { on: false, jumped: false, behind: false }

/** Drop what hls.js buffered past the next segment and fetch it again: the
 *  same level (or Auto again) asked for, which it takes as a switch. */
function refetchAhead(player: MediaPlayerInstance | null): void {
  const provider = player?.provider
  if (!isHLSProvider(provider) || !provider.instance) return
  // The level picked (-1 for Auto), not the one on screen: that is still the
  // lighter one playback started on until the pick's first segment shows.
  provider.instance.nextLevel = provider.instance.manualLevel
}

/** How many seconds hls.js reads ahead, changed as it plays. */
/** hls.js's read-ahead: *seconds* and no more, or its own when null — half a
 *  minute, and up to 60 MB (600 s at most) of a quality whose bitrate is low.
 *  Both bounds: the second alone has a player buffer two minutes of the
 *  source's rate past the AI frames it is waiting for. */
function readAheadLimits(seconds: number | null) {
  return { maxBufferLength: seconds ?? 30, maxMaxBufferLength: seconds ?? 600 }
}

function setReadAhead(player: MediaPlayerInstance | null, seconds: number | null): void {
  const provider = player?.provider
  if (isHLSProvider(provider) && provider.instance) {
    Object.assign(provider.instance.config, readAheadLimits(seconds))
  }
}

export default function VideoPane({
  ep: episode, source, probing, pending = null, failure = null, nextTitle, nextThumb, autoplay, onSourceError, onRetry, onAdvance, onPosition,
}: Props) {
  // What plays: a source, and how the server says to play it for the quality
  // and frame rate picked. Kept until the next answer, so the video plays on
  // through a change, and through the search for the next episode's source.
  const [shown, setShown] = useState<{ key: string; source: StreamSource; plan: MediaPlan } | null>(null)
  // By what is on screen, not by what was picked: until the copy shows, the
  // video itself plays on, and the other way round.
  const slowed = Boolean(shown?.source.slowed)
  const ep = useMemo(() => (slowed ? { ...episode, slowed } : episode), [episode, slowed])
  const ownKey = episodeKey(episode)
  const ownScreen = isOnScreen(shown, ownKey, source)
  const playerRef = useRef<MediaPlayerInstance>(null)
  const lastSaveRef = useRef(0)
  const pickingQuality = useRef(false)
  // `resumeTo` is the pending resume seek, applied once the source can play.
  // State (not a ref) so it can be re-armed during render when the episode changes.
  const [resumeTo, setResumeTo] = useState<number | null>(() => resumePointFor(ep))
  // Auto-next countdown (seconds remaining); null when not counting.
  const [nextIn, setNextIn] = useState<number | null>(null)

  const pref = useBrowserQuality()
  // Through another server the link is not the LAN: "Source" would load the
  // heaviest rendition (a 4K file at 40 Mbit/s over a 20 Mbit/s tunnel never
  // starts). Auto lets the player fit the link, and the server re-encodes.
  const remote = useActiveServer() !== null
  const quality = remote && pref === undefined ? 0 : pref
  const fps = useBrowserFps()
  // How fast it plays. The server draws the frames for that speed, so that as
  // many are on screen each second as were picked (docs/SPEC-slow-motion.md).
  const speed = useBrowserSpeed()
  const silent = speed < SOUND_FROM
  const ai = useVoicesAsk(ep, source)
  // Whether the picks are on offer: AI rates come once the server has set
  // itself up for them, all of them once it knows the video's length, and how
  // to play is then asked again.
  const known = useMediaOptions(source?.url, source !== null, quality, speed)
  const offered = !known?.measuring && (!fps || !known || known.frame_rates.includes(fps))

  // Paused by hand as its source changes: the new one waits too, where it was.
  const [still, setStill] = useState(false)
  const playedKey = useRef('')
  const [planFailure, setPlanFailure] = useState<string | null>(null)
  const refusedRef = useRef<() => void>(() => {})
  const epRef = useRef(ep)
  const ownKeyRef = useRef(ownKey)
  useEffect(() => { epRef.current = ep; ownKeyRef.current = ownKey })
  useEffect(() => {
    refusedRef.current = () => { if (shown?.source !== source) onSourceError() }
  })
  useEffect(() => {
    if (!source) return
    const asked = new AbortController()
    // `offered` only asks again: the server says itself which rates it draws.
    void offered
    mediaPlan({ url: source.url, screen: 'browser', quality: quality ?? 0, auto: quality === 0, fps, speed, ai }, asked.signal)
      .then(plan => {
        if (asked.signal.aborted) return
        const was = playerRef.current?.state
        setStill(!!was && was.started && was.paused && !was.ended && playedKey.current === episodeKey(epRef.current))
        setShown({ key: ownKeyRef.current, source, plan })
        setPlanFailure(null)
      })
      .catch((err: Error) => {
        // A change refused leaves playing what plays; a source, gives it up.
        if (asked.signal.aborted) return
        setPlanFailure(err.message)
        refusedRef.current()
      })
    return () => asked.abort()
  }, [source, quality, fps, speed, offered, ai])
  const displaySource = shown?.source ?? null
  const sidecars = useSubtitles(displaySource)

  // A source whose re-encoding fell behind for good plays untouched instead
  // (see `STUCK_MS`); the pick stays for the next source, and another rate or
  // other voices picked try the re-encoding again.
  const [plainFor, setPlainFor] = useState<{ src: StreamSource; fps: number; ai: string } | null>(null)
  if (plainFor && plainFor.ai !== ai) setPlainFor(null)
  const fallback = shown?.plan.untouched
  const forcedPlain = Boolean(fallback) && plainFor?.src === displaySource && plainFor?.fps === fps
  const playable = forcedPlain ? fallback : shown?.plan
  const mode = !shown || forcedPlain ? 'untouched' : shown.plan.mode
  const encoded = mode !== 'untouched'
  const playingFps = encoded && shown ? shown.plan.fps : 0
  const playUrl = playable?.url ?? ''
  // Played re-encoded, with the video untouched to fall back on.
  const reencoded = encoded && Boolean(fallback)
  // Where this episode played to, to the second, for a reload of it (see `armedSrc`).
  const epKey = episodeKey(ep)
  // A speed is for the video it was picked on.
  useEffect(() => () => setBrowserSpeed(1), [epKey])
  const [heldAt, setHeldAt] = useState<{ key: string; at: number } | null>(null)
  const startAt = () => Math.floor((heldAt?.key === epKey ? heldAt.at : resumePointFor(ep, shown?.plan.duration)) ?? 0)
  // Re-encoded, the rate a video loads at. A change while it plays goes to the
  // server under the video's own `live` id, as a cast's does, and the player
  // fetches again what it had buffered past the next segment: no reload, no
  // jump. Moving to or from the untouched video reloads the player where it was.
  // `at`: where it starts, so the server makes those segments first, not the opening ones.
  const [loaded, setLoaded] = useState(() => ({
    url: playUrl, fps: playingFps, ai, live: Math.random().toString(36).slice(2), at: startAt(),
  }))
  // AI voices keep a live stream half a minute back, where another load of it
  // starts: changed in place, it would stand still for as long.
  const onAir = encoded && shown?.plan.kind === 'hls' && !shown.plan.duration
  if (loaded.url !== playUrl || (onAir && !loaded.ai && ai)) {
    setLoaded(() => ({
      url: playUrl, fps: playingFps, ai, live: Math.random().toString(36).slice(2), at: startAt(),
    }))
  }
  // Reloads of the source shown after an error (see `handleError`). A reload
  // is a new URL — the server ignores the extra parameter — which the player
  // loads like another source and resumes where it played.
  const [reload, setReload] = useState<{ src: StreamSource | null; n: number }>({ src: null, n: 0 })
  const reloads = reload.src === displaySource ? reload.n : 0
  const loadUrl = encoded
    ? `${withFps(playUrl, loaded.fps)}&live=${loaded.live}${loaded.ai ? `&ai=${loaded.ai}` : ''}${loaded.at ? `&at=${loaded.at}` : ''}`
    : playUrl
  const mediaUrl = loadUrl && reloads
    ? `${loadUrl}${loadUrl.includes('?') ? '&' : '?'}reload=${reloads}`
    : loadUrl
  const mediaUrlRef = useRef(mediaUrl)
  useEffect(() => { mediaUrlRef.current = mediaUrl }, [mediaUrl])
  const mediaKind = playable?.kind
  const sent = useRef<Record<string, { fps: number; ai: string }>>({})
  useEffect(() => {
    if (!encoded) return
    const was = sent.current[loaded.live] ?? loaded
    if (playingFps === was.fps && ai === was.ai) return
    sent.current[loaded.live] = { fps: playingFps, ai }
    castLive(loaded.live, 0, playingFps, ai).then(() => refetchAhead(playerRef.current)).catch(() => {})
  }, [loaded, encoded, playingFps, ai])

  // While AI frames are asked for, say where it plays every few seconds: the
  // server draws from just past there. It answers how far ahead it has them
  // drawn, which is how far the player reads ahead — never so far that it
  // asks for segments not drawn yet and is sent the source's rate — and
  // whether to swap: fetch again what it buffered at the source's rate, so
  // AI frames show from the next segment rather than after that plays out —
  // and whether the segment playing was sent drawn, which is what the frame
  // rate's LIVE mark shows: the server knows what it sent each segment as.
  // Not swapped again within a segment's length: a refetch empties the buffer
  // past the next segment, and asked twice it would empty it again before it
  // refilled. But asked again after: a swap whose refetch came back at the
  // source's rate (the next one not drawn in time) is otherwise never retried,
  // and AI frames pile up on the server unsent.
  // Paused too: a pause is when the server gets ahead, and the player is to
  // hold the AI frames by the time it plays on.
  const drawing = mode === 'ai'
  // The light round the picture (see `PictureAura`): AI frames on screen, but out the
  // moment playback jumps, until the server has answered for the new place.
  const [light, setLight] = useState(UNLIT)
  // Seconds of AI frames, and of AI voices, ready past what plays: it reads
  // ahead no further than the least of them. And its last swap, for either.
  const made = useRef({ frames: Infinity, voices: Infinity })
  const swapped = useRef<Parameters<typeof swapDue>[2]>(null)
  const readMade = () => setReadAhead(
    playerRef.current, Math.min(30, Math.max(8, Math.min(made.current.frames, made.current.voices) - 6)),
  )
  const swapNow = (p: MediaPlayerInstance, at: number) => {
    if (!swapDue(performance.now(), p.paused ? at : null, swapped.current)) return
    swapped.current = { when: performance.now(), at }
    refetchAhead(p)
  }
  // When it was last paused, null while it plays: a pause that lasts is time to
  // make the piece it stopped in as asked too, which was sent before it could be.
  const pausedAt = useRef<number | null>(0)
  const stopped = (p: MediaPlayerInstance) =>
    p.paused && performance.now() - (pausedAt.current ?? 0) >= PAUSE_SETTLES_MS
  const remade = useRef<Remade | null>(null)
  const remaking = useRef(false)
  // Fetched first, then put in place of what is buffered, so that playing on
  // never waits for it. Played on meanwhile, only what follows is swapped.
  const remake = async (p: MediaPlayerInstance, at: number, what: 'frames' | 'voices') => {
    const provider = p.provider
    const last = remade.current?.at === at ? remade.current : { at, frames: false, voices: false }
    if (remaking.current || last[what] || !isHLSProvider(provider) || !provider.instance) return
    remaking.current = true
    remade.current = { ...last, [what]: true }
    const hls = provider.instance as unknown as SwapHls
    const urls = piecesFrom(hls, at)
    const held = urls.length > 0 && await holdPieces(hls, urls, AbortSignal.timeout(20_000))
    remaking.current = false
    if (playerRef.current !== p || provider.instance as unknown !== hls) return
    swapped.current = { when: performance.now(), at }
    if (held && p.paused && Math.abs(p.currentTime - at) < 0.1) replaceHere(hls)
    else refetchAhead(p)
  }
  // Played slowed, a piece lasts up to a minute: the one on screen is put in as
  // soon as it is drawn. It alone, as those after may not be.
  const remakeSlowly = async (p: MediaPlayerInstance) => {
    const provider = p.provider
    if (remaking.current || !swapDue(performance.now(), null, swapped.current)) return
    if (!isHLSProvider(provider) || !provider.instance) return
    remaking.current = true
    const hls = provider.instance as unknown as SwapHls
    const urls = piecesFrom(hls, p.currentTime, 1)
    const held = urls.length > 0 && await holdPieces(hls, urls, AbortSignal.timeout(20_000))
    remaking.current = false
    if (playerRef.current !== p || provider.instance as unknown !== hls) return
    const at = p.currentTime
    swapped.current = { when: performance.now(), at }
    // Not the piece it is in any more: nothing to put in place.
    if (!held || piecesFrom(hls, at, 1)[0] !== urls[0]) return
    remade.current = { at, frames: true, voices: false }
    replaceHere(hls)
  }
  // Has the server told at once, not at the next of its rounds.
  const tellNow = useRef<{ frames?: () => void; voices?: () => void }>({})
  useEffect(() => {
    if (!drawing) {
      setBrowserAiShown(false)
      made.current.frames = Infinity
      return
    }
    let live = true
    const tell = async () => {
      const p = playerRef.current
      if (!p || !p.state.canPlay) return
      const at = p.currentTime
      const { swap, ready, shown, remade: whole } = await mediaPlayhead(playUrl, at, stopped(p), speed)
      if (!live) return
      setBrowserAiShown(shown)
      if (!p.state.seeking && Math.abs(p.currentTime - at) < 3) {
        setLight(was => {
          // Not while a pause's piece is fetched again: the old one is still on screen.
          const on = shown && (was.on || (!p.state.waiting && !remaking.current))
          const next = { on, jumped: !on && was.jumped, behind: on && ready < BEHIND_S * speed && p.duration - at > 2 * BEHIND_S }
          return next.on === was.on && next.jumped === was.jumped && next.behind === was.behind ? was : next
        })
      }
      made.current.frames = ready
      readMade()
      if (whole && p.paused) void remake(p, at, 'frames')
      else if (whole) void remakeSlowly(p)
      else if (swap && !remaking.current) swapNow(p, at)
    }
    tellNow.current.frames = () => { void tell() }
    // Each second: LIVE follows within one of a segment's start.
    const timer = window.setInterval(() => { void tell() }, 1000)
    return () => { live = false; window.clearInterval(timer) }
  }, [drawing, playUrl, speed])

  // The AI voices: said every couple of seconds where it plays, which keeps the
  // server working past there; it answers how far it is, when to fetch again
  // what was sent without them, and the lines of the AI subtitles, which go in
  // a track of their own beside the video's. So do those of a dub that is late.
  const asked = readAsk(ai)
  const voicing = encoded && Boolean(asked.dub || asked.balance)
  const voicesUrl = encoded ? playUrl : displaySource?.url ?? ''
  // The untouched video plays in place of the voices asked for: this is the
  // stream to go back to, once they are ready and it keeps up.
  const giveBack = forcedPlain && shown && (asked.dub || asked.balance)
    ? `${withFps(shown.plan.url, shown.plan.fps)}&ai=${ai}` : ''
  const tried = useRef<{ src: StreamSource | null; n: number; when: number }>({ src: null, n: 0, when: 0 })
  useEffect(() => {
    made.current.voices = Infinity
    if (!voicesUrl) return
    const p = playerRef.current
    const { dub, subs } = readAsk(ai)
    const track = subs && p ? new TextTrack({
      id: AI_TRACK, kind: 'subtitles', language: subs === 'src' ? '' : subs,
      label: `${subs === 'src' ? 'As spoken' : LANGUAGE[subs]} (AI)`,
    }) : null
    if (track) {
      p!.textTracks.add(track)
      track.setMode('showing')
    }
    const showLate = voicing && dub && !subs
      ? lateLines(dub, `${LANGUAGE[dub]} (until the voices are ready)`) : null
    const held = new Set<string>()
    let live = true
    let have = ''
    let timer = 0
    const probe = new AbortController()
    const goBack = async (p: MediaPlayerInstance, onAir?: boolean) => {
      if (tried.current.src !== displaySource) tried.current = { src: displaySource, n: 0, when: -Infinity }
      const last = tried.current
      if (performance.now() - last.when < BACK_EVERY_MS * 2 ** (last.n - 1)) return
      tried.current = { src: displaySource, n: last.n + 1, when: performance.now() }
      const at = Math.floor(p.currentTime)
      const url = `${giveBack}&live=${Math.random().toString(36).slice(2)}&at=${at}`
      // Paused meanwhile, it stays as it is: a reload would play on.
      // A live playlist counts from its own first segment.
      if (await keepsUp(url, onAir ? 0 : at, probe.signal) && live && !p.paused) setPlainFor(null)
    }
    const tell = async () => {
      // With voices asked for, those still to come are waited for: made from
      // what is heard meanwhile, they would be made again.
      const listed = displaySource && (ai ? await subtitlesOf(displaySource) : displaySource.subtitles)
      if (!live) return
      const captions = listed?.map(s => ({ url: s.proxy_url, lang: s.lang, label: s.label }))
      const p = playerRef.current
      const at = p?.currentTime ?? 0
      const state = await voicesState({ url: voicesUrl, position: at, ask: ai, playing: p ? !stopped(p) : false, captions, have })
      if (!live) return
      if (state) setVoicesState(giveBack ? { ...state, plain: true } : state)
      // A live stream makes none until it is played with them.
      const due = state && (state.live || state.done || (state.until ?? 0) - at > BACK_AHEAD_S)
      if (giveBack && p && !p.paused && due) void goBack(p, state.live)
      if (p && state && 'until' in state) {
        made.current.voices = voicing ? Math.max(0, (state.until ?? 0) - at) : Infinity
        if (voicing) readMade()
        if (voicing && state.remade && p.paused) void remake(p, at, 'voices')
        else if (voicing && state.swap && !remaking.current) swapNow(p, at)
      }
      if (track && state?.lines) {
        have = state.lines_at ?? ''
        for (const { a, b, text } of state.lines) {
          const id = `${a} ${text}`
          if (held.has(id)) continue
          held.add(id)
          addLine(track, { a, b, text })
        }
      }
      if (p && track) fillNative(p, track)
      if (p?.state.started) showLate?.(p, state?.speech ?? [])
      // Nothing asked, or nothing that can be: once is enough to know what may be.
      // Each second until the voices are on: they show from the next segment.
      const late = voicing && state && 'until' in state && state.starts !== 0
      window.clearTimeout(timer)
      if (ai && (!state || 'until' in state || state.setup)) timer = window.setTimeout(() => { void tell() }, late || p?.paused ? 1000 : 2000)
    }
    tellNow.current.voices = () => { window.clearTimeout(timer); void tell() }
    void tell()
    return () => {
      live = false
      probe.abort()
      window.clearTimeout(timer)
      setVoicesState(null)
      if (track) p!.textTracks.remove(track)
      if (p) showLate?.(p, [])
    }
  }, [ai, voicing, voicesUrl, displaySource, giveBack])

  // Seconds the player reads ahead: hls.js's own half minute, or little more
  // than a segment to start with while AI frames are asked for — whatever it
  // holds at the source's rate plays before them. The check-in above raises it
  // as far as the server has them drawn.
  const readAhead = drawing || voicing ? 8 : null
  const readAheadRef = useRef(readAhead)
  useEffect(() => {
    readAheadRef.current = readAhead
    setReadAhead(playerRef.current, readAhead)
  }, [readAhead])

  // Drives the layout choice below: the small (mobile) layout drops the
  // timeline, which is wrong for a popped-out window.
  const pipWindow = usePiPWindow()

  // Open/refresh the playback session for the current episode.
  useEffect(() => { startBrowserPlayback(ep) }, [ep])
  useEffect(() => () => endBrowserPlayback(), [])

  // Hand-off: when the episode shown here is the one now casting to a TV, pause
  // local playback so we don't double up audio. Casting a *different* episode
  // leaves this player running (dual playback — issue #19).
  const castSession = useCastSession()
  const castedSameEp = sameEpisode(castSession?.episode, ep)
  const isPrivate = usePrivateUrl(source?.url) || !!ep.private
  useEffect(() => {
    if (castedSameEp) playerRef.current?.pause()
  }, [castedSameEp])

  // Expose play/pause + paused state to out-of-view surfaces (the mini-player).
  const [paused, setPaused] = useState(true)
  const fullscreen = useMediaState('fullscreen', playerRef)
  // AI frames saved in the file (SPEC-improved-downloads D7): lit whenever it
  // plays, whatever its quality, and out while it seeks or buffers as live.
  const saved = Boolean(shown?.plan.saved_fps)
  const started = useMediaState('started', playerRef)
  const seeking = useMediaState('seeking', playerRef)
  const waiting = useMediaState('waiting', playerRef)
  const shines = useMemo(
    () => (saved ? savedLight({ started, seeking, waiting }) : drawing ? light : UNLIT),
    [saved, started, seeking, waiting, drawing, light],
  )
  const broadcast = useMediaState('live', playerRef) || onAir
  const [qualities, setQualities] = useState<number[]>([])
  const textTracks = useMediaState('textTracks', playerRef)
  const textTrack = useMediaState('textTrack', playerRef)
  const captions = useMemo(
    () => textTracks.filter(t => !isAi(t) && (t.kind === 'subtitles' || t.kind === 'captions'))
      .map(t => ({ label: t.label, lang: t.language, showing: t === textTrack })),
    [textTracks, textTrack],
  )
  // The same two dead ends the overlays below show, for the mini-player's own compact state.
  const failed = !displaySource && !probing && !pending && !source
    ? (failure ?? planFailure)?.replace(/^All providers failed — [\w-]+: /, '') || 'No playable source'
    : displaySource && !probing && !source ? 'No working source' : null
  const onRetryRef = useRef(onRetry)
  useEffect(() => { onRetryRef.current = onRetry })
  useEffect(() => {
    setBrowserPlayerControls({
      mode,
      light: shines,
      qualities,
      failure: failed,
      retry: () => onRetryRef.current(),
      isPaused: paused,
      live: broadcast,
      playPause: () => {
        const p = playerRef.current
        if (!p) return
        if (p.paused) void p.play(); else p.pause()
      },
      resumeAt: (seconds: number) => {
        const p = playerRef.current
        if (!p) return
        p.currentTime = seconds
        void p.play()
      },
      position: () => playerRef.current?.currentTime ?? 0,
      bufferedAhead: () => {
        const p = playerRef.current
        return p ? bufferedAhead(p.state.buffered, p.state.currentTime) : 0
      },
      waiting: () => playerRef.current?.state.waiting ?? false,
      height: () => playerRef.current?.state.quality?.height ?? 0,
      captions,
      showCaption: index => {
        const list = playerRef.current?.textTracks.toArray()
          .filter(t => !isAi(t) && (t.kind === 'subtitles' || t.kind === 'captions')) ?? []
        for (const [i, t] of list.entries()) t.setMode(i === index ? 'showing' : 'disabled')
        savePlayerPrefs({ subtitleLang: index === null ? null : list[index]?.language ?? null })
      },
      frames: () => {
        const q = playerRef.current?.el?.querySelector('video')?.getVideoPlaybackQuality?.()
        return q ? { total: q.totalVideoFrames, dropped: q.droppedVideoFrames } : null
      },
    })
  }, [paused, qualities, failed, mode, shines, captions, broadcast])
  useEffect(() => () => setBrowserPlayerControls(null), [])

  // `handleCanPlay` does the same for each source, as a load sets it back.
  useEffect(() => {
    const p = playerRef.current
    if (p?.state.canPlay) p.muted = loadPlayerPrefs().muted || silent
  }, [silent])

  // A quality picked while it plays: Auto, or the rendition closest below.
  useEffect(() => {
    const p = playerRef.current
    if (!p || p.qualities.length < 2) return
    if (quality === 0) p.qualities.autoSelect()
    else pickQuality(p, quality ?? Infinity)
  }, [quality, mediaUrl])

  // Push the saved caption appearance onto :root. vidstack's own Caption Styles
  // menu writes the same variables but only for the session, so without this a
  // tuned setup is lost on reload.
  useEffect(() => { applySubtitleStyle() }, [])

  // Re-arm the resume position when the episode changes. Done during render
  // (not in an effect) so it lands in the same pass as the episode switch.
  // Keyed on episode identity, not object identity: a re-render of the parent
  // can hand us an equal-but-new object, and disarming on that would cancel a
  // running auto-next countdown.
  const [armedEp, setArmedEp] = useState(epKey)
  if (armedEp !== epKey) {
    setArmedEp(epKey)
    setResumeTo(resumePointFor(ep))
    setNextIn(null)
  }

  // A new source for the *same* episode — another audio track, a fallback to a
  // different host, the untouched stream for the re-encoded one or back —
  // reloads the media, and a reload starts at zero: it resumes where it played,
  // or failing that where progress was last saved, now that its length is known.
  const srcKey = mediaUrl
  const [armedSrc, setArmedSrc] = useState(srcKey)
  if (armedSrc !== srcKey) {
    setArmedSrc(srcKey)
    if (srcKey) {
      setResumeTo(heldAt?.key === epKey ? heldAt.at : resumePointFor(ep, shown?.plan.duration))
    }
  }

  // hls.js starts loading at the resume point rather than at 0:00, seeking
  // there only once the opening segment came: for a stream the server
  // re-encodes, that was a whole segment made and fetched for nothing.
  const resumeRef = useRef(resumeTo)
  useLayoutEffect(() => { resumeRef.current = resumeTo }, [resumeTo])

  // A re-encoded stream with nothing to play for `STUCK_MS` — the host too slow
  // to read it from (one request every 2 s), the server too busy — gives way to
  // the source's own stream, where it played. A pause by hand is not waiting.
  useEffect(() => {
    if (!reencoded || !displaySource) return
    const src = displaySource
    let stuckSince: number | null = null
    const timer = window.setInterval(() => {
      const p = playerRef.current
      if (!p) return
      const { paused, started, buffered, currentTime } = p.state
      if ((paused && started) || bufferedAhead(buffered, currentTime) >= 1) {
        stuckSince = null
        return
      }
      stuckSince ??= performance.now()
      if (performance.now() - stuckSince >= STUCK_MS) {
        setPlainFor({ src, fps, ai })
        setReload({ src: null, n: 0 })
      }
    }, 1000)
    return () => window.clearInterval(timer)
  }, [reencoded, displaySource, mediaUrl, fps, ai])

  // Pending retry of a refused autoplay; cleared on unmount so a torn-down
  // player never starts playing into nothing.
  const retryRef = useRef(0)
  useEffect(() => () => window.clearTimeout(retryRef.current), [])

  /** Ask for playback again after vidstack's own attempt was refused.
   *
   *  It asks the moment the player reports it can play. For a source the server
   *  transcodes as it goes, that lands before the first segment has been
   *  encoded: the request is refused for want of data, and nothing repeats it,
   *  so a player that becomes ready half a second later sits there paused.
   *
   *  Guarded on `started`, which is false only while nothing has played yet —
   *  so this can never restart something the viewer paused by hand. */
  function handleAutoPlayFail() {
    let tries = 0
    const retry = () => {
      const p = playerRef.current
      if (!p || castedSameEp || p.state.started || !p.paused || tries++ >= 5) return
      p.play().catch(() => { retryRef.current = window.setTimeout(retry, 500) })
    }
    retryRef.current = window.setTimeout(retry, 400)
  }

  // Pending answer to a player error; cleared on unmount.
  const recoverRef = useRef(0)
  useEffect(() => () => window.clearTimeout(recoverRef.current), [])

  /** A player error, answered by loading the source again rather than dropping
   *  it: the server may still be encoding the first segment, or the network
   *  dropped a moment. Handed up as dead only once RELOADS reloads failed too.
   *
   *  Ignored when it came from a source already replaced — it would blame the
   *  new one — and when the video plays on through it: hls.js stopped fetching,
   *  and is told to fetch again rather than the source reloaded. */
  function handleError() {
    const p = playerRef.current
    const url = mediaUrl
    if (!p || !url || p.state.source?.src !== url) return
    const at = p.currentTime
    const n = reloads
    const src = displaySource
    window.clearTimeout(recoverRef.current)
    recoverRef.current = window.setTimeout(() => {
      const q = playerRef.current
      if (!q || mediaUrlRef.current !== url) return
      if (q.currentTime > at + 1) {
        if (isHLSProvider(q.provider)) q.provider.instance?.startLoad()
        return
      }
      if (n < RELOADS) setReload({ src, n: n + 1 })
      // The re-encoding failed: the source's own stream before giving the source up.
      else if (reencoded && src) {
        setPlainFor({ src, fps, ai })
        setReload({ src: null, n: 0 })
      } else onSourceError()
    }, 2000 * (n + 1))
  }

  // Tick the auto-next countdown; the advance happens in the timer callback.
  useEffect(() => {
    if (nextIn === null) return
    const t = window.setTimeout(() => {
      if (nextIn <= 1) { setNextIn(null); onAdvance() }
      else setNextIn(nextIn - 1)
    }, 1000)
    return () => window.clearTimeout(t)
  }, [nextIn, onAdvance])

  function handleCanPlay() {
    const p = playerRef.current
    if (!p) return
    if (p.paused) pausedAt.current = performance.now()
    // Restore persisted preferences on every (re)loaded source.
    const prefs = loadPlayerPrefs()
    p.volume = prefs.volume
    p.muted = prefs.muted || silent
    // vidstack matches `preferredLang` against the track languages itself, so
    // this re-selects the chosen subtitles on each new source. Left alone when
    // the user has never picked, so the host's own `default` track still wins.
    const own = p.textTracks.getById(AI_TRACK)
    if (own) own.setMode('showing')
    else if (prefs.subtitleLang !== undefined) {
      p.textTracks.preferredLang = prefs.subtitleLang
    }
    // A freshly loaded source restarts the save throttle.
    lastSaveRef.current = 0
    if (resumeTo !== null) {
      setResumeTo(null)
      p.currentTime = resumeTo
    }
  }

  /** The remembered quality: a height, 0 for Auto, undefined for the best. */
  function wantedQuality(): number | undefined {
    const saved = loadPlayerPrefs().quality
    return remote && saved === undefined ? 0 : saved
  }

  /** Re-selects the remembered quality whenever a source lists its own.
   *  Setting `selected` switches the rendition without a request event, so
   *  this never reads back as the user picking. */
  function handleQualitiesChange(list: VideoQuality[]) {
    setQualities([...new Set(list.map(q => q.height))].sort((a, b) => b - a))
    const wanted = wantedQuality()
    // The source's own picture unless Auto (0) was picked: its best rendition.
    if (wanted === 0 || list.length < 2 || pickingQuality.current) return
    // Once, when they are all listed: vidstack adds them one by one.
    pickingQuality.current = true
    queueMicrotask(() => {
      pickingQuality.current = false
      if (playerRef.current) pickQuality(playerRef.current, wanted ?? Infinity)
    })
  }

  /** Whether what the player says is of this episode, not of the one before. */
  const isOwn = (p: MediaPlayerInstance) => ownScreen && p.state.canPlay && p.state.source?.src === mediaUrl

  function handleTimeUpdate() {
    const p = playerRef.current
    if (!p || !isOwn(p)) return
    updateBrowserPlayback(p.currentTime, p.duration)
    onPosition(p.currentTime)
    // Held to the second, for a reload of this episode (see `armedSrc`).
    const second = Math.floor(p.currentTime)
    if (second > 0 && (heldAt?.key !== epKey || heldAt.at !== second)) {
      setHeldAt({ key: epKey, at: second })
    }
    const now = Date.now()
    if (now - lastSaveRef.current >= SAVE_INTERVAL) {
      lastSaveRef.current = now
      saveProgress(ep, p.currentTime, p.duration)
    }
  }

  function handleEnded() {
    if (!playerRef.current || !isOwn(playerRef.current)) return
    setWatched(ep, true)
    if (autoplay && nextTitle) setNextIn(5)
  }

  return (
    <div className="relative bg-black w-full h-full flex items-center justify-center overflow-hidden">
      {displaySource && (
        <MediaPlayer
          ref={playerRef}
          // Remember the captions the user picks. Only what they ask for: the
          // tracks' own `mode-change` also fires as a source's are removed,
          // which would be remembered as captions turned off.
          onMediaTextTrackChangeRequest={({ index, mode }) => {
            const asked = playerRef.current?.textTracks[index]
            if ((asked?.id as string) === LATE_TRACK) return
            const picked = mode === 'showing' ? asked : null
            if (isAi(picked)) return
            // Another picked in the player's own menu, or none: not the AI ones any more.
            if (readAsk(ai).subs) pickVoices(ep, { subs: '' })
            savePlayerPrefs({ subtitleLang: picked?.language ?? null })
          }}
          // As a prop: vidstack sets this one again on each source, after `onCanPlay`.
          playbackRate={speed}
          // In a series, Next comes after it instead.
          loop={!!source?.loop && !nextTitle}
          onSourceChange={() => dropStreamCaptions(playerRef.current?.textTracks)}
          onProviderChange={provider => {
            if (isHLSProvider(provider)) {
              // Here already, not fetched from a CDN: a browser that plays HLS
              // itself (Chromium does) would start first, and vidstack then
              // never shows its controls, its captions or the qualities.
              provider.library = Hls
              provider.config = {
                ...provider.config,
                // Without it, the bundled hls.js unpacks the video on the page's own thread.
                workerPath: hlsWorker,
                ...readAheadLimits(readAheadRef.current),
                // hls.js otherwise starts on the manifest's first (best) rendition
                // even in Auto; -1 starts from its bandwidth estimate and climbs.
                ...(remote ? { startLevel: -1 } : {}),
              }
              // Read as each source loads: the instance outlives a change of source.
              provider.onInstance(hls => {
                hls.on('hlsManifestLoading' as Parameters<typeof hls.on>[0], () => {
                  hls.config.startPosition = resumeRef.current ?? -1
                })
                // Start on the quality wanted: switched to it while its first
                // piece loads, hls.js can stop loading for good (fMP4 streams).
                hls.on('hlsManifestParsed' as Parameters<typeof hls.on>[0], () => {
                  const wanted = wantedQuality()
                  if (wanted === 0 || hls.levels.length < 2) return
                  hls.startLevel = hls.levels.indexOf(closest(hls.levels, wanted ?? Infinity))
                })
              })
            }
          }}
          // Without its hairline border, a dark seam between the picture and its light.
          className="w-full h-full [--video-border:none]"
          title={ep.title}
          src={{
            src: mediaUrl,
            type: mediaKind === 'hls' ? 'application/x-mpegurl' : 'video/mp4',
          }}
          autoPlay={!castedSameEp && !still}
          playsInline
          // Fullscreen turns with the phone; vidstack locks it to landscape by default.
          fullscreenOrientation="none"
          // Shortcuts (k/space, f, m, c for captions, arrows to seek) default to
          // firing only once the player itself has focus. On `document` they work
          // straight after page load; with two players mounted vidstack routes
          // input to the most recently active one, so the mini-player is safe.
          keyTarget="document"
          keyShortcuts={SHORTCUTS}
          onQualitiesChange={handleQualitiesChange}
          onCanPlay={handleCanPlay}
          onPlay={() => {
            playedKey.current = epKey
            setStill(false)
            setPaused(false)
            pausedAt.current = null
            if (drawing) tellNow.current.frames?.()
            if (ai) tellNow.current.voices?.()
          }}
          onPause={() => { setPaused(true); pausedAt.current = performance.now() }}
          onSeeking={to => {
            // `replaceHere` seeks to where it is: no jump. Played slowed, it has moved a little.
            const near = playerRef.current?.paused ? 0.1 : speed < 1 ? 1 : 0
            if (Math.abs(to - (remade.current?.at ?? Infinity)) < near) return
            setLight(was => (was.on ? { on: false, jumped: true, behind: false } : was))
          }}
          onTimeUpdate={handleTimeUpdate}
          onVolumeChange={() => {
            const p = playerRef.current
            if (!p) return
            // Too slow for sound: silent whatever is pressed, and not a mute to remember.
            if (silent) {
              p.muted = true
              savePlayerPrefs({ volume: p.volume })
            } else savePlayerPrefs({ volume: p.volume, muted: p.muted })
          }}
          onEnded={handleEnded}
          onAutoPlayFail={handleAutoPlayFail}
          onError={handleError}
        >
          {/* Keyed on the kind that plays, not the source's: a file on disk plays
              as its MP4 until a frame rate or a quality is picked, then as HLS. vidstack's React outlet renders one
              <video> for both HLS and plain MP4 and only wires a provider to it
              when the element mounts. Swapping HLS→MP4 in place (a streamed
              host claims the screen, then the copy on disk wins the probe)
              tears down hls.js and never creates the MP4 provider — the player
              sits on a spinner for ever. Remounting the outlet, not the whole
              player, keeps fullscreen across the swap. */}
          {/* A private video goes to a TV through Send to TV only (SPEC-private-cast):
              the browser's own cast and AirPlay would not ask. */}
          <MediaProvider key={mediaKind} mediaProps={isPrivate ? NO_REMOTE : undefined}>
            {/* Sidecar subtitles. Keyed by URL so swapping episodes replaces the
                tracks rather than reusing the previous episode's cues. */}
            {sidecars.map((sub) => (
              <Track
                key={sub.proxy_url}
                src={sub.proxy_url}
                kind="subtitles"
                label={sub.label}
                language={sub.lang}
                default={sub.default}
                type="vtt"
              />
            ))}
          </MediaProvider>
          {fullscreen && <PictureAura box={() => playerRef.current?.el ?? null} full className="absolute inset-0" />}
          {/* In the PiP window the large layout is forced. The default picks
              the small (mobile) layout below a width breakpoint, and a 480px
              PiP window falls under it — that layout drops the timeline and
              most controls, leaving only a centre play button. */}
          <DefaultVideoLayout
            icons={defaultLayoutIcons}
            // The page's own Pop out keeps the captions; the player's button is for browsers without it.
            slots={{
              ...(isDocumentPiPSupported() && { pipButton: null }),
              ...(isPrivate && { airPlayButton: null, googleCastButton: null }),
            }}

            smallLayoutWhen={pipWindow ? false : undefined}
          />
          <BufferingInfo provider={displaySource.provider} transcoded={encoded} />
        </MediaPlayer>
      )}

      {/* Auto-next countdown */}
      {nextIn !== null && nextTitle && nextThumb !== undefined && (
        <div role="status" className="absolute right-3 bottom-16 z-10 w-72 max-w-[calc(100%-1.5rem)] flex gap-3 rounded-box bg-black/85 p-2.5 text-white">
          {nextThumb
            ? <img src={nextThumb} alt="" className="w-24 shrink-0 aspect-video rounded-md object-cover" />
            : <span className="w-24 shrink-0 aspect-video rounded-md bg-white/10" />}
          <div className="min-w-0 flex flex-col gap-1.5">
            <p className="text-[11px] text-white/70">Up next in <span className="tabular-nums font-semibold text-white">{nextIn}</span></p>
            <p className="text-xs font-semibold leading-snug line-clamp-2">{nextTitle}</p>
            <div className="flex gap-1.5">
              <button onClick={() => { setNextIn(null); onAdvance() }} className="btn btn-xs btn-primary">Play now</button>
              <button onClick={() => setNextIn(null)} className="btn btn-xs btn-ghost text-white">Cancel</button>
            </div>
          </div>
        </div>
      )}
      {nextIn !== null && nextTitle && nextThumb === undefined && (
        <div className="absolute inset-0 z-10 bg-black/70 flex flex-col items-center justify-center gap-3 text-center px-6">
          <p className="text-sm text-white/70">Up next</p>
          <p className="font-semibold text-white">{nextTitle}</p>
          <p className="text-3xl font-bold text-white tabular-nums">{nextIn}</p>
          <div className="flex gap-2">
            <button onClick={() => { setNextIn(null); onAdvance() }} className="btn btn-sm btn-primary">Play now</button>
            <button onClick={() => setNextIn(null)} className="btn btn-sm btn-ghost text-white">Cancel</button>
          </div>
        </div>
      )}

      {/* Overlays: initial testing / no source / dead source */}
      {!displaySource && (probing || pending || source) && (
        <div className="flex items-center gap-3 text-white/60 px-6 text-center">
          <span className="loading loading-spinner loading-lg" /> {pending ?? 'Testing sources…'}
        </div>
      )}
      {!displaySource && !probing && !pending && !source && (
        <div className="px-6 text-center">
          <p className="text-error text-sm">No playable source for this episode.</p>
          {/* The reason, without the resolver's "every provider failed" preamble. */}
          {(failure ?? planFailure) && (
            <p className="mt-1 text-xs text-white/60">{(failure ?? planFailure)!.replace(/^All providers failed — [\w-]+: /, '')}</p>
          )}
          <button onClick={onRetry} className="btn btn-sm btn-ghost text-white mt-3">Try again</button>
        </div>
      )}
      {displaySource && !probing && !source && (
        <div className="absolute inset-0 bg-black/70 flex flex-col items-center justify-center gap-3 text-center px-6">
          <p className="text-error text-sm">This episode has no working source. Pick another below.</p>
          <button onClick={onRetry} className="btn btn-sm btn-ghost text-white">Try again</button>
        </div>
      )}
    </div>
  )
}
