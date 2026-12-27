import { useEffect, useRef, useState } from 'react'
import { useMedia } from '../../useMedia'
import {
  castSeek, castSeekBy, castSetVolume, castStop, castToggleMute,
  castPlayPause, castReplaceMedia, castVolumeBy,
  useCastState,
} from '../../cast'
import {
  dlnaPause, dlnaResume, dlnaSeek, dlnaSeekBy, dlnaSetVolume, dlnaStop, dlnaToggleMute,
  dlnaVolumeBy, useDlnaState,
} from '../../dlnaControl'
import { useCastNotice } from '../../castState'
import { useBrowserPlayerControls } from '../../browserPlayerControls'
import { useBarsHidden } from '../../barsHidden'
import { castLive, castTracks, mediaMetrics, mediaPlan } from '../../api'
import { loadPlayerPrefs } from '../../playerPrefs'
import CastAura from './CastAura'
import CastPerformance from './CastPerformance'
import PlaybackPickers from '../PlaybackPickers'
import CastTracks from './CastTracks'
import { castAsk, pickVoices, readAsk, useVoicesOf, writeAsk, type VoicesAsk } from '../../aiVoices'
import { setTvFps } from '../../browserFps'
import type { Navigate } from '../../nav'
import { playNext, useLockedNext } from '../../castQueue'
import { Glyph } from '../private/glyphs'
import { sameEpisode, useBrowserSession, useCastSession } from '../../playbackSession'
import { pullBackEpisode } from '../../pullback'
import { LISTEN_SOURCE } from '../../listen'
import { bringBack, listening } from '../../listenPlayer'
import { usePhoneStrip } from '../../phoneStrip'
import { pullBackFromTv, useMusicCasting } from '../../musicCast'
import { queueActions, useMusicQueue, useTrackInfo } from '../../musicQueue'
import { usePosition } from '../music/player'


// Relative-seek magnitudes — one per column, applied backward (top row) and
// forward (bottom row) in the accordion's seek grid.
const SEEK_MAGS: { label: string; seconds: number }[] = [
  { label: '10s', seconds: 10 },
  { label: '30s', seconds: 30 },
  { label: '1m', seconds: 60 },
  { label: '5m', seconds: 300 },
]

/** After a jump, the time the TV takes to say what it plays there. */
const JUMP_MS = 2500

const pad = (n: number) => String(n).padStart(2, '0')

function fmt(seconds: number): string {
  if (!isFinite(seconds) || seconds < 0) return '0:00'
  const s = Math.floor(seconds % 60)
  const m = Math.floor(seconds / 60) % 60
  const h = Math.floor(seconds / 3600)
  return (h > 0 ? `${h}:${pad(m)}` : `${m}`) + `:${pad(s)}`
}

/**
 * The single persistent "Now Casting" surface (issue #19). A compact bar,
 * present on every view while a cast is active (bottom; above the mobile tab
 * bar). Hovering it (desktop) or tapping the chevron (mobile) slides an
 * accordion up out of the bar with the relative seek buttons and volume — the
 * two things a DLNA/Chromecast session actually needs beyond play/pause.
 *
 * Decoupled from the watch view's browser player: this controls the TV while
 * the browser may be playing a different episode locally.
 */
export default function NowCastingBar({ navigate }: { navigate: Navigate }) {
  const cast = useCastState()
  const dlna = useDlnaState()
  const session = useCastSession()
  const lockedNext = useLockedNext()
  const browserSession = useBrowserSession()
  const controls = useBrowserPlayerControls()
  // The station on the TV: the bar then speaks for the queue, not for a video.
  const music = useMusicCasting()
  const q = useMusicQueue()
  const track = useTrackInfo(q)(q.items[q.current]?.track_id ?? '')
  const musicPosition = usePosition(q, track?.duration ?? 0)
  const [open, setOpen] = useState(false)
  const notice = useCastNotice()
  const away = useBarsHidden()
  // While dragging the timeline, show the local value instead of live updates.
  const [seeking, setSeeking] = useState<number | null>(null)
  const closeTimer = useRef<number | null>(null)
  // While a change of quality or frame rate is being sent; then, briefly, a
  // note that it shows once the TV has played what it had buffered.
  const [switching, setSwitching] = useState(false)
  const [changed, setChanged] = useState(false)
  useEffect(() => {
    if (!changed) return
    const t = window.setTimeout(() => setChanged(false), 8000)
    return () => window.clearTimeout(t)
  }, [changed])
  // Desktop (≥ md) hovers to expand + clicks to open the series; mobile taps
  // the bar to expand. Viewport-based so it matches the md-only chevron.
  const desktop = useMedia('(min-width: 768px)')

  // Only one target is ever connected; DLNA takes precedence if both somehow are.
  const target: 'dlna' | 'chromecast' | null =
    dlna.connected ? 'dlna' : cast.connected ? 'chromecast' : null
  // Any video of this server's can be sent at another quality or rate.
  // A file of Media listened to: its page is where it is read and changed.
  const sound = session?.episode.source === LISTEN_SOURCE
  const ours = !sound && (target === 'dlna' || /\/api\/(downloaded|stream)\//.test(cast.mediaUrl))
  usePhoneStrip(!!target && !desktop)

  // The light round these controls: on while the TV plays AI frames, out for a
  // moment when it is sent elsewhere in the video.
  const barRef = useRef<HTMLDivElement>(null)
  const panelRef = useRef<HTMLDivElement>(null)
  const [aiOnTv, setAiOnTv] = useState(false)
  const [jumps, setJumps] = useState(0) // lately
  useEffect(() => {
    if (!jumps) return
    const t = window.setTimeout(() => setJumps(0), JUMP_MS)
    return () => window.clearTimeout(t)
  }, [jumps])
  // Whether the GPU still keeps ahead of a Chromecast; a DLNA TV is sent one
  // stream, drawn as it goes, and there is nothing to be ahead of.
  const [behind, setBehind] = useState(false)
  const castAt = useRef(0)
  useEffect(() => { castAt.current = cast.currentTime })
  useEffect(() => {
    if (!aiOnTv || target !== 'chromecast') return
    let live = true
    const ask = () => mediaMetrics(cast.mediaUrl, castAt.current).then(m => {
      if (live) setBehind(Boolean(m?.working && m.ai_ahead !== null && m.ai_ahead < 6))
    })
    const timer = window.setInterval(() => { void ask() }, 2000)
    return () => { live = false; window.clearInterval(timer); setBehind(false) }
  }, [aiOnTv, target, cast.mediaUrl])
  // The AI voices it is sent with, and how far they are: asked for as long as
  // it plays, which is what keeps them being made.
  const [voices, sendingVoices] = useVoicesOf(
    !target || !ours || music ? '' : target === 'dlna' ? dlna.mediaUrl : cast.mediaUrl,
    {
      ask: null,
      live: target === 'dlna' ? 'dlna' : cast.liveId,
      position: target === 'dlna' ? dlna.position : cast.currentTime,
      playing: !(target === 'dlna' ? dlna.isPaused : cast.isPaused),
    },
  )
  if (!target) return null

  const base = target === 'dlna'
    ? {
        position: dlna.position, duration: dlna.duration, isPaused: dlna.isPaused,
        muted: dlna.muted, volume: dlna.volume, canSeek: true, canControlVolume: true,
        title: dlna.title,
        onSeek: dlnaSeek, onSeekBy: dlnaSeekBy,
        onPlayPause: () => (dlna.isPaused ? dlnaResume() : dlnaPause()),
        onToggleMute: dlnaToggleMute, onSetVolume: dlnaSetVolume, onVolumeBy: dlnaVolumeBy,
        stop: dlnaStop,
      }
    : {
        position: cast.currentTime, duration: cast.duration, isPaused: cast.isPaused,
        muted: cast.muted, volume: cast.volume, canSeek: cast.canSeek,
        canControlVolume: cast.canControlVolume, title: cast.title,
        onSeek: castSeek, onSeekBy: castSeekBy, onPlayPause: castPlayPause,
        onToggleMute: castToggleMute, onSetVolume: castSetVolume, onVolumeBy: castVolumeBy,
        stop: castStop,
      }
  const live = music
    ? {
        ...base, position: musicPosition, duration: track?.duration ?? 0, isPaused: !q.playing,
        canSeek: false, title: track?.title ?? '',
        onPlayPause: () => void queueActions.transport(q.playing ? 'pause' : 'play', { position: musicPosition }),
        stop: () => void pullBackFromTv(music),
      }
    : base

  // The next episode is private: the TV has stopped, and it asks before it plays.
  if (lockedNext) {
    return (
      <div className={`fixed inset-x-0 max-md:inset-x-3 md:left-27 md:px-6 z-40 max-md:z-[39] md:bottom-4 ${away ? 'max-md:bottom-3' : 'bottom-(--dock-top)'}`}>
        <div className="glass rounded-2xl border-[1.5px] border-error/80 md:mx-auto md:max-w-3xl flex items-center gap-3 px-3 md:px-6 py-2">
          <span className="size-8 rounded-full bg-error text-error-content grid place-items-center shrink-0"><Glyph d="lock" className="size-4" /></span>
          <div className="min-w-0 flex-1" role="status">
            <span className="block font-medium truncate">{lockedNext.season ? `S${pad(lockedNext.season)}E${pad(lockedNext.number)}` : lockedNext.title} is locked</span>
            <span className="block text-xs text-error truncate">The TV stopped</span>
          </div>
          <button onClick={() => void playNext()} className="btn btn-error btn-sm max-md:h-11 shrink-0">Play next</button>
          <button onClick={() => base.stop()} aria-label="Stop casting" title="Stop casting" className="btn btn-ghost btn-sm btn-square max-md:size-11 text-error shrink-0">
            <svg className="w-5 h-5" fill="currentColor" viewBox="0 0 24 24"><rect x="6" y="6" width="12" height="12" rx="1.5" /></svg>
          </button>
        </div>
      </div>
    )
  }

  const jump = () => setJumps(n => n + 1)
  const seekBy = (seconds: number) => { jump(); live.onSeekBy(seconds) }

  const ep = session?.episode
  const heading = ep?.series_name || live.title || 'Casting'
  const sub = music
    ? (q.items[q.current]?.artist || track?.artist || `On ${music.device}`)
    : ep
    ? (ep.season === 0 ? ep.title : `S${pad(ep.season)}·E${pad(ep.number)} — ${ep.title}`)
    : (target === 'dlna' ? 'On your TV' : 'On Chromecast')
  const lost = target !== 'dlna' || dlna.reach === 'ok' ? null : dlna.reach === 'tv' ? `${dlna.device || 'The TV'} isn’t answering` : 'The server isn’t answering'
  const pct = live.duration > 0 ? Math.min(100, (live.position / live.duration) * 100) : 0
  const seekTime = seeking ?? live.position
  function commitSeek() {
    if (seeking === null) return
    jump()
    live.onSeek(seeking)
    setSeeking(null)
  }

  const clearClose = () => {
    if (closeTimer.current !== null) { window.clearTimeout(closeTimer.current); closeTimer.current = null }
  }
  const hoverOpen = () => { clearClose(); setOpen(true) }
  const hoverClose = () => {
    clearClose()
    closeTimer.current = window.setTimeout(() => setOpen(false), 200)
  }

  /** Jump to the watch view of whatever's on the TV (identity from the session). */
  function openSeries() {
    if (!ep) return
    setOpen(false)
    const file = sound && listening()
    if (file) return navigate('listen', file.private ? {} : { s: file.storage, p: file.path })
    navigate('watch', { u: ep.page_url, t: ep.series_name, p: ep.poster_url, lang: ep.lang, ep: ep.number, src: ep.source })
  }

  /** Stop the cast. If the local player is on the same episode (i.e. not showing
   *  a different video), hand it the TV's timestamp so it continues from there. */
  function stopCasting() {
    const pos = live.position
    const castEp = session?.episode
    live.stop()
    if (castEp && sameEpisode(castEp, browserSession?.episode)) {
      controls?.resumeAt(pos)
    }
  }

  /** Send the saved quality and frame rate to what is casting, and *ask* when
   *  the AI voices change: in place while it stays re-encoded. Moving onto the
   *  re-encoded stream, or back to the video as it is, loads it again from
   *  where it was. */
  async function changeLive(ask?: string) {
    const prefs = loadPlayerPrefs()
    const at = live.position
    setSwitching(true)
    try {
      const quality = prefs.tvQuality ?? 0
      const fps = prefs.tvFps ?? 0
      if (target === 'chromecast') {
        // The voice may have been changed since it was loaded.
        const audio = (await castTracks(cast.mediaUrl))?.audio_now
        const plan = await mediaPlan({ url: cast.mediaUrl, screen: 'chromecast', quality, fps, audio, ai: ask ?? voices?.asked })
        if (ask !== undefined && cast.liveId) {
          await castLive(cast.liveId, quality, plan.fps, ask)
          setChanged(true)
          return
        }
        if (new URL(plan.url, cast.mediaUrl).href === cast.mediaUrl) return
        if (plan.mode === 'untouched' || !cast.liveId) {
          await castReplaceMedia(plan, quality)
          return
        }
        await castLive(cast.liveId, quality, plan.fps)
      } else if (await castLive('dlna', quality, fps, ask)) {
        await new Promise(r => setTimeout(r, 1500)) // let the renderer load
        await dlnaSeek(at)
      }
      setChanged(true)
    } catch {
      // the bar keeps showing the live state; nothing else to undo
    } finally {
      setSwitching(false)
    }
  }

  function changeVoices(next: Partial<VoicesAsk>) {
    const ask = castAsk(writeAsk({ ...readAsk(voices?.asked), ...next }), target!)
    // For the next episode too.
    if (ep) pickVoices(ep, next)
    sendingVoices(ask)
    void changeLive(ask)
  }

  /** Pull playback back to this browser, resuming where the TV left off. */
  function watchHere() {
    if (music) return void pullBackFromTv(music)
    if (sound) return bringBack()
    if (!ep) return
    pullBackEpisode(ep, live.position, live.duration, live.stop)
  }

  return (
    <div
      {...(desktop ? {
        onMouseEnter: hoverOpen,
        onMouseLeave: hoverClose,
        onFocusCapture: () => setOpen(true),
        onBlurCapture: hoverClose,
      } : {})}
      onKeyDown={e => { if (e.key === 'Escape') setOpen(false) }}
      // On phones it rides up with the Discover menu (--discover-lift).
      // While the dock is away (scrolling down) it drops into the dock's place.
      className={`fixed inset-x-0 max-md:inset-x-3 md:left-27 md:px-6 z-40 max-md:z-[39] bottom-(--dock-top) md:bottom-4 max-md:transition-transform max-md:duration-300 max-md:ease-out motion-reduce:transition-none ${
        away ? "max-md:translate-y-[4.125rem]" : "max-md:translate-y-[calc(-1*var(--discover-lift,0px))]"
      }`}
    >
      <CastAura
        lit={{ on: aiOnTv && ours && !music && !jumps, jumped: jumps > 0, behind, paused: live.isPaused, full: false }}
        bar={barRef}
        panel={panelRef}
        poster={ep?.poster_url}
      />
      {/* Accordion — grid-rows 0fr→1fr gives a smooth slide-up reveal. Mid-way
          the grid is taller than its row (a fractional fr is applied twice), so
          content-end keeps the row, and the panel, sitting on the bar. */}
      <div className="mx-auto w-full md:max-w-3xl">
        <div
          className={`grid content-end transition-[grid-template-rows] duration-200 ease-out motion-reduce:transition-none ${
            open ? 'grid-rows-[1fr]' : 'grid-rows-[0fr]'
          }`}
        >
          {/* Bottom-anchored: the panel's lower edge stays on the bar while the
              reveal grows, so it rises out of the bar instead of wiping down. */}
          <div ref={panelRef} className="overflow-hidden flex flex-col justify-end">
            <div
              // On a phone it scrolls rather than slide under the page's header.
              className={`relative shrink-0 rounded-t-2xl glass p-3 flex flex-col gap-3 max-md:max-h-[calc(100dvh-var(--dock-top)-14rem)] max-md:overflow-y-auto max-md:overscroll-contain transition-opacity duration-200 motion-reduce:transition-none ${
                open ? 'opacity-100' : 'opacity-0'
              }`}
            >
              {/* Return to the watch view of the casting episode — restores the
                  state you left when you navigated away. */}
              {ep && (
                <button onClick={openSeries} className="btn btn-ghost btn-sm gap-2 self-start">
                  <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M9 15L3 9m0 0l6-6M3 9h12a6 6 0 010 12h-3" />
                  </svg>
                  {sound ? 'Back to the words' : 'Back to episode'}
                </button>
              )}

              {/* Timeline scrubber (absolute seek) */}
              <div>
                <input
                  type="range" min={0} max={live.duration || 0} value={seekTime}
                  disabled={!live.canSeek || !live.duration} aria-label="Seek"
                  onChange={e => setSeeking(Number(e.target.value))}
                  onMouseUp={commitSeek} onTouchEnd={commitSeek}
                  className="range range-primary range-sm w-full"
                />
                <div className="flex justify-between text-xs text-base-content/50 mt-1 font-mono tabular-nums">
                  <span>{fmt(seekTime)}</span>
                  <span>{fmt(live.duration)}</span>
                </div>
              </div>

              {live.canSeek && (
                <div className="grid grid-cols-[auto_repeat(4,minmax(0,1fr))] grid-rows-2 gap-1.5">
                  {/* Play/pause anchors the seek grid, spanning both rows. */}
                  <button
                    onClick={live.onPlayPause}
                    aria-label={live.isPaused ? 'Play' : 'Pause'}
                    className="row-span-2 btn btn-primary rounded-2xl min-h-0 h-full px-5 shadow-sm"
                  >
                    {live.isPaused
                      ? <svg className="w-6 h-6" fill="currentColor" viewBox="0 0 24 24"><path d="M8 5v14l11-7z" /></svg>
                      : <svg className="w-6 h-6" fill="currentColor" viewBox="0 0 24 24"><path d="M6 5h4v14H6zM14 5h4v14h-4z" /></svg>}
                  </button>

                  {/* Row 1 — rewind */}
                  {SEEK_MAGS.map(m => (
                    <button
                      key={`back-${m.label}`}
                      onClick={() => seekBy(-m.seconds)}
                      aria-label={`Back ${m.label}`}
                      className="btn btn-ghost btn-sm min-h-0 h-9 rounded-full bg-base-100 border border-base-300 hover:bg-primary hover:text-primary-content hover:border-primary font-mono gap-0.5 px-2"
                    >
                      <svg className="w-3.5 h-3.5 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
                        <path strokeLinecap="round" strokeLinejoin="round" d="M11 7l-5 5 5 5M18 7l-5 5 5 5" />
                      </svg>
                      {m.label}
                    </button>
                  ))}

                  {/* Row 2 — forward */}
                  {SEEK_MAGS.map(m => (
                    <button
                      key={`fwd-${m.label}`}
                      onClick={() => seekBy(m.seconds)}
                      aria-label={`Forward ${m.label}`}
                      className="btn btn-ghost btn-sm min-h-0 h-9 rounded-full bg-base-100 border border-base-300 hover:bg-primary hover:text-primary-content hover:border-primary font-mono gap-0.5 px-2"
                    >
                      {m.label}
                      <svg className="w-3.5 h-3.5 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
                        <path strokeLinecap="round" strokeLinejoin="round" d="M13 7l5 5-5 5M6 7l5 5-5 5" />
                      </svg>
                    </button>
                  ))}
                </div>
              )}
              {live.canControlVolume && (
                <div className="flex items-center gap-2">
                  <button onClick={live.onToggleMute} aria-label={live.muted ? 'Unmute' : 'Mute'} className="btn btn-ghost btn-square btn-sm">
                    {live.muted ? (
                      <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M5.586 15H4a1 1 0 01-1-1v-4a1 1 0 011-1h1.586l4.707-4.707A1 1 0 0112 5v14a1 1 0 01-1.707.707L5.586 15zM17 9l4 4m0-4l-4 4" /></svg>
                    ) : (
                      <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M5.586 15H4a1 1 0 01-1-1v-4a1 1 0 011-1h1.586l4.707-4.707A1 1 0 0112 5v14a1 1 0 01-1.707.707L5.586 15z M15 9a3 3 0 010 6 M18 6a7 7 0 010 12" /></svg>
                    )}
                  </button>
                  {/* One-point steps flanking the slider. A TV renderer's usable
                      range is narrow and loud, so dragging overshoots — DLNA only,
                      where the volume being changed is the TV's own. */}
                  {target === 'dlna' && (
                    <button
                      onClick={() => live.onVolumeBy(-0.01)}
                      aria-label="Volume down one"
                      className="btn btn-ghost btn-square btn-sm font-mono shrink-0"
                    >
                      −
                    </button>
                  )}
                  <input
                    type="range" min={0} max={1} step={0.01}
                    value={live.muted ? 0 : live.volume}
                    onChange={e => live.onSetVolume(Number(e.target.value))}
                    aria-label="Volume" className="range range-primary range-sm flex-1"
                  />
                  {target === 'dlna' && (
                    <>
                      <button
                        onClick={() => live.onVolumeBy(0.01)}
                        aria-label="Volume up one"
                        className="btn btn-ghost btn-square btn-sm font-mono shrink-0"
                      >
                        ＋
                      </button>
                      <span className="text-xs font-mono tabular-nums text-base-content/50 w-8 text-right shrink-0">
                        {Math.round((live.muted ? 0 : live.volume) * 100)}
                      </span>
                    </>
                  )}
                </div>
              )}

              {!music && ours && (
                <div className="flex flex-col gap-2">
                  <div className="flex items-center gap-3 flex-wrap">
                    <PlaybackPickers
                      screen="tv"
                      // DLNA: the server knows what it sent the TV.
                      url={target === 'chromecast' ? cast.mediaUrl : undefined}
                      now={target === 'dlna' ? dlna.mode ?? undefined : cast.liveId ? 'reencoded' : 'untouched'}
                      position={live.position}
                      disabled={switching}
                      onChange={() => void changeLive()}
                      onAiShown={setAiOnTv}
                    />
                  </div>
                  {(target === 'dlna' || cast.liveId) && (
                    <CastPerformance
                      url={target === 'chromecast' ? cast.mediaUrl : undefined}
                      position={live.position}
                    />
                  )}
                  {(switching || changed) && (
                    <span role="status" className="text-xs text-base-content/60">
                      {switching && <span className="loading loading-spinner loading-xs mr-1 align-middle" />}
                      {switching ? 'Sending the change…' : 'Changed — it shows once the TV has played what it had buffered.'}
                    </span>
                  )}
                </div>
              )}

              {/* Voice and captions. A Chromecast switches its own captions
                  without reloading; the rest change in place, as quality does. */}
              {!music && !sound && (
                <CastTracks
                  target={target}
                  position={live.position}
                  voices={voices}
                  disabled={switching}
                  onAsk={changeVoices}
                  onDropFrames={() => { setTvFps(0); void changeLive() }}
                />
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Bar — clicking anywhere on it (except the controls) returns to the
          casting title's watch view. */}
      {/* A floating glass dock on desktop; on phones it sits on the dock as one
          glass object. The accordion, when open, joins on top of it. Only the
          corners with nothing against them are rounded. */}
      <div ref={barRef} className={`relative glass overflow-hidden md:mx-auto md:max-w-3xl max-md:animate-dock-rise motion-reduce:animate-none ${
        open ? '' : 'rounded-t-2xl'
      } ${away ? 'max-md:rounded-b-2xl' : ''} md:rounded-b-2xl`}>
        <div
          onClick={desktop ? openSeries : () => setOpen(o => !o)}
          className={`w-full flex items-center gap-3 px-3 md:px-6 py-2 ${
            (desktop ? ep : true) ? 'cursor-pointer hover:bg-base-300/40 transition-colors' : ''
          }`}
        >
          <button onClick={e => { e.stopPropagation(); live.onPlayPause() }} aria-label={live.isPaused ? 'Play' : 'Pause'} className="btn btn-primary btn-circle btn-sm shrink-0">
            {live.isPaused
              ? <svg className="w-5 h-5" fill="currentColor" viewBox="0 0 24 24"><path d="M8 5v14l11-7z" /></svg>
              : <svg className="w-5 h-5" fill="currentColor" viewBox="0 0 24 24"><path d="M6 5h4v14H6zM14 5h4v14h-4z" /></svg>}
          </button>

          {/* Title / now-playing info — part of the bar's click target. */}
          <div className="min-w-0 flex-1">
            <span className="block font-medium truncate">{heading}</span>
            <span className={`block text-xs truncate ${lost || notice ? 'text-warning' : 'text-base-content/50'}`} role={lost || notice ? 'status' : undefined}>{lost ?? notice ?? sub}</span>
          </div>

          <span className="hidden sm:block text-xs font-mono text-base-content/50 tabular-nums whitespace-nowrap shrink-0">
            {fmt(live.position)} / {fmt(live.duration)}
          </span>

          {music && (
            <button onClick={e => { e.stopPropagation(); void queueActions.transport('next') }} aria-label="Next" title="Next" className="btn btn-ghost btn-sm btn-square shrink-0">
              <svg className="w-5 h-5" viewBox="0 0 24 24" fill="currentColor"><path d="M16 6h2v12h-2zM4 6v12l10.5-6z" /></svg>
            </button>
          )}
          {(ep || music) && (
            <button onClick={e => { e.stopPropagation(); watchHere() }} aria-label={sound ? 'Listen here' : 'Watch here'} title={sound ? 'Listen here' : 'Watch here'} className="btn btn-ghost btn-sm btn-square shrink-0">
              {/* Monitor with a play mark — "play on this screen", not a download */}
              <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <rect x="3" y="4.5" width="18" height="12" rx="2" strokeLinejoin="round" />
                <path d="M10 8.5l4.5 3-4.5 3z" fill="currentColor" stroke="none" />
                <path d="M8.5 20h7" strokeLinecap="round" />
              </svg>
            </button>
          )}
          <button onClick={e => { e.stopPropagation(); stopCasting() }} aria-label="Stop casting" title="Stop casting" className="btn btn-ghost btn-sm btn-square text-error shrink-0">
            <svg className="w-5 h-5" fill="currentColor" viewBox="0 0 24 24"><rect x="6" y="6" width="12" height="12" rx="1.5" /></svg>
          </button>

          {/* Mobile-only accordion toggle (no hover on touch) */}
          <button
            onClick={e => { e.stopPropagation(); setOpen(o => !o) }}
            aria-label={open ? 'Hide controls' : 'Show controls'}
            aria-expanded={open}
            className="btn btn-ghost btn-sm btn-square md:hidden shrink-0"
          >
            <svg className={`w-5 h-5 transition-transform duration-200 ${open ? 'rotate-180' : ''}`} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M5 15l7-7 7 7" />
            </svg>
          </button>
        </div>

        {/* Thin read-only progress line (not a seek control) */}
        <div className="w-full px-3 md:px-6 pb-1.5">
          <div className="h-1 rounded-full bg-base-300 overflow-hidden">
            <div className="h-full bg-primary transition-[width] duration-500 ease-linear" style={{ width: `${pct}%` }} />
          </div>
        </div>
      </div>
    </div>
  )
}
