import { useEffect, useLayoutEffect, useRef, type ReactNode, type RefObject } from 'react'
import { createPortal } from 'react-dom'
import { animate } from '../../motion'
import { useDialog } from './useDialog'

const OPEN_MS = 140
const CLOSE_MS = 120
/** Between the popover and its button, and between it and the window's edges. */
const GAP = 8

/**
 * A panel on its button (docs/SPEC-playback-panel.md): under it when it fits
 * whole, else above, lined up with the end of the button's row it is nearest,
 * or with the button itself (*own*).
 * Closes on Esc or a press outside, which leaves out *keep* (the player, used
 * while the panel is open).
 */
export default function Popover({ open, onClose, anchor, keep, own = false, label, id, className = 'w-98 px-3.5 pt-3 pb-3.5', children }: {
  open: boolean
  onClose: () => void
  anchor: RefObject<HTMLElement | null>
  keep?: RefObject<HTMLElement | null>
  own?: boolean
  label: string
  id: string
  /** Its width and padding. */
  className?: string
  children: ReactNode
}) {
  const box = useRef<HTMLDivElement>(null)
  const mounted = useDialog(open, onClose, box, CLOSE_MS)

  // Follows its button as the page scrolls and as its own content comes in.
  useLayoutEffect(() => {
    if (!mounted) return
    const el = box.current!
    let side: 'below' | 'above' | null = null
    const place = () => {
      const button = anchor.current, row = button?.parentElement?.getBoundingClientRect()
      if (!button || !row) return
      const at = button.getBoundingClientRect(), h = el.offsetHeight
      const under = at.bottom + GAP + h <= innerHeight - GAP
      // Not settled while it loads, as it is still to grow.
      const loading = el.querySelector('[data-loading]') !== null
      const now = side === 'above' || loading || !under ? 'above' : 'below'
      if (!loading) side = now
      const top = now === 'below' ? at.bottom + GAP : at.top - GAP - h
      el.style.top = `${Math.max(GAP, Math.min(top, innerHeight - GAP - h))}px`
      if (own) {
        el.style.left = `${Math.max(GAP, Math.min(at.left, innerWidth - GAP - el.offsetWidth))}px`
        return
      }
      const right = at.left + at.right > row.left + row.right
      el.style.left = `${Math.max(GAP, right ? row.right - el.offsetWidth : row.left)}px`
    }
    place()
    const sized = new ResizeObserver(place)
    sized.observe(el)
    addEventListener('resize', place)
    addEventListener('scroll', place, { passive: true })
    return () => { sized.disconnect(); removeEventListener('resize', place); removeEventListener('scroll', place) }
  }, [mounted, anchor, own])

  useLayoutEffect(() => {
    if (!mounted) return
    const away = { opacity: 0, transform: 'translateY(4px)' }, there = { opacity: 1, transform: 'none' }
    if (open) animate(box.current, [away, there], OPEN_MS)
    else animate(box.current, [there, away], CLOSE_MS, { ease: 'ease-in', fill: 'forwards' })
  }, [open, mounted])

  useEffect(() => {
    if (!open) return
    const onDown = (e: PointerEvent) => {
      const t = e.target as Node
      if (![box, anchor, keep].some(r => r?.current?.contains(t))) onClose()
    }
    window.addEventListener('pointerdown', onDown)
    return () => window.removeEventListener('pointerdown', onDown)
  }, [open, onClose, anchor, keep])

  if (!mounted) return null
  return createPortal(
    <div
      ref={box}
      id={id}
      role="dialog"
      aria-label={label}
      tabIndex={-1}
      inert={!open}
      className={`fixed z-[60] max-h-[calc(100dvh-1rem)] overflow-y-auto overscroll-contain rounded-[14px] border border-base-content/15 bg-base-200 shadow-[0_16px_40px_-8px_rgba(0,0,0,.65)] outline-none ${className}`}
    >
      {children}
    </div>,
    document.body,
  )
}
