import { describe, expect, it } from 'vitest'
import { nextInOrder, shuffleOrder } from './shuffleOrder'

describe('shuffleOrder', () => {
  it('is a permutation with the current episode first', () => {
    for (let k = 0; k < 50; k++) {
      const o = shuffleOrder(20, () => false, 7)
      expect(o).toHaveLength(20)
      expect(new Set(o).size).toBe(20)
      expect(o[0]).toBe(7)
    }
  })
  it('plays unwatched before watched', () => {
    const watched = (i: number) => i % 2 === 0
    for (let k = 0; k < 50; k++) {
      const o = shuffleOrder(20, watched, 4) // the current one is watched, still first
      expect(o[0]).toBe(4)
      const rest = o.slice(1)
      const firstWatched = rest.findIndex(watched)
      expect(rest.slice(0, firstWatched).every(i => !watched(i))).toBe(true)
      expect(rest.slice(firstWatched).every(watched)).toBe(true)
    }
  })
  it('still plays everything once all are watched', () => {
    const o = shuffleOrder(20, () => true, 0)
    expect([...o].sort((a, b) => a - b)).toEqual(Array.from({ length: 20 }, (_, i) => i))
  })
})

describe('nextInOrder', () => {
  it('walks the order and ends with null', () => {
    const o = shuffleOrder(20, () => false, 3)
    const seen = [o[0]]
    for (let n = nextInOrder(o, o[0]); n !== null; n = nextInOrder(o, n)) seen.push(n)
    expect(seen).toEqual(o)
    expect(nextInOrder(o, o[19])).toBeNull()
  })
})
