import { useEffect, useRef, useState } from 'react'
import { getSettings, mediaAiShown, putSettings, type PlayMode } from '../api'
import {
  setBrowserFps, setBrowserQuality, setTvFps, setTvQuality,
  useBrowserAiShown, useBrowserFps, useBrowserQuality, useTvFps, useTvQuality,
} from '../browserFps'
import { choicesOf, playingNow } from '../playbackChoices'
import { qualityPref } from '../playerPrefs'
import { useMediaOptions } from '../useMediaOptions'
import AiHeldFrames from './AiHeldFrames'
import { AiSetupNotice } from './AiSetupProgress'
import FrameRateDropdown from './FrameRateDropdown'

/** How often to ask what a Chromecast shows. */
const ASK_EVERY_MS = 2000

/** The quality, the frame rate and the AI frames a video plays with, and what
 *  is on screen for it: the same in the watch page, the cast panel and the
 *  casting bar, for every source (docs/SPEC-stream-fixes.md, F12). Each choice
 *  is remembered for the next video, apart for this device and for a TV. */
export default function PlaybackPickers({ screen, url, enabled = true, playing, now: sent, position, disabled, hold, onHold, onChange, onAiShown }: {
  screen: 'browser' | 'tv'
  /** The media to list choices for; omitted, what was last sent to a DLNA TV. */
  url?: string
  /** False while there is no media to ask about. */
  enabled?: boolean
  /** Heights the player found, for a video the server cannot measure. */
  playing?: number[]
  /** How the video plays now; omitted before it does. */
  now?: PlayMode
  /** Where the cast plays, while it does. */
  position?: number
  disabled?: boolean
  /** The held-drawings setting and its setter, where the caller keeps the settings. */
  hold?: number
  onHold?: (hold: number) => void
  /** Told after a quality or rate is saved, to re-send what is casting. */
  onChange?: () => void
  /** Told whether AI frames are on that screen now. */
  onAiShown?: (shown: boolean) => void
}) {
  const tv = screen === 'tv'
  const browser = { quality: useBrowserQuality(), fps: useBrowserFps(), aiShown: useBrowserAiShown() }
  const cast = { quality: useTvQuality(), fps: useTvFps() }
  const options = useMediaOptions(url, enabled, tv ? cast.quality : browser.quality)
  const c = choicesOf(options, tv ? cast.quality || undefined : browser.quality, tv ? cast.fps : browser.fps, playing)

  // A Chromecast is known only to play re-encoded: the server's segments, which are the source's rate until
  // the drawn ones are ready: asked which it is at. A DLNA TV is sent one
  // stream, whose mode says it.
  const now = tv && url && sent === 'reencoded' && c.drawn ? 'ai' : sent
  const asks = tv && now === 'ai' && url !== undefined
  const [chromecastShows, setChromecastShows] = useState(false)
  const at = useRef(position ?? 0)
  useEffect(() => { at.current = position ?? 0 })
  useEffect(() => {
    if (!asks) return
    let live = true
    const ask = () => mediaAiShown(url, at.current).then(next => { if (live) setChromecastShows(next) })
    void ask()
    const timer = window.setInterval(() => { void ask() }, ASK_EVERY_MS)
    return () => { live = false; window.clearInterval(timer); setChromecastShows(false) }
  }, [asks, url])
  // Saved in the file, they show however it is sent.
  const onScreen = (tv && Boolean(options?.saved_fps)) || (now === 'ai' && (!tv ? browser.aiShown : asks ? chromecastShows : true))
  useEffect(() => {
    onAiShown?.(onScreen)
    return () => onAiShown?.(false)
  }, [onScreen, onAiShown])

  // The server's setting for every AI frame it draws, whichever the screen.
  const [saved, setSaved] = useState<number>()
  useEffect(() => {
    if (!c.ai || onHold) return
    let live = true
    getSettings().then(s => { if (live) setSaved(s.ai_max_hold ?? 0) }, () => {})
    return () => { live = false }
  }, [c.ai, onHold])
  const held = onHold ? hold ?? 0 : saved

  const label = tv ? 'TV frame rate' : 'Frame rate'
  return (
    <>
      <label className="flex items-center gap-2 text-sm">
        <span className="text-base-content/60">{tv ? 'TV quality' : 'Quality'}</span>
        <select
          className="select select-sm select-bordered"
          disabled={disabled}
          value={c.quality}
          onChange={e => {
            const next = qualityPref(e.target.value)
            if (tv) setTvQuality(next ?? 0)
            else setBrowserQuality(next)
            onChange?.()
          }}
        >
          <option value="source">{c.best ? `Source (${c.best}p)` : 'Source'}</option>
          {!tv && <option value="auto">Auto</option>}
          {c.lighter.map(h => <option key={h} value={h}>{h}p</option>)}
        </select>
      </label>
      <div className="flex items-center gap-2 text-sm">
        <span className="text-base-content/60">{label}</span>
        <FrameRateDropdown
          label={label}
          source={c.source}
          rates={c.rates}
          value={c.fps}
          disabled={disabled}
          inline={tv}
          // AI asked for, the source's rate on screen meanwhile.
          waiting={now !== undefined && c.drawn && !onScreen}
          live={c.drawn && onScreen}
          note={c.noAi}
          onChange={fps => {
            if (tv) setTvFps(fps)
            else setBrowserFps(fps)
            onChange?.()
          }}
        />
      </div>
      {/* Shown directly, not folded away (docs/SPEC-below-player.md). */}
      {c.ai && held !== undefined && (
        <label className="flex items-center gap-2 text-sm" title="Anime: let AI draw smoothly across drawings held for several frames">
          <span className="text-base-content/60">AI frames</span>
          <AiHeldFrames
            id={`${screen}-ai-max-hold`}
            className="select select-sm select-bordered w-auto"
            value={held}
            onChange={next => {
              if (onHold) return onHold(next)
              setSaved(next)
              void putSettings({ ai_max_hold: next })
            }}
          />
        </label>
      )}
      {now && (
        <div className="flex items-center gap-2 text-sm" role="status">
          <span className="text-base-content/60">Playing now</span>
          <span>{playingNow(now, onScreen, tv && !disabled && c.drawn)}</span>
        </div>
      )}
      {options?.preparing && <div className="basis-full col-span-full"><AiSetupNotice /></div>}
    </>
  )
}
