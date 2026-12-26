import { useEffect, useRef, useState, type ReactNode } from 'react'
import type { Renderer, StreamSource } from '../../api'
import {
  dlnaPlay, listRenderers, downloadedFileUrl, mediaPlan, resolveStream, withPt,
} from '../../api'
import { fileFor, downloadedSnapshot, type Version } from '../../downloadedLibrary'
import { castMime, castPath, castSeek, castToChromecast, describeCastError, loadCast, useCastState } from '../../cast'
import { dlnaSeek, dlnaStarted, useDlnaState } from '../../dlnaControl'
import { askCast } from '../../castLock'
import { episodeName, startCastQueue } from '../../castQueue'
import { endCastPass, useCastProtected, usePrivateUrl } from '../../privateMode'
import { takeCastRequest } from '../../creatorsFeed'
import { sameEpisode, startCastSession } from '../../playbackSession'
import { useTvNow } from '../../tvNow'
import { castMediaBase } from '../../serverLan'
import { loadPlayerPrefs, savePlayerPrefs, type PlayerPrefs } from '../../playerPrefs'
import type { PlayableEpisode } from '../../providers'
import { fmtTime } from '../music/format'
import { castAsk, pickVoices, readAsk, useVoicesAsk, useVoicesOf, voicesAsk } from '../../aiVoices'
import { setTvFps } from '../../browserFps'
import PlaybackPickers from '../PlaybackPickers'
import VoicePickers from '../VoicePickers'
import { Glyph } from '../private/glyphs'
import BottomSheet from './BottomSheet'

const CAST_ICON =
  'M3 5a2 2 0 012-2h14a2 2 0 012 2v14a2 2 0 01-2 2h-5M3 11a6 6 0 016 6M3 15a2 2 0 012 2M3 19h.01'
const TV_ICON = 'M4 4h16a2 2 0 012 2v9a2 2 0 01-2 2H4a2 2 0 01-2-2V6a2 2 0 012-2zM8 21h8M12 17v4'
const SCAN_ICON = 'M20 11a8 8 0 10-2.3 5.7M20 4v7h-7'

/** The sheet as a centred dialog from md up, near-opaque: the tab bar and a
 *  playing video behind it would show through the glass. */
const DIALOG = 'glass-solid md:inset-x-auto md:bottom-auto md:left-1/2 md:top-1/2 md:w-[32rem] md:-translate-x-1/2 md:-translate-y-1/2 md:rounded-[20px]'

type TvPick = NonNullable<PlayerPrefs['lastTv']>

function Icon({ d, className = 'w-5 h-5' }: { d: string; className?: string }) {
  return (
    <svg className={`${className} shrink-0`} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={d} />
    </svg>
  )
}

/** One TV in the picker grid: a pressed-or-not button. */
function TvTile({ icon, name, sub, selected, disabled, spinning, onClick, className = '' }: {
  icon: string
  name: string
  sub: ReactNode
  selected?: boolean
  disabled?: boolean
  spinning?: boolean
  onClick: () => void
  className?: string
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-pressed={selected}
      className={`relative flex flex-col justify-between gap-3 min-h-[5.5rem] rounded-box p-3 text-left text-sm transition-colors duration-150 disabled:opacity-45 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary ${
        selected ? 'bg-primary/15 ring-2 ring-primary' : 'bg-base-content/5 hover:bg-base-content/10'
      } ${className}`}
    >
      {spinning && <span className="loading loading-spinner loading-xs absolute top-3 right-3 text-primary" />}
      <Icon d={icon} />
      <span className="min-w-0">
        <span className="block font-semibold truncate">{name}</span>
        <span className="block text-xs text-base-content/60 truncate">{sub}</span>
      </span>
    </button>
  )
}

const NO_ROWS: { label: string; on: boolean }[] = []

interface Props {
  episodes: PlayableEpisode[]
  index: number
  /** Verified source for the current episode, or null while probing/failed. */
  source: StreamSource | null
  autoplay: boolean
  /** Browser position (seconds) to resume from when handing off to a TV. */
  handoffAt: number
  /** No source plays, so there is nothing to send. */
  dead?: boolean
  /** The version on disk picked for this title, for the episodes after this one. */
  version?: Version | null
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

/** Which of *subtitles* shows on a TV: the one picked last, on this device or
 *  another. A Chromecast shows one until they are turned off. */
function captionShown(subtitles: NonNullable<StreamSource['subtitles']>, mode?: 'dlna' | 'chromecast'): number {
  const { subtitleLang } = loadPlayerPrefs()
  const picked = subtitles.findIndex(s => s.lang === subtitleLang)
  if (picked !== -1 || subtitleLang === null || mode !== 'chromecast' || !subtitles.length) return picked
  return Math.max(0, subtitles.findIndex(s => s.default))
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
  episodes, index, source, autoplay, handoffAt, dead, version, children,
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
  // The TV picked in the sheet: the last one cast to, until another is tapped.
  const [chosen, setChosen] = useState<TvPick | null>(() => loadPlayerPrefs().lastTv ?? null)
  // The last send to the picked TV failed: its tile and button say so.
  const [failed, setFailed] = useState(false)
  // Each scan's id, so an older scan finishing late can't overwrite a newer one.
  const scanId = useRef(0)

  // The AI voices it would be sent with, being made while the sheet is open.
  const ai = useVoicesAsk(ep ?? null, source)
  const captions = source?.subtitles ?? []
  const [voices] = useVoicesOf(picking && source ? source.url : '', {
    ask: ai, position: handoffAt, playing: false,
    captions: captions.map(s => ({ url: s.proxy_url, lang: s.lang, label: s.label })),
  })
  // Kept with the player's choices, which are not React's to watch.
  const [, setCaptionPicked] = useState(0)

  const cast = useCastState()
  const dlna = useDlnaState()
  const casting = cast.connected || dlna.connected
  // This very episode is on the TV: the button brings it back instead.
  const tv = useTvNow()
  const onTv = tv && sameEpisode(tv.episode, ep) ? tv : null

  // A private video is locked: the sheet opens, and TVs are looked for, only once
  // a pass for this one cast is given (SPEC-private-cast). Closing it locks again.
  const isPrivate = usePrivateUrl(source?.url) || !!ep?.private
  const [allowed, setAllowed] = useState<{ url: string; pt: string } | null>(null)
  const pt = allowed && allowed.url === source?.url ? allowed.pt : ''
  const locked = isPrivate && !pt
  const guarded = useCastProtected() && isPrivate

  async function openSheet() {
    if (isPrivate) {
      if (!source) return
      const given = await askCast({ url: source.url, name: episodeName(ep) })
      if (given === null) return
      setAllowed({ url: source.url, pt: given })
    }
    setPicking(true)
  }

  function closeSheet() {
    setPicking(false)
    // While it is being sent, the pass is the TV's.
    if (busy) return
    endCastPass(pt)
    setAllowed(null)
  }

  /** Look for DLNA TVs again: the server runs a fresh ~4 s SSDP scan per call. */
  function scan() {
    setRenderers(null)
    findRenderers()
  }

  function findRenderers() {
    const id = ++scanId.current
    listRenderers()
      .then(r => { if (scanId.current === id) setRenderers(r) })
      .catch(() => { if (scanId.current === id) setRenderers([]) })
  }

  useEffect(() => {
    if (locked) return
    let cancelled = false
    loadCast().then(ok => { if (!cancelled) setCastAvailable(ok) })
    findRenderers()
    return () => { cancelled = true }
  }, [locked])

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
    // Its sidecar subtitles are side-loaded; not on DLNA, which has no
    // portable way to carry them.
    src: Pick<StreamSource, 'url' | 'kind' | 'subtitles'>,
    title: string,
    mode: 'dlna' | 'chromecast',
    udn: string | undefined,
    /** The AI voices, as `writeAsk` writes them. */
    asked: string,
    onStep: (text: string) => void = () => {},
  ) {
    const ai = castAsk(asked, mode)
    const prefs = loadPlayerPrefs()
    const quality = prefs.tvQuality ?? 0
    const fps = prefs.tvFps ?? 0
    if (mode === 'dlna' && udn) {
      onStep('Asking the TV to play the video — it connects back to the server to fetch it…')
      // The captions picked in the browser player; the server burns them in.
      await dlnaPlay(udn, src.url, title, src.kind, prefs.subtitleLang, quality, fps, ai)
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
      const base = await castMediaBase()
      const shown = captionShown(src.subtitles ?? [], mode)
      const plan = await mediaPlan({ url: src.url, screen: 'chromecast', quality, fps, ai })
      await castToChromecast(
        `${base}${await castPath(plan, quality)}`,
        castMime(plan.kind),
        title,
        (src.subtitles ?? []).map((sub, i) => ({
          // A private file has no cookie on the receiver: its token rides on every URL.
          url: `${base}${withPt(sub.proxy_url, plan.pt)}`,
          lang: sub.lang,
          label: sub.label,
          default: i === shown,
        })),
        onStep,
        undefined,
        undefined,
        plan.untouched && { url: `${base}${plan.untouched.url}`, mime: castMime(plan.untouched.kind) },
        // AI subtitles come in the picture.
        shown !== -1 && !readAsk(ai).subs,
      )
    }
  }

  async function startCast(label: string, mode: 'dlna' | 'chromecast', udn?: string) {
    if (!source) { setMsg('No working source selected.'); return }
    setBusy(true)
    setFailed(false)
    setDlnaWait(null)
    step(`Sending to ${label}…`)
    try {
      await sendTo({ ...source, url: withPt(source.url, pt) }, ep.title, mode, udn, ai, step)
      startCastSession(ep, mode, label)
      // Handoff: continue on the TV from where the browser player was.
      if (handoffAt > 5) {
        step(`Jumping to ${fmtTime(handoffAt)} on the TV…`)
        await seekTv(mode, handoffAt)
      }
      // Register the playlist so the controller can autoplay the next episode.
      startCastQueue({
        episodes,
        index,
        autoplay,
        // Prefer the downloaded copy here too, or autoplay-next would quietly
        // drop back to scraping partway through a locally-played season.
        // A folder season's episode carries the key of its own file.
        fileUrl: next => {
          const path = next.disk_path
            ?? fileFor(downloadedSnapshot(), next.series_name, next.season, next.number, next.lang, version)?.path
          return path && downloadedFileUrl(path)
        },
        cast: async (next, nextPt, file) => {
          if (file) {
            await sendTo({ url: withPt(file, nextPt), kind: 'mp4' }, next.title, mode, udn, voicesAsk(next, null))
            return
          }
          const src = await resolveStream(next.embed_urls, undefined, undefined, next.source)
          await sendTo(src, next.title, mode, udn, voicesAsk(next, src))
        },
      })
      setMsg(null)
      setPicking(false)
      setAllowed(null)
      savePlayerPrefs({ lastTv: { mode, udn, name: label } })
      if (mode === 'dlna') setDlnaWait({ label, at: Date.now() })
    } catch (err) {
      // Only the TV failed. The browser player is left alone: it was playing
      // this source fine, and a TV refusing it says nothing about the browser.
      setMsg(describeCastError(err))
      setFailed(true)
    } finally {
      setBusy(false)
      setStepAt(null)
    }
  }

  // The picked TV, while it is still on offer: a DLNA TV the last scan did not
  // find, or Chromecast without HTTPS, cannot be played to.
  const pick = !chosen ? null
    : chosen.mode === 'chromecast' ? (castAvailable ? chosen : null)
      : renderers?.some(r => r.udn === chosen.udn) ? chosen : null
  const isPick = (mode: TvPick['mode'], udn?: string) => pick?.mode === mode && pick.udn === udn
  const choose = (next: TvPick) => { setChosen(next); setFailed(false); setMsg(null) }
  const elapsed = stepAt !== null ? Math.floor((now - stepAt) / 1000) : 0
  // The picked tile's second line: how the send is going, or that it failed.
  const pickSub = (fallback: string): ReactNode => busy ? `Starting · ${elapsed} s`
    : failed ? <span className="text-error">Didn't start</span> : fallback
  const scanning = renderers === null

  return (
    // min-w-0: a long title on the phone row must truncate, not widen the page.
    <div className="flex flex-col gap-3 min-w-0 w-full">
      <div className="flex items-center gap-2 flex-wrap">
        {onTv ? (
          <button onClick={onTv.bringBack} className={`btn btn-sm gap-1.5 max-lg:h-11 flex-1 lg:flex-none ${isPrivate ? 'border-primary/60 bg-primary/20 text-primary' : ''}`} title={`Stop ${onTv.device} and play here from where it is`}>
            <Icon d={TV_ICON} className="w-4 h-4" />
            Bring it back here
          </button>
        ) : (
          <button
            onClick={() => void openSheet()}
            disabled={dead || (isPrivate && !source)}
            title={guarded ? 'Locked: a private video asks before each cast' : undefined}
            className={`btn btn-sm btn-outline gap-1 max-lg:h-11 flex-1 lg:flex-none ${guarded ? 'btn-error' : ''}`}
            aria-haspopup="dialog"
            aria-expanded={picking && !locked}
          >
            {guarded ? <Glyph d="lock" className="w-4 h-4" /> : <Icon d={CAST_ICON} className="w-4 h-4" />}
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

      <BottomSheet title="Send to TV" open={picking && !locked} onClose={closeSheet} className={DIALOG}>
        <div className="flex flex-col gap-4">
          {ep && (
            <div className={`flex items-center gap-3 rounded-box bg-black/25 p-2.5 ${guarded ? 'border-[1.5px] border-success/70' : ''}`}>
              {ep.poster_url && <img src={ep.poster_url} alt="" className="w-11 h-16 rounded object-cover shrink-0" />}
              <div className="min-w-0">
                <p className="font-semibold truncate">{ep.season ? `${ep.series_name} · ${ep.title}` : ep.title}</p>
                <p className="text-xs text-base-content/60 truncate">
                  {ep.lang && <span className="badge badge-primary badge-xs font-bold mr-1.5 uppercase">{ep.lang}</span>}
                  {source ? source.provider : 'No working source'}
                </p>
                {guarded && (
                  <p className="mt-0.5 flex items-center gap-1.5 text-xs font-medium text-success">
                    <Glyph d="open" className="size-3.5" />Allowed for this cast
                  </p>
                )}
              </div>
            </div>
          )}

          <div>
            <div className="flex items-baseline justify-between mb-2">
              <h3 className="text-sm font-semibold tracking-tight">TV</h3>
              {scanning && <span className="text-xs text-base-content/50">Looking for TVs…</span>}
            </div>
            <div className="grid grid-cols-2 md:grid-cols-3 gap-2">
              <TvTile
                icon={CAST_ICON}
                name="Chromecast"
                sub={isPick('chromecast') ? pickSub('or AirPlay') : castAvailable ? 'or AirPlay' : 'Needs HTTPS'}
                selected={isPick('chromecast')}
                spinning={busy && isPick('chromecast')}
                disabled={!castAvailable || busy}
                onClick={() => choose({ mode: 'chromecast', name: 'Chromecast' })}
              />
              {renderers?.map(r => (
                <TvTile
                  key={r.udn}
                  icon={TV_ICON}
                  name={r.name}
                  sub={isPick('dlna', r.udn) ? pickSub('DLNA') : 'DLNA'}
                  selected={isPick('dlna', r.udn)}
                  spinning={busy && isPick('dlna', r.udn)}
                  disabled={busy}
                  onClick={() => choose({ mode: 'dlna', udn: r.udn, name: r.name })}
                />
              ))}
              {scanning && [0, 1].map(i => (
                <div key={i} aria-hidden="true" className="min-h-[5.5rem] rounded-box bg-base-content/[0.03] p-3 flex flex-col justify-between">
                  <span className="block h-2.5 w-3/5 rounded bg-base-content/10" />
                  <span className="block h-2.5 w-2/5 rounded bg-base-content/10" />
                </div>
              ))}
              {renderers?.length === 0 ? (
                <p className="self-center px-1 text-xs text-base-content/60">
                  No TVs found on your network. Is the TV on, and on the same network as the server?
                </p>
              ) : (
                <TvTile
                  icon={SCAN_ICON}
                  name={scanning ? 'Scanning…' : 'Scan again'}
                  sub={scanning ? 'about 4 s' : 'Look for TVs'}
                  spinning={scanning}
                  disabled={scanning || busy}
                  onClick={scan}
                  className="!bg-transparent border-[1.5px] border-dashed border-base-content/15 text-primary"
                />
              )}
            </div>
            {renderers?.length === 0 && (
              <button type="button" onClick={scan} disabled={busy} className="btn btn-sm btn-block mt-2 gap-2 border-primary/50 bg-primary/15 text-primary">
                <Icon d={SCAN_ICON} className="w-4 h-4" />
                Scan again
              </button>
            )}
            {!castAvailable && (
              <p className="mt-2 text-xs text-base-content/50">
                Chromecast needs the app served over HTTPS.{!isPrivate && ' AirPlay is available from the player controls in Safari.'}
              </p>
            )}
          </div>

          {busy && msg && (
            <p role="status" className="text-xs text-base-content/60">
              {msg}
              {stepAt !== null && now - stepAt > SLOW_STEP * 1000 && (
                <span className="block text-warning mt-1">
                  Taking longer than usual. Check the TV is on and on the same network as the server.
                </span>
              )}
            </p>
          )}
          {!busy && failed && msg && (
            <p role="alert" className="rounded-box bg-error/15 p-3 text-sm">{msg}</p>
          )}

          {/* Stacked label over control, two to a row. */}
          <div className="grid grid-cols-2 gap-2 [&>*]:flex-col [&>*]:items-start [&>*]:gap-1 [&>*>span]:text-xs [&_select]:w-full">
            <PlaybackPickers screen="tv" url={source?.url} enabled={source !== null} disabled={busy} />
            {ep && (
              <VoicePickers
                ask={ai}
                state={voices}
                position={handoffAt}
                audio={NO_ROWS}
                captions={captions.map((c, i) => ({ label: c.label, on: i === captionShown(captions, chosen?.mode) }))}
                disabled={busy}
                row={{
                  line: 'flex items-center gap-2 text-sm [&>span:first-child]:text-base-content/60',
                  control: 'select select-sm select-bordered',
                }}
                onAsk={next => pickVoices(ep, next)}
                onAudio={() => {}}
                onCaption={i => {
                  savePlayerPrefs({ subtitleLang: i === null ? null : captions[i].lang })
                  setCaptionPicked(n => n + 1)
                }}
                onDropFrames={() => setTvFps(0)}
              />
            )}
          </div>

          <button
            type="button"
            className="btn btn-primary btn-block h-12 gap-2"
            disabled={!pick || busy || !source}
            onClick={() => pick && startCast(pick.name, pick.mode, pick.udn)}
          >
            {busy ? <><span className="loading loading-spinner loading-sm" />Sending to {pick?.name ?? 'the TV'}…</>
              : !source ? 'No working source'
                : !pick ? 'Pick a TV'
                  : <><Icon d={failed ? SCAN_ICON : 'M7 4.5v15l12.5-7.5z'} className="w-4 h-4" />{failed ? 'Try again on' : 'Play on'} {pick.name}</>}
          </button>
        </div>
      </BottomSheet>

      {msg && !picking && (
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
