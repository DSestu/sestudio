import { describe, expect, it } from 'vitest'
import { swapDue } from './aiSwap'

describe('swapDue', () => {
  it('waits for a refetch to land before the next', () => {
    expect(swapDue(0, null, null)).toBe(true)
    expect(swapDue(3000, null, { when: 0, at: 2 })).toBe(false)
    expect(swapDue(7000, null, { when: 0, at: 2 })).toBe(true)
  })

  it('swaps once per place while paused, again after a seek or on playing', () => {
    expect(swapDue(0, 2, null)).toBe(true)
    expect(swapDue(60_000, 2, { when: 0, at: 2 })).toBe(false)
    expect(swapDue(60_000, 30, { when: 0, at: 2 })).toBe(true)
    expect(swapDue(60_000, null, { when: 0, at: 2 })).toBe(true)
  })
})
