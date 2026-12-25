import { useLayoutEffect, useRef, type ReactNode } from 'react'
import type { Fit } from '../../perfMatrix'

const reduce = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches

/** A figure that counts to each new value in 180 ms (docs/SPEC-perf-panel.md):
 *  in-between frames keep the end value's decimals, so the unit beside it
 *  does not shift, and a new count starts from what is on screen. Text snaps. */
export function Figure({ value, fmt }: { value: number | string; fmt?: (v: number) => string }) {
  const el = useRef<HTMLSpanElement>(null)
  const state = useRef<{ cur: number | null; raf: number }>({ cur: null, raf: 0 })
  // Counts again only when this changes: the panel renders many times a second,
  // and restarting each time would hold the count at its start.
  const counts = typeof value === 'number' && fmt !== undefined
  const end = counts ? fmt(value) : String(value)
  useLayoutEffect(() => {
    const node = el.current
    if (!node) return
    const s = state.current
    cancelAnimationFrame(s.raf)
    if (typeof value !== 'number' || !counts) {
      s.cur = null
      node.textContent = end
      return
    }
    const from = s.cur
    if (from === null || from === value || reduce()) {
      s.cur = value
      node.textContent = end
      return
    }
    const dec = (end.split('.')[1] ?? '').replace(/\D.*/, '').length
    const t0 = performance.now()
    const step = (t: number) => {
      const k = Math.max(0, Math.min(1, (t - t0) / 180))
      const e = 1 - (1 - k) ** 3
      s.cur = from + (value - from) * e
      node.textContent = k < 1 ? s.cur.toFixed(dec) : end
      if (k < 1) s.raf = requestAnimationFrame(step)
    }
    s.raf = requestAnimationFrame(step)
  }, [value, counts, end])
  useLayoutEffect(() => () => cancelAnimationFrame(state.current.raf), [])
  return <span ref={el} />
}

const FIT_BG: Record<Fit, string> = { ok: 'bg-success', warn: 'bg-warning', err: 'bg-error' }

/** The AI frames card's mark, and its dot in each matrix cell: a diamond.
 *  Hollow at a rate not drawn. */
export function Diamond({ fit }: { fit: Fit | null }) {
  return (
    <i
      aria-hidden="true"
      className={`inline-block size-[6.5px] shrink-0 rotate-45 rounded-[1px] transition-colors duration-180 ease-smooth ${fit ? FIT_BG[fit] : 'border-[1.5px] border-base-content/40'}`}
    />
  )
}

/** The Connection card's mark, and its dot in each matrix cell: a circle. */
export function Circle({ fit }: { fit: Fit | null }) {
  return (
    <i
      aria-hidden="true"
      className={`inline-block size-[7px] shrink-0 rounded-full transition-colors duration-180 ease-smooth ${fit ? FIT_BG[fit] : 'border-[1.5px] border-base-content/40'}`}
    />
  )
}

/** The AI tag on drawn rates, as in the matrix's column heads. */
export function AiTag() {
  return (
    <span
      className="inline-block rounded-[3px] px-[3px] align-[1px] text-[9px] font-bold leading-[14px] text-white"
      style={{ background: 'linear-gradient(135deg, #7c3aed, #db2777)' }}
    >
      AI
    </span>
  )
}

export interface Kpi {
  id: string
  title: ReactNode
  /** The mark before the title, tying it to its dot in the matrix. */
  glyph?: ReactNode
  value: number | string
  fmt?: (v: number) => string
  unit?: string
  sub?: string
  /** Kept on the phone too, where the others are left out. */
  phoneSub?: boolean
  /** 0..1, or a bar of its own (the setup's progress). */
  bar: number | ReactNode
  /** Where the bar's mark sits, 0..1 (real time on the AI card). */
  mark?: number
  /** lim: it limits playback, amber; bad: red; off: not used. */
  state?: 'lim' | 'bad' | 'off'
  /** Hovering a matrix cell: dimmed, and with a tag dashed, showing that cell. */
  preview?: { dim?: boolean; tag?: string; fit?: Fit | null }
}

const STATE_CARD = { lim: 'border-warning/70 bg-warning/7', bad: 'border-error/70 bg-error/7', off: '' }
const STATE_TEXT = { lim: 'text-warning', bad: 'text-error', off: '' }
const STATE_BAR = { lim: 'bg-warning', bad: 'bg-error', off: '' }
const PREVIEW_BORDER: Record<Fit, string> = { ok: 'border-base-content/40', warn: 'border-warning/80', err: 'border-error/80' }

/** The row of KPI cards: four on desktop (three without AI), in two columns
 *  on the phone, where the sub-lines are left out but for
 *  the Player's AI seconds. */
export default function PerfKpis({ kpis, compact }: { kpis: Kpi[]; compact?: boolean }) {
  const cols = compact ? 'grid-cols-2' : kpis.length === 3 ? 'grid-cols-3' : 'grid-cols-4 max-sm:grid-cols-2'
  return (
    <div className={`grid gap-1.5 ${cols}`}>
      {kpis.map(k => {
        const pv = k.preview
        // Previewing a cell: its own colours, not those of what plays.
        const st = pv ? undefined : k.state
        const dashed = pv?.tag !== undefined
        return (
          <div
            key={k.id}
            className={`relative flex min-w-0 flex-col rounded-lg border bg-base-100 transition-[border-color,background-color,opacity] duration-180 ease-smooth ${compact ? 'gap-[3px] px-2 py-[7px]' : 'gap-[5px] px-2.5 py-[9px]'} ${dashed ? `border-dashed ${PREVIEW_BORDER[pv?.fit ?? 'ok']}` : st ? STATE_CARD[st] || 'border-transparent' : 'border-transparent'} ${pv?.dim ? 'opacity-45' : ''}`}
          >
            <div className="flex items-center justify-between gap-1.5 whitespace-nowrap text-base-content/60">
              <span className={`flex items-center gap-[5px] transition-colors duration-180 ease-smooth ${st ? STATE_TEXT[st] : ''}`}>{k.glyph}{k.title}</span>
              <span className={`text-[11px] transition-opacity duration-180 ease-smooth ${st === 'lim' || st === 'bad' ? `opacity-100 ${STATE_TEXT[st]}` : 'opacity-0'}`}>limits</span>
            </div>
            <div
              className={`whitespace-nowrap font-semibold tracking-[-.01em] tabular-nums transition-[color,opacity] duration-180 ease-smooth ${compact ? 'text-sm' : 'text-base'} ${st ? STATE_TEXT[st] : ''} ${st === 'off' ? 'opacity-45' : ''} ${dashed && pv?.fit && pv.fit !== 'ok' ? (pv.fit === 'warn' ? 'text-warning' : 'text-error') : ''}`}
            >
              <Figure value={k.value} fmt={k.fmt} />
              {k.unit && <small className="text-[11px] font-normal">{k.unit}</small>}
            </div>
            {dashed && pv?.tag && <span className="text-[10px] text-base-content/60">{pv.tag}</span>}
            {!dashed && (typeof k.bar === 'number' ? (
              <div className={`relative h-[5px] rounded-full bg-base-content/14 ${st === 'off' ? 'opacity-45' : ''}`}>
                <i
                  className={`absolute inset-0 origin-left rounded-full transition-[transform,background-color] duration-180 ease-smooth motion-reduce:transition-none ${st && STATE_BAR[st] ? STATE_BAR[st] : 'bg-base-content/72'}`}
                  style={{ transform: `scaleX(${Math.max(0, Math.min(1, k.bar))})` }}
                />
                {k.mark !== undefined && (
                  <s className="absolute -bottom-[3px] -top-[3px] w-0.5 rounded-sm bg-base-content" style={{ left: `${k.mark * 100}%` }} />
                )}
              </div>
            ) : k.bar)}
            {(!compact || k.phoneSub) && !dashed && <div className="min-h-[15px] text-[11px] leading-[1.35] text-base-content/60">{k.sub}</div>}
          </div>
        )
      })}
    </div>
  )
}
