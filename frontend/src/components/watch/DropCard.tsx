import { createPortal } from 'react-dom'
import { useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from 'react'
import { animate, EASE_IN, reducedMotion } from '../../motion'

/** The height it needs above its anchor, else it opens on the roomier side. */
const LEAST = 256
/** Its gap to the anchor, and to the screen's edge. */
const EDGES = 8 + 12

/**
 * A card that unfolds right above its anchor, revealed bottom-up like a blind
 * (clip-path 180ms, content settling 8px), over the whole page blurred a little
 * except the anchor itself. Below it, top-down, when the anchor is too high on
 * the screen. Closes the same way (180ms ease-in). Same on phone and desktop:
 * full width less 10px a side on a phone, 25rem wide on desktop.
 */
export default function DropCard({ open, anchor, cardRef, onClose, label, id, children }: {
  open: boolean
  anchor: RefObject<HTMLElement | null>
  cardRef: RefObject<HTMLDivElement | null>
  onClose: () => void
  label: string
  id: string
  children: ReactNode
}) {
  const [mounted, setMounted] = useState(open)
  if (open && !mounted) setMounted(true)
  const [rect, setRect] = useState<{ top: number; bottom: number; left: number; right: number; above: boolean } | null>(null)
  const scrim = useRef<HTMLDivElement>(null)
  const inner = useRef<HTMLDivElement>(null)

  // Follows the anchor while open: the page can scroll under the card.
  useLayoutEffect(() => {
    if (!mounted) return
    // Decided once per opening, so scrolling never throws it across its anchor.
    let above: boolean | null = null
    const place = () => {
      const r = anchor.current?.getBoundingClientRect()
      if (!r) return
      const over = r.top - EDGES
      above ??= over >= LEAST || over > innerHeight - r.bottom - EDGES
      setRect({ top: r.top, bottom: r.bottom, left: r.left, right: r.right, above })
    }
    place()
    addEventListener('resize', place)
    addEventListener('scroll', place, { passive: true })
    return () => { removeEventListener('resize', place); removeEventListener('scroll', place) }
  }, [mounted, anchor])

  useLayoutEffect(() => {
    if (!mounted || !rect) return
    const card = cardRef.current
    const folded = `inset(${rect.above ? '100% 0 0' : '0 0 100%'} 0 round 14px)`
    if (open) {
      animate(scrim.current, [{ opacity: 0 }, { opacity: 1 }], 180)
      animate(card, [
        { clipPath: folded, opacity: reducedMotion() ? 0 : 1 },
        { clipPath: 'inset(0 0 0 0 round 14px)', opacity: 1 },
      ], 180)
      animate(inner.current, [{ transform: `translateY(${rect.above ? 8 : -8}px)`, opacity: .4 }, { transform: 'none', opacity: 1 }], 180)
      return
    }
    animate(scrim.current, [{ opacity: 1 }, { opacity: 0 }], 180, { fill: 'forwards' })
    animate(card, [
      { clipPath: 'inset(0 0 0 0 round 14px)', opacity: 1 },
      { clipPath: folded, opacity: reducedMotion() ? 0 : 1 },
    ], 180, { ease: EASE_IN, fill: 'forwards' })
    const t = window.setTimeout(() => { setMounted(false); setRect(null) }, 180)
    return () => clearTimeout(t)
    // Animates on opening and closing only, once the card has its place.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, mounted, rect === null])

  if (!mounted || !rect) return null
  const desktop = matchMedia('(min-width: 64rem)').matches
  const top = rect.bottom + 8
  // The scrim has a hole over the anchor (14px corners, like the switch), so it stays sharp.
  const { left: x, top: y, right: r, bottom: b } = rect
  const hole = `M${x + 14} ${y}H${r - 14}A14 14 0 0 1 ${r} ${y + 14}V${b - 14}A14 14 0 0 1 ${r - 14} ${b}H${x + 14}A14 14 0 0 1 ${x} ${b - 14}V${y + 14}A14 14 0 0 1 ${x + 14} ${y}Z`
  return createPortal(
    <>
      <div
        ref={scrim}
        aria-hidden="true"
        onClick={onClose}
        style={{ clipPath: `path(evenodd, 'M0 0H${innerWidth}V${innerHeight}H0Z${hole}')` }}
        className="fixed inset-0 z-[60] bg-black/45 backdrop-blur-[3px]"
      />
      <div
        ref={cardRef}
        id={id}
        role="dialog"
        aria-label={label}
        style={{
          ...(rect.above
            ? { bottom: innerHeight - rect.top + 8, maxHeight: rect.top - EDGES }
            : { top, maxHeight: `max(${LEAST}px, calc(100dvh - ${top}px - 12px))` }),
          ...(desktop ? { left: Math.min(rect.left, innerWidth - 412), width: '25rem' } : { left: 10, right: 10 }),
        }}
        className="fixed z-[61] overflow-y-auto rounded-[14px] bg-base-200/97 p-2 shadow-[0_18px_40px_rgba(0,0,0,.5)] ring-1 ring-inset ring-white/8"
      >
        <div ref={inner}>{children}</div>
      </div>
    </>,
    document.body,
  )
}
