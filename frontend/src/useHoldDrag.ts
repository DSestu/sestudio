import { useEffect, useRef, useState, type RefObject } from 'react'
import { HOLD_MS, rowDragIntent } from './components/music/interact'

/**
 * Hold a row to lift it (a mouse lifts after a few px), drag it over the others, let go to drop it.
 * No HTML5 drag (a touch has none): pointer events, and the page stops scrolling once the row is lifted.
 * *within* is what the rows scroll in, when that is not the page.
 */
export function useHoldDrag(onDrop: (id: string, at: number) => void, within?: RefObject<HTMLElement | null>) {
  const box = useRef<HTMLDivElement>(null)
  const [drag, setDrag] = useState<{ id: string; dy: number; at: number } | null>(null)
  const endedAt = useRef(-1e9)
  const cleanup = useRef<() => void>(() => {})
  useEffect(() => () => cleanup.current(), [])

  const start = (e: React.PointerEvent, id: string) => {
    if (e.button > 0 || (e.target as Element).closest('button') || drag) return
    const touch = e.pointerType !== 'mouse'
    const y0 = e.clientY, x0 = e.clientX, t0 = performance.now()
    const pane = within?.current, scrolled = () => (pane ? pane.scrollTop : window.scrollY), scroll0 = scrolled()
    const edge = pane?.getBoundingClientRect(), top = edge ? edge.top + 48 : 130, bottom = edge ? edge.bottom - 48 : window.innerHeight - 190
    let lifted = false
    let y = y0
    let mids: number[] = []
    let timer = 0
    let scroller = 0
    const stop = (ev: TouchEvent) => ev.preventDefault()
    const at = () => mids.filter(m => m < y + scrolled() - scroll0).length
    const lift = () => {
      lifted = true
      navigator.vibrate?.(12)
      mids = [...(box.current?.querySelectorAll<HTMLElement>('[data-set-item]') ?? [])].map(el => { const r = el.getBoundingClientRect(); return r.top + r.height / 2 })
      document.addEventListener('touchmove', stop, { passive: false })
      // The page scrolls while the row is held near an edge.
      scroller = window.setInterval(() => { if (y < top) (pane ?? window).scrollBy(0, -10); else if (y > bottom) (pane ?? window).scrollBy(0, 10); show() }, 16)
      show()
    }
    const show = () => setDrag({ id, dy: y - y0 + scrolled() - scroll0, at: at() })
    const move = (ev: PointerEvent) => {
      if (ev.pointerId !== e.pointerId) return
      y = ev.clientY
      if (lifted) return show()
      const v = rowDragIntent(touch, Math.hypot(ev.clientX - x0, y - y0), performance.now() - t0)
      if (v === 'lift') lift()
      else if (v === 'cancel') end(false)
    }
    const end = (drop: boolean) => {
      cleanup.current()
      cleanup.current = () => {}
      if (lifted) {
        endedAt.current = performance.now()
        const to = at()
        setDrag(null)
        if (drop) onDrop(id, to)
      }
    }
    const up = () => end(true)
    const cancel = () => end(false)
    const key = (ev: KeyboardEvent) => { if (ev.key === 'Escape') end(false) }
    cleanup.current = () => {
      window.clearTimeout(timer)
      window.clearInterval(scroller)
      document.removeEventListener('touchmove', stop)
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      window.removeEventListener('pointercancel', cancel)
      window.removeEventListener('keydown', key)
    }
    if (touch) timer = window.setTimeout(lift, HOLD_MS)
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
    window.addEventListener('pointercancel', cancel)
    window.addEventListener('keydown', key)
  }
  const rowProps = (id: string) => ({ onPointerDown: (e: React.PointerEvent) => start(e, id), onContextMenu: (e: React.MouseEvent) => e.preventDefault() })
  return { box, drag, rowProps, justDragged: () => performance.now() - endedAt.current < 350 }
}
