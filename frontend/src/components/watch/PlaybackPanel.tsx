import { useEffect, useRef, useState, type KeyboardEvent } from 'react'
import { aiStartsIn, WINDOW } from '../../aiHill'
import { voicesAhead } from '../../aiPhrases'
import { LANGUAGE, readAsk, tracksOf, voicesPhase, voicesSay, type PanelVoices } from '../../aiVoices'
import { mediaMetrics, type AiPiece, type MediaMetrics, type StreamSource } from '../../api'
import { setBrowserFps, setBrowserQuality, useBrowserAiShown, useBrowserFps, useBrowserQuality } from '../../browserFps'
import { useBrowserPlayerControls, type BrowserPlayerControls } from '../../browserPlayerControls'
import { isDrawn } from '../../frameRates'
import { lastMediaFetch } from '../../mediaFetches'
import { cellTrouble, mb, speedText, verdictOf, type Cell, type Fix, type Verdict } from '../../perfMatrix'
import { choicesOf } from '../../playbackChoices'
import { isSettingUp, useAiSetup } from '../../useAiSetup'
import { useMediaOptions } from '../../useMediaOptions'
import AiBadge from '../AiBadge'
import Segments, { type Choice } from '../Segments'
import { fmtTime } from '../music/format'
import AiHeldFrames from '../AiHeldFrames'
import AiHill from './AiHill'
import AiPhrases from './AiPhrases'
import SoundChoices, { Label, Own } from './SoundChoices'

const EVERY_MS = 1000
/** Seconds after the last segment that its speed still describes the connection. */
const FRESH = 8
/** Percent at which a part of the server counts as maxed out. */
const BUSY = 90
/** Where real time falls on the AI speed's bar. */
const REAL_TIME = 1 / 2.2
const NO_PIECES: AiPiece[] = []
const METRICS = 'mt-3.5 grid gap-x-4.5 gap-y-3 border-t border-base-content/12 pt-3'
/** The AI setup's steps, short enough for the place of its choices. */
const STEP: Record<string, string> = { runtime: 'Installing', model: 'Downloading', measure: 'Measuring the GPU' }

/** *relayed*: count chunks the server relays from the host too, when it encodes none of its own. */
function linkSpeed(relayed: boolean): number | null {
  const f = lastMediaFetch()
  return f && (f.segment || relayed) && Date.now() - f.at < FRESH * 1000 ? f.bps : null
}

/** What the video element showed and dropped, counted every second from when the panel opened. */
function useFrames(controls: BrowserPlayerControls | null) {
  const read = useRef(controls)
  useEffect(() => { read.current = controls })
  const [frames, setFrames] = useState<{ shown: number | null; lately: number; minute: number }>({ shown: null, lately: 0, minute: 0 })
  useEffect(() => {
    let seen: { at: number; total: number; dropped: number }[] = []
    const timer = window.setInterval(() => {
      const c = read.current, now = c?.frames(), at = performance.now()
      if (!c || !now) return
      const last = seen.at(-1)
      // Another video element, or the same on another stream: it counts from 0 again.
      if (last && now.total < last.total) seen = []
      seen = [...seen.filter(f => at - f.at < 61_000), { at, ...now }]
      const since = (ms: number) => now.dropped - (seen.find(f => at - f.at <= ms + 500) ?? now).dropped
      const prev = seen.at(-2)
      setFrames({
        shown: c.isPaused || !prev ? null
          : Math.max(0, now.total - now.dropped - prev.total + prev.dropped) / ((at - prev.at) / 1000),
        lately: since(10_000), minute: since(60_000),
      })
    }, EVERY_MS)
    return () => window.clearInterval(timer)
  }, [])
  return frames
}

/** How far a wait of *left* seconds has gone, 0..1, against the longest told
 *  since *key* changed; null while there is no telling. */
function useGone(key: string, left: number | null): number {
  const [wait, setWait] = useState({ key: '', from: 0 })
  if (left !== null && (wait.key !== key || left > wait.from)) setWait({ key, from: left })
  return left !== null && wait.key === key && wait.from > 0 ? 1 - left / wait.from : 0
}

/**
 * How the browser plays, and why it plays that way (docs/SPEC-playback-panel.md):
 * one sentence with at most one button, the frame buffer, every quality and
 * frame rate, and the metrics. In a popover on desktop, a sheet on phone.
 * With AI voices the buffer shows them too, and what is under it has two faces,
 * Picture and Sound (docs/SPEC-playback-faces.md).
 */
export default function PlaybackPanel({ source, failed, hold, onHold, onChooseSource, onClose, voices }: {
  source: StreamSource | null
  /** No source plays, and none is being looked for. */
  failed: boolean
  hold: number
  onHold: (hold: number) => void
  onChooseSource: () => void
  onClose: () => void
  voices: PanelVoices
}) {
  const url = source?.url
  const quality = useBrowserQuality(), fps = useBrowserFps(), aiShown = useBrowserAiShown()
  const controls = useBrowserPlayerControls()
  const options = useMediaOptions(url, source !== null, quality)
  const frames = useFrames(controls)
  // Untouched, nothing is encoded, but the machine, the connection and the
  // player are still measured, against the same choices.
  const direct = controls?.mode === 'untouched'
  const measured = !!options?.heights.length
  const preparing = options?.ai === 'preparing'
  const [setup] = useAiSetup(preparing)

  // The connection's speed is kept from the last segment while nothing is fetched.
  const [sample, setSample] = useState<{
    url: string; metrics: MediaMetrics | null; client: number; position: number; link: number | null
  } | null>(null)
  const read = useRef(controls)
  useEffect(() => { read.current = controls })
  useEffect(() => {
    if (!url) return
    let live = true
    const tick = async () => {
      const c = read.current
      if (!c) return
      const client = c.bufferedAhead(), position = c.position()
      const metrics = measured ? await mediaMetrics(url, position, client) : null
      if (live) setSample(prev => ({ url, metrics, client, position, link: linkSpeed(direct) ?? prev?.link ?? null }))
    }
    void tick()
    const timer = window.setInterval(() => { void tick() }, EVERY_MS)
    return () => { live = false; window.clearInterval(timer) }
  }, [url, direct, measured])

  // What AI may be asked for: known as soon as the server said it, and kept while
  // it is asked again, so the faces don't go and come back.
  const { state } = voices
  const [can, setCan] = useState({ dub: false, subtitles: false, balance: false })
  if (state && (state.dub !== can.dub || state.subtitles !== can.subtitles || state.balance !== can.balance)) {
    setCan({ dub: state.dub, subtitles: state.subtitles, balance: state.balance })
  }
  const faced = can.dub || can.subtitles || can.balance
  const [face, setFace] = useState<'picture' | 'sound'>('picture')

  const [peek, setPeek] = useState<{ height?: number; rate?: number } | null>(null)

  const dead = failed || !!controls?.failure
  const now = sample?.url === url ? sample : null
  const m = now?.metrics ?? null
  const c = choicesOf(options, quality, fps, controls?.qualities)
  const src = c.source
  const offered = c.rates.filter(r => isDrawn(r, src))
  const plain = [...new Set([src, ...c.rates.filter(r => !isDrawn(r, src))])].sort((a, b) => a - b)
  // Those too heavy at this quality keep their place, so nothing moves when it changes.
  const drawn = [...new Set([...offered, ...(options?.ai === 'ready' ? options.drawable_rates ?? [] : [])])].sort((a, b) => a - b)

  const heights = options?.heights ?? []
  const cells: Cell[] = heights.flatMap((height, h) => [...plain, ...offered].map(rate => {
    const bits = options!.bandwidths[h] ?? 0, ai = isDrawn(rate, src)
    return {
      height, rate, drawn: ai, bps: ai ? bits * Math.sqrt(rate / src) : bits,
      speed: ai ? options!.ai_speeds?.[options!.frame_rates.indexOf(rate)]?.[h] ?? null : null,
    }
  }))
  // On Auto, what the player picked.
  const playing = controls?.height() ?? 0
  const height = c.quality === 'source' ? c.best
    : c.quality !== 'auto' ? Number(c.quality)
      : measured && !heights.includes(playing) ? c.best : playing
  const rate = c.fps || src
  const cellAt = (h: number, r: number) => cells.find(x => x.height === h && x.rate === r) ?? null
  const planned = cellAt(height, rate)
  // What plays draws at the speed measured live, once a piece of it is.
  const live = c.drawn ? m?.ai_speed ?? null : null
  const cur = planned && live !== null ? { ...planned, speed: live } : planned
  const link = now?.link ?? null
  // A live stream has no pieces to place.
  const pieces = c.drawn ? m?.ai_pieces ?? null : null
  const aiIn = pieces && now ? aiStartsIn(pieces, now.position, now.client) : null
  const behind = c.drawn && live !== null && live < 1

  const ask = readAsk(voices.ask)
  const at = controls?.position() ?? 0
  const phase = voicesPhase(ask, state, at)
  const playsThem = phase === 'on' || phase === 'done'
  const say = voicesSay(ask, state, at)
  const clash = !!state?.clash && c.drawn

  const verdict: Omit<Verdict, 'kind'> & { kind: string } = !dead && !source
    ? { kind: 'looking', tone: 'rest', title: 'Looking for a source', line: '' }
    : !dead && (!now || !options)
      ? { kind: 'measuring', tone: 'rest', title: 'Measuring…', line: '' }
      : verdictOf({
        failed: dead, paused: !!controls?.isPaused, cells, current: cur, height, best: height === c.best, link, behind, aiShown, aiIn,
        serverAhead: direct ? null : m?.ahead ?? null, working: m?.working ?? null, clientAhead: now?.client ?? 0,
        busy: [...(m?.gpu ? [{ label: 'GPU', value: m.gpu.load }] : []), ...(m?.cpu != null ? [{ label: 'CPU', value: m.cpu }] : [])]
          .find(l => l.value >= BUSY),
        sourceFps: src, shown: frames.shown, dropped: frames,
        voices: { clash, say, dub: playsThem && ask.dub ? `${LANGUAGE[ask.dub]} voices` : null },
      })

  // How far the wait for AI frames has gone, and for the voices.
  const waiting = c.drawn && !aiShown && !behind
  const gone = useGone(`${url} ${height} ${rate}`, waiting ? aiIn : null)
  const fill = waiting ? gone : behind ? 0 : 1
  const coming = useGone(`${url} ${voices.ask}`, phase === 'wait' ? state!.starts! : null)
  const voiced = playsThem ? 1 : coming

  const pickHeight = (h: number) => setBrowserQuality(h === c.best ? undefined : h)
  const pickRate = (r: number) => setBrowserFps(r === src ? 0 : r)
  const fix = (f: Fix) => {
    if (f.to === 'height') pickHeight(f.height)
    else if (f.to === 'rate') pickRate(f.rate)
    else { onClose(); onChooseSource() }
  }

  const trouble = (h: number, r: number) => {
    const cell = cellAt(h, r)
    return cell ? cellTrouble(cell === planned && cur ? cur : cell, link, src) : null
  }
  const qualities: Choice[] = [
    { id: 'auto', text: 'Auto', on: c.quality === 'auto', pick: () => setBrowserQuality(0) },
    ...[...c.lighter].reverse().map(h => ({
      id: String(h), text: `${h}p`, on: c.quality === String(h), trouble: trouble(h, rate), peek: { height: h }, pick: () => pickHeight(h),
    })),
    {
      id: 'source', text: 'Source', sub: c.best ? `${c.best}p` : undefined, name: c.best ? `Source, ${c.best}p` : undefined, on: c.quality === 'source',
      trouble: trouble(c.best, rate), peek: { height: c.best }, pick: () => setBrowserQuality(undefined),
    },
  ]
  const rateChoice = (r: number): Choice => {
    const off = isDrawn(r, src) && !offered.includes(r)
    return {
      id: String(r), text: r ? String(Math.round(r)) : 'Original', name: r ? `${Math.round(r)} fps` : undefined, on: r === rate, off,
      trouble: off ? `too heavy for the GPU at ${height}p` : trouble(height, r), peek: { rate: r }, pick: () => pickRate(r),
    }
  }

  const would = peek && cellAt(peek.height ?? height, peek.rate ?? rate)
  const seen = would && would !== planned ? would : null
  const shownCell = seen ?? cur
  const ai = shownCell?.drawn ? shownCell.speed : null
  const withAi = drawn.length > 0 || preparing
  const settingUp = preparing && isSettingUp(setup)

  const asked = phase !== 'none' && phase !== 'refused'
  // Before the first word is known, or without it, there is nothing to draw.
  const told = asked && (!!state?.speech?.length || state?.until != null)
  const heard = asked && (ask.dub !== '' || ask.balance !== 0)
  const speed = asked ? state?.speed ?? null : null

  const ahead = voicesAhead(state, at, now?.client ?? 0)
  const length = options?.length ?? 0
  const until = state?.done ? length : Math.min(state?.until ?? 0, length || Infinity)

  const metrics = {
    source: (
      <Metric
        name="Source" dim={!!seen}
        value={direct ? 'Original' : verdict.kind === 'server' ? 'Falling behind' : verdict.kind === 'idle' ? 'Idle' : m ? 'Keeping up' : '–'}
        bad={verdict.kind === 'server'} share={(m?.cpu ?? 0) / 100}
        sub={m?.cpu != null ? `Server CPU ${Math.round(m.cpu)}%` : direct ? 'nothing encoded' : ''}
      />
    ),
    frames: withAi && (
      <Metric
        name="AI speed" value={ai !== null ? `${speedText(ai)}×` : 'Off'} unit={ai !== null ? 'real time' : ''}
        bad={ai !== null && ai < 1} share={(ai ?? 0) * REAL_TIME} mark={ai !== null ? REAL_TIME : undefined}
        sub={ai === null ? 'original frames only' : ai < 1 ? 'too slow to keep up'
          : seen ? 'would keep up' : [m?.gpu && `GPU ${Math.round(m.gpu.load)}%`, `${Math.round(m?.ai_ahead ?? 0)} s ahead`].filter(Boolean).join(', ')}
      />
    ),
    connection: (
      <Metric
        name="Connection" value={link !== null ? mb(link) : '–'} unit={link !== null ? 'Mb/s' : ''}
        bad={!!shownCell && link !== null && link < shownCell.bps} share={shownCell && link ? shownCell.bps / link : 0}
        sub={shownCell ? `${seen ? 'would need' : `${height}p needs`} ${mb(shownCell.bps)}` : ''}
      />
    ),
    dropped: (
      <Metric
        name="Dropped frames" dim={!!seen} value={String(frames.minute)} bad={verdict.kind === 'drops'}
        share={frames.minute / (60 * (rate || 60))} sub="last minute"
      />
    ),
    voices: (
      <Metric
        name="AI voices" value={speed !== null ? `${speedText(speed)}×` : asked ? '–' : 'Off'} unit={speed !== null ? 'real time' : ''}
        bad={phase === 'behind'} share={(speed ?? 0) * REAL_TIME} mark={speed !== null ? REAL_TIME : undefined}
        sub={phase === 'refused' ? 'off in Settings' : !asked ? 'original voices' : clash ? 'yours to choose' : phase === 'behind' ? 'too slow'
          : phase === 'done' ? 'to the end' : phase === 'on' ? (state?.live ? '30 s behind the live' : `${Math.round(ahead.made)} s ahead`)
            : phase === 'wait' || phase === 'coming' ? 'on their way' : phase === 'setup' ? 'installing' : 'not playing'}
      />
    ),
    made: (
      <Metric
        name={ask.dub || !asked ? 'Dubbed so far' : 'Made so far'} value={asked && until && !state?.live ? fmtTime(until) : '–'}
        share={asked && length ? until / length : 0} sub={state?.live ? 'live' : length ? `of ${fmtTime(length)}` : ''}
      />
    ),
    gpu: m?.gpu && (
      <Metric
        name="Graphics card" value={`${Math.round(m.gpu.load)}%`} share={m.gpu.load / 100}
        bad={!!state?.crowded || (m.gpu.load >= BUSY && (phase === 'behind' || behind))}
        sub={`${(m.gpu.used / 1024 ** 3).toFixed(1)} of ${Math.round(m.gpu.total / 1024 ** 3)} GB`}
      />
    ),
  }

  const picture = (
    <>
      <Label>Quality</Label>
      <Segments label="Quality" choices={qualities} onPeek={setPeek} />

      <div className="grid gap-2" style={{ gridTemplateColumns: withAi ? `minmax(0,${Math.max(1.8, plain.length)}fr) minmax(0,${Math.max(drawn.length, 2)}fr)` : 'minmax(0,1fr)' }}>
        <div>
          <Label>Frame rate</Label>
          <Segments label="Frame rate" choices={plain.map(rateChoice)} onPeek={setPeek} />
        </div>
        {withAi && (
          <div>
            <Label><AiBadge waiting={waiting || preparing} />Smoother, drawn by AI</Label>
            {drawn.length > 0
              ? <Segments label="Smoother frame rate, drawn by AI" choices={drawn.map(rateChoice)} onPeek={setPeek} fill={fill} />
              : (
                <div className="h-10 max-lg:h-12.5 text-xs text-base-content/75">
                  {settingUp ? (
                    <>
                      <p className="truncate">{STEP[setup!.step] ?? 'Starting'}{setup!.progress === null ? '…' : `, ${Math.round(setup!.progress * 100)}%`}</p>
                      <progress className="progress progress-primary w-full" value={setup!.progress ?? undefined} max={1} aria-label="AI frames being set up" />
                    </>
                  ) : c.noAi}
                </div>
              )}
          </div>
        )}
      </div>
      {/* In one place, so the metrics below stay put as AI goes on and off. */}
      {offered.length > 0 || preparing ? (
        <label className={`mt-2.5 flex min-h-8 max-lg:min-h-11 items-center justify-between gap-2.5 text-base-content/75 ${c.drawn ? '' : 'opacity-60'}`}>
          Anime, held drawings
          <AiHeldFrames
            id="playback-held"
            className="select select-sm select-bordered w-auto max-w-54 max-lg:h-11 text-base-content"
            value={hold}
            onChange={onHold}
            disabled={!c.drawn}
          />
        </label>
      ) : c.noAi && (
        <p className="mt-2.5 flex min-h-8 max-lg:min-h-11 items-center text-xs text-base-content/75">{c.noAi}</p>
      )}
      {!faced && voices.audio.length > 1 && (
        <>
          <Label>Audio</Label>
          <Own label="Audio" choices={tracksOf(voices, false)} />
        </>
      )}
      {(measured || !options) && (
        <div className={`${METRICS} ${withAi ? 'grid-cols-2' : 'grid-cols-3'}`}>
          {metrics.source}{metrics.frames}{metrics.connection}{metrics.dropped}
        </div>
      )}
    </>
  )
  const caption = voices.captions.find(x => x.on)?.label
  const spoken = can.dub && ask.dub ? LANGUAGE[ask.dub] : tracksOf(voices, false).find(t => t.on)?.text ?? ''
  const written = !can.subtitles || !ask.subs ? caption : ask.subs === 'src' ? state?.language ?? 'spoken' : LANGUAGE[ask.subs]
  const faces = [
    {
      id: 'picture', name: 'Picture', content: picture,
      picked: [c.quality === 'auto' ? 'Auto' : height ? `${height}p` : '', rate ? `${Math.round(rate)} fps` : ''].filter(Boolean).join(', '),
    },
    {
      id: 'sound', name: 'Sound',
      picked: !written ? `${spoken}, no subtitles` : written === spoken ? `${spoken} voices and subtitles` : `${spoken}, ${written} subtitles`,
      content: (
        <>
          <SoundChoices voices={voices} can={can} fill={voiced} />
          <div className={`${METRICS} ${metrics.gpu ? 'grid-cols-2' : 'grid-cols-3'}`}>
            {metrics.voices}{metrics.made}{metrics.gpu}{metrics.connection}
          </div>
        </>
      ),
    },
  ] as const
  const turn = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return
    e.preventDefault()
    const next = face === 'picture' ? 'sound' : 'picture'
    setFace(next)
    document.getElementById(`playback-tab-${next}`)?.focus()
  }

  return (
    <div className="text-[13px]" data-loading={!dead && (!source || !options || (measured && !m)) ? '' : undefined}>
      {/* The headline has a line to itself and the button's height is always kept, so no verdict moves what is below. */}
      <div className="flex items-start gap-2.5">
        <Mark tone={verdict.tone} paused={verdict.kind === 'paused'} label={verdict.kind === 'voices-ai' ? verdict.title : undefined} />
        {/* Fades when what it says changes, not with each second counted. */}
        <div key={verdict.kind} className="flex-1 min-w-0 animate-verdict motion-reduce:animate-none">
          <b className="block text-sm/5 font-semibold tabular-nums">{verdict.title}</b>
          <div className="-mr-8.5 max-lg:-mr-11.5 flex min-h-8 max-lg:min-h-11 gap-2.5">
            {verdict.kind === 'clash' ? (
              <>
                <button type="button" className="btn btn-sm flex-1 px-1 max-lg:h-11 text-[13px]" onClick={() => voices.onAsk({ dub: '', balance: 0 })}>Keep {Math.round(rate)} fps</button>
                <button type="button" className="btn btn-sm flex-1 px-1 max-lg:h-11 text-[13px]" onClick={() => setBrowserFps(0)}>Keep {ask.dub ? `${LANGUAGE[ask.dub]} voices` : 'the balance'}</button>
              </>
            ) : <span className="flex-1 min-w-0 text-base-content/75 tabular-nums">{verdict.line}</span>}
            {verdict.fix && (
              <button
                type="button"
                onClick={() => fix(verdict.fix!)}
                className={`btn btn-sm max-lg:h-11 shrink-0 text-[13px] ${verdict.fix.to === 'source' ? 'btn-primary' : 'btn-warning'}`}
              >
                {verdict.fix.to === 'source' ? 'Choose source' : `Use ${verdict.fix.to === 'height' ? `${verdict.fix.height}p` : `${Math.round(verdict.fix.rate)} fps`}`}
              </button>
            )}
          </div>
        </div>
        <span role="status" className="sr-only">{verdict.kind === 'ai-wait' ? `${Math.round(rate)} fps on its way` : verdict.kind === 'voices-ai' ? 'AI voices on their way' : verdict.title}</span>
        <button type="button" onClick={onClose} aria-label="Close" className="btn btn-ghost btn-square size-8 max-lg:size-11 -mt-3 max-lg:-mt-6 -mr-2 shrink-0">
          <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} strokeLinecap="round" aria-hidden="true">
            <path d="M18 6 6 18M6 6l12 12" />
          </svg>
        </button>
      </div>

      {!dead && (
        <>
          {(measured || !options || faced) && controls && (
            <div className="relative mt-2">
              <AiHill pieces={pieces ?? NO_PIECES} speed={cur?.speed ?? 0} controls={controls} bad={verdict.kind === 'link'} />
              {(measured || (faced && options)) && !c.drawn && (
                <p className="absolute inset-x-0 top-3.5 text-center text-xs text-base-content/75">
                  {options?.saved_fps ? `${options.saved_fps} fps, AI frames saved in this file` : faced ? 'Original frames' : 'Original frames only'}
                </p>
              )}
              {faced && (
                <div className="relative h-8">
                  {told ? (
                    <>
                      <AiPhrases lane="dub" state={state} asked={heard} controls={controls} className="top-1.5 h-3.5" />
                      {written && <AiPhrases lane="sub" state={state} asked={ask.subs !== ''} controls={controls} className="top-6.5 h-[3px]" />}
                    </>
                  ) : <p className="pt-2 text-center text-xs text-base-content/75">Original voices</p>}
                  <s aria-hidden="true" className="absolute inset-y-0 left-0 z-1 w-0.5 bg-base-content" />
                </div>
              )}
              <div aria-hidden="true" className="relative h-4.5 pt-0.5 text-xs text-base-content/75 tabular-nums">
                <span className="absolute left-0 text-base-content">Now</span>
                <span className="absolute left-1/3 -translate-x-1/2">10 s</span>
                <span className="absolute left-2/3 -translate-x-1/2">20 s</span>
                <span className="absolute right-0">{WINDOW} s</span>
              </div>
              {/* With voices, always the two lines it takes with everything on. */}
              <div className={`mt-1.5 flex flex-wrap content-start gap-x-3.5 gap-y-0.5 text-xs text-base-content/75 ${faced ? 'min-h-8.5' : ''}`}>
                <Key swatch="h-1 rounded-full bg-base-content/72" name="Video" secs={now?.client} />
                {pieces && (faced
                  ? <Key swatch="h-2.5 rounded-t-[5px] bg-linear-to-br from-[#7c3aed] to-[#db2777]" name="Frames" secs={m?.client_ai} loaded made={{ secs: m?.ai_ahead, how: 'drawn' }} />
                  : (
                    <>
                      <Key swatch="h-2.5 rounded-t-[5px] bg-linear-to-br from-[#7c3aed] to-[#db2777]" name="AI loaded" secs={m?.client_ai} />
                      <Key swatch="h-2.5 rounded-t-[5px] border-[1.5px] border-[#d946ef] bg-[#d946ef]/13" name="AI drawn" secs={m?.ai_ahead} />
                    </>
                  ))}
                {faced && asked && (
                  <Key
                    swatch="h-2.5 rounded-full bg-linear-to-br from-[#7c3aed] to-[#db2777]" name={ask.dub ? 'Voices' : ask.balance ? 'Balance' : 'Subtitles'}
                    secs={heard && playsThem ? ahead.held : undefined} loaded={heard && playsThem} made={{ secs: ahead.made, how: 'made' }}
                  />
                )}
              </div>
            </div>
          )}

          {faced ? (
            <>
              <div
                role="tablist" aria-label="Picture and sound" onKeyDown={turn}
                className="relative -mx-3.5 max-lg:-mx-4 mt-2.5 grid grid-cols-2 border-b border-base-content/12 px-3.5 max-lg:px-4"
              >
                {faces.map(f => (
                  <button
                    key={f.id} type="button" role="tab" id={`playback-tab-${f.id}`} aria-controls={`playback-face-${f.id}`} aria-selected={face === f.id}
                    tabIndex={face === f.id ? 0 : -1} onClick={() => setFace(f.id)}
                    className="-mx-2 min-w-0 min-h-11 rounded-t-md px-2 pt-1.5 pb-2 text-left"
                  >
                    <b className={`block text-sm/5 font-semibold ${face === f.id ? '' : 'text-base-content/75'}`}>{f.name}</b>
                    <span className="block truncate text-xs/4 text-base-content/75 tabular-nums">{f.picked}</span>
                  </button>
                ))}
                <i
                  aria-hidden="true"
                  className={`absolute -bottom-px left-3.5 max-lg:left-4 h-0.5 w-[calc(50%-0.875rem)] max-lg:w-[calc(50%-1rem)] rounded-full bg-primary transition-transform duration-180 ease-smooth motion-reduce:transition-none ${face === 'sound' ? 'translate-x-full' : ''}`}
                />
              </div>
              {/* Both in one place, as tall as the taller, so the panel keeps its height. */}
              <div className="grid">
                {faces.map(f => (
                  <div key={f.id} role="tabpanel" id={`playback-face-${f.id}`} aria-labelledby={`playback-tab-${f.id}`} className={`[grid-area:1/1] min-w-0 ${face === f.id ? '' : 'invisible'}`}>
                    {f.content}
                  </div>
                ))}
              </div>
            </>
          ) : picture}
        </>
      )}
    </div>
  )
}

function Metric({ name, value, unit, sub, share, mark, bad, dim }: {
  name: string
  value: string
  unit?: string
  sub: string
  /** How full its bar is, 0..1. */
  share: number
  /** A line across the bar, 0..1. */
  mark?: number
  bad?: boolean
  /** Not what the choice pointed at would change. */
  dim?: boolean
}) {
  return (
    <div className={`min-w-0 whitespace-nowrap transition-opacity duration-120 ${dim ? 'opacity-40' : ''}`}>
      <p className={`text-xs ${bad ? 'text-warning' : 'text-base-content/75'}`}>{name}</p>
      <p className={`truncate text-[15px]/5.5 font-semibold tabular-nums ${bad ? 'text-warning' : ''}`}>
        {value}
        {unit && <span className="text-xs font-normal text-base-content/75"> {unit}</span>}
      </p>
      <div aria-hidden="true" className="relative my-1 h-1 rounded-full bg-base-content/14">
        <div className="absolute inset-0 overflow-hidden rounded-full">
          <i
            className={`absolute inset-0 origin-left transition-transform duration-180 ease-smooth motion-reduce:transition-none ${bad ? 'bg-warning' : 'bg-base-content/72'}`}
            style={{ transform: `scaleX(${Math.max(0, Math.min(1, share))})` }}
          />
        </div>
        {mark !== undefined && <s className="absolute -inset-y-[3px] w-0.5 rounded-sm bg-base-content" style={{ left: `${mark * 100}%` }} />}
      </div>
      <p className="h-4 truncate text-xs text-base-content/75 tabular-nums">{sub}</p>
    </div>
  )
}

/** What a colour of the buffer stands for, and how far it goes. */
const Key = ({ swatch, name, secs, loaded, made }: {
  swatch: string
  name: string
  secs?: number | null
  loaded?: boolean
  /** What the server has of it, after what is loaded. */
  made?: { secs?: number | null; how: string }
}) => (
  <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
    <i aria-hidden="true" className={`w-3.5 ${swatch}`} />
    {name}
    {(!made || loaded) && <Secs of={secs} />}
    {loaded && 'loaded,'}
    {made && <><Secs of={made.secs} />{made.how}</>}
  </span>
)
const Secs = ({ of }: { of?: number | null }) => <b className="font-semibold tabular-nums text-base-content">{of == null ? '–' : `${Math.round(of)} s`}</b>

function Mark({ tone, paused, label }: { tone: Verdict['tone']; paused: boolean; label?: string }) {
  if (tone === 'ai') return <span className="mt-0.5 shrink-0"><AiBadge waiting label={label} /></span>
  const [colour, d] = tone === 'ok' ? ['text-success', 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18M8 12.300l2.800 2.800L16.200 9.500']
    : tone === 'warn' ? ['text-warning', 'M12 9v4M12 17h.01M10.300 3.900 1.800 18a2 2 0 0 0 1.700 3h17a2 2 0 0 0 1.700-3L13.700 3.900a2 2 0 0 0-3.400 0z']
      : ['text-base-content/75', paused ? 'M9 5v14M15 5v14' : 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18M12 8v4l2.500 1.500']
  return (
    <svg className={`mt-px size-4.5 shrink-0 ${colour}`} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={d} />
    </svg>
  )
}
