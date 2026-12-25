import { useEffect, useRef, useState } from 'react'
import { hillText, WINDOW } from '../../aiHill'
import { mediaMetrics, type MediaMetrics, type StreamSource } from '../../api'
import { setBrowserFps, setBrowserQuality, useBrowserAiShown, useBrowserFps, useBrowserQuality } from '../../browserFps'
import { useBrowserPlayerControls } from '../../browserPlayerControls'
import { isDrawn } from '../../frameRates'
import { lastMediaFetch } from '../../mediaFetches'
import { cellName, gpuFit, linkFit, mb, speedText, verdictOf, type Cell, type Fit } from '../../perfMatrix'
import { useAiSetup } from '../../useAiSetup'
import { useMediaOptions } from '../../useMediaOptions'
import AiHill from './AiHill'
import PerfKpis, { AiTag, Circle, Diamond, type Kpi } from './PerfKpis'
import PerfMatrix from './PerfMatrix'

const EVERY_MS = 1000
/** Seconds after the last segment that its speed still describes the connection. */
const FRESH = 8
/** Percent at which a part of the server counts as maxed out. */
const BUSY = 90
/** The setup's steps, short enough for a card. */
const STEP: Record<string, string> = { starting: 'Starting', runtime: 'Installing', model: 'Downloading', measure: 'Measuring the GPU' }
const DOT: Record<Fit, string> = { ok: 'bg-success', warn: 'bg-warning', err: 'bg-error' }

/** *relayed*: count chunks the server relays from the host too, when it encodes none of its own. */
function linkSpeed(relayed: boolean): number | null {
  const f = lastMediaFetch()
  return f && (f.segment || relayed) && Date.now() - f.at < FRESH * 1000 ? f.bps : null
}

const andList = (xs: number[]) => (xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs.at(-1)}`)

/**
 * Under the Playback controls while the browser plays
 * (docs/SPEC-perf-panel.md): one sentence on what
 * limits playback, four KPI cards, and every quality at every frame rate,
 * each saying whether it fits — click one to play it. *compact*: the phone's
 * Playback sheet.
 */
export default function BrowserPerformance({ source, compact }: { source: StreamSource | null; compact?: boolean }) {
  const polled = source?.url
  const quality = useBrowserQuality()
  const options = useMediaOptions(polled, source !== null, quality)
  const fps = useBrowserFps()
  const aiShown = useBrowserAiShown()
  const controls = useBrowserPlayerControls()
  // Untouched, nothing is encoded, but the machine, the connection and the
  // player are still measured, against the same ladder.
  const direct = controls?.mode === 'untouched'
  const preparing = options?.ai === 'preparing'
  const [setup] = useAiSetup(preparing)
  // The connection's speed is kept from the last segment while nothing is fetched.
  const [sample, setSample] = useState<{ metrics: MediaMetrics; client: number; link: number | null } | null>(null)
  const [hover, setHover] = useState<Cell | null>(null)
  const read = useRef(controls)
  useEffect(() => { read.current = controls })

  useEffect(() => {
    if (!polled) return
    let live = true
    const tick = async () => {
      const c = read.current
      if (!c) return
      const client = c.bufferedAhead()
      const metrics = await mediaMetrics(polled, c.position(), client)
      if (live && metrics) setSample(prev => ({ metrics, client, link: linkSpeed(direct) ?? prev?.link ?? null }))
    }
    void tick()
    const timer = window.setInterval(() => { void tick() }, EVERY_MS)
    return () => { live = false; window.clearInterval(timer) }
  }, [polled, direct])

  if (!polled || !controls) return null
  // A video the server cannot measure has nothing to compare.
  if (options && !options.heights.length) return null
  if (!options || !sample) return <p className="text-xs text-base-content/60">Measuring…</p>

  const src = options.fps
  const offered = options.frame_rates
  const rates = [...new Set([...(src ? [src] : [0]), ...offered])].sort((a, b) => a - b)
  const best = options.heights[0]
  const heights = [...options.heights].reverse()
  const need = (h: number, r: number) => {
    const bits = options.bandwidths[options.heights.indexOf(h)] ?? 0
    return isDrawn(r, src) ? bits * Math.sqrt(r / src) : bits
  }
  const estimate = (h: number, r: number) =>
    isDrawn(r, src) ? options.ai_speeds?.[offered.indexOf(r)]?.[options.heights.indexOf(h)] ?? null : null
  const m = direct ? { ...sample.metrics, ahead: null } : sample.metrics
  // What was asked for, as the Quality picker shows it, so a click moves the
  // outline at once; on Auto, what the player picked.
  const playingH = options.heights.includes(controls.height()) ? controls.height() : best
  const curH = quality === 0 ? playingH
    : quality === undefined || quality >= best ? best
      : options.heights.find(h => h <= quality) ?? options.heights.at(-1)!
  const curR = offered.includes(fps) ? fps : rates.includes(src) ? src : rates[0]
  // The setting playing draws at the speed measured live, once a segment is.
  const live = isDrawn(curR, src) ? m.ai_speed : null
  const cells: Cell[] = heights.flatMap(h => rates.map(r => ({
    height: h, rate: r, drawn: isDrawn(r, src), bps: need(h, r),
    speed: h === curH && r === curR && live !== null ? live : estimate(h, r),
  })))
  const cur = cells.find(c => c.height === curH && c.rate === curR)!
  const pending = preparing ? (options.drawable_rates ?? []).filter(r => !rates.includes(r)) : []
  const hasAi = rates.some(r => isDrawn(r, src))
  const dots = hasAi || pending.length > 0
  const link = sample.link
  const behind = cur.drawn && live !== null && live < 1
  const load = [
    ...(m.gpu ? [{ label: 'GPU', value: m.gpu.load }] : []),
    ...(m.cpu !== null ? [{ label: 'CPU', value: m.cpu }] : []),
  ]
  const verdict = verdictOf({
    cells, current: cur, link, behind, aiShown, serverAhead: m.ahead, working: m.working, clientAhead: sample.client,
    busy: load.find(l => l.value >= BUSY), sourceFps: src, preparing, hasAi,
  })
  const name = cellName(cur)
  const serverSlow = verdict.key.startsWith('server')
  const idle = verdict.key.startsWith('idle')
  const linkSlow = !idle && link !== null && link < cur.bps
  const pv = !compact && hover ? hover : null

  const srcCard: Kpi = {
    id: 'src', title: 'Source', value: direct ? 'Direct' : serverSlow ? 'Falling behind' : idle ? 'Idle' : 'Keeping up',
    sub: `${m.cpu !== null ? `CPU ${Math.round(m.cpu)}% · ` : ''}${direct ? 'nothing encoded' : m.ahead === null ? 'encoded as it airs' : `${Math.round(m.ahead)} s encoded ahead`}`, bar: (m.cpu ?? 0) / 100,
    state: serverSlow ? 'lim' : undefined, preview: pv ? { dim: true } : undefined,
  }
  const aiTitle = <>AI frames <AiTag /></>
  const aiCard: Kpi = preparing && !hasAi
    ? {
      id: 'ai', title: aiTitle,
      value: `${STEP[setup?.step ?? 'starting'] ?? 'Starting'}${setup?.progress != null ? ` · ${Math.round(setup.progress * 100)}%` : '…'}`,
      bar: (
        <div className="h-1 overflow-hidden rounded-full bg-base-content/14">
          <i
            className={`block h-full ${setup?.progress == null ? 'animate-pulse' : ''}`}
            style={{ width: `${(setup?.progress ?? 0.3) * 100}%`, background: 'linear-gradient(90deg, #7c3aed, #db2777)' }}
          />
        </div>
      ),
    }
    : pv
      ? pv.drawn && pv.speed !== null
        ? { id: 'ai', title: aiTitle, glyph: <Diamond fit={gpuFit(pv.speed)} />, value: pv.speed, fmt: speedText, unit: '× real time', bar: 0, preview: { tag: `${cellName(pv)} would draw`, fit: gpuFit(pv.speed) } }
        : { id: 'ai', title: aiTitle, glyph: <Diamond fit={null} />, value: 'Off', bar: 0, preview: { dim: true, tag: `not used at ${Math.round(pv.rate)} fps` } }
      : cur.drawn && cur.speed !== null
        ? {
          id: 'ai', title: aiTitle, glyph: <Diamond fit={gpuFit(cur.speed)} />, value: cur.speed, fmt: speedText, unit: '× real time',
          sub: `${m.gpu ? `GPU ${Math.round(m.gpu.load)}% · ` : ''}${behind ? 'behind: ' : ''}${Math.round(m.ai_ahead ?? 0)} s drawn ahead`,
          bar: cur.speed / 2.2, mark: 1 / 2.2, state: behind ? 'lim' : undefined,
        }
        : { id: 'ai', title: aiTitle, glyph: <Diamond fit={null} />, value: 'Off', sub: 'asked for the source’s rate', bar: 0, state: 'off' }
  const conCard: Kpi = pv
    ? {
      id: 'link', title: 'Connection', glyph: dots ? <Circle fit={linkFit(pv.bps, link)} /> : undefined,
      value: pv.bps / 1e6, fmt: v => v.toFixed(1), unit: link !== null ? ` of ${mb(link)} Mb/s` : ' Mb/s', bar: 0,
      preview: { tag: `${cellName(pv)} would need`, fit: linkFit(pv.bps, link) },
    }
    : {
      id: 'link', title: 'Connection', glyph: dots ? <Circle fit={linkFit(cur.bps, link)} /> : undefined,
      value: link === null ? '–' : link / 1e6, fmt: v => v.toFixed(1), unit: link === null ? '' : ' Mb/s',
      sub: link === null ? 'Measuring…' : `${name} needs ${mb(cur.bps)} (${Math.round((cur.bps / link) * 100)}%)`,
      bar: link === null ? 0 : Math.min(1, cur.bps / link), state: linkSlow ? 'bad' : undefined,
    }
  // A live stream has no pieces to place: its card keeps the plain bar.
  const pieces = hasAi ? m.ai_pieces : null
  const plrCard: Kpi = {
    id: 'plr', title: 'Player', value: sample.client, fmt: v => `${Math.round(v)}`, unit: ' s',
    sub: linkSlow ? 'draining' : 'buffered', bar: sample.client / WINDOW,
    ...(pieces && {
      ...hillText(pieces, cur.drawn, controls.position(), sample.client, m.ai_ahead ?? 0, m.client_ai ?? 0),
      ...(linkSlow && { sub: 'draining' }), phoneSub: true,
      bar: <AiHill pieces={cur.drawn ? pieces : []} speed={cur.speed ?? 0} controls={controls} bad={linkSlow && !pv} />,
    }),
    state: linkSlow ? 'bad' : undefined, preview: pv ? { dim: true } : undefined,
  }
  const withAi = hasAi || preparing
  const kpis = compact
    ? hasAi ? [srcCard, aiCard, conCard, plrCard] : preparing ? [aiCard, conCard] : [conCard, plrCard]
    : withAi ? [srcCard, aiCard, conCard, plrCard] : [srcCard, conCard, plrCard]

  const single = rates.length === 1 && !pending.length
  const drawable = options.drawable_rates ?? []
  const note = hasAi || preparing || !src ? null
    : options.ai === 'disabled' ? 'AI frame rates are turned off in Settings.'
      : !drawable.length ? null
        : single
          ? compact ? `${andList(drawable)} fps need a GPU on the server.` : `Smoother frame rates (${drawable.join(', ')} fps) are drawn by AI and need a GPU on the server.`
          : compact ? `Above ${Math.round(src)} fps needs a GPU on the server.` : `Rates above ${Math.round(src)} fps are drawn by AI and need a GPU on the server.`

  const pick = (c: Cell) => {
    setHover(null)
    setBrowserQuality(c.height === best ? undefined : c.height)
    setBrowserFps(c.rate === src ? 0 : c.rate)
  }

  return (
    <div className={`flex flex-col text-xs ${compact ? 'gap-[9px]' : 'gap-3'}`}>
      <p className={`flex items-start gap-[9px] leading-[1.45] ${compact ? 'min-h-[38px] text-[13px]' : 'min-h-[41px] text-sm'}`}>
        <span aria-hidden="true" className={`mt-[7px] size-1.5 shrink-0 rounded-full transition-colors duration-180 ease-smooth ${DOT[verdict.tone]}`} />
        <span key={verdict.key} className="animate-perf-swap motion-reduce:animate-none">
          {compact ? verdict.shortLead : verdict.lead}
          {(compact ? verdict.shortHint : verdict.hint) && (
            <> <span className="text-base-content/60">{compact ? verdict.shortHint : verdict.hint}</span></>
          )}
        </span>
      </p>
      <PerfKpis kpis={kpis} compact={compact} />
      <PerfMatrix
        cells={cells} rates={rates} pending={pending} heights={heights} current={cur} link={link}
        sourceFps={src} compact={compact} dots={dots} onPick={pick} onHover={setHover}
      />
      {dots && !single && (
        <div className="flex flex-wrap items-center gap-3 text-[11px] text-base-content/60">
          <span className="inline-flex items-center gap-[5px]"><Diamond fit="ok" /> AI frames card</span>
          <span className="inline-flex items-center gap-[5px]"><Circle fit="ok" /> Connection card</span>
          {hasAi && <span>hollow: no AI at this rate</span>}
        </div>
      )}
      {note && <p className="text-[11.5px] leading-[1.4] text-base-content/60">{note}</p>}
    </div>
  )
}
