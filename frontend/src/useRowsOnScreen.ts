import { useCallback, useLayoutEffect, useRef, useState } from 'react'

/** Rows drawn past each edge of the screen, for a fast scroll and for the Tab key. */
const EXTRA = 12

/** Which rows of a long list the window shows, each *height* pixels tall. The list
 *  keeps its whole height, so the scroll bar and Back find their place. */
export function useRowsOnScreen(count: number, height: number) {
  const list = useRef<HTMLUListElement>(null)
  const [span, setSpan] = useState({ from: 0, to: 40 })
  const look = useCallback(() => {
    if (!list.current) return
    const top = -list.current.getBoundingClientRect().top
    // In steps, so a small scroll draws nothing.
    const from = Math.max(0, Math.floor(top / height / EXTRA) * EXTRA - EXTRA)
    const to = Math.ceil((top + innerHeight) / height / EXTRA) * EXTRA + EXTRA
    setSpan(s => (s.from === from && s.to === to ? s : { from, to }))
  }, [height])
  useLayoutEffect(() => {
    look()
    addEventListener('scroll', look, { passive: true })
    addEventListener('resize', look)
    return () => { removeEventListener('scroll', look); removeEventListener('resize', look) }
  }, [look, count])
  return { list, from: Math.min(span.from, count), to: Math.min(span.to, count) }
}
