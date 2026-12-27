import { memo, useEffect, useEffectEvent, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type RefObject } from 'react'
import { reducedMotion } from '../../../motion'
import type { Dub } from '../../../aiVoices'
import { LANGUAGE } from '../../../aiVoices'
import { rowAt, said, type Row } from '../../../listen'
import { usePlace } from '../../../listenPlayer'
import { useMedia } from '../../../useMedia'
import { colourOf, drawUpright } from './draw'

/** Rows drawn as one part of the page: each has its own piece of the ribbon. */
const PART = 24
/** A part's height before it was ever laid out, in px a row. */
const GUESS = 96
const MOVE_MS = 180
/** The space over and under a line's text, in px: `py-3.5`. */
const PAD = 14

/** Where a part stands against what plays: before it, after it, or the row of it that plays. */
type At = 'past' | 'next' | number

const sameRows = (a: Row[], b: Row[]) => a.length === b.length && a.every((x, i) => {
  const y = b[i]
  if (x.kind !== y.kind || x.a !== y.a || x.b !== y.b) return false
  return x.kind !== 'line' || y.kind !== 'line' || (x.line.src === y.line.src && x.line.fr === y.line.fr && x.line.en === y.line.en && x.line.who === y.line.who && x.hear === y.hear && x.other === y.other)
})

interface Shared {
  colours: Map<number, number>
  both: boolean
  onGo: (t: number) => void
  /** Say one line in the other language. */
  onOther: (row: Row) => void
}

const Part = memo(function Part({ rows, at, before, aside, waiting, both, colours, onGo, onOther, scroller }: Shared & {
  rows: Row[]
  at: At
  /** The voice heard before it. */
  before: number
  /** Whether the row that plays is said in the other language. */
  aside: boolean
  waiting: boolean
  scroller: RefObject<HTMLDivElement | null>
}) {
  const box = useRef<HTMLOListElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const phone = !useMedia('(min-width: 768px)')
  const [near, setNear] = useState(false)

  useEffect(() => {
    const seen = new IntersectionObserver(([e]) => setNear(e.isIntersecting), { root: scroller.current, rootMargin: '700px 0px' })
    seen.observe(box.current!)
    return () => seen.disconnect()
  }, [scroller])

  // Its piece of the ribbon, once it is close, and again when the words move.
  useEffect(() => {
    const c = canvas.current!, el = box.current!
    if (!near) { c.width = c.height = 0; return }
    const draw = () => {
      const places = [...el.querySelectorAll<HTMLElement>('[data-row]')]
      drawUpright(c, rows.flatMap((r, i) => r.kind === 'line' && places[i] ? [{
        a: places[i].offsetTop + PAD, b: places[i].offsetTop + places[i].offsetHeight - PAD, rank: colours.get(r.line.who) ?? 0, seconds: r.b - r.a,
      }] : []), phone, before)
    }
    const sized = new ResizeObserver(draw)
    sized.observe(el)
    return () => sized.disconnect()
  }, [near, rows, colours, phone, before, both])

  return (
    <ol
      ref={box}
      data-part
      className={`relative [content-visibility:auto] ${at === 'past' ? '' : at === 'next' ? 'rib-next' : 'rib-up'}`}
      style={{ containIntrinsicSize: `auto ${rows.length * GUESS}px` }}
    >
      <canvas ref={canvas} aria-hidden="true" className="pointer-events-none absolute left-0 top-0 h-full w-22 md:left-1/2 md:-ml-21.25 md:w-42.5" />
      {rows.map((r, i) => {
        const on = at === i
        if (r.kind !== 'line') {
          return (
            <li key={r.a} data-row className="py-2 pl-24 pr-5 md:grid md:grid-cols-2 md:gap-x-47.5 md:px-[clamp(1.5rem,6%,4.5rem)]">
              <span className="flex min-h-11 items-center gap-2 text-[13px] text-base-content/70 md:col-start-2">
                {r.kind === 'unread' ? 'The rest is read as you listen' : <>
                  Nobody speaks for {Math.round(r.b - r.a)} s
                  <button type="button" onClick={() => onGo(r.b)} tabIndex={on ? 0 : -1} className="min-h-11 px-2 text-base-content/85 underline decoration-base-content/35 underline-offset-4 hover:text-base-content">Skip</button>
                </>}
              </span>
            </li>
          )
        }
        const { line, hear, other } = r
        const past = at === 'past' || (typeof at === 'number' && i < at)
        const beside = said(line, other)
        const lit = 'text-[color-mix(in_srgb,var(--c)_34%,#fff)]'
        return (
          <li
            key={r.a}
            data-row
            aria-current={on || undefined}
            className="py-3.5 pl-24 pr-5 text-[20.5px]/[1.42] tracking-[-.008em] md:grid md:grid-cols-2 md:gap-x-47.5 md:px-[clamp(1.5rem,6%,4.5rem)] md:text-[21px]/[1.42]"
            style={{ '--c': colourOf(colours.get(line.who) ?? 0) } as CSSProperties}
          >
            <button
              type="button" tabIndex={on ? 0 : -1} onClick={() => onGo(line.a)}
              className={`relative block w-full text-left text-pretty before:absolute before:inset-x-0 before:-top-3.75 before:bottom-0 transition-colors duration-180 md:col-start-2 md:row-start-1 ${on && !aside ? lit : past ? 'text-base-content/62 hover:text-base-content' : 'text-base-content/75 hover:text-base-content'}`}
            >
              {said(line, hear)}
            </button>
            {both && beside && beside !== said(line, hear) && (
              <button
                type="button" tabIndex={on ? 0 : -1} onClick={() => onOther(r)}
                title={other === 'src' ? 'Hear this line in the original' : `Hear this line in ${LANGUAGE[other as Dub]}`}
                className={`relative mt-2.5 block w-full before:absolute before:inset-x-0 before:-top-2.5 before:-bottom-3.25 md:before:-inset-y-2.5 text-left text-[14.5px]/[1.5] tracking-normal text-pretty transition-colors duration-180 md:col-start-1 md:row-start-1 md:mt-0 md:pt-[3px] md:text-right md:text-[17px]/[1.5] ${on && aside ? lit : on ? 'text-base-content/90' : 'text-base-content/60 hover:text-base-content'} ${on && aside && waiting ? 'animate-pulse motion-reduce:animate-none' : ''}`}
              >
                {beside}
              </button>
            )}
          </li>
        )
      })}
    </ol>
  )
}, (a, b) => (Object.keys(b) as (keyof typeof b)[]).every(k => k === 'rows' ? sameRows(a.rows, b.rows) : Object.is(a[k], b[k])))

/** The words of a file, the current line a third of the way down. It follows the
 *  voice until it is scrolled by hand. */
export default function ReadAlong({ rows, aside, held, onHeld, says, ...shared }: Shared & {
  rows: Row[]
  aside: { waiting: boolean } | null
  held: boolean
  onHeld: () => void
  /** The dock says how the AI voices are, and is taller for it. */
  says: boolean
}) {
  const t = usePlace()
  const at = rowAt(rows, t)
  const scroller = useRef<HTMLDivElement>(null)
  const moving = useRef(0)
  const parts = useMemo(() => Array.from({ length: Math.ceil(rows.length / PART) }, (_, i) => rows.slice(i * PART, (i + 1) * PART)), [rows])
  const before = useMemo(() => {
    let last = 0
    return parts.map(p => {
      const was = last
      const line = p.findLast(r => r.kind === 'line')
      if (line?.kind === 'line') last = shared.colours.get(line.line.who) ?? 0
      return was
    })
  }, [parts, shared.colours])
  const part = Math.floor(at / PART)

  const placeOf = () => {
    const el = scroller.current
    const ol = el?.querySelectorAll<HTMLElement>('[data-part]')[part]
    const row = ol?.querySelectorAll<HTMLElement>('[data-row]')[at % PART]
    return el && ol && row ? { ol, row, top: row.getBoundingClientRect().top - el.getBoundingClientRect().top + el.scrollTop } : null
  }

  // How far the ribbon is lit, along the row that plays.
  useLayoutEffect(() => {
    const found = placeOf(), r = rows[at]
    if (!found || !r) return
    const share = Math.max(0, Math.min(1, (t - r.a) / Math.max(0.1, r.b - r.a)))
    found.ol.style.setProperty('--y', `${found.row.offsetTop + found.row.offsetHeight * share}px`)
  })

  const go = useEffectEvent((jump: boolean) => {
    const el = scroller.current, found = placeOf()
    if (!el || !found) return
    cancelAnimationFrame(moving.current)
    const from = el.scrollTop, target = () => (placeOf()?.top ?? 0) - parseFloat(getComputedStyle(el).paddingTop)
    if (jump || Math.abs(target() - from) > el.clientHeight * 1.5 || reducedMotion()) {
      el.scrollTop = target()
      // Parts it lands on take their real height, which moves the line.
      moving.current = requestAnimationFrame(() => { el.scrollTop = target() })
      return
    }
    const start = performance.now()
    const step = (now: number) => {
      const k = Math.min(1, (now - start) / MOVE_MS)
      el.scrollTop = from + (target() - from) * (1 - (1 - k) ** 3)
      if (k < 1) moving.current = requestAnimationFrame(step)
    }
    moving.current = requestAnimationFrame(step)
  })
  // A line heard in the other language is as long as that: what plays stays in place.
  const spoken = useMemo(() => rows.map(r => r.kind === 'line' ? r.hear : '').join(), [rows])
  useLayoutEffect(() => { if (!held) go(true) }, [spoken, says]) // eslint-disable-line react-hooks/exhaustive-deps
  const first = useRef(true)
  // Rows that come in before the current one move it too.
  const start = rows[at]?.a
  useLayoutEffect(() => {
    if (held) return
    go(first.current)
    first.current = false
  }, [at, start, held])
  useEffect(() => {
    const el = scroller.current!
    const sized = new ResizeObserver(() => { if (!el.dataset.held) go(true) })
    sized.observe(el)
    return () => { sized.disconnect(); cancelAnimationFrame(moving.current) }
  }, [])

  return (
    <div
      ref={scroller}
      data-held={held || undefined}
      onWheel={onHeld}
      onTouchMove={onHeld}
      className="words absolute inset-0 no-scrollbar overflow-y-auto pt-[calc((100dvh-var(--says,0px))*.34)] pb-[62dvh]"
    >
      <div className="relative mx-auto max-w-[1240px]">
        {parts.map((p, i) => (
          <Part
            key={i} rows={p} at={i < part ? 'past' : i > part ? 'next' : at % PART} before={before[i]} scroller={scroller}
            aside={i === part && aside !== null} waiting={i === part && !!aside?.waiting} {...shared}
          />
        ))}
      </div>
    </div>
  )
}
