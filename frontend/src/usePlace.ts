import { useCallback, useEffect, useLayoutEffect, useState } from 'react'

/**
 * Where one is on a page: the wall or the sheet that is open. Kept in the history
 * entry, so Back closes it and coming back finds it open, and never in the URL,
 * which the browser writes to disk (docs/SPEC-media.md §8).
 */
export interface Place {
  /** The shelf opened as a wall, or the list Files shows. */
  see?: string
  /** A file of the title whose sheet is open: its key can change as it is identified. */
  file?: string
  /** The folder open in Files, on the storage that was chosen then. */
  at?: { choice: string; path: string }
  /** A folder of audio is shown as the usual list. */
  manage?: boolean
}

const read = (): Place | undefined => (window.history.state as { __media?: Place } | null)?.__media

/** Whether the page is being come back to, rather than opened anew. */
export const isReturning = (): boolean => read() !== undefined

export function usePlace(): { place: Place; open: (next: Place) => void; close: () => void } {
  const [place, setPlace] = useState<Place>(() => read() ?? {})

  useEffect(() => {
    // Marks the entry as visited, for the way back.
    if (!read()) window.history.replaceState({ ...window.history.state, __media: {} }, '')
    const onPop = (e: PopStateEvent) => {
      // A dialog's own entry says nothing about the page under it.
      if (!(e.state as { __modal?: boolean } | null)?.__modal) setPlace(read() ?? {})
    }
    window.addEventListener('popstate', onPop)
    return () => window.removeEventListener('popstate', onPop)
  }, [])

  const open = useCallback((next: Place) => {
    window.history.pushState({ ...window.history.state, __media: next }, '')
    setPlace(next)
  }, [])
  // Each place was opened from the one before it, so leaving it is going back.
  const close = useCallback(() => window.history.back(), [])
  return { place, open, close }
}

/** How far down each place was left. In memory only: a place can name a private folder. */
const tops = new Map<string, number>()
const seenHere = () => (window.history.state as { __seen?: string } | null)?.__seen

/**
 * Coming Back to a place finds it as far down as it was left. *where* names the place.
 * The history entry remembers which place it showed, so going to the same place anew
 * starts at the top. Returns what stops keeping it.
 */
export function keepTop(where: string): () => void {
  if (seenHere() === where) {
    const top = tops.get(where)
    if (top !== undefined) window.scrollTo(0, top)
  } else {
    window.history.replaceState({ ...window.history.state, __seen: where }, '')
    tops.set(where, window.scrollY)
  }
  // On Back the browser scrolls before this page has gone: that is the next entry's place.
  const keep = () => { if (seenHere() === where) tops.set(where, window.scrollY) }
  window.addEventListener('scroll', keep, { passive: true })
  return () => window.removeEventListener('scroll', keep)
}

/** keepTop, once the place's content is there to scroll. */
export function useKeptTop(where: string, ready: boolean) {
  useLayoutEffect(() => (ready ? keepTop(where) : undefined), [where, ready])
}
