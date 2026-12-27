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

/** Where Tab goes from the *at*th of *count* things that take the focus (-1:
 *  from none of them) to stay among them; null to leave it to the browser. */
export function wrapTo(at: number, count: number, back: boolean): number | null {
  if (at < 0) return back ? count - 1 : 0
  if (back) return at === 0 ? count - 1 : null
  return at === count - 1 ? 0 : null
}

const FOCUSABLE = 'a[href], area[href], button, input, select, textarea, summary, iframe, audio[controls], video[controls], [tabindex], [contenteditable]'

function keepTab(e: KeyboardEvent, box: HTMLElement): void {
  const on = document.activeElement
  // Not from another dialog over this one.
  if (e.key !== 'Tab' || (on && on !== document.body && !box.contains(on))) return
  // The focused one stays in even with tabindex -1, so it keeps its place in the order.
  const items = [...box.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(el => el === on || (
    el.tabIndex >= 0 && !el.matches(':disabled') && !el.closest('[inert]')
    && el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden'))
  const to = wrapTo(items.findIndex(el => el === on), items.length, e.shiftKey)
  if (to === null) return
  e.preventDefault()
  items[to]?.focus()
}

/**
 * What every sheet and popover does: takes the focus when it opens and gives it
 * back when it closes, closes on Esc, and stays mounted *exitMs* after closing
 * for its way out. With *trapTab*, Tab stays inside it. Returns whether to
 * render it.
 */
export function useDialog(open: boolean, onClose: () => void, box: RefObject<HTMLElement | null>, exitMs: number, trapTab = false): boolean {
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
    if (!open || !trapTab) return
    const onKey = (e: KeyboardEvent) => { if (box.current) keepTab(e, box.current) }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, trapTab, box])

  useEffect(() => {
    if (open || !mounted) return
    const t = window.setTimeout(() => setMounted(false), exitMs)
    return () => clearTimeout(t)
  }, [open, mounted, exitMs])

  return mounted
}
