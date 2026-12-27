import { useLayoutEffect, useRef, type PointerEvent as ReactPointerEvent } from 'react'
import { reducedMotion } from '../motion'
import { HELD, lands, magnet, pillAt } from './magnet'
import { swipeIntent } from './music/swipe'

/** Where the pill is after the finger went to `raw`, in tabs from the left: `here` is the tab it holds to. */
export function pullPill(raw: number, was: { here: number; dir: number; grip: typeof HELD }) {
  let { here } = was
  while (Math.abs(raw - here) >= 1) here += Math.sign(raw - here)
  const dir = Math.sign(raw - here) || was.dir
  const { at, ...grip } = magnet(Math.abs(raw - here), here === was.here && dir === was.dir ? was.grip : HELD)
  return { here, dir, grip, at }
}

/**
 * A strip whose tabs have no pages of their own to slide (the seasons, all in one list): a
 * finger drags the pill along it, from tab to tab, with the pages' magnet (magnet.ts).
 * A strip too long for its box keeps scrolling instead.
 */
export function usePillDrag(at: number, of: number, onPick: (at: number) => void) {
  const strip = useRef<HTMLDivElement>(null)
  const pill = useRef<HTMLElement>(null)
  const finger = useRef<{ id: number; x: number; y: number; on: boolean; pull: ReturnType<typeof pullPill> } | null>(null)
  const draggedAt = useRef(-1e9)

  const fits = () => !!strip.current && strip.current.offsetWidth <= (strip.current.parentElement?.clientWidth ?? 0)
  useLayoutEffect(() => {
    const el = strip.current
    if (!el) return
    const watch = new ResizeObserver(() => { el.style.touchAction = fits() ? 'pan-y' : '' })
    watch.observe(el)
    if (el.parentElement) watch.observe(el.parentElement)
    return () => watch.disconnect()
  }, [of])

  const draw = (from: number, to: number, t: number) => {
    const p = pillAt(from, to, t)
    pill.current?.style.setProperty('--pill-l', `${p.left}`)
    pill.current?.style.setProperty('--pill-r', `${p.left + p.width}`)
  }

  const onPointerDown = (e: ReactPointerEvent) => {
    draggedAt.current = -1e9
    if (e.pointerType === 'mouse' || !e.isPrimary || of < 2 || !fits()) return
    finger.current = { id: e.pointerId, x: e.clientX, y: e.clientY, on: false, pull: { here: at, dir: 1, grip: HELD, at: 0 } }
  }
  const onPointerMove = (e: ReactPointerEvent) => {
    const f = finger.current
    if (!f || e.pointerId !== f.id) return
    if (!f.on) {
      const intent = swipeIntent(e.clientX - f.x, e.clientY - f.y)
      if (intent === 'wait') return
      if (intent === 'scroll') { finger.current = null; return }
      Object.assign(f, { on: true, x: e.clientX })
      if (pill.current) pill.current.style.transition = reducedMotion() ? 'none' : 'transform 80ms ease-out, width 80ms ease-out'
    }
    const raw = Math.min(of - 1, Math.max(0, at + (e.clientX - f.x) / (strip.current!.offsetWidth / of)))
    const next = pullPill(raw, f.pull)
    if (next.grip.latched && !f.pull.grip.latched) navigator.vibrate?.(8)
    f.pull = next
    draw(next.here, next.here + next.dir, next.at)
  }
  const onPointerEnd = (e: ReactPointerEvent) => {
    const f = finger.current
    if (!f || e.pointerId !== f.id) return
    finger.current = null
    if (!f.on) return
    draggedAt.current = performance.now()
    const { here, dir, grip } = f.pull
    const to = e.type === 'pointerup' ? (lands(grip, 0) ? here + dir : here) : at
    draw(to, to, 0)
    if (pill.current) pill.current.style.transition = ''
    if (to !== at) onPick(to)
  }
  return {
    strip, pill,
    on: {
      onPointerDown, onPointerMove, onPointerUp: onPointerEnd, onPointerCancel: onPointerEnd,
      // The click that follows a drag is not a tap on the tab under the finger.
      onClickCapture: (e: React.MouseEvent) => { if (performance.now() - draggedAt.current < 350) { e.preventDefault(); e.stopPropagation() } },
    },
  }
}
