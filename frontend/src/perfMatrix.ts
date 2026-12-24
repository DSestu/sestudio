// The performance panel's quality × frame rate matrix, and the sentence on
// what limits playback (docs/SPEC-perf-panel.md). Pure: the panel feeds it
// what it measures.

import { IDLE, isIdle, LOW, serverSlow } from './playbackDiagnosis'

export type Fit = 'ok' | 'warn' | 'err'

/** One quality at one frame rate. */
export interface Cell {
  height: number
  rate: number
  /** Drawn by AI: above the source's rate. */
  drawn: boolean
  /** Bits a second it needs. */
  bps: number
  /** How many times faster than playback the GPU draws it; null when not drawn. */
  speed: number | null
}

export const cellName = (c: Pick<Cell, 'height' | 'rate'>) => `${c.height}p${c.rate ? Math.round(c.rate) : ''}`
export const mb = (bps: number) => (bps / 1e6).toFixed(1)
/** × real time: two decimals at most, no trailing zero ("0.9", "1.25"). */
export const speedText = (x: number) => x.toFixed(2).replace(/0$/, '')

/** How the connection carries *bps*: with room, just, or not at all. */
export const linkFit = (bps: number, link: number | null): Fit | null =>
  link === null ? null : bps * 1.15 <= link ? 'ok' : bps <= link ? 'warn' : 'err'

/** How the GPU keeps up drawing at *speed* × real time. */
export const gpuFit = (speed: number | null): Fit | null =>
  speed === null ? null : speed >= 1.2 ? 'ok' : 'warn'

/** A cell's word and colour: Won't fit, then the source's rate when the GPU
 *  falls behind, then Tight, else Fits. */
export function cellStatus(c: Cell, link: number | null, sourceFps: number): { tone: Fit; word: string } {
  if (link !== null && c.bps > link) return { tone: 'err', word: "Won't fit" }
  if (c.speed !== null && c.speed < 1) return { tone: 'warn', word: `${Math.round(sourceFps)} fps` }
  if (linkFit(c.bps, link) === 'warn' || gpuFit(c.speed) === 'warn') return { tone: 'warn', word: 'Tight' }
  return { tone: 'ok', word: 'Fits' }
}

/** Whether a cell plays with room to spare on both counts. */
const fits = (c: Cell, link: number | null) =>
  linkFit(c.bps, link) === 'ok' && (c.speed === null || c.speed >= 1.2)

export interface Situation {
  cells: Cell[]
  current: Cell
  /** The connection's speed, bits a second; null before any was measured. */
  link: number | null
  /** The live draw speed of what plays, under 1: AI frames fall behind. */
  behind: boolean
  /** The frames on screen are AI's, not the source's while those are drawn. */
  aiShown: boolean
  /** Seconds the server has encoded past the playhead. */
  serverAhead: number | null
  /** Whether the server is making any of it now; null when it cannot be told. */
  working: boolean | null
  /** Seconds the player holds. */
  clientAhead: number
  /** The server's busiest part, if maxed out. */
  busy?: { label: string; value: number }
  sourceFps: number
  /** AI frame rates are being set up on the server. */
  preparing: boolean
  /** Whether the server can draw any rate. */
  hasAi: boolean
}

/** One line on what limits playback, as a lead and a muted hint, with a short
 *  one for the phone. *key* changes only when the limiting part or the setting
 *  does: the line's settle animation follows it, not every new figure. */
export interface Verdict {
  tone: Fit
  key: string
  lead: string
  hint: string
  shortLead: string
  shortHint: string
}

export function verdictOf(s: Situation): Verdict {
  const { current: cur, link, cells } = s
  const name = cellName(cur)
  const src = Math.round(s.sourceFps)
  const sameRate = cells.filter(c => c.rate === cur.rate && fits(c, link)).sort((a, b) => b.bps - a.bps)[0]
  const make = (tone: Fit, kind: string, lead: string, hint: string, shortLead: string, shortHint = '') =>
    ({ tone, key: `${kind}:${name}`, lead, hint, shortLead, shortHint })

  if (isIdle(s)) {
    return make('ok', 'idle', IDLE, 'Press play; if it stays stuck, pick another frame rate.', IDLE, 'Press play.')
  }
  if (s.serverAhead !== null && s.serverAhead < LOW && s.working !== false) {
    const why = `it has ${Math.round(s.serverAhead)} s ready past the playhead${s.busy ? `, ${s.busy.label} at ${Math.round(s.busy.value)}%` : ''}`
    return make('warn', 'server', serverSlow('server', why), 'Lower the frame rate or the quality.',
      'The server can’t keep up.', 'Try a lower quality.')
  }
  if (link !== null && link < cur.bps) {
    const other = sameRate && cellName(sameRate)
    return make('err', 'link',
      `Your connection is the slow part: ${mb(link)} Mb/s, but ${name} needs ${mb(cur.bps)}.`,
      `The buffer is draining${other ? `; ${other} fits` : ''}.`,
      `${name} needs ${mb(cur.bps)} Mb/s, you have ${mb(link)}.`,
      `Try ${other ?? 'a lower quality'}.`)
  }
  if (s.behind && cur.speed !== null) {
    const lowerRate = cells.filter(c => c.height === cur.height && c.drawn && c.rate < cur.rate && fits(c, link))
      .sort((a, b) => b.rate - a.rate)[0]
    const ways = [sameRate, lowerRate].filter(Boolean).map(c => cellName(c!))
    return make('warn', 'gpu',
      `AI frames are the slow part: the GPU draws ${name} at ${speedText(cur.speed)}× real time, so you see the source’s ${src} fps.`,
      ways.length ? `${ways.join(' or ')} keep the AI frames on screen.` : '',
      `The GPU can’t draw ${name} in time, so you see ${src} fps.`,
      ways.length ? `Try ${ways[0]}.` : '')
  }
  if (s.clientAhead < LOW) {
    return make('ok', 'fill', `Filling the buffer, ${Math.round(s.clientAhead)} s so far: the server and your connection are keeping up.`, '',
      'Filling the buffer.')
  }
  if (cur.drawn && cur.speed !== null) {
    if (!s.aiShown) {
      return make('ok', 'ai-wait',
        `AI frames on their way: the GPU draws ${name} at ${speedText(cur.speed)}× real time.`,
        `You see the source’s ${src} fps until then.`,
        `AI frames on their way, ${speedText(cur.speed)}× real time.`)
    }
    const up = upgrade(s)
    return make('ok', 'ai',
      `AI frames on screen: the GPU draws ${name} at ${speedText(cur.speed)}× real time, with room to spare.`,
      up ? `Your connection could carry ${cellName(up)}.` : '',
      `AI frames on screen, ${speedText(cur.speed)}× real time.`)
  }
  return make('ok', 'calm', 'Nothing is limiting playback.',
    s.preparing ? 'AI frame rates are being set up.' : roomHint(s),
    s.preparing ? 'AI frame rates are being set up.' : 'Nothing is limiting playback.')
}

/** The most demanding setting at least as good as what plays on both counts
 *  that still fits with room. */
function upgrade(s: Situation): Cell | undefined {
  const { current: cur } = s
  return s.cells
    .filter(c => c.rate >= cur.rate && c.height >= cur.height && (c.rate > cur.rate || c.height > cur.height) && fits(c, s.link))
    .sort((a, b) => b.bps - a.bps)[0]
}

/** What the connection could carry instead, or how the next quality up fares. */
function roomHint(s: Situation): string {
  const up = upgrade(s)
  const rates = [...new Set(s.cells.map(c => c.rate))].sort((a, b) => b - a)
  const label = (c: Cell) => (rates.length > 1 ? cellName(c) : `${c.height}p`)
  if (up) return `Your connection could carry ${label(up)}${up.drawn ? ' with AI' : ''}.`
  if (s.hasAi || s.link === null) return ''
  const next = Math.min(...s.cells.map(c => c.height).filter(h => h > s.current.height))
  if (!Number.isFinite(next)) return ''
  const fares = (c: Cell) => (c.bps > s.link! ? "won't fit" : 'would be tight')
  const row = rates.map(r => s.cells.find(c => c.height === next && c.rate === r)).filter((c): c is Cell => !!c)
  if (rates.length === 1) {
    return row[0].bps > s.link ? `${next}p won't fit your connection.` : `${next}p would be tight on your connection.`
  }
  const parts = row.map((c, i) => (i === 0
    ? `${next}p at ${Math.round(c.rate)} fps ${fares(c)}`
    : `at ${Math.round(c.rate)} fps it ${fares(c)}`))
  return `${parts.join('; ')}.`
}
