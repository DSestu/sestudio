import { useCallback, useLayoutEffect, useRef, useState } from 'react'

/** Rows drawn past each edge of the screen, for a fast scroll and for the Tab key. */
const EXTRA = 12

/** Which rows of a long list the window shows, *rowAt* saying which one is so many
 *  pixels down. The list keeps its whole height, so the scroll bar and Back find
 *  their place. */
export function useRowsOnScreen(count: number, rowAt: (y: number) => number, extra = EXTRA, /** What stands over the list and can change height. */ above = 0) {
  const list = useRef<HTMLUListElement>(null)
  const [span, setSpan] = useState({ from: 0, to: 40 })
  const look = useCallback(() => {
    if (!list.current) return
    const top = -list.current.getBoundingClientRect().top
    // In steps, so a small scroll draws nothing.
    const from = Math.max(0, Math.floor(rowAt(top) / extra) * extra - extra)
    const to = Math.max(0, Math.ceil(rowAt(top + innerHeight) / extra) * extra + extra)
    setSpan(s => (s.from === from && s.to === to ? s : { from, to }))
  }, [rowAt, extra])
  useLayoutEffect(() => {
    look()
    addEventListener('scroll', look, { passive: true })
    addEventListener('resize', look)
    return () => { removeEventListener('scroll', look); removeEventListener('resize', look) }
  }, [look, count, above])
  return { list, from: Math.min(span.from, count), to: Math.min(span.to, count) }
}
