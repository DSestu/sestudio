import type { ReactNode } from 'react'
import { LANGUAGE, soundPicked } from '../../aiVoices'
import type { CastFix, TvImage } from '../../castState'
import { useListening } from '../../listenPlayer'
import type { CastPlayback } from '../../useCastPlayback'
import { Choices } from '../media/listen/VoicesPanel'
import Faces from '../watch/Faces'
import { Metric } from '../watch/panelParts'
import PictureChoices from '../watch/PictureChoices'
import SoundChoices from '../watch/SoundChoices'
import VerdictHead, { type Action } from '../watch/VerdictHead'
import CastCover from './CastCover'
import { Icon, Remote, SeekBar } from './CastRemote'
import CastTimeline from './CastTimeline'
import { HERE, time } from './time'
import TvPicture from './TvPicture'
import type { CastReport } from './useCastReport'

const GB = 1024 ** 3
const B = ({ children }: { children: ReactNode }) => <b className="font-semibold tabular-nums text-base-content">{children}</b>
const secs = (s: number | null | undefined) => (s == null ? '–' : `${Math.round(s)} s`)

/** How far ahead the TV and the server are, in one line. */
function Seconds({ play, report }: { play: CastPlayback; report: CastReport }) {
  const { metrics: m, sent, mode, options } = play
  const { ask, voiced, made, speed, choices } = report
  if (play.live) return <>Live</>
  if (mode === 'untouched') return <>The TV plays the file itself</>
  const tv = play.target === 'dlna'
  const ai = mode === 'ai' && !play.fallen
  const at = speed !== null ? <>, drawn at <B>{speed.toFixed(1)}×</B></> : null
  return (
    <>
      <span className="inline-flex items-center gap-1.5">
        <i aria-hidden="true" className={ai ? 'h-2.5 w-3.5 rounded-t-[5px] bg-linear-to-br from-[#7c3aed] to-[#db2777]' : 'h-1 w-3.5 rounded-full bg-base-content/72'} />
        <span>
          {!ai ? <>Video <B>{secs(sent)}</B> on the TV{options?.saved_fps || choices.drawn.length ? '' : ', original frames'}</>
            : tv ? <>Frames <B>{secs(sent)}</B> on the TV{at}</>
              : <>Frames <B>{secs(play.pieces.filter(p => p.sent).reduce((s, p) => s + Math.max(0, p.end - Math.max(p.start, play.position)), 0))}</B> sent, <B>{secs(m?.ai_ahead)}</B> ready{at}</>}
        </span>
      </span>
      {voiced && (
        <span className="inline-flex items-center gap-1.5">
          <i aria-hidden="true" className="h-2.5 w-3.5 rounded-full border-[1.4px] border-[#d946ef] bg-[#d946ef]/13" />
          <span>{ask.dub ? 'Voices' : ask.subs ? 'Subtitles' : 'Sound'} {made === null ? 'made to the end' : <><B>{secs(made)}</B> made</>}</span>
        </span>
      )}
    </>
  )
}

/** The server's own load, for whoever looks. */
function Details({ play }: { play: CastPlayback }) {
  const m = play.metrics
  return (
    <details className="group mt-3 border-t border-base-content/12">
      <summary className="flex h-9 cursor-pointer list-none items-center gap-1.5 text-base-content/75 hover:text-base-content max-lg:h-11 [&::-webkit-details-marker]:hidden">
        <Icon d="M9 6l6 6-6 6" className="size-4 transition-transform duration-120 group-open:rotate-90 motion-reduce:transition-none" />Details
      </summary>
      <div className={`grid gap-x-4.5 ${m?.gpu ? 'grid-cols-3' : 'grid-cols-2'}`}>
        <Metric name="Processor" value={m?.cpu != null ? `${Math.round(m.cpu)}%` : '–'} share={(m?.cpu ?? 0) / 100} bad={(m?.cpu ?? 0) >= 90} sub="of the server" />
        {m?.gpu && <Metric name="Graphics card" value={`${Math.round(m.gpu.load)}%`} share={m.gpu.load / 100} bad={m.gpu.load >= 90} sub={`${(m.gpu.used / GB).toFixed(1)} of ${Math.round(m.gpu.total / GB)} GB`} />}
        <Metric name="Memory" value={m ? `${(m.memory.used / GB).toFixed(1)}` : '–'} unit="GB" share={m ? m.memory.used / m.memory.total : 0} sub={m ? `of ${Math.round(m.memory.total / GB)} GB` : ''} />
      </div>
    </details>
  )
}

/** All there is to say and to do of what plays on a TV: the content of a sheet
 *  on a phone, of a box in the bar's place on desktop (docs/SPEC-casting.md). */
export default function CastPanel({ play, report, picture, title, wide, here, onOpenTitle, onClose, onSeek, onSeekBy, onStop, onNext }: {
  play: CastPlayback
  report: CastReport
  picture: TvImage | 'lock' | null
  /** What plays, in full. */
  title: string
  wide: boolean
  here: { text: string; go: () => void } | null
  /** To its page; null when it has none. */
  onOpenTitle: { text?: string; go: () => void } | null
  onClose: () => void
  onSeek: (to: number) => Promise<boolean> | void
  onSeekBy: (by: number) => void
  onStop: () => void
  onNext?: () => void
}) {
  const { verdict, choices, setup, voices, can, ask, clash } = report
  const file = useListening()
  const silent = play.reach !== 'ok'
  const rate = Math.round(choices.rate)

  const act = (fix: CastFix): Action => {
    switch (fix.to) {
      case 'height': return { text: `Use ${fix.height}p`, onPick: () => choices.pickHeight(fix.height) }
      case 'rate': return { text: `Use ${Math.round(fix.rate)} fps`, onPick: () => choices.pickRate(fix.rate) }
      case 'here': return { text: here?.text ?? 'Watch here', onPick: () => here?.go(), tint: 'btn-neutral' }
      case 'again': return { text: 'Try again', onPick: () => report.change(report.refused!), tint: 'btn-neutral' }
      case 'place': return { text: `Go to ${time(fix.at)}`, onPick: () => void onSeek(fix.at) }
      case 'subs': return {
        text: `Keep ${voices.state?.language ?? 'the original'}, with ${ask.dub ? LANGUAGE[ask.dub] : ''} subtitles`,
        onPick: () => voices.onAsk({ dub: '', subs: ask.dub }), tint: 'btn-neutral',
      }
    }
  }
  const fix = verdict.fix && (verdict.fix.to !== 'here' || here) ? act(verdict.fix) : null
  const inPlace = clash && verdict.kind === 'clash' ? [
    { text: ask.dub ? `${LANGUAGE[ask.dub]} voices` : 'The balance', onPick: () => choices.pickRate(choices.src), tint: 'btn-neutral' as const },
    { text: `${rate} fps`, onPick: () => voices.onAsk({ dub: '', balance: 0 }), tint: 'btn-neutral' as const },
  ] : verdict.fix?.to === 'subs' ? [fix!] : null
  const head = <VerdictHead verdict={verdict} paused={verdict.kind === 'paused'} status={verdict.title} fix={inPlace ? null : fix} clash={inPlace} />
  // Where there is no picture to tell of, only trouble is worth a line: it grows
  // the panel upwards, away from the buttons.
  const trouble = verdict.kind === 'smooth' || verdict.kind === 'paused' ? null : head
  const seconds = play.video && !play.locked
    ? <p className="flex flex-wrap content-start gap-x-3.5 gap-y-0.5 text-xs/4.5 text-base-content/75"><Seconds play={play} report={report} /></p>
    : null

  // What the picture has over it: nothing where there is nothing to tell of.
  const drawing = play.video && !play.live && !play.locked && play.mode !== 'untouched' && play.mode !== null
  const screen = play.video ? (
    <TvPicture picture={picture} off={silent ? 'silent' : verdict.kind === 'starting' && play.position <= 0 ? 'waiting' : undefined} className="mx-auto w-full max-md:max-w-80 low:max-md:max-w-64 md:[@media(max-height:480px)]:max-w-48">
      {drawing && (
        <CastTimeline
          pieces={play.pieces} speed={report.speed ?? 0} controls={play.controls} voices={voices.state} dim={silent}
          asked={{ dub: report.voiced && (ask.dub !== '' || ask.balance !== 0), subs: report.voiced && ask.subs !== '' }}
          note={play.pieces.length ? null : play.mode === 'ai' && !play.fallen ? 'Drawing the first frames' : play.options?.saved_fps ? `${play.options.saved_fps} fps, saved in this file` : 'Original frames'}
        />
      )}
    </TvPicture>
  ) : <CastCover track={play.song?.id} className="mx-auto size-44 rounded-2xl low:size-24" />

  const remote = (
    <>
      <SeekBar key={play.url} play={play} onSeek={onSeek} />
      <Remote play={play} onSeekBy={onSeekBy} onNext={onNext} />
    </>
  )
  const picked = [choices.height ? `${choices.height}p` : '', rate ? `${rate} fps` : ''].filter(Boolean).join(', ')
  const tabs = play.video && !play.locked ? (
    <Faces
      column idPrefix="cast" faces={[
        {
          id: 'picture', name: 'Picture', picked, content: (
            <>
              <PictureChoices choices={choices} setup={setup} waiting={choices.c.drawn && !play.aiShown} fill={report.drawnFill} />
              {choices.c.noAi && <p className="mt-2.5 text-xs text-base-content/75">{choices.c.noAi}</p>}
              <Details play={play} />
            </>
          ),
        },
        { id: 'sound', name: 'Sound', picked: soundPicked(voices, can), content: <SoundChoices voices={voices} can={can} fill={report.voicesFill} narrow={wide} /> },
      ]}
    />
  ) : play.sound && file?.screen ? <div className="min-h-0 overflow-y-auto"><Choices file={file} title="Sound" /></div> : null

  const top = (
    <div className="flex shrink-0 items-start gap-2">
      <div className="min-w-0 flex-1">
        <h2 className="line-clamp-2 text-[17px]/5.5 font-semibold tracking-tight">{play.device || 'Your TV'}</h2>
        {onOpenTitle && !play.locked
          ? <button type="button" onClick={onOpenTitle.go} className="relative hit block max-w-full truncate text-[13px]/5 text-base-content/75 underline-offset-3 hover:text-base-content hover:underline">{onOpenTitle.text ?? title}</button>
          : <p className="truncate text-[13px]/5 text-base-content/75">{title}</p>}
      </div>
      <button type="button" onClick={onClose} aria-label="Close the remote" className="-mr-2 -mt-1 grid size-9 shrink-0 place-items-center rounded-lg transition-colors duration-120 hover:bg-base-content/10 max-lg:size-11">
        <Icon d="M6 9l6 6 6-6" />
      </button>
    </div>
  )
  const foot = (
    <div className="flex shrink-0 gap-2.5">
      {here && <button type="button" onClick={here.go} className="btn btn-neutral h-10 min-h-10 flex-1 gap-2 text-sm max-lg:h-11"><Icon d={HERE} />{here.text}</button>}
      <button type="button" onClick={onStop} className={`btn h-10 min-h-10 gap-2 border-error/45 bg-transparent px-4 text-sm text-error shadow-none hover:bg-error/10 max-lg:h-11 ${here ? '' : 'flex-1'}`}>
        <span aria-hidden="true" className="size-2.5 rounded-[1px] bg-current" />Stop
      </button>
    </div>
  )

  if (!wide) {
    return (
      <div className="flex min-h-0 flex-1 flex-col gap-2 text-[13px]">
        {top}
        <div className="flex min-h-0 flex-1 flex-col low:overflow-y-auto low:overscroll-contain">
          <div className="flex shrink-0 flex-col">
            {screen}
            {/* One place for both, so what is under it stays put: a verdict
                with a button is what it is tall enough for. */}
            {seconds ? <div className="mt-1 flex min-h-16 flex-col justify-center">{verdict.kind === 'smooth' ? seconds : head}</div> : <div className="mt-3">{trouble}</div>}
            {remote}
          </div>
          {tabs}
        </div>
        {foot}
      </div>
    )
  }
  if (!tabs || play.sound) {
    return (
      <div className="flex max-h-[calc(100dvh-4.25rem)] flex-col gap-3 text-[13px]">
        {top}
        <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto">{screen}{trouble}{remote}{tabs}</div>
        {foot}
      </div>
    )
  }
  return (
    <div className="grid min-h-[min(33rem,100dvh-4.25rem)] max-h-[calc(100dvh-4.25rem)] grid-cols-[minmax(0,420fr)_minmax(0,318fr)] grid-rows-[auto_minmax(0,1fr)] gap-x-6.5 gap-y-3 text-[13px]">
      <div className="col-span-2">{top}</div>
      <div className="flex min-h-0 flex-col justify-between gap-3 low:overflow-y-auto low:pr-2">{screen}{remote}</div>
      {/* As tall as the TV and its remote, whatever is on the tabs. */}
      <div className="relative min-h-0">
        <div className="absolute inset-0 flex flex-col gap-2">
          <div className="shrink-0"><div className="min-h-15">{head}</div><div className="mt-1 min-h-9">{seconds}</div></div>
          {tabs}
          <div className="mt-auto">{foot}</div>
        </div>
      </div>
    </div>
  )
}
