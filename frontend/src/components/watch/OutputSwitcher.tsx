import { useEffect, useState, type ReactNode } from 'react'
import type { Renderer, StreamSource, StreamSubtitle } from '../../api'
import {
  castLive, dlnaPlay, getCastHttpPort, listRenderers, downloadedFileUrl, downloadedHlsUrl,
  resolveStream,
} from '../../api'
import { fileFor, downloadedSnapshot } from '../../downloadedLibrary'
import { castSeek, castToChromecast, describeCastError, loadCast, useCastState } from '../../cast'
import { dlnaSeek, dlnaStarted, useDlnaState } from '../../dlnaControl'
import { startCastQueue } from '../../castQueue'
import { takeCastRequest } from '../../creatorsFeed'
import { sameEpisode, startCastSession } from '../../playbackSession'
import { useTvNow } from '../../tvNow'
import { isLanHost, isLoopback } from '../../serverLan'
import { loadPlayerPrefs } from '../../playerPrefs'
import type { PlayableEpisode } from '../../providers'
import CastFrameRate from '../cast/CastFrameRate'
import CastQuality from '../cast/CastQuality'
import { withFps, withHeight } from '../../frameRates'

const CAST_ICON =
  'M3 5a2 2 0 012-2h14a2 2 0 012 2v14a2 2 0 01-2 2h-5M3 11a6 6 0 016 6M3 15a2 2 0 012 2M3 19h.01'

interface Props {
  episodes: PlayableEpisode[]
  index: number
  /** Verified source for the current episode, or null while probing/failed. */
  source: StreamSource | null
  autoplay: boolean
  /** Browser position (seconds) to resume from when handing off to a TV. */
  handoffAt: number
  /** Set beside the cast button, on its row (the browser's frame rate). */
  children?: ReactNode
}

/** Move what the TV is playing to *at* seconds, once it has taken the video. */
async function seekTv(mode: 'dlna' | 'chromecast', at: number) {
  if (mode === 'dlna') {
    await new Promise(r => setTimeout(r, 1500)) // let the renderer load
    await dlnaSeek(at).catch(() => {})
  } else {
    castSeek(at)
  }
}

/** A step that runs past this gets a hint that something may be wrong. */
const SLOW_STEP = 15
/** How long a DLNA TV gets to start playing once it accepted the video. */
const DLNA_START_LIMIT = 30

/**
 * "Cast this episode" — sends the currently-browsed episode to a TV
 * (Chromecast/AirPlay or DLNA). Casting is decoupled from the browser player:
 * it does not stop or replace local playback, it just starts (or replaces) the
 * TV session, which the persistent Now-Casting bar then controls. Picking a
 * different episode and casting it again swaps what's on the TV.
 */
export default function OutputSwitcher({
  episodes, index, source, autoplay, handoffAt, children,
}: Props) {
  const [renderers, setRenderers] = useState<Renderer[] | null>(null)
  const [castAvailable, setCastAvailable] = useState(false)
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<string | null>(null)
  // When the step on screen began, so a wait shows its length — the difference
  // between "still working" and "stuck" is mostly how long it has been.
  const [stepAt, setStepAt] = useState<number | null>(null)
  const [now, setNow] = useState(() => Date.now())
  // A DLNA TV that accepted the video, until it reports a position.
  const [dlnaWait, setDlnaWait] = useState<{ label: string; at: number } | null>(null)
  const ep = episodes[index]
  // A video card's Cast opens its page with the device list already unfolded.
  const [picking, setPicking] = useState(() => takeCastRequest(ep?.page_url))

  const cast = useCastState()
  const dlna = useDlnaState()
  const casting = cast.connected || dlna.connected
  // This very episode is on the TV: the button brings it back instead.
  const tv = useTvNow()
  const onTv = tv && sameEpisode(tv.episode, ep) ? tv : null

  useEffect(() => {
    let cancelled = false
    loadCast().then(ok => { if (!cancelled) setCastAvailable(ok) })
    listRenderers()
      .then(r => { if (!cancelled) setRenderers(r) })
      .catch(() => { if (!cancelled) setRenderers([]) })
    return () => { cancelled = true }
  }, [])

  const ticking = stepAt !== null || dlnaWait !== null
  useEffect(() => {
    if (!ticking) return
    const timer = window.setInterval(() => setNow(Date.now()), 1000)
    return () => window.clearInterval(timer)
  }, [ticking])

  // A DLNA TV answers "playing" as soon as it takes the URL, then fetches it on
  // its own; a format it cannot read just leaves it black, with no error. A
  // position moving is the only sign it really started. Status is polled every
  // 2 s, so a position read sooner may still be the previous video's.
  // Some TVs (Freebox Player on the live TV stream) never report a position or
  // a length: still playing with no length after 10 s, there is no clock to wait for.
  if (dlnaWait && (
    (dlna.position > 0 && now - dlnaWait.at > 2500)
    || (dlna.connected && !dlna.isPaused && dlna.duration === 0 && now - dlnaWait.at > 10000)
  )) setDlnaWait(null)

  function step(text: string) {
    setMsg(text)
    setStepAt(Date.now())
    setNow(Date.now())
  }

  /** Send one episode's stream to the chosen target. */
  async function sendTo(
    proxyUrl: string,
    kind: string,
    title: string,
    mode: 'dlna' | 'chromecast',
    udn?: string,
    // Sidecar subtitles to side-load. Empty for a downloaded file, and ignored
    // on DLNA, which has no portable way to carry them.
    subtitles: StreamSubtitle[] = [],
    onStep: (text: string) => void = () => {},
  ) {
    const prefs = loadPlayerPrefs()
    const quality = prefs.tvQuality ?? 0
    const fps = prefs.tvFps ?? 0
    if (mode === 'dlna' && udn) {
      onStep('Asking the TV to play the video — it connects back to the server to fetch it…')
      // The captions picked in the browser player; the server burns them in.
      await dlnaPlay(udn, proxyUrl, title, kind, prefs.subtitleLang, quality, fps)
      dlnaStarted()
    } else {
      // On a LAN address the app's cert is self-signed and Chromecast can't
      // verify it, so fetch over plain HTTP on the app's direct port instead
      // (not the HTTPS front the browser is using). The receiver fetches the
      // subtitles itself, so they need the same treatment — an https URL here
      // loads the video with silently missing captions.
      //
      // Reached by a public name, or with no HTTP server running at all, that
      // rewrite has nothing to point at: keep the media on this origin, whose
      // cert the receiver can verify.
      const { port, lanHost } = await getCastHttpPort()
      // On this machine's own name the receiver would fetch from itself: the
      // LAN address it has now instead, asked fresh so a network change holds.
      const host = isLoopback(window.location.hostname) && lanHost ? lanHost : window.location.hostname
      const base = port !== null && isLanHost(host) ? `http://${host}:${port}` : window.location.origin
      const onLan = (path: string) => `${base}${path}`
      // The master playlist, under an id of its own: the server holds its
      // quality and frame rate by it, so either changes later without a
      // reload (see `castLive`). Best leaves the quality to the Chromecast.
      let media = proxyUrl
      if (/\/api\/(downloaded|stream)\/hls\?/.test(proxyUrl)) {
        const id = Math.random().toString(36).slice(2)
        await castLive(id, quality, fps)
        media = `${withFps(proxyUrl, fps)}&live=${id}`
      } else if (kind === 'hls' && /\/api\/stream\/proxy\?/.test(proxyUrl)) {
        // A master holding its own qualities (YouTube, Twitch): cut to the one
        // picked, Best to its best, so the Chromecast cannot drop to a low one.
        media = withHeight(proxyUrl, quality)
      }
      await castToChromecast(
        onLan(media),
        kind === 'hls' ? 'application/x-mpegurl' : 'video/mp4',
        title,
        subtitles.map(sub => ({
          url: onLan(sub.proxy_url),
          lang: sub.lang,
          label: sub.label,
          default: sub.default,
        })),
        onStep,
      )
    }
  }

  async function startCast(label: string, mode: 'dlna' | 'chromecast', udn?: string) {
    if (!source) { setMsg('No working source selected.'); return }
    setBusy(true)
    setDlnaWait(null)
    step(`Sending to ${label}…`)
    try {
      if (mode === 'dlna' && source.dlna_url) {
        await sendTo(source.dlna_url, 'mp4', ep.title, mode, udn, [], step)
      } else {
        await sendTo(source.proxy_url, source.kind, ep.title, mode, udn, source.subtitles, step)
      }
      startCastSession(ep, mode, label)
      // Handoff: continue on the TV from where the browser player was.
      if (handoffAt > 5) {
        step(`Jumping to ${Math.floor(handoffAt / 60)}:${String(Math.floor(handoffAt % 60)).padStart(2, '0')} on the TV…`)
        await seekTv(mode, handoffAt)
      }
      // Register the playlist so the controller can autoplay the next episode.
      startCastQueue({
        episodes,
        index,
        autoplay,
        cast: async (next) => {
          // Prefer the downloaded copy here too, or autoplay-next would quietly
          // drop back to scraping partway through a locally-played season.
          const local = fileFor(
            downloadedSnapshot(), next.series_name, next.season, next.number, next.lang,
          )
          if (local) {
            // HLS for a Chromecast, as the first episode went, so the quality
            // picked applies; a DLNA TV cannot follow HLS and gets the file.
            if (mode === 'dlna') await sendTo(downloadedFileUrl(local.path), 'mp4', next.title, mode, udn)
            else await sendTo(downloadedHlsUrl(local.path), 'hls', next.title, mode, udn)
            return
          }
          const src = await resolveStream(next.embed_urls, undefined, undefined, next.source)
          if (mode === 'chromecast' && src.transcode_url) {
            await sendTo(src.transcode_url, 'hls', next.title, mode, udn, src.subtitles)
          } else {
            await sendTo(src.proxy_url, src.kind, next.title, mode, udn, src.subtitles)
          }
        },
      })
      setMsg(null)
      setPicking(false)
      if (mode === 'dlna') setDlnaWait({ label, at: Date.now() })
    } catch (err) {
      // Only the TV failed. The browser player is left alone: it was playing
      // this source fine, and a TV refusing it says nothing about the browser.
      setMsg(describeCastError(err))
    } finally {
      setBusy(false)
      setStepAt(null)
    }
  }

  return (
    // min-w-0: a long title on the phone row must truncate, not widen the page.
    <div className="flex flex-col gap-3 min-w-0 w-full">
      <div className="flex items-center gap-2 flex-wrap">
        {onTv ? (
          <button onClick={onTv.bringBack} className="btn btn-sm gap-1.5 flex-1 lg:flex-none" title={`Stop ${onTv.device} and play here from where it is`}>
            <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <rect x="2" y="3" width="20" height="14" rx="2" /><path d="M8 21h8M12 17v4" />
            </svg>
            Bring it back here
          </button>
        ) : (
          <button onClick={() => setPicking(p => !p)} className="btn btn-sm btn-outline gap-1 flex-1 lg:flex-none" aria-expanded={picking}>
            <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d={CAST_ICON} />
            </svg>
            {casting ? 'Cast this episode' : 'Send to TV'}
          </button>
        )}
        {children}
        {casting && (
          <span className="basis-full order-last text-xs text-base-content/50">
            Casting continues below — this swaps what’s on the TV.
          </span>
        )}
      </div>

      {/* Device picker — inline, not an overlay */}
      {picking && (
        <div className="rounded-box border border-base-300 bg-base-200 p-3 flex flex-col gap-3">
          <div className="flex items-center gap-3 flex-wrap">
            <CastQuality url={source?.proxy_url} disabled={busy} />
            <CastFrameRate url={source?.proxy_url} disabled={busy} />
          </div>
          <div>
            <p className="text-xs uppercase tracking-wide text-base-content/40 mb-1">Chromecast &amp; AirPlay</p>
            {castAvailable ? (
              <button
                disabled={busy || !source}
                onClick={() => startCast('Chromecast', 'chromecast')}
                className="btn btn-sm btn-block justify-start gap-3"
              >
                <svg className="w-4 h-4 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                  <path strokeLinecap="round" strokeLinejoin="round" d={CAST_ICON} />
                </svg>
                Cast to Chromecast…
              </button>
            ) : (
              <p className="text-xs text-base-content/50">
                Chromecast needs the app served over HTTPS. AirPlay is available from the player controls in Safari.
              </p>
            )}
          </div>

          <div>
            <p className="text-xs uppercase tracking-wide text-base-content/40 mb-1">On your network (DLNA)</p>
            {renderers === null && (
              <div className="flex items-center gap-2 py-2 text-base-content/60 text-sm">
                <span className="loading loading-spinner loading-sm" /> Scanning…
              </div>
            )}
            {renderers?.length === 0 && (
              <p className="text-base-content/60 text-sm py-2">No DLNA devices found.</p>
            )}
            {renderers && renderers.length > 0 && (
              <ul className="menu bg-base-100 rounded-box gap-1 px-0">
                {renderers.map(r => (
                  <li key={r.udn}>
                    <button disabled={busy || !source} onClick={() => startCast(r.name, 'dlna', r.udn)} className="flex items-center gap-3">
                      <svg className="w-4 h-4 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                        <path strokeLinecap="round" strokeLinejoin="round" d={CAST_ICON} />
                      </svg>
                      <span className="truncate">{r.name}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
          {!source && <p className="text-error text-xs">No working source — nothing to cast.</p>}
        </div>
      )}

      {msg && (
        <p role="status" className="text-sm text-base-content/70">
          {busy && <span className="loading loading-spinner loading-xs mr-2 align-middle" />}
          {msg}
          {busy && stepAt !== null && <span className="text-base-content/50"> · {Math.floor((now - stepAt) / 1000)} s</span>}
          {busy && stepAt !== null && now - stepAt > SLOW_STEP * 1000 && (
            <span className="block text-warning text-xs mt-1">
              Taking longer than usual. Check the TV is on and on the same network as the server.
            </span>
          )}
        </p>
      )}
      {dlnaWait && (
        <p role="status" className="text-sm text-base-content/70">
          {now - dlnaWait.at < DLNA_START_LIMIT * 1000 ? (
            <>
              <span className="loading loading-spinner loading-xs mr-2 align-middle" />
              {dlnaWait.label} accepted the video — waiting for it to start playing
              <span className="text-base-content/50"> · {Math.floor((now - dlnaWait.at) / 1000)} s</span>
            </>
          ) : (
            <span className="text-warning">
              {dlnaWait.label} accepted the video but has not started after {DLNA_START_LIMIT} s.
              Many TVs cannot play MKV or streamed (HLS) video over DLNA — try Chromecast or another source.
            </span>
          )}
        </p>
      )}
    </div>
  )
}
