import { describe, expect, it } from 'vitest'
import type { AiPiece } from './api'
import { aiStartsIn, pour, secondsOf, targets } from './aiHill'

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

describe('aiStartsIn', () => {
  it('counts down to the first AI piece the browser holds', () => {
    const pieces = [piece(12, true), piece(18, true), piece(24)]
    expect(aiStartsIn(pieces, 5.2, 22)).toBeCloseTo(6.8)
    expect(aiStartsIn(pieces, 13, 22)).toBe(0)
  })
  it('else to the first one the server makes past what the browser holds', () => {
    expect(aiStartsIn([piece(12), piece(30, false, 0.5)], 5, 22)).toBe(25)
    // Drawn, but the source's frames are already loaded there.
    expect(aiStartsIn([piece(12)], 5, 22)).toBeNull()
    expect(aiStartsIn([], 5, 22)).toBeNull()
  })
  it('slowed down, to the piece playing, as soon as it is drawn', () => {
    // 6 s of film drawn at 0.5 a second: 12 s, 4 of them gone.
    expect(aiStartsIn([piece(0, false, 4)], 3, 22, 0.25, 0.5)).toBe(8)
    expect(aiStartsIn([piece(0)], 3, 22, 0.25, 0.5)).toBe(0)
    expect(aiStartsIn([piece(0, false, 4)], 3, 22, 0.25)).toBeNull()
    // Not that one: the wait is as long as it takes to get there.
    expect(aiStartsIn([piece(6, true)], 3, 22, 0.25, 0.5)).toBe(12)
  })
})

describe('secondsOf', () => {
  it('says what is loaded of what is made', () => {
    expect(secondsOf('drawn', 22.4, 15.7)).toEqual({ text: '16/22 s', words: '16 s loaded, 22 s drawn' })
    expect(secondsOf('made', 23, 0).text).toBe('0/23 s')
  })
  it('says only what is made when nothing of it is loaded', () => {
    expect(secondsOf('made', 67)).toEqual({ text: '67 s', words: '67 s made' })
  })
  it('leaves a dash for what the server has not said', () => {
    expect(secondsOf('drawn', null, null).text).toBe('–/– s')
    expect(secondsOf('made', null).text).toBe('– s')
  })
})
