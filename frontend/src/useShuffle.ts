import { useSyncExternalStore } from 'react'

const KEY = 'video.shuffle'
const listeners = new Set<() => void>()
let on = typeof localStorage !== 'undefined' && localStorage.getItem(KEY) === '1'

/** The shuffle setting, remembered per device and shared by every control on the page. */
export function setShuffle(next: boolean) {
  on = next
  localStorage.setItem(KEY, next ? '1' : '0')
  listeners.forEach(l => l())
}

export function useShuffle(): [boolean, (on: boolean) => void] {
  const v = useSyncExternalStore(
    cb => { listeners.add(cb); return () => { listeners.delete(cb) } },
    () => on,
  )
  return [v, setShuffle]
}
