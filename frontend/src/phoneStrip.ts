import { useEffect, useSyncExternalStore } from 'react'

// Whether a now-playing strip (the cast bar or the mini-player) is showing on
// the phone. The dock and the Discover menu square off the corners it sits on,
// so the phone's bottom chrome reads as one rounded object.

let mounted = 0
const listeners = new Set<() => void>()

function change(delta: 1 | -1) {
  mounted += delta
  listeners.forEach(l => l())
}

/** Count a strip as showing while *active*. */
export function usePhoneStrip(active: boolean) {
  useEffect(() => {
    if (!active) return
    change(1)
    return () => change(-1)
  }, [active])
}

export function usePhoneStripShown(): boolean {
  return useSyncExternalStore(
    l => { listeners.add(l); return () => listeners.delete(l) },
    () => mounted > 0,
  )
}

// The strips' real heights, stacked, as --phone-strip-h: the Discover menu carries
// them on its top edge, and stops that much lower under the page's top card.
const strips = new Set<HTMLElement>()

/** Ref for a strip's outer element. */
export function phoneStripRef(el: HTMLElement | null) {
  if (!el) return
  const publish = () => {
    const height = [...strips].reduce((sum, s) => sum + s.offsetHeight, 0)
    document.documentElement.style.setProperty('--phone-strip-h', `${height}px`)
  }
  strips.add(el)
  publish()
  const watch = new ResizeObserver(publish)
  watch.observe(el)
  return () => { watch.disconnect(); strips.delete(el); publish() }
}

// Whether the music bar is up (desktop or phone): the video mini-player joins
// onto its top edge as one dock rather than sitting on the same spot.
let musicBar = false
const musicListeners = new Set<() => void>()

export function setMusicBarShown(shown: boolean) {
  musicBar = shown
  musicListeners.forEach(l => l())
}

export function useMusicBarShown(): boolean {
  return useSyncExternalStore(
    l => { musicListeners.add(l); return () => musicListeners.delete(l) },
    () => musicBar,
  )
}
