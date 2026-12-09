import { Fragment, useLayoutEffect, useRef, useState } from 'react'
import { cellName, cellStatus, gpuFit, linkFit, mb, type Cell, type Fit } from '../../perfMatrix'
import { AiTag, Circle, Diamond } from './PerfKpis'

const TEXT: Record<Fit, string> = { ok: 'text-success', warn: 'text-warning', err: 'text-error' }
const BAR: Record<Fit, string> = { ok: 'bg-success', warn: 'bg-warning', err: 'bg-error' }
const keyOf = (c: Pick<Cell, 'height' | 'rate'>) => `${c.height}-${c.rate}`
const RING = 'border-primary shadow-[0_0_0_3px_color-mix(in_oklab,var(--color-primary)_12%,transparent)]'

/**
 * Qualities (rows, low to high) by frame rates (columns): each cell says
 * whether it fits, with a dot for the AI frames card (diamond) and one for the
 * Connection card (circle). A blue outline slides to what plays; a click plays
 * a cell. With a single rate it folds into a row of qualities. Rates still
 * being set up show as dashed columns. Too many columns scroll sideways.
 */
export default function PerfMatrix({ cells, rates, pending, heights, current, link, sourceFps, compact, dots, onPick, onHover }: {
  cells: Cell[]
  /** Columns, low to high. */
  rates: number[]
  /** Rates being set up: dashed columns after the others. */
  pending: number[]
  /** Rows, low to high. */
  heights: number[]
  current: Cell
  link: number | null
  sourceFps: number
  compact?: boolean
  /** Whether cells carry the two dots: only when AI frame rates exist. */
  dots: boolean
  onPick: (c: Cell) => void
  onHover: (c: Cell | null) => void
}) {
  const grid = useRef<HTMLDivElement>(null)
  const refs = useRef(new Map<string, HTMLButtonElement>())
  const [ring, setRing] = useState<{ x: number; y: number; w: number; h: number } | null>(null)
  const [slide, setSlide] = useState(false)
  const at = (h: number, r: number) => cells.find(c => c.height === h && c.rate === r)
  const curKey = keyOf(current)
  const hasDrawn = rates.some(r => r > sourceFps + 0.5) || pending.length > 0

  // The outline follows what plays: placed at once, then sliding.
  useLayoutEffect(() => {
    const place = () => {
      const el = refs.current.get(curKey)
      if (!el) return setRing(null)
      setRing({ x: el.offsetLeft, y: el.offsetTop, w: el.offsetWidth, h: el.offsetHeight })
    }
    place()
    const ro = new ResizeObserver(place)
    if (grid.current) ro.observe(grid.current)
    return () => ro.disconnect()
  }, [curKey, rates.length, pending.length, compact])
  useLayoutEffect(() => {
    if (ring && !slide) requestAnimationFrame(() => setSlide(true))
  }, [ring, slide])

  if (rates.length === 1 && !pending.length) {
    const r = rates[0]
    return (
      <div className="grid grid-cols-3 gap-1.5">
        {heights.map(h => {
          const c = at(h, r)
          if (!c) return null
          const s = cellStatus(c, link, sourceFps)
          const now = keyOf(c) === curKey
          return (
            <button
              key={h}
              type="button"
              onClick={() => onPick(c)}
              aria-pressed={now}
              aria-label={`${h}p: ${s.word}`}
              className={`flex flex-col rounded-lg border-[1.5px] bg-base-100 text-left transition-[transform,border-color,box-shadow] duration-180 ease-smooth hover:bg-base-300 active:scale-[.96] active:duration-100 motion-reduce:active:scale-100 ${compact ? 'gap-[5px] p-[7px]' : 'gap-[5px] px-2.5 py-[9px]'} ${now ? RING : 'border-transparent'}`}
            >
              <span className="flex items-baseline justify-between">
                <b className={`font-semibold ${compact ? 'text-xs' : 'text-[13px]'}`}>{h}p</b>
                <span className={`whitespace-nowrap text-[11px] font-semibold ${TEXT[s.tone]}`}>{s.word}</span>
              </span>
              <span className="relative h-[5px] rounded-full bg-base-content/14">
                <i
                  className={`absolute inset-0 origin-left rounded-full transition-[transform,background-color] duration-180 ease-smooth motion-reduce:transition-none ${BAR[s.tone]}`}
                  style={{ transform: `scaleX(${link ? Math.min(1, c.bps / link) : 0})` }}
                />
              </span>
              <span className="whitespace-nowrap text-[10.5px] text-base-content/60">
                {mb(c.bps)}{!compact && link !== null && ` of ${mb(link)}`} Mb/s
              </span>
            </button>
          )
        })}
      </div>
    )
  }

  const columns = [...rates, ...pending]
  const label = compact ? 40 : 64
  const head = (r: number) => {
    if (r > sourceFps + 0.5) return <>{Math.round(r)} <AiTag /></>
    if (hasDrawn) return <>{Math.round(r)}</>
    // Without AI, what the columns are is said in words.
    return r < sourceFps - 0.5
      ? <>{Math.round(r)} <span className="text-base-content/40">(drops frames)</span></>
      : <>{Math.round(r)} · source</>
  }
  return (
    <div className="overflow-x-auto">
      <div
        ref={grid}
        className="relative grid gap-1"
        style={{ gridTemplateColumns: `${label}px repeat(${columns.length}, minmax(56px, 1fr))` }}
        onMouseLeave={() => onHover(null)}
      >
        <span />
        {columns.map(r => <span key={r} className="py-0.5 text-center text-[11px] text-base-content/60">{head(r)}</span>)}
        {heights.map(h => (
          <Fragment key={h}>
            <span className="flex items-center text-[11px] text-base-content/60">{h}p</span>
            {rates.map(r => {
              const c = at(h, r)
              if (!c) return <span key={r} />
              const s = cellStatus(c, link, sourceFps)
              return (
                <button
                  key={r}
                  ref={el => { if (el) refs.current.set(keyOf(c), el); else refs.current.delete(keyOf(c)) }}
                  type="button"
                  onClick={() => onPick(c)}
                  onMouseEnter={() => { if (!compact && window.matchMedia('(hover: hover)').matches) onHover(keyOf(c) === curKey ? null : c) }}
                  aria-pressed={keyOf(c) === curKey}
                  aria-label={`${cellName(c)}: ${s.word}`}
                  className={`flex min-w-0 flex-col items-center gap-1 rounded-md border border-transparent bg-base-100 py-[7px] text-center transition-[transform,background-color] duration-180 ease-smooth hover:bg-base-300 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary active:scale-[.96] active:duration-100 motion-reduce:active:scale-100 ${compact ? 'px-0.5' : 'px-1.5'}`}
                >
                  <span className={`whitespace-nowrap text-[11px] font-semibold ${TEXT[s.tone]}`}>{s.word}</span>
                  {dots && (
                    <span className="flex items-center gap-[5px]">
                      <Diamond fit={c.drawn ? gpuFit(c.speed) : null} />
                      <Circle fit={linkFit(c.bps, link)} />
                    </span>
                  )}
                  {!compact && <span className="whitespace-nowrap text-[10.5px] text-base-content/60">{mb(c.bps)} Mb/s</span>}
                </button>
              )
            })}
            {pending.map(r => (
              <span key={r} className="flex min-h-11 items-center justify-center rounded-md border border-dashed border-base-content/14 text-[10.5px] text-base-content/60">
                {compact ? '…' : 'Getting ready'}
              </span>
            ))}
          </Fragment>
        ))}
        {ring && (
          <span
            aria-hidden="true"
            className={`pointer-events-none absolute left-0 top-0 rounded-md border-[1.5px] ${RING} ${slide ? 'transition-transform duration-180 ease-smooth motion-reduce:transition-none' : ''}`}
            style={{ width: ring.w, height: ring.h, transform: `translate(${ring.x}px, ${ring.y}px)` }}
          />
        )}
      </div>
    </div>
  )
}

