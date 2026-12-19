/** Requests that carry video: the server's segments, and what it relays from a host. */
const MEDIA_REQUEST = /\/api\/((downloaded|stream)\/segment|stream\/proxy)/
/** Bytes below which a response is a playlist, too small to time the connection by. */
const MIN_TIMED = 100_000

/** The last chunk of video the page fetched, timed. */
export interface MediaFetch {
  /** Seconds between asking and the first byte: the server (or host) working. */
  wait: number
  /** Bits a second once bytes flowed: the connection; null when too small to time. */
  bps: number | null
  /** Whether it was one of the server's own segments, not a relayed host's. */
  segment: boolean
  /** When it finished, as Date.now(). */
  at: number
}

let last: MediaFetch | null = null
let observer: PerformanceObserver | null = null

/** Starts timing video requests, once for the page: the stall overlay and the
 *  performance graphs read the same measurement. Kept by an observer rather
 *  than read from the timing buffer, which stops recording once full. */
export function watchMediaFetches(): void {
  if (observer || typeof PerformanceObserver === 'undefined') return
  observer = new PerformanceObserver(list => {
    for (const e of list.getEntries() as PerformanceResourceTiming[]) {
      if (!MEDIA_REQUEST.test(e.name) || e.responseStart <= 0) continue
      const transfer = e.responseEnd - e.responseStart
      last = {
        wait: (e.responseStart - e.requestStart) / 1000,
        // Speed while bytes flowed, not counting the wait for the first.
        bps: transfer > 0 && e.encodedBodySize >= MIN_TIMED ? (e.encodedBodySize * 8) / (transfer / 1000) : null,
        segment: /\/segment/.test(e.name),
        at: Date.now(),
      }
    }
  })
  observer.observe({ type: 'resource', buffered: true })
}

export function lastMediaFetch(): MediaFetch | null {
  watchMediaFetches()
  return last
}
