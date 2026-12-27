import { describe, expect, it } from 'vitest'
import { edgeColours, Envelope, layRound, ownColours, posterColours, savedLight, STEPS, TINY, type Lit } from './aiAura'

const lit = (s: Partial<Lit> = {}): Lit => ({ on: true, jumped: false, behind: false, paused: false, full: false, ...s })
/** *seconds* of frames at 50 fps. */
const run = (e: Envelope, seconds: number, s: Lit) => { for (let i = 0; i < Math.round(seconds * 50); i++) e.step(0.02, s) }

describe('Envelope', () => {
  it('starts the ring when AI frames come on, and not when they already were', () => {
    const fresh = new Envelope(false), back = new Envelope(true)
    run(fresh, 1, lit()); run(back, 1, lit())
    expect(fresh.age).toBeCloseTo(1)
    expect(back.age).toBeGreaterThan(60)
    expect(back.strength).toBe(1)
  })
  it('goes at once on a jump, then comes back a little quicker', () => {
    const e = new Envelope(true)
    run(e, 0.2, lit({ on: false, jumped: true }))
    expect(e.strength).toBe(0)
    run(e, 1, lit())
    expect(e.age).toBeCloseTo(1.4)
  })
  it('draws down, never out, while the GPU falls behind, and comes back up', () => {
    const e = new Envelope(true)
    run(e, 10, lit({ behind: true }))
    expect(e.strength).toBeCloseTo(0.4)
    run(e, 10, lit())
    expect(e.strength).toBe(1)
  })
  it('dims and holds still while paused', () => {
    const e = new Envelope(true), paused = lit({ paused: true })
    expect(e.rests(paused)).toBe(true)
    run(e, 2, paused)
    expect(e.strength).toBeCloseTo(0.45)
  })
  it('plays the whole ring at full strength when AI frames come on in a pause, then dims', () => {
    const e = new Envelope(true), paused = lit({ paused: true })
    run(e, 2, paused) // dimmed already
    run(e, 1, lit({ on: false, paused: true }))
    run(e, 2.4, paused)
    expect(e.age).toBeCloseTo(2.4)
    expect(e.strength).toBe(1)
    expect(e.rests(paused)).toBe(false)
    run(e, 2, paused)
    expect(e.strength).toBeCloseTo(0.45)
    expect(e.rests(paused)).toBe(true)
  })
  it('settles low in full screen', () => {
    const e = new Envelope(false)
    run(e, 2, lit({ full: true }))
    expect(e.strength).toBe(1)
    run(e, 4, lit({ full: true }))
    expect(e.strength).toBeCloseTo(0.4)
  })
})

/** An image of one colour per pixel. */
const image = (w: number, h: number, at: (x: number, y: number) => number[]) => {
  const px = new Uint8ClampedArray(w * h * 4)
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) px.set([...at(x, y), 255], (y * w + x) * 4)
  return px
}
const step = (ring: Float32Array, i: number) => [...ring.subarray(i * 3, i * 3 + 3)]

describe('edgeColours', () => {
  it('gives a dark side a little of the brightest colour, and a black picture nothing', () => {
    const lamp = edgeColours(image(TINY.w, TINY.h, (x, y) => (y < 7 && x > 5 && x < 42 ? [200, 90, 0] : [0, 0, 0])))
    const [r, g, b] = lamp.slice((STEPS / 2) * 3, (STEPS / 2) * 3 + 3) // the bottom right corner
    expect(r).toBeCloseTo(0.085)
    expect(r).toBeGreaterThan(g)
    expect(g).toBeGreaterThanOrEqual(b)
    expect(Math.max(...edgeColours(image(TINY.w, TINY.h, () => [0, 0, 0])))).toBe(0)
  })
  it('goes clockwise from the top left corner', () => {
    const ring = edgeColours(image(TINY.w, TINY.h, (x, y) => (
      y < 7 ? [200, 0, 0] : y > TINY.h - 8 ? [0, 0, 200] : x < 24 ? [0, 200, 0] : [200, 200, 0]
    )))
    const [top, right, bottom, left] = [20, 52, 84, 116].map(i => step(ring, i))
    expect(top[0]).toBeGreaterThan(top[2])
    expect(right[0]).toBeCloseTo(right[1], 1)
    expect(bottom[2]).toBeGreaterThan(bottom[0])
    expect(left[1]).toBeGreaterThan(left[0])
  })
})

describe('posterColours', () => {
  it('takes the strong hues of a poster whose edges are black', () => {
    const found = posterColours(image(60, 90, (x, y) => (
      x < 10 || x > 50 || y < 10 || y > 80 ? [0, 0, 0] : y < 45 ? [220, 40, 40] : [30, 90, 220]
    )))
    expect(found).toHaveLength(2)
    expect(found[0][0]).toBeCloseTo(0.3)
    expect(found[1][2]).toBeCloseTo(0.3)
  })
  it('keeps the light violet for a grey poster', () => {
    expect(layRound(posterColours(image(60, 90, () => [90, 90, 90])), 0)).toEqual(ownColours())
    expect(ownColours()).toHaveLength(STEPS * 3)
  })
})

it('is lit from the start by frames saved in the file, and out on a seek or a stall', () => {
  expect(savedLight({ started: true, seeking: false, waiting: false }).on).toBe(true)
  expect(savedLight({ started: false, seeking: false, waiting: false }).on).toBe(false)
  expect(savedLight({ started: true, seeking: true, waiting: false })).toEqual({ on: false, jumped: true, behind: false })
  expect(savedLight({ started: true, seeking: false, waiting: true }).on).toBe(false)
})
