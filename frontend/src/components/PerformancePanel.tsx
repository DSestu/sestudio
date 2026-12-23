import { useEffect, useRef, useState } from 'react'
import { mediaMetrics, type MediaMetrics } from '../api'
import { diagnose, LOW, mbps } from '../playbackDiagnosis'
import AiBadge from './AiBadge'

const EVERY_MS = 1000
/** A minute of history per graph. */
const KEEP = 60
/** Percent at which a part of the server counts as maxed out. */
const BUSY = 90

/** A bandwidth worth comparing the connection with. */
export interface Mark {
  label: string
  /** Bits a second. */
  bps: number
  /** The quality playing now: drawn solid, the others dashed. */
  now?: boolean
}

interface Sample {
  metrics: MediaMetrics
  /** Seconds the player holds past its position; null where it cannot be read. */
  client: number | null
  /** The connection's speed over the last segment, bits a second. */
  link: number | null
}

interface Graph {
  label: string
  values: (number | null)[]
  max: number
  text: (value: number) => string
  /** Shown instead of a figure when the last value is missing. */
  empty?: string
  marks?: Mark[]
  ai?: boolean
  /** Whether its figure now is the problem: drawn in the warning colour. */
  warn?: boolean
}

const gb = (bytes: number) => `${(bytes / 2 ** 30).toFixed(1)} GB`
const percent = (value: number) => `${Math.round(value)}%`
const seconds = (value: number) => `${Math.round(value)} s`

function Sparkline({ values, max, marks = [], tall, warn }: {
  values: (number | null)[]
  max: number
  marks?: Mark[]
  tall?: boolean
  warn?: boolean
}) {
  const step = 100 / (KEEP - 1)
  const offset = KEEP - values.length
  const y = (v: number) => 30 - (Math.min(v, max) / max) * 30
  const points = values.flatMap((v, i) =>
    v === null ? [] : [`${((offset + i) * step).toFixed(1)},${y(v).toFixed(1)}`],
  )
  const first = points[0]?.split(',')[0]
  const last = points.at(-1)?.split(',')[0]
  return (
    <div className={`relative w-full ${tall ? 'h-24' : 'h-8'}`}>
      <svg
        viewBox="0 0 100 30" preserveAspectRatio="none" aria-hidden="true"
        className={`absolute inset-0 h-full w-full ${warn ? 'text-warning' : 'text-base-content/70'}`}
      >
        {marks.map(m => (
          <line
            key={m.label}
            x1="0" x2="100" y1={y(m.bps)} y2={y(m.bps)}
            stroke="currentColor" strokeWidth="1" strokeDasharray={m.now ? undefined : '3 3'}
            vectorEffect="non-scaling-stroke" className={m.now ? 'text-primary' : 'text-base-content/45'}
          />
        ))}
        {points.length > 0 && (
          <>
            <polygon points={`${first},30 ${points.join(' ')} ${last},30`} fill="currentColor" opacity="0.15" />
            <polyline
              points={points.join(' ')}
              fill="none"
              stroke="currentColor"
              strokeWidth="1.5"
              vectorEffect="non-scaling-stroke"
            />
          </>
        )}
      </svg>
    </div>
  )
}

/** The quality lines' names, under the graph rather than on it, where close
 *  ones would land on each other. */
function Legend({ marks }: { marks: Mark[] }) {
  return (
    <ul className="mt-1.5 flex flex-wrap gap-x-3 gap-y-0.5 text-[11px] text-base-content/70">
      {marks.map(m => (
        <li key={m.label} className="flex items-center gap-1.5">
          <svg className={`h-1 w-4 ${m.now ? 'text-primary' : 'text-base-content/45'}`} viewBox="0 0 16 2" aria-hidden="true">
            <line x1="0" x2="16" y1="1" y2="1" stroke="currentColor" strokeWidth="2" strokeDasharray={m.now ? undefined : '3 3'} />
          </svg>
          {m.label} · {mbps(m.bps)}
        </li>
      ))}
    </ul>
  )
}

/**
 * Live graphs of what playback costs and how far ahead it is, in the order
 * video flows: the server's GPU and CPU; how much it has ready past the
 * playhead, at the source's rate and drawn by AI; the connection's speed
 * against what each quality needs; what the player itself has buffered, and
 * how much of that is AI; then memory. A sentence above them names what limits
 * playback. Folded by default, and only asked for while open; *bare* shows it
 * open, without its own header, under a toggle of the caller's.
 */
export default function PerformancePanel({ url, position, clientAhead, linkSpeed, marks, ai, bare }: {
  /** The media playing; omitted for the DLNA TV. */
  url?: string
  /** Where it plays now, in seconds. */
  position: () => number
  /** Seconds the player has buffered past *position*; omitted where unreadable. */
  clientAhead?: () => number
  /** The connection's speed, bits a second, null while nothing is fetched; omitted where unreadable. */
  linkSpeed?: () => number | null
  /** Bandwidths to draw across the connection's graph. */
  marks?: () => Mark[]
  /** Whether a rate drawn by AI is asked for: shows its own buffers. */
  ai?: boolean
  bare?: boolean
}) {
  const [folded, setFolded] = useState(true)
  const open = bare || !folded
  const [samples, setSamples] = useState<Sample[]>([])
  const [lines, setLines] = useState<Mark[]>([])
  // Read at each tick, so a new function each render does not restart polling.
  const read = useRef({ position, clientAhead, linkSpeed, marks })
  useEffect(() => { read.current = { position, clientAhead, linkSpeed, marks } })

  useEffect(() => {
    if (!open) return
    let live = true
    const tick = async () => {
      const { position, clientAhead, linkSpeed, marks } = read.current
      const client = clientAhead?.() ?? null
      const metrics = await mediaMetrics(url, position(), client ?? 0)
      if (!live || !metrics) return
      setSamples(s => [...s.slice(-(KEEP - 1)), { metrics, client, link: linkSpeed?.() ?? null }])
      setLines(marks?.() ?? [])
    }
    void tick()
    const timer = window.setInterval(() => { void tick() }, EVERY_MS)
    return () => { live = false; window.clearInterval(timer) }
  }, [open, url])

  const latest = samples.at(-1)
  const last = latest?.metrics
  const series = (pick: (s: Sample) => number | null) => samples.map(pick)
  const buffers = [
    series(s => s.metrics.ahead), series(s => s.metrics.ai_ahead), series(s => s.client),
  ]
  const buffered = Math.max(30, ...buffers.flat().map(v => v ?? 0))
  const need = lines.find(m => m.now) ?? null
  const load = [
    ...(last?.gpu ? [{ label: 'GPU', value: last.gpu.load }] : []),
    ...(last && last.cpu !== null ? [{ label: 'CPU', value: last.cpu }] : []),
  ]
  // What plays is the AI's frames when they are asked for.
  const serverAhead = last ? (ai && last.ai_ahead !== null ? last.ai_ahead : last.ahead) : null
  const verdict = latest
    ? diagnose({
      serverAhead,
      working: latest.metrics.working,
      clientAhead: clientAhead ? latest.client : null,
      link: latest.link,
      need,
      others: lines.filter(m => !m.now),
      load,
    })
    : null
  const low = (v: number | null) => v !== null && v < LOW

  const graphs: Graph[] = []
  if (last) {
    if (last.gpu) graphs.push({ label: 'GPU', values: series(s => s.metrics.gpu?.load ?? null), max: 100, text: percent, warn: last.gpu.load >= BUSY })
    if (last.cpu !== null) graphs.push({ label: 'CPU', values: series(s => s.metrics.cpu), max: 100, text: percent, warn: last.cpu >= BUSY })
    if (last.ahead !== null) {
      graphs.push({ label: 'Ready on the server', values: buffers[0], max: buffered, text: seconds, warn: !ai && low(last.ahead) })
    }
    if (ai && last.ai_ahead !== null) {
      graphs.push({ label: 'AI ready on the server', values: buffers[1], max: buffered, text: seconds, ai: true, warn: low(last.ai_ahead) })
    }
    if (linkSpeed) {
      // Scaled to what the qualities need, so their lines stay apart: a fast
      // link runs off the top, its figure still read in the corner.
      const top = Math.max(1e6, ...lines.map(m => m.bps)) * 1.4
      graphs.push({
        label: 'Connection', values: series(s => s.link), max: top, text: mbps, empty: 'idle', marks: lines,
        warn: latest!.link !== null && need !== null && latest!.link < need.bps,
      })
    }
    if (clientAhead) {
      graphs.push({ label: 'Playable ahead', values: buffers[2], max: buffered, text: seconds, warn: low(latest!.client) })
      if (ai && last.client_ai !== null) {
        graphs.push({
          label: 'AI in the player', values: series(s => s.metrics.client_ai), max: buffered, text: seconds, ai: true,
        })
      }
    }
    if (last.gpu) {
      const total = last.gpu.total
      graphs.push({ label: 'GPU memory', values: series(s => s.metrics.gpu?.used ?? null), max: total, text: v => `${gb(v)} / ${gb(total)}` })
    }
    graphs.push({
      label: 'Memory',
      values: series(s => s.metrics.memory.used),
      max: last.memory.total,
      text: v => `${gb(v)} / ${gb(last.memory.total)}`,
    })
  }

  const body = (
    <div className={`flex flex-col gap-2 ${bare ? '' : 'px-3 pb-3'}`}>
      {verdict && (
        <p className="flex items-start gap-2 text-sm text-base-content/85">
          <span aria-hidden="true" className={`mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full ${verdict.warn ? 'bg-warning' : 'bg-success'}`} />
          {verdict.text}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        {!graphs.length && <span className="text-base-content/60">Measuring…</span>}
        {graphs.map(g => {
          const now = g.values.at(-1)
          return (
            <div
              key={g.label}
              className={`rounded-box bg-base-100 p-2 ${g.marks ? 'basis-full' : 'min-w-[8.5rem] flex-1'}`}
            >
              <div className="flex items-baseline justify-between gap-2">
                <span className="flex items-center gap-1 text-base-content/60">
                  {g.label}
                  {g.ai && <AiBadge />}
                </span>
                <span className={`font-mono tabular-nums ${g.warn ? 'text-warning' : ''}`}>
                  {now == null ? (g.empty ?? '–') : g.text(now)}
                </span>
              </div>
              <Sparkline values={g.values} max={g.max || 1} marks={g.marks} tall={Boolean(g.marks)} warn={g.warn} />
              {g.marks && g.marks.length > 0 && <Legend marks={g.marks} />}
            </div>
          )
        })}
      </div>
    </div>
  )

  if (bare) return <div className="text-xs">{body}</div>
  return (
    <div className="rounded-box bg-base-200/60 text-xs">
      <button
        type="button"
        onClick={() => setFolded(f => !f)}
        aria-expanded={open}
        className="flex w-full min-h-8 items-center gap-2 px-3 py-1.5 text-base-content/70 hover:text-base-content"
      >
        {ai && <AiBadge />}
        <span>Performance</span>
        <svg
          className={`ml-auto h-4 w-4 transition-transform duration-300 motion-reduce:transition-none ${open ? 'rotate-180' : ''}`}
          fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24" aria-hidden="true"
        >
          <path strokeLinecap="round" strokeLinejoin="round" d="M19 9l-7 7-7-7" />
        </svg>
      </button>
      <div className={`grid transition-[grid-template-rows] duration-300 ease-out motion-reduce:transition-none ${open ? 'grid-rows-[1fr]' : 'grid-rows-[0fr]'}`}>
        <div className="overflow-hidden">{body}</div>
      </div>
    </div>
  )
}
