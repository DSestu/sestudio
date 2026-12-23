/** Seconds of buffer under which playback is about to stall. */
export const LOW = 5

export const mbps = (bps: number) => `${(bps / 1e6).toFixed(1)} Mb/s`
const secs = (value: number) => `${Math.round(value)} s`
const lower = (label: string) => label[0].toLowerCase() + label.slice(1)

// One voice for the stall overlay and the performance graphs.
export const serverSlow = (who: string, why: string) => `The ${who} is the slow part: ${why}.`
/** The server is making nothing and the player holds nothing: neither is slow. */
export const isIdle = (r: { working: boolean | null; serverAhead: number | null; clientAhead: number | null }) =>
  r.working === false && r.serverAhead !== null && r.serverAhead < LOW && (r.clientAhead ?? 0) < 1
export const IDLE = 'The player isn’t asking the server for any video.'
export const connectionSlow = (why: string) => `Your connection is the slow part: ${why}.`

/** A bandwidth a quality needs. */
export interface Need {
  label: string
  /** Bits a second. */
  bps: number
}

/** What the graphs read at one moment; null where it cannot be read. */
export interface Reading {
  /** Seconds the server has ready past the playhead, at the rate playing. */
  serverAhead: number | null
  /** Whether the server is making any of it now; null when it cannot be told. */
  working: boolean | null
  /** Seconds the player has buffered; null on a TV, which doesn't say. */
  clientAhead: number | null
  /** The connection's speed, bits a second. */
  link: number | null
  /** What the quality playing needs. */
  need: Need | null
  /** What the other qualities need. */
  others: Need[]
  /** The server's busiest parts, percent. */
  load: { label: string; value: number }[]
}

export interface Verdict {
  warn: boolean
  text: string
}

/** Which stage limits playback, and what to change, in one sentence. */
export function diagnose(r: Reading): Verdict | null {
  const busy = r.load.find(l => l.value >= 90)
  if (isIdle(r)) return { warn: false, text: IDLE }
  if (r.serverAhead !== null && r.serverAhead < LOW && r.working !== false) {
    const why = `it has ${secs(r.serverAhead)} ready past the playhead${busy ? `, ${busy.label} at ${Math.round(busy.value)}%` : ''}`
    return { warn: true, text: `${serverSlow('server', why)} Lower the frame rate or the quality.` }
  }
  if (r.link !== null && r.need && r.link < r.need.bps) {
    const why = `${mbps(r.link)}, but ${lower(r.need.label)} needs ${mbps(r.need.bps)}`
    return { warn: true, text: `${connectionSlow(why)} Lower the quality or the frame rate.` }
  }
  if (r.clientAhead === null) {
    if (r.serverAhead === null) return null
    return {
      warn: false,
      text: `The server is keeping up, ${secs(r.serverAhead)} ready. Stutter on the TV comes from its decoding or its Wi-Fi, which a TV doesn't report.`,
    }
  }
  if (r.clientAhead < LOW) {
    return { warn: false, text: `Filling the buffer, ${secs(r.clientAhead)} so far: the server and your connection are keeping up.` }
  }
  // Room to spare: the most demanding setting the link carries with a margin.
  const fits = r.link === null ? [] : r.others.filter(o => o.bps > (r.need?.bps ?? 0) && o.bps * 1.2 <= r.link!)
  const best = fits.sort((a, b) => b.bps - a.bps)[0]
  return {
    warn: false,
    text: `Nothing is limiting playback.${best ? ` Your connection could carry ${lower(best.label)}.` : ''}`,
  }
}
