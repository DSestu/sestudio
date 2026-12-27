import { useState, type ReactNode } from 'react'
import { LANGUAGE, pickVoices, readAsk, soundPicked, type PanelVoices } from '../../aiVoices'
import type { Renderer, VoicesState } from '../../api'
import { setTvFps, setTvQuality, useTvFps, useTvQuality } from '../../browserFps'
import { sendVerdict } from '../../castState'
import { loadPlayerPrefs, type PlayerPrefs } from '../../playerPrefs'
import type { PlayableEpisode } from '../../providers'
import { useAiSetup } from '../../useAiSetup'
import { useMediaOptions } from '../../useMediaOptions'
import { useTvPicture } from '../../useTvPicture'
import TvPicture from '../cast/TvPicture'
import { Glyph } from '../private/glyphs'
import PictureChoices from './PictureChoices'
import SoundChoices from './SoundChoices'
import { usePictureChoices } from './usePictureChoices'
import VerdictHead from './VerdictHead'

export type TvPick = NonNullable<PlayerPrefs['lastTv']>

const CAST = 'M3 5a2 2 0 012-2h14a2 2 0 012 2v14a2 2 0 01-2 2h-5M3 11a6 6 0 016 6M3 15a2 2 0 012 2M3 19h.01'
const AGAIN = 'M20 11a8 8 0 10-2.3 5.7M20 4v7h-7'
const Icon = ({ d, className = 'size-5' }: { d: string; className?: string }) => (
  <svg className={`shrink-0 ${className}`} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={d} /></svg>
)
const ICON_BUTTON = 'grid size-9 shrink-0 place-items-center rounded-lg transition-colors duration-120 hover:bg-base-content/10 disabled:opacity-45 max-lg:size-11'

/** The frame the browser's player is on; kept here only. */
function playersFrame(): string | null {
  const video = [...document.querySelectorAll('video')].find(v => v.readyState >= 2 && v.videoWidth)
  if (!video) return null
  try {
    const c = Object.assign(document.createElement('canvas'), { width: 640, height: 360 })
    c.getContext('2d')!.drawImage(video, 0, 0, 640, 360)
    return c.toDataURL('image/jpeg', 0.8)
  } catch { return null } // a picture from another site may not be read
}

/** On a short screen what a press opens is under what is in view. */
const reveal = (el: HTMLElement | null) => el?.scrollIntoView({ block: 'nearest' })

/** What is asked for the picture or the sound; pressed, its choices open under both. */
function Row({ name, picked, open, onToggle }: { name: string; picked: string; open: boolean; onToggle: () => void }) {
  return (
    <button
      type="button" aria-expanded={open} onClick={onToggle}
      className="flex min-h-13 min-w-0 items-center gap-1 px-2 text-left transition-colors duration-120 first:border-r first:border-base-content/12 hover:bg-base-content/5"
    >
      <span className="min-w-0 flex-1">
        <b className="block text-sm/5 font-semibold">{name}</b>
        <span className="block truncate text-xs/4 tabular-nums text-base-content/75">{picked}</span>
      </span>
      <Icon d="M9 6l6 6-6 6" className={`size-4 transition-transform duration-120 motion-reduce:transition-none ${open ? 'rotate-90' : ''}`} />
    </button>
  )
}

/** The content of the "Send to TV" sheet: a TV, what it would be sent, and one
 *  button (docs/SPEC-casting.md). Rendered only while a cast is allowed. */
export default function SendToTv({ ep, url, captions, renderers, lookFailed, chromecast, chosen, voices, ask, caption, replaces, sending, failed, allowed, isPrivate, onChoose, onCaption, onLook, onPlay, onCancel, onClose }: {
  ep: PlayableEpisode
  /** What would be sent; null while no source works. */
  url: string | null
  captions: { label: string }[]
  /** The DLNA TVs; null while they are looked for. */
  renderers: Renderer[] | null
  lookFailed: string | null
  /** Whether a Chromecast can be sent to from this page. */
  chromecast: boolean
  chosen: TvPick | null
  voices: VoicesState | null
  /** The AI voices picked, as `writeAsk` writes them. */
  ask: string
  /** Which of the captions shows, -1 for none. */
  caption: number
  /** What else is on the TV picked. */
  replaces: string | null
  /** Seconds since it was sent, until it starts. */
  sending: number | null
  failed: string | null
  /** A private video, let through for this once. */
  allowed: boolean
  isPrivate: boolean
  onChoose: (tv: TvPick) => void
  onCaption: (index: number | null) => void
  onLook: () => void
  onPlay: (tv: TvPick) => void
  onCancel: () => void
  onClose: () => void
}) {
  const [frame] = useState(playersFrame)
  const still = useTvPicture({ url: '', position: 0, duration: 0, ep, locked: false })
  const [last] = useState(() => loadPlayerPrefs().lastTv ?? null)
  const [open, setOpen] = useState<'picture' | 'sound' | null>(null)
  const toggle = (id: 'picture' | 'sound') => setOpen(was => (was === id ? null : id))

  const quality = useTvQuality(), fps = useTvFps()
  const options = useMediaOptions(url ?? undefined, url !== null, quality)
  const choices = usePictureChoices({
    options, quality: quality || undefined, fps, qualities: undefined, playing: 0, link: null, live: null, auto: false,
    setQuality: q => setTvQuality(q ?? 0), setFps: setTvFps,
  })
  const [setup] = useAiSetup(choices.preparing)
  const { c, height, cur } = choices
  const rate = Math.round(choices.rate)

  const asked = readAsk(ask)
  const can = { dub: !!voices?.dub, subtitles: !!voices?.subtitles, balance: !!voices?.balance }
  const panel: PanelVoices = {
    ask, state: voices, audio: [], captions: captions.map((x, i) => ({ label: x.label, on: i === caption })),
    onAsk: next => pickVoices(ep, next), onAudio: () => {}, onCaption,
  }

  // Each TV that can be picked: the DLNA ones, and Chromecast's own list of devices.
  const tvs: (TvPick & { sub?: string; off?: boolean })[] = [
    ...(renderers ?? []).map(r => ({ mode: 'dlna' as const, udn: r.udn, name: r.name })),
    { mode: 'chromecast', name: 'Chromecast', off: !chromecast, sub: chromecast ? undefined : 'Needs HTTPS' },
  ]
  const same = (a: TvPick | null, b: TvPick) => a?.mode === b.mode && a.udn === b.udn
  const pick = tvs.find(tv => same(chosen, tv) && !tv.off) ?? null
  const looking = renderers === null
  // The one used last is shown while it is looked for.
  const shown = pick ?? (looking ? chosen : null)

  const plays = [height ? `${height}p` : '', rate ? `at ${rate} fps` : ''].filter(Boolean).join(' ')
  const verdict = sendVerdict({
    tv: pick?.name ?? null, last: chosen?.name ?? null, looking, lookFailed, found: renderers?.length ?? 0, source: url !== null,
    clash: !!voices?.clash && c.drawn, replaces, sending, failed, drawn: c.drawn, plays,
    cost: c.drawn && cur?.speed ? { rate, speed: cur.speed } : null,
  })
  const { button } = verdict
  const act = () => {
    if (button?.does === 'cancel') return onCancel()
    if (button?.does === 'look') return onLook()
    if (pick) onPlay(pick)
  }
  const busy = sending !== null

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3 text-[13px]">
      <div className="flex shrink-0 items-center gap-1">
        <h2 className="min-w-0 flex-1 text-[17px] font-semibold tracking-tight">Send to TV</h2>
        <button type="button" onClick={onLook} disabled={looking || busy} aria-label="Look for TVs again" title="Look for TVs again" className={ICON_BUTTON}>
          <Icon d={AGAIN} className={`size-5 ${looking ? 'animate-spin motion-reduce:animate-none' : ''}`} />
        </button>
        <button type="button" onClick={onClose} aria-label="Close" className={`-mr-2 ${ICON_BUTTON}`}><Icon d="M6 6l12 12M18 6L6 18" /></button>
      </div>

      <div className="flex min-h-0 flex-1 flex-col gap-3 md:grid md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] md:grid-rows-[minmax(0,1fr)_auto] md:gap-x-6">
        <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto overscroll-contain md:contents">
          <div className="shrink-0 text-center md:row-span-2 md:self-start">
            <TvPicture
              picture={shown ? (frame ? { src: frame, at: null } : still) : null}
              off={busy || !pick ? 'waiting' : undefined} className="mx-auto w-full max-w-72 md:max-w-none low:max-md:max-w-56 md:[@media(max-height:480px)]:max-w-60"
            >
              {busy && <span aria-hidden="true" className="loading loading-spinner absolute inset-0 m-auto text-base-content/75" />}
            </TvPicture>
            <p className="mt-2.5 line-clamp-2 min-h-6 text-[17px]/6 font-semibold tracking-tight">{shown?.name}</p>
            <p className="min-h-4.5 text-[13px]/4.5 text-base-content/75">{shown && last && same(last, shown) ? 'Used last time' : ''}</p>
            {allowed && (
              <p className="mt-1.5 flex items-center justify-center gap-1.5 text-xs font-medium text-success"><Glyph d="open" className="size-3.5" />Allowed for this cast</p>
            )}
          </div>

          <div inert={busy} className={`flex shrink-0 flex-col gap-3 transition-opacity duration-120 md:col-start-2 md:min-h-0 md:overflow-y-auto ${busy ? 'opacity-45' : ''}`}>
            <div className="grid grid-cols-2 gap-x-3 gap-y-1 md:not-low:grid-cols-1">
              {tvs.filter(tv => !shown || !same(shown, tv)).map(tv => (
                <button
                  key={tv.udn ?? tv.mode} type="button" disabled={tv.off} onClick={() => onChoose({ mode: tv.mode, udn: tv.udn, name: tv.name })}
                  className="flex min-h-13 min-w-0 items-center gap-2.5 rounded-lg px-1.5 text-left transition-colors duration-120 hover:bg-base-content/8 disabled:opacity-60 disabled:hover:bg-transparent"
                >
                  <TvPicture small picture={null} className="w-11 shrink-0">
                    {tv.mode === 'chromecast' && <span className="absolute inset-0 grid place-items-center"><Icon d={CAST} className="size-3" /></span>}
                  </TvPicture>
                  <span className="min-w-0">
                    <span className="line-clamp-2 text-[13px]/4.5 font-medium">{tv.name}</span>
                    {tv.sub && <span className="block text-xs text-base-content/75">{tv.sub}</span>}
                  </span>
                </button>
              ))}
              {looking && (
                <span aria-hidden="true" className="flex min-h-13 items-center gap-2.5 px-1.5">
                  <TvPicture small picture={null} className="w-11 shrink-0 opacity-50" />
                  <span className="h-2.5 w-2/5 rounded bg-base-content/10" />
                </span>
              )}
            </div>
            {!chromecast && (
              <p className="text-xs text-base-content/75">
                Chromecast needs the app served over HTTPS.{!isPrivate && ' AirPlay is available from the player controls in Safari.'}
              </p>
            )}
            {url !== null && (
              <div>
                <div className="grid grid-cols-2 border-y border-base-content/12">
                  <Row name="Picture" picked={[height ? `${height}p` : '', rate ? `${rate} fps` : ''].filter(Boolean).join(', ') || 'Original'} open={open === 'picture'} onToggle={() => toggle('picture')} />
                  <Row name="Sound" picked={soundPicked(panel, can)} open={open === 'sound'} onToggle={() => toggle('sound')} />
                </div>
                {open === 'picture' && (
                  <div ref={reveal} className="pb-1">
                    <PictureChoices choices={choices} setup={setup} waiting={false} fill={1} />
                    {c.noAi && <p className="mt-2.5 text-xs text-base-content/75">{c.noAi}</p>}
                  </div>
                )}
                {open === 'sound' && <div ref={reveal} className="pb-1"><SoundChoices voices={panel} can={can} fill={1} /></div>}
              </div>
            )}
          </div>
        </div>

        {/* Always in view: what would happen, and the one way on. */}
        <div className="flex shrink-0 flex-col gap-2.5 md:col-start-2">
          <VerdictHead
            verdict={verdict} paused={false} status={verdict.title} fix={null}
            clash={verdict.kind === 'clash' ? [
              { text: asked.dub ? `${LANGUAGE[asked.dub]} voices` : 'The balance', onPick: () => setTvFps(0), tint: 'btn-neutral' },
              { text: `${rate} fps`, onPick: () => pickVoices(ep, { dub: '', balance: 0 }), tint: 'btn-neutral' },
            ] : null}
          />
          <Buttons>
            {button && (
              <button
                type="button" disabled={button.off} onClick={act}
                className={`btn h-12 min-w-0 flex-1 gap-2 text-sm ${button.does === 'cancel' ? 'btn-neutral' : 'btn-primary disabled:bg-base-content/10 disabled:text-base-content/60'}`}
              >
                {button.does === 'play' && <svg className="size-4 shrink-0" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M7 4.5v15l12.5-7.5z" /></svg>}
                <span className="truncate">{button.text}</span>
              </button>
            )}
            {verdict.plain && pick && (
              <button type="button" onClick={() => { setTvFps(0); onPlay(pick) }} className="btn btn-neutral h-12 flex-1 text-sm">Play at {Math.round(choices.src)} fps</button>
            )}
          </Buttons>
        </div>
      </div>
    </div>
  )
}

/** Keeps its height with no button in it. */
const Buttons = ({ children }: { children: ReactNode }) => <div className="flex min-h-12 gap-2.5">{children}</div>
