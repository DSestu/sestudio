import type { Span } from '../../../api'
import { VOICES } from '../../../listen'

// The ribbons of docs/SPEC-media-listen.md §8, drawn once each: where it plays
// is a mask over them (index.css, .rib-flat and .rib-up).

/** A colour per voice, in the order they are heard; the last one is shared. */
export const COLOURS = ['#f0b27a', '#63cdbd', '#b9a0ee', '#ee93ab', '#a5cc78', '#7fb4f0', '#a3b0ba']
export const colourOf = (rank: number): string => COLOURS[Math.min(rank, VOICES)] ?? COLOURS[0]
const QUIET = 'rgb(255 255 255 / 0.2)'

const rgb = (hex: string) => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16))
function mix(a: string, b: string, t: number): string {
  const x = rgb(a), y = rgb(b)
  return `rgb(${x.map((v, i) => Math.round(v + (y[i] - v) * t))})`
}

/** *c*, cleared and sized for the screen; null while it is not shown. */
function paper(c: HTMLCanvasElement): { g: CanvasRenderingContext2D; w: number; h: number } | null {
  const w = c.clientWidth, h = c.clientHeight
  if (!w || !h) return null
  const dpr = Math.min(2, devicePixelRatio || 1)
  c.width = Math.round(w * dpr)
  c.height = Math.round(h * dpr)
  const g = c.getContext('2d')!
  g.scale(dpr, dpr)
  return { g, w, h }
}

/** *values* spread over *n* points, softened. */
function soften(values: number[], n: number): Float32Array {
  const s = Math.max(2.4, n * 0.0075), reach = Math.ceil(s * 2.4)
  const weights = Array.from({ length: reach * 2 + 1 }, (_, i) => Math.exp(-((i - reach) ** 2) / 2 / s / s))
  const total = weights.reduce((a, b) => a + b, 0)
  const at = (i: number) => values[Math.min(values.length - 1, Math.max(0, Math.floor((i / n) * values.length)))]
  return Float32Array.from({ length: n }, (_, i) => weights.reduce((sum, w, j) => {
    const k = i + j - reach
    return k < 0 || k >= n ? sum : sum + w * at(k)
  }, 0) / total)
}

/** From *x* to *x* the band between *top* and *bottom*. */
function band(g: CanvasRenderingContext2D, n: number, step: number, top: (i: number) => number, bottom: (i: number) => number) {
  g.beginPath()
  for (let i = 0; i < n; i++) g[i ? 'lineTo' : 'moveTo'](i * step, top(i))
  for (let i = n - 1; i >= 0; i--) g.lineTo(i * step, bottom(i))
  g.closePath()
}

/** A file from left to right: a colour per voice, wider where that voice speaks
 *  more, and a thin line where it was not listened to. */
export function drawRibbon(c: HTMLCanvasElement, bands: number[][], read: Span[], duration: number) {
  const p = paper(c)
  if (!p) return
  const { g, w, h } = p
  const step = 2, n = Math.ceil(w / step) + 1
  g.fillStyle = QUIET
  g.fillRect(0, h / 2 - 0.5, w, 1)
  if (!bands.length || !duration) return
  // The first voice in the middle, the others in turn above and below.
  const order = [5, 3, 1, 0, 2, 4, 6].filter(b => bands[b])
  const soft = order.map(b => soften(bands[b], n))
  const raw = Array.from({ length: n }, (_, i) => {
    const e = Math.min(1, i / 22, (n - 1 - i) / 22), ease = e * e * (3 - 2 * e)
    return soft.map(b => b[i] ** 1.15 * ease)
  })
  const most = Math.max(0.05, ...raw.map(q => q.reduce((a, b) => a + b, 0)))
  const edges = raw.map(q => {
    const thick = q.map(x => (x / most) * (h - 3) + 0.4)
    let y = h / 2 - thick.reduce((a, b) => a + b, 0) / 2
    return [y, ...thick.map(t => (y += t))]
  })
  g.save()
  g.beginPath()
  for (const [a, b] of read) g.rect((a / duration) * w, 0, ((b - a) / duration) * w, h)
  g.clip()
  g.clearRect(0, 0, w, h)
  order.forEach((voice, k) => {
    const colour = colourOf(voice)
    const fill = g.createLinearGradient(0, 0, 0, h)
    fill.addColorStop(0.1, mix(colour, '#ffffff', 0.1))
    fill.addColorStop(0.5, mix(colour, '#0b1a26', 0.12))
    fill.addColorStop(0.95, mix(colour, '#0b1a26', 0.5))
    g.fillStyle = fill
    band(g, n, step, i => edges[i][k], i => edges[i][k + 1])
    g.fill()
    if (h <= 30) return
    for (const f of [0.25, 0.5, 0.75]) {
      g.beginPath()
      for (let i = 0; i < n; i++) g[i ? 'lineTo' : 'moveTo'](i * step, edges[i][k] + (edges[i][k + 1] - edges[i][k]) * f)
      g.strokeStyle = f < 0.4 ? 'rgba(255,255,255,.17)' : 'rgba(8,20,30,.18)'
      g.lineWidth = 0.6
      g.stroke()
    }
  })
  g.restore()
}

/** How loud it is all along, for a file nobody speaks in. */
export function drawShape(c: HTMLCanvasElement, levels: number[]) {
  const p = paper(c)
  if (!p) return
  const { g, w, h } = p
  const n = Math.ceil(w / 2) + 1
  const soft = levels.length ? soften(levels, n) : new Float32Array(n)
  const half = (i: number) => 0.5 + (soft[i] * (h - 3)) / 2
  const fill = g.createLinearGradient(0, 0, 0, h)
  fill.addColorStop(0, mix(COLOURS[6], '#ffffff', 0.15))
  fill.addColorStop(1, mix(COLOURS[6], '#0b1a26', 0.4))
  g.fillStyle = fill
  band(g, n, 2, i => h / 2 - half(i), i => h / 2 + half(i))
  g.fill()
}

/** Where a line is in the page, and who says it. */
export interface Upright { a: number; b: number; rank: number; seconds: number }

/** Which way each voice leans, so that two talking make a braid. */
const LEAN = [-1, 1, 0, -0.55, 0.55, -0.25, 0.25]

/** The same ribbon standing beside the words, for the *lines* of one part of the
 *  page: it swells while someone speaks, and is a thread at both ends, where the
 *  next part takes over. *before* is the voice it goes on from. */
export function drawUpright(c: HTMLCanvasElement, lines: Upright[], phone: boolean, before: number) {
  const p = paper(c)
  if (!p) return
  const { g, w, h } = p
  const thin = phone ? 2 : 3, wide = phone ? 30 : 52, lean = phone ? 8 : 20, cx = phone ? 46 : w / 2
  const fill = g.createLinearGradient(0, 0, 0, h)
  let last = 0
  fill.addColorStop(0, colourOf(before))
  for (const { a, b, rank } of lines) {
    fill.addColorStop((last = Math.max(last, Math.min(1, (a + 5) / h))), colourOf(rank))
    fill.addColorStop((last = Math.max(last, Math.min(1, (b - 5) / h))), colourOf(rank))
  }
  const points: [number, number, number][] = []
  let sway = 0, k = 0
  for (let y = 0; y <= h + 1; y += 2) {
    while (lines[k + 1] && y > lines[k].b + 12) k++
    let half = thin, to = 0
    const l = lines[k]
    if (l && y > l.a - 12 && y < l.b + 12) {
      const u = (y - l.a + 12) / (l.b - l.a + 24)
      half += wide * Math.min(1, 0.34 + l.seconds / 7) * Math.sin(Math.PI * u) ** 1.5
      to = (LEAN[l.rank] ?? 0) * lean
    }
    const end = Math.min(1, y / 36, (h - y) / 36), hold = Math.max(0, end * end * (3 - 2 * end))
    sway += (to - sway) * 0.045
    points.push([y, cx + sway * hold, thin + (half - thin) * Math.min(1, hold * 1.6)])
  }
  g.fillStyle = fill
  for (let s = 0; s < 3; s++) {
    // Strands that wind round each other where it is wide.
    const x = points.map(([y, at, m]) => at + Math.sin(y / (23 + s * 9) + s * 2.1) * 0.42 * (m - thin))
    const r = points.map(q => Math.max(1.1, q[2] * (0.74 - s * 0.13)))
    g.globalAlpha = [0.42, 0.5, 0.62][s]
    g.beginPath()
    points.forEach((q, i) => g[i ? 'lineTo' : 'moveTo'](x[i] - r[i], q[0]))
    for (let i = points.length - 1; i >= 0; i--) g.lineTo(x[i] + r[i], points[i][0])
    g.closePath()
    g.fill()
    g.globalAlpha = 1
    for (const f of [-1, -0.35, 0.3]) {
      g.beginPath()
      points.forEach((q, i) => g[i ? 'lineTo' : 'moveTo'](x[i] + r[i] * f, q[0]))
      g.strokeStyle = f === -1 ? 'rgba(255,255,255,.3)' : 'rgba(255,255,255,.12)'
      g.lineWidth = 0.7
      g.stroke()
    }
  }
}
