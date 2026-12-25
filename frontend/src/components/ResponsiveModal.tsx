import { useEffect, useRef, type KeyboardEvent, type ReactNode } from 'react'
import { useDialogFocus } from './watch/useDialog'

interface Props {
  onClose: () => void
  /** Extra classes for the modal-box (max-width, padding, flex layout…). */
  boxClassName?: string
  children: ReactNode
}

const FOCUSABLE = 'a[href], button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), summary, [tabindex]:not([tabindex="-1"])'

/**
 * App-standard modal shell: a bottom sheet on phones, a centered dialog from
 * `sm:` up. Backdrop click and Esc close; clicks inside the box don't propagate.
 * Holds the focus while open and is named after its heading.
 * (Pair with useModalBack in the owning component for back-button support.)
 */
export default function ResponsiveModal({ onClose, boxClassName = '', children }: Props) {
  const box = useRef<HTMLDivElement>(null)
  useDialogFocus(true, box)
  useEffect(() => {
    box.current?.setAttribute('aria-label', box.current.querySelector('h1, h2, h3')?.textContent || 'Dialog')
  })

  // On the box, not the window: Esc then closes this dialog only, not the player
  // or the sheet behind it, and a menu opened from here (a portal) keeps its own.
  const onKeyDown = (e: KeyboardEvent) => {
    const el = box.current
    if (!el?.contains(e.target as Node) || e.defaultPrevented) return
    if (e.key === 'Escape') {
      e.stopPropagation()
      onClose()
    } else if (e.key === 'Tab') {
      const stops = [...el.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(s => s.offsetParent !== null)
      const edge = e.shiftKey ? stops[0] : stops.at(-1)
      const at = document.activeElement
      if (at !== edge && !(e.shiftKey && at === el)) return
      e.preventDefault()
      ;(e.shiftKey ? stops.at(-1) : stops[0])?.focus()
    }
  }

  return (
    <div className="modal modal-open modal-bottom sm:modal-middle" onClick={onClose}>
      <div
        ref={box}
        role="dialog"
        aria-modal="true"
        tabIndex={-1}
        onKeyDown={onKeyDown}
        className={`modal-box outline-none ${boxClassName}`}
        onClick={e => e.stopPropagation()}
      >
        {children}
      </div>
    </div>
  )
}
