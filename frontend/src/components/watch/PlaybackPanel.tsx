import { useEffect, useRef, useState } from 'react'
import { aiStartsIn, WINDOW } from '../../aiHill'
import { voicesAhead } from '../../aiPhrases'
import { LANGUAGE, readAsk, tracksOf, voicesPhase, voicesSay, type PanelVoices } from '../../aiVoices'
import { mediaMetrics, type AiPiece, type MediaMetrics, type StreamSource } from '../../api'
import { setBrowserFps, setBrowserQuality, useBrowserAiShown, useBrowserFps, useBrowserQuality } from '../../browserFps'
import { useBrowserPlayerControls, type BrowserPlayerControls } from '../../browserPlayerControls'
import { lastMediaFetch } from '../../mediaFetches'
import { mb, speedText, verdictOf, type Fix, type Verdict } from '../../perfMatrix'
import { useAiSetup } from '../../useAiSetup'
import { useMediaOptions } from '../../useMediaOptions'
import { fmtTime } from '../music/format'
import AiHeldFrames from '../AiHeldFrames'
import AiHill from './AiHill'
import AiPhrases from './AiPhrases'
import Faces from './Faces'
import { Key, Metric, METRICS, REAL_TIME } from './panelParts'
import PictureChoices from './PictureChoices'
import SoundChoices, { Label, Own } from './SoundChoices'
import { usePictureChoices } from './usePictureChoices'
import VerdictHead from './VerdictHead'

const EVERY_MS = 1000
/** Seconds after the last segment that its speed still describes the connection. */
const FRESH = 8
/** Percent at which a part of the server counts as maxed out. */
const BUSY = 90
const NO_PIECES: AiPiece[] = []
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

  const dead = failed || !!controls?.failure
  const now = sample?.url === url ? sample : null
  const m = now?.metrics ?? null
  const link = now?.link ?? null
  const choices = usePictureChoices({
    options, quality, fps, qualities: controls?.qualities, playing: controls?.height() ?? 0, link,
    live: m?.ai_speed ?? null, setQuality: setBrowserQuality, setFps: setBrowserFps, auto: true,
  })
  const { c, src, cells, height, rate, cur, live, offered, seen, preparing, withAi, pickHeight, pickRate } = choices
  const [setup] = useAiSetup(preparing)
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

  const fix = (f: Fix) => {
    if (f.to === 'height') pickHeight(f.height)
    else if (f.to === 'rate') pickRate(f.rate)
    else { onClose(); onChooseSource() }
  }

  const shownCell = seen ?? cur
  const ai = shownCell?.drawn ? shownCell.speed : null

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
      <PictureChoices choices={choices} setup={setup} waiting={waiting} fill={fill} />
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

  return (
    <div className="text-[13px]" data-loading={!dead && (!source || !options || (measured && !m)) ? '' : undefined}>
      <VerdictHead
        verdict={verdict} paused={verdict.kind === 'paused'}
        status={verdict.kind === 'ai-wait' ? `${Math.round(rate)} fps on its way` : verdict.kind === 'voices-ai' ? 'AI voices on their way' : verdict.title}
        fix={verdict.fix ? {
          text: verdict.fix.to === 'source' ? 'Choose source' : `Use ${verdict.fix.to === 'height' ? `${verdict.fix.height}p` : `${Math.round(verdict.fix.rate)} fps`}`,
          onPick: () => fix(verdict.fix!),
        } : null}
        clash={verdict.kind === 'clash' ? [
          { text: `Keep ${Math.round(rate)} fps`, onPick: () => voices.onAsk({ dub: '', balance: 0 }) },
          { text: `Keep ${ask.dub ? `${LANGUAGE[ask.dub]} voices` : 'the balance'}`, onPick: () => setBrowserFps(0) },
        ] : null}
      >
        <button type="button" onClick={onClose} aria-label="Close" className="btn btn-ghost btn-square size-8 max-lg:size-11 -mt-3 max-lg:-mt-6 -mr-2 shrink-0">
          <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} strokeLinecap="round" aria-hidden="true">
            <path d="M18 6 6 18M6 6l12 12" />
          </svg>
        </button>
      </VerdictHead>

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

          {faced ? <Faces faces={faces} idPrefix="playback" /> : picture}
        </>
      )}
    </div>
  )
}
