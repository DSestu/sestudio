import { useEffect, useRef, useState, type RefObject } from 'react'

/** Moves the focus into *box* while open, unless a field there already took it
 *  (`autoFocus`), and gives it back to what had it before. */
export function useDialogFocus(open: boolean, box: RefObject<HTMLElement | null>): void {
  // Read while rendering: `autoFocus` has moved the focus by the time effects run.
  const [before, setBefore] = useState<Element | null>(null)
  const [was, setWas] = useState(false)
  if (open !== was) {
    setWas(open)
    if (open) setBefore(document.activeElement)
  }
  const from = useRef(before)
  useEffect(() => { from.current = before }, [before])
  useEffect(() => {
    if (!open) return
    const el = box.current
    if (!el?.contains(document.activeElement)) el?.focus({ preventScroll: true })
    return () => {
      // Not when the focus has already gone elsewhere, as to a field just pressed.
      const now = document.activeElement
      if (from.current instanceof HTMLElement && (!now || now === document.body || el?.contains(now))) from.current.focus({ preventScroll: true })
    }
  }, [open, box])
}

/**
 * What every sheet and popover does: takes the focus when it opens and gives it
 * back when it closes, closes on Esc, and stays mounted *exitMs* after closing
 * for its way out. Returns whether to render it.
 */
export function useDialog(open: boolean, onClose: () => void, box: RefObject<HTMLElement | null>, exitMs: number): boolean {
  const [mounted, setMounted] = useState(open)
  if (open && !mounted) setMounted(true)

  useDialogFocus(open, box)

  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, onClose])

  useEffect(() => {
    if (open || !mounted) return
    const t = window.setTimeout(() => setMounted(false), exitMs)
    return () => clearTimeout(t)
  }, [open, mounted, exitMs])

  return mounted
}
