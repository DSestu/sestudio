import { memo, useEffect, useEffectEvent, useLayoutEffect, useRef, type ReactNode, type RefObject } from 'react'
import { createPortal } from 'react-dom'
import { animate, EASE_IN } from '../../motion'
import { settle, speed } from '../music/presence'
import { swipeIntent } from '../music/swipe'
import { useDialog } from './useDialog'

const OPEN_MS = 180
const CLOSE_MS = 140
/** The least a sheet kept below something gets, on a screen too short for both. */
const LEAST = 256

/** Keeps what it showed while the sheet leaves, whatever the caller renders by then. */
const Held = memo(({ children }: { open: boolean; children: ReactNode }) => <>{children}</>, (_, next) => !next.open)

/** A glass sheet from the bottom of the screen, over a scrim (phone). Closes on
 *  the scrim, the ✕, Esc, or a drag down from the top of its content. */
export default function BottomSheet({ title, open, onClose, children, className = '', below, heading = !below }: {
  title: string
  open: boolean
  onClose: () => void
  children: ReactNode
  /** Extra classes on the sheet, e.g. to make it a centred dialog on desktop. */
  className?: string
  /** Stays under this, which can still be seen and pressed (the watch view's
   *  player), and leaves the heading and the ✕ to its content. */
  below?: RefObject<HTMLElement | null>
  /** Shows the title and the ✕; off where its content has its own. */
  heading?: boolean
}) {
  const root = useRef<HTMLDivElement>(null)
  const scrim = useRef<HTMLDivElement>(null)
  const sheet = useRef<HTMLDivElement>(null)
  const grip = useRef<HTMLSpanElement>(null)
  /** How far down a finger holds the sheet, in px. */
  const pulled = useRef(0)
  const mounted = useDialog(open, onClose, sheet, CLOSE_MS, true)
  const close = useEffectEvent(onClose)

  // Follows what it stays under: the page can scroll behind it.
  useLayoutEffect(() => {
    if (!open || !below) return
    const place = () => {
      const bottom = below.current?.getBoundingClientRect().bottom ?? 0
      if (root.current) root.current.style.top = `${Math.max(0, Math.min(bottom, innerHeight - LEAST))}px`
    }
    place()
    addEventListener('resize', place)
    addEventListener('scroll', place, { passive: true })
    return () => { removeEventListener('resize', place); removeEventListener('scroll', place) }
  }, [open, below])

  useLayoutEffect(() => {
    if (!mounted) return
    const from = open ? 0 : pulled.current
    const away = { opacity: 0, transform: from ? 'translateY(100%)' : 'translateY(40px)' }, there = { opacity: 1, transform: `translateY(${from}px)` }
    if (open) {
      pulled.current = 0
      if (sheet.current) sheet.current.style.transform = ''
      animate(scrim.current, [{ opacity: 0 }, { opacity: 1 }], OPEN_MS)
      animate(sheet.current, [away, there], OPEN_MS)
    } else {
      animate(scrim.current, [{ opacity: 1 }, { opacity: 0 }], CLOSE_MS, { fill: 'forwards' })
      animate(sheet.current, [there, away], CLOSE_MS, { ease: EASE_IN, fill: 'forwards' })
    }
  }, [open, mounted])

  // Not React's handlers: those are passive, and the page must not scroll or refresh under the drag.
  useEffect(() => {
    const el = sheet.current
    if (!open || !el) return
    let from: { x: number; y: number } | null = null
    let samples: [number, number][] = []
    const pull = (px: number) => {
      pulled.current = px
      el.style.transform = px ? `translateY(${px}px)` : ''
    }
    const back = () => {
      from = null
      if (!pulled.current) return
      animate(el, [{ transform: `translateY(${pulled.current}px)` }, { transform: 'none' }], OPEN_MS)
      pull(0)
    }
    const start = (e: TouchEvent) => {
      if (e.touches.length > 1) return back()
      // No grip: a centred dialog on desktop, which stays put.
      if (el.scrollTop > 0 || !grip.current?.offsetHeight) return
      // A list scrolled inside it has its own way back up.
      for (let n = e.target as Element | null; n && n !== el; n = n.parentElement) if (n.scrollTop > 0) return
      from = { x: e.touches[0].clientX, y: e.touches[0].clientY }
      // The start counts: a quick flick may bring only one move.
      samples = [[e.timeStamp, from.y]]
    }
    const move = (e: TouchEvent) => {
      if (!from) return
      const { clientX: x, clientY: y } = e.touches[0]
      // The first move says what the touch is: down is the sheet's, the rest is a scroll or a control's.
      if (samples.length < 2 && (y <= from.y || y - from.y < Math.abs(x - from.x))) { from = null; return }
      // A finger that dips, then goes sideways: the tabs under it have it (useSwipeTabs).
      if (swipeIntent(x - from.x, y - from.y) === 'swipe') return back()
      e.preventDefault()
      samples.push([e.timeStamp, y])
      pull(Math.max(0, y - from.y))
    }
    const end = (e: TouchEvent) => {
      const px = pulled.current
      if (from && px && !settle(1 - px / el.offsetHeight, speed(samples, e.timeStamp), false, px)) {
        from = null
        close()
      } else back()
    }
    el.addEventListener('touchstart', start, { passive: true })
    el.addEventListener('touchmove', move, { passive: false })
    el.addEventListener('touchend', end)
    el.addEventListener('touchcancel', back)
    return () => {
      el.removeEventListener('touchstart', start)
      el.removeEventListener('touchmove', move)
      el.removeEventListener('touchend', end)
      el.removeEventListener('touchcancel', back)
    }
  }, [open])

  if (!mounted) return null
  return createPortal(
    <div ref={root} inert={!open} className="fixed inset-0 z-[60]">
      <div ref={scrim} onClick={onClose} aria-hidden="true" className={`absolute inset-0 ${below ? 'bg-black/15' : 'bg-black/45'}`} />
      <div
        ref={sheet}
        role="dialog"
        aria-modal={!below}
        aria-label={title}
        tabIndex={-1}
        className={`glass absolute inset-x-0 bottom-0 rounded-t-[20px] px-4 pt-2.5 pb-[calc(1.25rem+env(safe-area-inset-bottom))] ${below ? 'max-h-full overscroll-contain' : 'max-h-[85dvh]'} overflow-y-auto outline-none ${className}`}
      >
        <Held open={open}>
          <span ref={grip} aria-hidden="true" className={`block mx-auto mb-2.5 w-9 h-1 rounded-full bg-base-content/25 ${below ? '' : 'md:hidden'}`} />
          {heading && (
            <div className="flex items-center mb-3">
              <h2 className="flex-1 font-semibold tracking-tight">{title}</h2>
              <button type="button" onClick={onClose} aria-label="Close" className="btn btn-sm btn-ghost btn-square relative hit">
                <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} strokeLinecap="round" aria-hidden="true">
                  <path d="M18 6 6 18M6 6l12 12" />
                </svg>
              </button>
            </div>
          )}
          {children}
        </Held>
      </div>
    </div>,
    document.body,
  )
}
