import { describe, expect, it } from 'vitest'
import type { AiPiece } from './api'
import { hillText, pour, targets } from './aiHill'

const piece = (start: number, sent = false, drawing: number | null = null): AiPiece => ({ start, end: start + 6, sent, drawing })

describe('targets', () => {
  it('follows the GPU inside the piece being drawn, and stops short of its end until it is done', () => {
    const at = (age: number) => targets([piece(12, false, 0.5)], 2, age, 24)[0].drawn
    expect(at(0)).toBeCloseTo(1 / 6)
    expect(at(1)).toBeCloseTo(0.5)
    expect(at(60)).toBe(0.95)
    expect(targets([piece(12)], 2, 0, 24)[0]).toMatchObject({ drawn: 1, held: 0 })
  })
  it('fills only what was sent and is in the buffer', () => {
    expect(targets([piece(12, true), piece(18, true), piece(24, true)], 4, 0, 21).map(p => p.held)).toEqual([1, 0.5, 0])
  })
})

describe('pour', () => {
  it('fills a new piece from empty, the colour never past the outline', () => {
    const to = targets([piece(12, true)], 4, 0, 30)
    let shown = pour([], to, 0.07)
    expect(shown[0].drawn).toBeCloseTo(0.1)
    expect(shown[0].held).toBeLessThanOrEqual(shown[0].drawn)
    for (let i = 0; i < 12; i++) shown = pour(shown, to, 0.07)
    expect(shown[0]).toMatchObject({ drawn: 1, held: 1 })
    expect(pour(shown, [], 0.07)).toEqual([])
  })
})

describe('hillText', () => {
  it('counts down to the first AI piece the browser holds, then says how much it holds', () => {
    const pieces = [piece(12, true), piece(18, true), piece(24)]
    expect(hillText(pieces, true, 5.2, 22, 18, 12)).toEqual({ value: 'AI in 7 s', unit: '', sub: '12 s AI · 18 s ready' })
    expect(hillText(pieces, true, 13, 22, 17, 11)).toEqual({ value: '11 s of AI', unit: '', sub: '22 s held · 17 s ready' })
  })
  it('keeps the buffer as the figure while the browser holds none, or none is asked for', () => {
    expect(hillText([piece(12)], true, 5, 22, 6, 0)).toEqual({ sub: '0 s AI · 6 s ready' })
    expect(hillText([piece(12, true)], true, 20, 22, 0, 0)).toEqual({ sub: '0 s AI · 0 s ready' })
    expect(hillText([], false, 5, 22, 0, 0)).toEqual({ sub: 'source frame rate' })
  })
})
