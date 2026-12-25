import { useEffect, useState, type RefObject } from 'react'

/**
 * What every sheet and popover does: takes the focus when it opens and gives it
 * back when it closes, closes on Esc, and stays mounted *exitMs* after closing
 * for its way out. Returns whether to render it.
 */
export function useDialog(open: boolean, onClose: () => void, box: RefObject<HTMLElement | null>, exitMs: number): boolean {
  const [mounted, setMounted] = useState(open)
  if (open && !mounted) setMounted(true)

  useEffect(() => {
    if (!open) return
    const from = document.activeElement
    const el = box.current
    el?.focus({ preventScroll: true })
    return () => {
      // Not when the focus has already gone elsewhere, as to a field just pressed.
      const now = document.activeElement
      if (from instanceof HTMLElement && (!now || now === document.body || el?.contains(now))) from.focus({ preventScroll: true })
    }
  }, [open, box])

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
