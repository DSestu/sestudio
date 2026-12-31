import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import type { Renderer, StreamSource } from '../../api'
import {
  dlnaPlay, listRenderers, downloadedFileUrl, mediaPlan, resolveStream, withPt,
} from '../../api'
import { fileFor, downloadedSnapshot, type Version } from '../../downloadedLibrary'
import { castMime, castPath, castSeek, castStop, castToChromecast, describeCastError, loadCast, useCastState } from '../../cast'
import { dlnaSeek, dlnaStarted, dlnaStop, useDlnaState } from '../../dlnaControl'
import { askCast } from '../../castLock'
import { sayLostPlace } from '../../castState'
import { episodeName, startCastQueue } from '../../castQueue'
import { endCastPass, useCastProtected, usePrivateUrl } from '../../privateMode'
import { takeCastRequest } from '../../creatorsFeed'
import { sameEpisode, startCastSession, useCastSession } from '../../playbackSession'
import { useTvNow } from '../../tvNow'
import { castMediaBase } from '../../serverLan'
import { loadPlayerPrefs, savePlayerPrefs } from '../../playerPrefs'
import { subtitlesOf, useSubtitles } from '../../subtitles'
import type { PlayableEpisode } from '../../providers'
import { castAsk, readAsk, useVoicesAsk, useVoicesOf, voicesAsk } from '../../aiVoices'
import { Glyph } from '../private/glyphs'
import { HERE } from '../cast/time'
import BottomSheet from './BottomSheet'
import SendToTv, { type TvPick } from './SendToTv'

const CAST_ICON =
  'M3 5a2 2 0 012-2h14a2 2 0 012 2v14a2 2 0 01-2 2h-5M3 11a6 6 0 016 6M3 15a2 2 0 012 2M3 19h.01'
/** Centred from md up, its top staying put while its choices open. */
const DIALOG = `flex flex-col overflow-hidden! bg-base-200! backdrop-blur-none! max-h-[calc(100dvh-1.5rem)]! pb-[calc(1rem+env(safe-area-inset-bottom))]!
  md:inset-x-auto md:bottom-auto md:left-1/2 md:top-[12dvh] low:md:top-[4dvh] md:w-195 md:max-w-[calc(100vw-2rem)] md:max-h-[84dvh]! low:md:max-h-[92dvh]! md:-translate-x-1/2 md:rounded-[20px] md:p-5!`

function Icon({ d, className = 'w-5 h-5' }: { d: string; className?: string }) {
  return (
    <svg className={`${className} shrink-0`} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={d} />
    </svg>
  )
}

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

/** Move what the TV is playing to *at* seconds, once it has taken the video. False when it did not go. */
async function seekTv(mode: 'dlna' | 'chromecast', at: number): Promise<boolean> {
  if (mode === 'chromecast') return castSeek(at)
  await new Promise(r => setTimeout(r, 1500)) // let the renderer load
  return dlnaSeek(at)
}

/** Which of *subtitles* shows on a TV: the one picked last, on this device or
 *  another. A Chromecast shows one until they are turned off. */
function captionShown(subtitles: NonNullable<StreamSource['subtitles']>, mode?: 'dlna' | 'chromecast'): number {
  const { subtitleLang } = loadPlayerPrefs()
  const picked = subtitles.findIndex(s => s.lang === subtitleLang)
  if (picked !== -1 || subtitleLang === null || mode !== 'chromecast' || !subtitles.length) return picked
  return Math.max(0, subtitles.findIndex(s => s.default))
}

/** How long a DLNA TV gets to start playing once it accepted the video. */
const DLNA_START_LIMIT = 30

/**
 * "Cast this episode" — sends the currently-browsed episode to a TV
 * (Chromecast/AirPlay or DLNA). Casting is decoupled from the browser player:
 * it does not stop or replace local playback, it just starts (or replaces) the
 * TV session, which the persistent Now-Casting bar then controls. The sheet
 * stays until the TV starts, or says why it did not.
 */
export default function OutputSwitcher({
  episodes: season, index, source, autoplay, handoffAt, dead, version, children,
}: Props) {
  const [renderers, setRenderers] = useState<Renderer[] | null>(null)
  const [castAvailable, setCastAvailable] = useState(false)
  const [lookFailed, setLookFailed] = useState<string | null>(null)
  /** When what is being sent was, until the TV starts. */
  const [sentAt, setSentAt] = useState<number | null>(null)
  const [now, setNow] = useState(() => Date.now())
  /** Each send's number: an answer to one that was cancelled is dropped. */
  const sendId = useRef(0)
  // A DLNA TV that accepted the video, until it reports a position.
  const [dlnaWait, setDlnaWait] = useState<{ at: number } | null>(null)
  // A slowed copy's position is not the video's: nothing keeps it.
  const slowed = !!source?.slowed
  const episodes = useMemo(() => (slowed ? season.map((e, i) => (i === index ? { ...e, slowed } : e)) : season), [season, index, slowed])
  const ep = episodes[index]
  // A video card's Cast opens its page with the device list already unfolded.
  const [picking, setPicking] = useState(() => takeCastRequest(ep?.page_url))
  // The TV picked in the sheet: the last one cast to, until another is tapped.
  const [chosen, setChosen] = useState<TvPick | null>(() => loadPlayerPrefs().lastTv ?? null)
  /** Why the last send did not start, or what to try. */
  const [failed, setFailed] = useState<string | null>(null)
  // Each scan's id, so an older scan finishing late can't overwrite a newer one.
  const scanId = useRef(0)

  // The AI voices it would be sent with, being made while the sheet is open.
  const ai = useVoicesAsk(ep ?? null, source)
  const captions = useSubtitles(source)
  const [voices] = useVoicesOf(picking && source ? source.url : '', {
    ask: ai, position: handoffAt, playing: false,
    captions: captions.map(s => ({ url: s.proxy_url, lang: s.lang, label: s.label })),
  })
  // Kept with the player's choices, which are not React's to watch.
  const [, setCaptionPicked] = useState(0)

  useCastState() // shows it as soon as a TV has it
  const dlna = useDlnaState()
  const session = useCastSession()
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
    if (sentAt !== null) return
    setFailed(null)
    endCastPass(pt)
    setAllowed(null)
  }

  /** Look for DLNA TVs again: the server runs a fresh ~4 s SSDP scan per call. */
  function scan() {
    setRenderers(null)
    setFailed(null)
    findRenderers()
  }

  function findRenderers() {
    const id = ++scanId.current
    listRenderers()
      .then(r => { if (scanId.current === id) { setRenderers(r); setLookFailed(null) } })
      .catch((err: unknown) => { if (scanId.current === id) { setRenderers([]); setLookFailed(describeCastError(err)) } })
  }

  useEffect(() => {
    if (locked) return
    let cancelled = false
    loadCast().then(ok => { if (!cancelled) setCastAvailable(ok) })
    findRenderers()
    return () => { cancelled = true }
  }, [locked])

  const ticking = sentAt !== null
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
  const started = dlnaWait !== null && (
    (dlna.position > 0 && now - dlnaWait.at > 2500)
    || (dlna.connected && !dlna.isPaused && dlna.duration === 0 && now - dlnaWait.at > 10000)
  )
  const late = dlnaWait !== null && !started && now - dlnaWait.at > DLNA_START_LIMIT * 1000
  if (started) done()
  else if (late) {
    setDlnaWait(null)
    setSentAt(null)
    setFailed('It took the video but shows nothing. Many TVs do not play every kind: try another source, or a Chromecast.')
  }

  /** On the TV: the casting bar has it from here. */
  function done() {
    setDlnaWait(null)
    setSentAt(null)
    setPicking(false)
    setAllowed(null)
  }

  function cancel() {
    const accepted = dlnaWait !== null
    sendId.current++
    setDlnaWait(null)
    setSentAt(null)
    // Before a DLNA TV took it, what is on it is not ours: its late answer is stopped.
    if (chosen?.mode === 'chromecast') castStop()
    else if (accepted) void dlnaStop()
    // Stopping ends a private video's pass: it asks again.
    if (isPrivate) {
      setPicking(false)
      endCastPass(pt)
      setAllowed(null)
    }
  }

  /** Send one episode's stream to the chosen target. */
  async function sendTo(
    // Its sidecar subtitles are side-loaded; not on DLNA, which has no
    // portable way to carry them.
    src: Pick<StreamSource, 'url' | 'kind' | 'subtitles' | 'subtitles_url'>,
    title: string,
    mode: 'dlna' | 'chromecast',
    udn: string | undefined,
    /** The AI voices, as `writeAsk` writes them. */
    asked: string,
  ) {
    const ai = castAsk(asked, mode)
    const prefs = loadPlayerPrefs()
    const quality = prefs.tvQuality ?? 0
    const fps = prefs.tvFps ?? 0
    if (mode === 'dlna' && udn) {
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
      const plan = await mediaPlan({ url: src.url, screen: 'chromecast', quality, fps, ai })
      await castToChromecast(
        `${base}${await castPath(plan, quality)}`,
        castMime(plan),
        title,
        subtitlesOf(src).then(list => list.map((sub, i) => ({
          // A private file has no cookie on the receiver: its token rides on every URL.
          url: `${base}${withPt(sub.proxy_url, plan.pt)}`,
          lang: sub.lang,
          label: sub.label,
          default: i === captionShown(list, mode),
        }))),
        undefined,
        undefined,
        undefined,
        plan.untouched && { url: `${base}${plan.untouched.url}`, mime: castMime(plan.untouched) },
        // AI subtitles come in the picture.
        prefs.subtitleLang !== null && !readAsk(ai).subs,
      )
    }
  }

  async function startCast({ name, mode, udn }: TvPick) {
    if (!source) return
    const id = ++sendId.current
    setFailed(null)
    setDlnaWait(null)
    sayLostPlace(null)
    setSentAt(Date.now())
    setNow(Date.now())
    try {
      await sendTo({ ...source, url: withPt(source.url, pt) }, ep.title, mode, udn, ai)
      // Cancelled meanwhile: it is not wanted any more.
      if (id !== sendId.current) return void (mode === 'dlna' ? dlnaStop() : castStop())
      startCastSession(ep, mode, name)
      // Handoff: continue on the TV from where the browser player was.
      if (handoffAt > 5) {
        const went = await seekTv(mode, handoffAt)
        if (id !== sendId.current) return
        if (!went) sayLostPlace(handoffAt)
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
      savePlayerPrefs({ lastTv: { mode, udn, name } })
      if (mode === 'dlna') setDlnaWait({ at: Date.now() })
      else done()
    } catch (err) {
      if (id !== sendId.current) return
      // Only the TV failed. The browser player is left alone: it was playing
      // this source fine, and a TV refusing it says nothing about the browser.
      setSentAt(null)
      // Closing Chrome's own list of devices is no failure.
      if (err !== 'cancel') setFailed(describeCastError(err))
    }
  }

  // What plays there now, when it is not this.
  const other = session && !sameEpisode(session.episode, ep) && session.target === chosen?.mode
    && (chosen.mode === 'chromecast' || session.device === chosen.name) ? session.episode : null
  // Sent from another device: the TV says what it is.
  const theirs = !session && chosen?.mode === 'dlna' && dlna.connected && dlna.device === chosen.name
    && dlna.mediaUrl !== source?.url ? dlna.title : null

  return (
    // min-w-0: a long title on the phone row must truncate, not widen the page.
    <div className="flex flex-col gap-3 min-w-0 w-full">
      <div className="flex items-center gap-2 flex-wrap">
        {onTv ? (
          <button onClick={onTv.bringBack} className={`btn btn-sm gap-1.5 max-lg:h-11 flex-1 lg:flex-none ${isPrivate ? 'border-primary/60 bg-primary/20 text-primary' : ''}`} title={`Stop ${onTv.device} and play here from where it is`}>
            <Icon d={HERE} className="w-4 h-4" />
            Watch here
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
            Send to TV
          </button>
        )}
        {children}
        {failed && !picking && <span role="status" className="basis-full order-last text-[13px] text-warning">The TV did not start the video</span>}
      </div>

      <BottomSheet title="Send to TV" open={picking && !locked} onClose={closeSheet} heading={false} className={DIALOG}>
        {ep && (
          <SendToTv
            ep={ep} url={source?.url ?? null} captions={captions} caption={captionShown(captions, chosen?.mode)} voices={voices} ask={ai}
            renderers={renderers} lookFailed={lookFailed} chromecast={castAvailable} chosen={chosen}
            replaces={other ? (other.private ? 'what is playing' : episodeName(other)) : theirs || null}
            sending={sentAt === null ? null : Math.max(0, Math.floor((now - sentAt) / 1000))} failed={failed}
            allowed={guarded} isPrivate={isPrivate}
            onChoose={tv => { setChosen(tv); setFailed(null) }}
            onCaption={i => {
              savePlayerPrefs({ subtitleLang: i === null ? null : captions[i].lang })
              setCaptionPicked(n => n + 1)
            }}
            onLook={scan} onPlay={tv => void startCast(tv)} onCancel={cancel} onClose={closeSheet}
          />
        )}
      </BottomSheet>
    </div>
  )
}
