import { useCallback, useEffect, useLayoutEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react'
import { flushSync } from 'react-dom'
import { reducedMotion } from '../motion'
import { swipeIntent } from './music/swipe'
import { HELD, lands, magnet, pillAt } from './magnet'

const SETTLE_MS = 180
/** How fast a page catches up with the finger: the time constant, in ms. */
const CATCH_UP_MS = 26
/** A flick is judged on the finger's last moments, in ms. */
const FLICK_MS = 90
/** How far past the first or last tab a page still follows the finger. */
const EDGE = 0.18
/** What moves sideways itself (the cast, the seasons, a slider) keeps its own swipe. */
const SIDEWAYS = '[data-pan-x], .overflow-x-auto, input[type=range]'

/** What scrolls the pages up and down, or null for the window. */
function scrollerOf(el: Element): HTMLElement | null {
  for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
    if (/auto|scroll/.test(getComputedStyle(p).overflowY)) return p
  }
  return null
}

/** For a view's own pages: out to the screen's edges, and tall enough to swipe when short. */
export const SWIPE_PAGE = '[--bleed:var(--gutter)] max-md:min-h-[55dvh]'

/** For the fields of a form in a dialog, out to the dialog's edges. */
export const FORM_PAGE = '[--bleed:--spacing(6)]'

export interface Pages<T extends string> {
  tabs: readonly { id: T }[]
  tab: T
  onTab: (id: T) => void
  page: (id: T) => ReactNode
  /** The lowest y something pinned covers, so a page swiped in from deep inside another
   *  opens at its start, right under that. By default the top of what scrolls. */
  top?: () => number
  /** Every page is as tall as the tallest, so what holds them keeps its height. */
  even?: boolean
  /** Whether a page left behind stays built, ready and as it was. Off for whole views,
   *  which load and listen while they are there. */
  keep?: boolean
  /** Names each page as the panel of its tab: `{idPrefix}-face-{id}`, by `{idPrefix}-tab-{id}`. */
  idPrefix?: string
  className?: string
}

/** Where a page starts when the window scrolls it: clear of the bars over it (AppShell). */
const underBars = (el: Element) => parseFloat(getComputedStyle(el.closest('main') ?? el).paddingTop) || 0

/**
 * The app's one way to have pages slide sideways under tabs: a tap plays the slide, a finger
 * drags it. The page holds like a magnet, comes free, then clicks onto the next one (magnet.ts).
 *
 * Gives back the pages, what a tab calls when pressed, and the ref of what marks the open tab:
 * it gets `--pill-l` and `--pill-r`, its two ends counted in tabs from the left.
 *
 * Pages slide out to the edge `--bleed` away on each side (set it in `className` to the
 * padding around the tabs).
 */
export function useSwipeTabs<T extends string>({ tabs, tab, onTab, page, top, even, keep = true, idPrefix, className = '' }: Pages<T>) {
  const index = tabs.findIndex(t => t.id === tab)
  // A page is built the first time it is about to show, then kept: coming back is
  // instant and lands where it was left.
  const [built, setBuilt] = useState<ReadonlySet<T>>(() => new Set(even ? tabs.map(t => t.id) : [tab]))
  const box = useRef<HTMLDivElement>(null)
  // Several, where a strip is drawn twice (PageHeader's, on a phone and on a desktop).
  const pills = useRef(new Set<HTMLElement>())
  const pill = useCallback((el: HTMLElement | null) => {
    if (!el) return
    const all = pills.current
    all.add(el)
    return () => { all.delete(el) }
  }, [])
  const pages = useRef(new Map<T, HTMLDivElement>())
  // The move in progress. Written straight to the styles each frame, never through React.
  // `x` is how far it went, in pages: 1 is the next tab, -1 the previous one.
  const move = useRef({ x: 0, want: 0, to: null as T | null, dir: 1, grip: HELD, depth: 0, frame: 0 })
  const finger = useRef<{ id: number; x: number; y: number; from: number; on: boolean; trail: [number, number][] } | null>(null)
  const swipedAt = useRef(-1e9)

  const build = (ids: T[]) => {
    const missing = ids.filter(id => !built.has(id))
    if (missing.length) setBuilt(was => new Set([...was, ...missing]))
  }

  const draw = () => {
    const m = move.current
    const shift = (n: number, y = 0) => `translate(calc(${n} * (100% + 2 * var(--bleed, 0px))), ${y}px)`
    const from = pages.current.get(tab)
    if (from) from.style.transform = m.x ? shift(-m.x) : ''
    const to = m.to !== null && pages.current.get(m.to)
    if (to) to.style.transform = shift(m.dir - m.x, m.depth)
    if (pills.current.size) {
      const p = pillAt(index, m.to === null ? index : tabs.findIndex(t => t.id === m.to), Math.min(1, Math.max(0, m.x * m.dir)))
      pills.current.forEach(el => {
        el.style.setProperty('--pill-l', `${p.left}`)
        el.style.setProperty('--pill-r', `${p.left + p.width}`)
      })
    }
  }

  /** Put the page being moved towards back to rest, out of sight. */
  const unpair = () => {
    const m = move.current
    pages.current.get(m.to as T)?.removeAttribute('style')
    m.to = null
  }

  /** Lay the page of `to` beside this one, on the side of `dir`. */
  const pair = (to: T | undefined, dir: number) => {
    const m = move.current
    m.dir = dir
    if (m.to === (to ?? null)) return
    unpair()
    if (to === undefined) return
    flushSync(() => build([tab, to]))
    m.to = to
    const el = pages.current.get(to)
    if (!el || !box.current) return
    Object.assign(el.style, { height: 'auto', overflow: 'visible', visibility: 'visible' })
    // Room for both: the document must not get shorter, and scroll, under the finger.
    box.current.style.minHeight = `${Math.max(pages.current.get(tab)?.offsetHeight ?? 0, el.offsetHeight + m.depth)}px`
  }

  const begin = () => {
    const m = move.current
    const at = box.current
    cancelAnimationFrame(m.frame)
    pills.current.forEach(el => { el.style.transition = 'none' })
    if (!at || m.x || even) return
    const edge = top?.() ?? scrollerOf(at)?.getBoundingClientRect().top ?? underBars(at)
    m.depth = Math.max(0, edge - at.getBoundingClientRect().top)
  }

  const rest = () => {
    const m = move.current
    cancelAnimationFrame(m.frame)
    pages.current.forEach(el => el.removeAttribute('style'))
    Object.assign(m, { x: 0, want: 0, to: null, grip: HELD, depth: 0 })
    draw()
    if (box.current) box.current.style.minHeight = ''
    pills.current.forEach(el => { el.style.transition = '' })
    if (!keep) setBuilt(was => was.size > 1 ? new Set([tab]) : was)
  }

  const settle = (end: number) => {
    const m = move.current
    cancelAnimationFrame(m.frame)
    const done = () => { if (end && m.to !== null) onTab(m.to); else rest() }
    if (reducedMotion() || m.x === end) return done()
    const from = m.x
    const t0 = performance.now()
    const step = (now: number) => {
      const t = Math.min(1, Math.max(0, (now - t0) / SETTLE_MS))
      m.x = from + (end - from) * (1 - (1 - t) ** 3)
      draw()
      if (t < 1) m.frame = requestAnimationFrame(step)
      else done()
    }
    m.frame = requestAnimationFrame(step)
  }

  // The tab changed: what the move drew is now the page's own place. Scroll first,
  // while the pager still has the height of both, then let it go.
  const landed = () => {
    const { depth } = move.current
    const at = box.current
    if (!depth || !at) return rest()
    const scroller = scrollerOf(at) ?? document.documentElement
    scroller.scrollBy({ top: -depth, behavior: 'instant' })
    // Keep the room this scroll needs: a page too short for it, or whose list is
    // still to come, would drop otherwise.
    const room = at.offsetHeight - (scroller.scrollHeight - scroller.clientHeight - scroller.scrollTop)
    rest()
    at.style.minHeight = `${Math.max(0, room)}px`
  }
  const land = useRef(landed)
  useLayoutEffect(() => { land.current = landed })
  useLayoutEffect(() => land.current(), [tab])
  useEffect(() => {
    const m = move.current
    return () => cancelAnimationFrame(m.frame)
  }, [])

  const pick = (id: T) => {
    const m = move.current
    if (id === tab) { if (m.to !== null) settle(0); return }
    begin()
    if (m.to !== id) m.x = 0
    pair(id, Math.sign(tabs.findIndex(t => t.id === id) - index))
    settle(m.dir)
  }

  /** The finger is `raw` pages along, counted like `x`. */
  const aim = (raw: number) => {
    const m = move.current
    if (!m.grip.free || raw * m.dir < 0) {
      const dir = Math.sign(raw) || 1
      if (dir !== m.dir) m.grip = HELD
      pair(tabs[index + dir]?.id, dir)
    }
    if (m.to === null) { m.want = raw * EDGE; return }
    const next = magnet(raw * m.dir, m.grip)
    if ((next.free && !m.grip.free) || (next.latched && !m.grip.latched)) navigator.vibrate?.(8)
    m.grip = next
    m.want = next.at * m.dir
  }

  const follow = () => {
    const m = move.current
    let last = performance.now()
    const step = (now: number) => {
      m.x += (m.want - m.x) * (reducedMotion() ? 1 : 1 - Math.exp(-Math.max(0, now - last) / CATCH_UP_MS))
      last = now
      draw()
      m.frame = requestAnimationFrame(step)
    }
    m.frame = requestAnimationFrame(step)
  }

  const onPointerDown = (e: ReactPointerEvent) => {
    swipedAt.current = -1e9 // a new touch: its click counts
    if (e.pointerType === 'mouse' || !e.isPrimary || tabs.length < 2 || (e.target as Element).closest(SIDEWAYS)) return
    finger.current = { id: e.pointerId, x: e.clientX, y: e.clientY, from: 0, on: false, trail: [[e.timeStamp, e.clientX]] }
  }

  const onPointerMove = (e: ReactPointerEvent) => {
    const f = finger.current
    if (!f || e.pointerId !== f.id) return
    if (!f.on) {
      const intent = swipeIntent(e.clientX - f.x, e.clientY - f.y)
      if (intent === 'wait') return
      if (intent === 'scroll') { finger.current = null; return }
      const m = move.current
      begin()
      // Caught mid-slide, it is already free of the tab it left.
      m.grip = { free: m.x !== 0, latched: false }
      Object.assign(f, { on: true, x: e.clientX, from: m.x })
      m.want = m.x
      follow()
    }
    f.trail = [...f.trail.filter(p => e.timeStamp - p[0] < FLICK_MS), [e.timeStamp, e.clientX]]
    aim(f.from - (e.clientX - f.x) / (box.current?.offsetWidth || 1))
  }

  const onPointerEnd = (e: ReactPointerEvent) => {
    const f = finger.current
    if (!f || e.pointerId !== f.id) return
    finger.current = null
    if (!f.on) return
    swipedAt.current = performance.now()
    const m = move.current
    // Held still before letting go, or taken over by the browser, it is no flick.
    const since = e.type === 'pointerup' && f.trail.find(p => e.timeStamp - p[0] < FLICK_MS)
    const flick = since ? (since[1] - e.clientX) / Math.max(1, e.timeStamp - since[0]) : 0
    settle(m.to !== null && lands(m.grip, flick * m.dir) ? m.dir : 0)
  }

  const pager = (
    <div
      ref={box}
      data-swipe-tabs={tabs.length > 1 ? '' : undefined}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerEnd}
      onPointerCancel={onPointerEnd}
      // The click that follows a swipe is not a tap on what was under the finger.
      onClickCapture={e => { if (performance.now() - swipedAt.current < 350) { e.preventDefault(); e.stopPropagation() } }}
      className={`relative overflow-x-clip [overflow-anchor:none] mx-[calc(-1*var(--bleed,0px))] px-(--bleed) ${even ? 'grid' : ''} ${className}`}
    >
      {tabs.filter(t => t.id === tab || built.has(t.id)).map(t => (
        <div
          key={t.id}
          ref={el => { if (el) pages.current.set(t.id, el); else pages.current.delete(t.id) }}
          inert={t.id !== tab}
          {...(idPrefix && { role: 'tabpanel', id: `${idPrefix}-face-${t.id}`, 'aria-labelledby': `${idPrefix}-tab-${t.id}` })}
          className={even
            ? `[grid-area:1/1] min-w-0 ${t.id === tab ? '' : 'invisible'}`
            : t.id === tab ? 'relative' : 'absolute top-0 inset-x-(--bleed) h-0 overflow-clip invisible'}
        >
          {page(t.id)}
        </div>
      ))}
    </div>
  )
  return { pager, pick, pill }
}
