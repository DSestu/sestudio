import { useCallback, useEffect, useRef, useState } from 'react'

export interface Note {
  text: string
  /** A failure offers Retry, anything else Undo. */
  failed?: boolean
  run: () => void
  /** Called when the toast ends without its button: an undo nobody wanted. */
  onEnd?: () => void
}

const SHOWN_MS = 6000

/** One toast at a time. Whatever ends it (time, another toast, leaving the page
 *  or closing the tab) settles what it was holding back. */
export function useActivityToast() {
  const [note, setNote] = useState<Note | null>(null)
  const held = useRef<Note | null>(null)
  const timer = useRef(0)

  const end = useCallback((used = false) => {
    window.clearTimeout(timer.current)
    const last = held.current
    held.current = null
    setNote(null)
    if (used) last?.run()
    else last?.onEnd?.()
  }, [])

  const show = useCallback((next: Note) => {
    end()
    held.current = next
    setNote(next)
    timer.current = window.setTimeout(end, SHOWN_MS)
  }, [end])

  useEffect(() => {
    const leave = () => end()
    window.addEventListener('pagehide', leave)
    return () => {
      window.removeEventListener('pagehide', leave)
      leave()
    }
  }, [end])

  return { note, show, act: () => end(true) }
}
