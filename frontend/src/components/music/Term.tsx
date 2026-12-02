import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { TERMS, type TermKey } from './terms'
import { HOVER_MS, longPress, place } from './termTip'

/** Explains a word where it appears: after 400 ms of hover, on keyboard focus, or a 500 ms touch press (the click after it is swallowed).
 *  The trigger stays whatever it was (a button keeps its own clicks); this only adds listeners around it. Esc, leaving, blur or scroll hide it. */
export function Term({ k, tip, tapOpens = false, children }: {
  k?: TermKey
  /** Text of its own instead of a glossary entry (a join's numbers). */
  tip?: { title: string; text: ReactNode }
  /** A click or tap opens and closes it too: for a trigger with no click of its own (a join's ◆). */
  tapOpens?: boolean
  children: ReactNode
}) {
  const id = useId()
  const box = useRef<HTMLSpanElement>(null)
  const card = useRef<HTMLSpanElement>(null)
  const [open, setOpen] = useState(false)
  const [at, setAt] = useState<{ left: number; top: number } | null>(null)
  const wait = useRef<ReturnType<typeof setTimeout>>(undefined)

  const [press] = useState(() => longPress(() => setOpen(true)))
  const show = () => { clearTimeout(wait.current); setOpen(true) }
  const hide = useCallback(() => { clearTimeout(wait.current); press.cancel(); setOpen(false); setAt(null) }, [press])
  useEffect(() => () => { clearTimeout(wait.current); press.cancel() }, [press])

  // Place once the card is measured; describe the trigger while open.
  useEffect(() => {
    if (!open) return
    const r = box.current?.getBoundingClientRect(), c = card.current
    if (!r || !c) return
    const p = place(r, c.offsetWidth, c.offsetHeight, window.innerWidth, window.innerHeight)
    setAt({ left: p.left, top: p.top })
    const trigger = box.current?.firstElementChild
    trigger?.setAttribute('aria-describedby', id)
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') hide() }
    window.addEventListener('keydown', esc)
    window.addEventListener('scroll', hide, true)
    // A touch card has no pointer-leave: the next press elsewhere closes it.
    const away = (e: PointerEvent) => { if (!box.current?.contains(e.target as Node)) hide() }
    document.addEventListener('pointerdown', away)
    return () => { document.removeEventListener('pointerdown', away); trigger?.removeAttribute('aria-describedby'); window.removeEventListener('keydown', esc); window.removeEventListener('scroll', hide, true) }
  }, [open, id, hide])

  const t = tip ?? TERMS[k!]
  return (
    <span ref={box} className="inline-flex"
      onPointerEnter={e => { if (e.pointerType === 'mouse') { clearTimeout(wait.current); wait.current = setTimeout(show, HOVER_MS) } }}
      onPointerLeave={e => { if (e.pointerType === 'mouse') hide() }}
      onFocus={e => { if (e.target.matches(':focus-visible')) show() }} onBlur={hide}
      onPointerDown={e => { if (e.pointerType === 'touch') press.start() }}
      onPointerUp={() => press.cancel()} onPointerCancel={() => press.cancel()} onPointerMove={() => press.cancel()}
      onContextMenu={e => { if (open) e.preventDefault() }}
      onClickCapture={e => { if (press.fired()) { e.preventDefault(); e.stopPropagation() } }}
      onClick={tapOpens ? () => setOpen(o => !o) : undefined}>
      {children}
      {open && createPortal(
        <span ref={card} id={id} role="tooltip" style={at ?? { left: 0, top: 0, visibility: 'hidden' }}
          className="pointer-events-none fixed z-[70] block w-max max-w-72 rounded-xl border border-white/8 bg-base-300/95 p-3 text-left text-[13px] font-normal leading-relaxed text-base-content shadow-2xl backdrop-blur">
          <b className="block font-semibold">{t.title}</b>{t.text}
        </span>,
        document.body,
      )}
    </span>
  )
}
