import { describe, expect, it } from 'vitest'
import { shuffled } from './adding'

describe('shuffled', () => {
  it('keeps every item once and leaves the input alone', () => {
    const xs = Array.from({ length: 50 }, (_, i) => i)
    const out = shuffled(xs)
    expect([...out].sort((a, b) => a - b)).toEqual(xs)
    expect(xs[0]).toBe(0)
    expect(out).not.toBe(xs)
  })
})
