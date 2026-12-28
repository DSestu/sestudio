import { useEffect, useState } from 'react'
import { mediaOptions, type MediaOptions } from './api'

/** How soon to ask again while the server fetches the AI runtime. */
const RETRY_MS = 5000

// The last answer per URL, quality and speed, so the player and the pickers beside it share
// one request, and a panel that opens starts from it instead of growing once it comes.
// One given while preparing or measuring is shown, but asked again.
const known = new Map<string, MediaOptions>()

/** Drop the answers kept, so the next ask sees AI turned on or off. */
export function forgetMediaOptions() {
  known.clear()
}

/** The options of the media at *url* (without one, of what was last sent to a
 *  DLNA TV), or null until known. Asked again every few seconds while the
 *  server is still fetching the AI runtime on first use, so the frame rates it
 *  draws appear once it can. Keyed on *url*: another video starts over, and
 *  another *quality*, the height picked (0 the source's own), which decides the
 *  rates offered, keeps the last answer until its own comes. So does another
 *  *speed*, at which the rates are those of the slowed picture. */
export function useMediaOptions(url: string | undefined, enabled = true, quality = 0, speed = 1): MediaOptions | null {
  const [found, setFound] = useState<{ url: string | undefined; value: MediaOptions } | null>(() => {
    const value = url === undefined ? undefined : known.get(`${quality} ${speed} ${url}`)
    return value ? { url, value } : null
  })
  useEffect(() => {
    if (!enabled) return
    let live = true
    let timer = 0
    // Not cached without a URL: that is whatever the TV was last sent.
    const key = `${quality} ${speed} ${url}`
    const kept = url === undefined ? undefined : known.get(key)
    const cached = kept?.preparing || kept?.measuring ? undefined : kept
    const ask = () => (cached ? Promise.resolve(cached) : mediaOptions(url, quality, speed)).then(value => {
      if (!live) return
      setFound({ url, value })
      if (url !== undefined) known.set(key, value)
      if (value.preparing || value.measuring) timer = window.setTimeout(ask, RETRY_MS)
    })
    ask()
    return () => { live = false; window.clearTimeout(timer) }
  }, [url, enabled, quality, speed])
  return found && found.url === url ? found.value : null
}
