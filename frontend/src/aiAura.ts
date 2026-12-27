/** The light around a picture while AI frames are on it (docs/SPEC-ai-aura.md):
 *  its colours and its strength over time. Drawn by `components/AiAura.tsx`. */

/** Steps of colour round the frame, clockwise from its top left corner. */
export const STEPS = 128
/** The copy of the picture its edge is read from. */
export const TINY = { w: 48, h: 27 }
/** Violet to pink, where there is no picture to take colours from. */
const OWN: number[][] = [[0.2, 0.05, 0.6], [0.6, 0.08, 0.3]]

const clamp = (x: number) => Math.max(0, Math.min(1, x))
const ramp = (t: number, a: number, b: number) => clamp((t - a) / (b - a))
const linear = (byte: number) => (byte / 255) ** 2.2
/** Further from grey, by *by*. */
function vivid(rgb: number[], by: number): number[] {
  const l = 0.25 * rgb[0] + 0.6 * rgb[1] + 0.15 * rgb[2]
  return rgb.map(v => Math.max(0, l + (v - l) * by))
}

/** The colour of the picture's edge at each step, from the pixels of its tiny copy. */
export function edgeColours(px: Uint8ClampedArray): Float32Array {
  const { w, h } = TINY, round = 2 * (w + h), out = new Float32Array(STEPS * 3)
  for (let i = 0; i < STEPS; i++) {
    const s = ((i + 0.5) / STEPS) * round
    const [x, y, dx, dy] = s < w ? [s, 0, 0, 1]
      : s < w + h ? [w - 1, s - w, -1, 0]
      : s < 2 * w + h ? [2 * w + h - s, h - 1, 0, -1]
      : [0, round - s, 1, 0]
    const sum = [0, 0, 0]
    let weights = 0
    for (let j = 0; j < 6; j++) { // six pixels inwards: the edge row alone is often black
      const X = Math.max(0, Math.min(w - 1, Math.floor(x) + dx * j))
      const Y = Math.max(0, Math.min(h - 1, Math.floor(y) + dy * j))
      const weight = 1 - j * 0.13
      weights += weight
      for (let c = 0; c < 3; c++) sum[c] += weight * linear(px[(Y * w + X) * 4 + c])
    }
    const rgb = vivid(sum.map(v => v / weights), 1.85), max = Math.max(...rgb)
    const cap = max > 0.62 ? (0.62 + 0.2 * (1 - Math.exp(-(max - 0.62) * 3))) / max : 1
    rgb.forEach((v, c) => { out[i * 3 + c] = v * cap })
  }
  return shareLight(out)
}

/** Where the edge is dark, a little of the picture's brightest colour, so the
 *  light still goes all the way round. A black picture gives none. */
function shareLight(ring: Float32Array): Float32Array {
  const hue = [0, 0, 0], peak = (i: number) => Math.max(ring[i], ring[i + 1], ring[i + 2])
  for (let i = 0; i < ring.length; i += 3) {
    const weight = peak(i) / STEPS
    for (let c = 0; c < 3; c++) hue[c] += ring[i + c] * weight
  }
  const max = Math.max(...hue)
  if (!max) return ring
  // Fades out as the brightest colour itself does.
  const share = (0.085 / max) * ramp(max, 0, 0.0025)
  for (let i = 0; i < ring.length; i += 3) {
    const dark = 1 - ramp(peak(i), 0, 0.07)
    for (let c = 0; c < 3; c++) ring[i + c] += hue[c] * share * dark
  }
  return ring
}

/** Up to four of a poster's strongest hues. Not its edges, often black. */
export function posterColours(px: Uint8ClampedArray): number[][] {
  const bins = Array.from({ length: 18 }, () => [0, 0, 0, 0])
  for (let i = 0; i < px.length; i += 4) {
    const r = px[i] / 255, g = px[i + 1] / 255, b = px[i + 2] / 255
    const max = Math.max(r, g, b), chroma = max - Math.min(r, g, b)
    if (chroma < 0.12 || max < 0.2) continue
    const hue = max === r ? ((g - b) / chroma + 6) % 6 : max === g ? (b - r) / chroma + 2 : (r - g) / chroma + 4
    const bin = bins[Math.floor(hue * 3) % 18], weight = chroma * chroma * max
    ;[px[i], px[i + 1], px[i + 2]].forEach((v, c) => { bin[c] += weight * linear(v) })
    bin[3] += weight
  }
  const total = bins.reduce((sum, bin) => sum + bin[3], 0), picked: number[] = []
  const apart = (a: number, b: number) => Math.min(Math.abs(a - b), 18 - Math.abs(a - b))
  for (const i of [...bins.keys()].sort((a, b) => bins[b][3] - bins[a][3])) {
    if (picked.length < 4 && bins[i][3] > total * 0.03 && picked.every(p => apart(p, i) > 1)) picked.push(i)
  }
  if (!picked.length) return OWN
  return picked.sort((a, b) => a - b).map(i => {
    const rgb = vivid(bins[i].slice(0, 3).map(v => v / bins[i][3]), 2.6), max = Math.max(...rgb)
    return rgb.map(v => (v / max) * 0.3)
  })
}

/** *colours* laid round the frame, blending into each other, moved on by *turn* (0–1). */
export function layRound(colours: number[][], turn: number): Float32Array {
  const n = colours.length, out = new Float32Array(STEPS * 3)
  for (let i = 0; i < STEPS; i++) {
    const u = ((i / STEPS + turn) % 1) * n, k = Math.floor(u) % n, f = u - Math.floor(u), t = f * f * (3 - 2 * f)
    for (let c = 0; c < 3; c++) out[i * 3 + c] = colours[k][c] + (colours[(k + 1) % n][c] - colours[k][c]) * t
  }
  return out
}

export const ownColours = (): Float32Array => layRound(OWN, 0)

/** *ring* smoothed round the frame, over about *radius* steps. */
export function smooth(ring: Float32Array, radius: number): Float32Array {
  const out = new Float32Array(STEPS * 3), weights: number[] = []
  for (let j = -radius * 2; j <= radius * 2; j++) weights.push(Math.exp((-j * j) / (2 * radius * radius)))
  const total = weights.reduce((a, b) => a + b, 0)
  for (let i = 0; i < STEPS; i++) {
    for (let c = 0; c < 3; c++) {
      let sum = 0
      weights.forEach((w, j) => { sum += w * ring[((i + j - radius * 2 + STEPS) % STEPS) * 3 + c] })
      out[i * 3 + c] = sum / total
    }
  }
  return out
}

export interface Lit {
  /** AI frames are on screen. */
  on: boolean
  /** Not on because playback jumped: the light goes at once, and comes back a little quicker. */
  jumped: boolean
  /** The GPU is falling behind: the light draws down before it goes. */
  behind: boolean
  paused: boolean
  /** Full screen: it settles low once the ring has passed. */
  full: boolean
}

/** The light of a file with AI frames saved in it: nothing is waited for, so it
 *  is on whenever the picture moves (docs/SPEC-improved-downloads.md, D7). */
export const savedLight = (p: { started: boolean; seeking: boolean; waiting: boolean }): Pick<Lit, 'on' | 'jumped' | 'behind'> =>
  ({ on: p.started && !p.seeking && !p.waiting, jumped: p.seeking, behind: false })

/** Seconds after which the ring has become the steady light. */
export const SETTLED = 2.6

/** Where the light is: `age`, seconds since AI frames came on; `strength`, 0 to 1. */
export class Envelope {
  age: number
  strength = 0
  private on: number
  private keepsUp = 1
  private plays = 1
  private rate = 1
  private off: boolean
  /** Already lit when it is first seen (back from full screen): steady, no ring. */
  constructor(lit: boolean) {
    this.age = lit ? 60 : -1
    this.on = lit ? 1 : 0
    this.off = !lit
  }

  /** Paused, the light dims and stands still, but only once the ring has passed. */
  rests(s: Lit): boolean {
    return s.paused && this.age > SETTLED
  }

  step(dt: number, s: Lit): void {
    if (s.on) {
      if (this.off) { this.age = 0; this.plays = 1 }
      this.off = false
      this.on = 1
      this.age += dt * this.rate
    } else {
      this.off = true
      this.rate = s.jumped ? 1.4 : 1
      this.on = Math.max(0, this.on - dt / (s.jumped ? 0.18 : 0.4))
      if (!this.on) this.age = -1
    }
    this.keepsUp = s.behind ? Math.max(0.4, this.keepsUp - (0.6 * dt) / 3.2) : Math.min(1, this.keepsUp + (0.6 * dt) / 3.2)
    this.plays = this.rests(s) ? Math.max(0.45, this.plays - dt * 1.8) : Math.min(1, this.plays + dt * 1.8)
    const settles = s.full ? 1 - 0.6 * ramp(this.age, SETTLED, 4.2) : 1
    this.strength = this.on * Math.min(this.keepsUp, settles) * this.plays
  }
}

/** Where the light goes, in CSS px: the canvas, from its offset parent, and the frame inside it. */
export interface Place {
  left: number; top: number; w: number; h: number
  frame: { x: number; y: number; w: number; h: number; radius: number }
  /** How far the light opens: 1 is about 90 px. */
  reach: number
}

/** The canvas around *frame*, cut to the *room* there is: { left, top, right, bottom } of where light may go. */
export function around(
  frame: { left: number; top: number; right: number; bottom: number }, radius: number, reach: number,
  room: { left: number; top: number; right: number; bottom: number },
): Place {
  const far = 92 * reach
  const left = Math.max(room.left, frame.left - far), top = Math.max(room.top, frame.top - far)
  return {
    left, top, reach,
    w: Math.min(room.right, frame.right + far) - left, h: Math.min(room.bottom, frame.bottom + far) - top,
    frame: { x: frame.left - left, y: frame.top - top, w: frame.right - frame.left, h: frame.bottom - frame.top, radius },
  }
}
