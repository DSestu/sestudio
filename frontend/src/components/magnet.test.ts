import { describe, expect, it } from 'vitest'
import { HELD, lands, magnet, pillAt } from './magnet'

describe('magnet between two tabs', () => {
  it('holds, comes free, then clicks onto the next tab', () => {
    expect(magnet(0.1, HELD)).toEqual({ free: false, latched: false, at: 0.03 })
    expect(magnet(0.2, HELD)).toEqual({ free: true, latched: false, at: 0.2 })
    expect(magnet(0.8, HELD)).toEqual({ free: true, latched: true, at: 1 })
  })
  it('lets go later than it catches, so a still finger does not flicker', () => {
    const free = { free: true, latched: false }
    expect(magnet(0.12, free).free).toBe(true)
    expect(magnet(0.05, free).free).toBe(false)
    expect(magnet(0.65, { free: true, latched: true }).at).toBe(1)
    expect(magnet(0.65, free).at).toBe(0.65)
  })
  it('never pulls backwards', () => expect(magnet(-0.4, HELD).at).toBe(0))
  it('changes tab once free or on a flick, unless flicked back', () => {
    expect(lands(HELD, 0)).toBe(false)
    expect(lands(HELD, 0.6)).toBe(true)
    expect(lands({ free: true, latched: false }, 0)).toBe(true)
    expect(lands({ free: true, latched: false }, -0.6)).toBe(false)
  })
  it('stretches the pill on the way and rests on a tab at each end', () => {
    expect(pillAt(0, 1, 0)).toEqual({ left: 0, width: 1 })
    expect(pillAt(0, 1, 1)).toEqual({ left: 1, width: 1 })
    expect(pillAt(2, 1, 1)).toEqual({ left: 1, width: 1 })
    for (const [a, b] of [[0, 1], [1, 0], [0, 2]]) {
      const p = pillAt(a, b, 0.5)
      expect(p.width).toBeGreaterThan(1)
      expect(p.left).toBeGreaterThan(Math.min(a, b))
      expect(p.left + p.width).toBeLessThan(Math.max(a, b) + 1)
    }
  })
})
