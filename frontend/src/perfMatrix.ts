// How each quality at each frame rate would play, and the one sentence on how
// playback goes (docs/SPEC-playback-panel.md). Pure: the panel feeds it what
// it measures.

import { SOUND_FROM } from './frameRates'
import { isIdle, LOW } from './playbackDiagnosis'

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

export const mb = (bps: number) => (bps / 1e6).toFixed(1)
/** × real time: two decimals at most, no trailing zero ("0.9", "1.25"). */
export const speedText = (x: number) => x.toFixed(2).replace(/0$/, '')

/** How the connection carries *bps*: with room, just, or not at all. */
export const linkFit = (bps: number, link: number | null): Fit | null =>
  link === null ? null : bps * 1.15 <= link ? 'ok' : bps <= link ? 'warn' : 'err'

/** How the GPU keeps up drawing at *speed* × real time. */
export const gpuFit = (speed: number | null): Fit | null =>
  speed === null ? null : speed >= 1.2 ? 'ok' : 'warn'

/** Why a choice would not play with room to spare, for the mark on it; null when it would. */
export function cellTrouble(c: Cell, link: number | null, sourceFps: number): string | null {
  const byLink = linkFit(c.bps, link)
  if (byLink === 'err') return `needs ${mb(c.bps)} Mb/s, more than your connection's ${mb(link!)}`
  if (c.speed !== null && c.speed < 1) return `too heavy for the GPU, plays at ${Math.round(sourceFps)} fps`
  if (byLink === 'warn') return 'close to what your connection carries'
  if (gpuFit(c.speed) === 'warn') return 'close to what the GPU can draw'
  return null
}

/** Whether a choice plays with room to spare on both counts. */
const fits = (c: Cell, link: number | null) => linkFit(c.bps, link) !== 'warn' && linkFit(c.bps, link) !== 'err'
  && gpuFit(c.speed) !== 'warn'

export interface Situation {
  /** Nothing answered, or what played died. */
  failed: boolean
  paused: boolean
  /** Every choice on offer; none for a video the server cannot measure. */
  cells: Cell[]
  current: Cell | null
  /** The height playing, 0 while unknown. */
  height: number
  /** What plays is the source's own best quality. */
  best: boolean
  /** The connection's speed, bits a second; null before any was measured. */
  link: number | null
  /** The live draw speed of what plays is under 1: AI frames fall behind. */
  behind: boolean
  /** The frames on screen are AI's, not the source's while those are drawn. */
  aiShown: boolean
  /** Seconds until they are; null while it cannot be told. */
  aiIn: number | null
  /** Seconds the server has encoded past the playhead; null when it encodes nothing. */
  serverAhead: number | null
  /** Whether the server is making any of it now; null when it cannot be told. */
  working: boolean | null
  /** Seconds the player holds. */
  clientAhead: number
  /** The server's busiest part, if maxed out. */
  busy?: { label: string; value: number }
  sourceFps: number
  /** How fast it plays, 1 when left out: the rates here are those on screen. */
  speed?: number
  /** Its own frames hold AI's already. */
  saved?: boolean
  /** Frames a second the video showed over the last second; null before a count. */
  shown: number | null
  /** Frames it dropped over the last 10 s, and over the last minute. */
  dropped: { lately: number; minute: number }
  /** The AI voices asked for: too much beside AI frames, what there is to say
   *  of them (`voicesSay`), and the dub playing. */
  voices?: { clash: boolean; say: { tone: 'warn' | 'ai'; title: string; line: string; behind?: boolean } | null; dub: string | null }
}

/** What to press to get out of it: a lighter choice, or another source. */
export type Fix = { to: 'source' } | { to: 'height'; height: number } | { to: 'rate'; rate: number }

export interface Verdict {
  /** Changes with what limits playback, not with every new figure: what fades and is read aloud follows it. */
  kind: 'failed' | 'paused' | 'idle' | 'server' | 'link' | 'gpu' | 'fill' | 'drops' | 'frozen' | 'ai-wait' | 'clash' | 'voices-warn' | 'voices-ai' | 'slow' | 'smooth'
  tone: 'ok' | 'warn' | 'ai' | 'made' | 'rest'
  title: string
  line: string
  fix?: Fix
}

/** How playback goes and what to do about it. The first that is true is said. */
export function verdictOf(s: Situation): Verdict {
  const { current: cur, link, cells } = s
  const rate = Math.round(cur?.rate ?? 0)
  const src = s.sourceFps && Math.max(1, Math.round(s.sourceFps))
  const height = cur?.height || s.height
  const setting = [height && `${height}p`, rate && `${rate} fps`].filter(Boolean).join(' at ')

  if (s.failed) return { kind: 'failed', tone: 'warn', title: 'Nothing is playing', line: 'No source answered.', fix: { to: 'source' } }
  if (s.paused) return { kind: 'paused', tone: 'rest', title: 'Paused', line: setting }
  if (isIdle(s)) return { kind: 'idle', tone: 'rest', title: 'Waiting for the player', line: 'Press play.' }
  // Asked with two buttons in place of a line.
  if (s.voices?.clash && cur?.drawn) return { kind: 'clash', tone: 'warn', title: 'This graphics card can’t do both', line: '' }
  if (s.serverAhead !== null && s.serverAhead < LOW && s.working !== false) {
    const why = `${Math.round(s.serverAhead)} s ready${s.busy ? `, ${s.busy.label} at ${Math.round(s.busy.value)}%` : ''}`
    return { kind: 'server', tone: 'warn', title: 'The server can’t keep up', line: why, fix: lighter(s) }
  }
  if (cur && link !== null && link < cur.bps) {
    return {
      kind: 'link', tone: 'warn', title: 'Your connection is too slow',
      line: `needs ${mb(cur.bps)}, you have ${mb(link)} Mb/s`, fix: lighter(s),
    }
  }
  if (cur && s.behind) {
    const other = cells.filter(c => c.height === cur.height && c.rate < cur.rate && fits(c, link)).sort((a, b) => b.rate - a.rate)[0]
    return {
      kind: 'gpu', tone: 'warn', title: `${rate} fps is too heavy`, line: s.aiShown ? `Shown in stretches, ${src} fps in between.` : `Playing at ${src} fps instead.`,
      fix: other && { to: 'rate', rate: other.rate },
    }
  }
  if (s.clientAhead < LOW) {
    return { kind: 'fill', tone: 'rest', title: 'Filling the buffer', line: `${Math.round(s.clientAhead)} s so far` }
  }
  if (s.dropped.lately > 0) {
    return { kind: 'drops', tone: 'warn', title: 'This device is dropping frames', line: `${s.dropped.minute} in the last minute`, fix: lighter(s) }
  }
  // Loaded, yet no picture moves: never called smooth.
  if (s.shown === 0) return { kind: 'frozen', tone: 'rest', title: 'Waiting for the player', line: 'No new frames on screen yet.' }
  if (cur?.drawn && !s.aiShown) {
    return {
      kind: 'ai-wait', tone: 'ai', title: !s.aiIn ? `${rate} fps starts soon` : `${rate} fps starts in ${Math.ceil(s.aiIn)} s`,
      line: `Playing ${src} fps until then.`,
    }
  }
  const said = s.voices?.say
  if (said) {
    // Frames AI no longer draws leave it the graphics card.
    const fix: Fix | undefined = said.behind && cur?.drawn ? { to: 'rate', rate: s.sourceFps } : undefined
    return { kind: `voices-${said.tone}`, tone: said.tone, title: said.title, line: said.line, fix }
  }
  const speed = s.speed ?? 1
  if (speed < 1) {
    const frames = src && `${src} ${s.saved ? '' : 'real '}fps${cur?.drawn ? `, ${rate - src} drawn by AI` : ''}.`
    return {
      kind: 'slow', tone: cur?.drawn ? 'made' : 'ok', title: `Slow motion, ${speed}×`,
      line: [frames, speed < SOUND_FROM ? 'No sound.' : 'Slowed sound.'].filter(Boolean).join(' '),
    }
  }
  const made = [cur?.drawn && 'AI frames', s.voices?.dub].filter(Boolean).join(' and ')
  return {
    kind: 'smooth', tone: 'ok', title: 'Playing smoothly',
    line: `${setting}${made ? `, with ${made}` : s.best && cur ? ', same as the source' : ''}`,
  }
}

/** The next choice down that plays with room to spare: a lower quality at the
 *  same rate first, else a lower rate at the same quality. */
function lighter({ cells, current: cur, link }: Situation): Fix | undefined {
  if (!cur) return undefined
  const under = cells.filter(c => c.bps <= cur.bps && fits(c, link))
  const lower = under.filter(c => c.rate === cur.rate && c.height < cur.height).sort((a, b) => b.height - a.height)[0]
  if (lower) return { to: 'height', height: lower.height }
  const slower = under.filter(c => c.height === cur.height && c.rate < cur.rate).sort((a, b) => b.rate - a.rate)[0]
  return slower && { to: 'rate', rate: slower.rate }
}
