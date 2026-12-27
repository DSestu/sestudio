/** Seconds of buffer under which playback is about to stall. */
export const LOW = 5

export const mbps = (bps: number) => `${(bps / 1e6).toFixed(1)} Mb/s`

// One voice for the stall overlay and the performance graphs.
export const serverSlow = (who: string, why: string) => `The ${who} is the slow part: ${why}.`
/** The server is making nothing and the player holds nothing: neither is slow. */
export const isIdle = (r: { working: boolean | null; serverAhead: number | null; clientAhead: number | null }) =>
  r.working === false && r.serverAhead !== null && r.serverAhead < LOW && (r.clientAhead ?? 0) < 1
export const connectionSlow = (why: string) => `Your connection is the slow part: ${why}.`
