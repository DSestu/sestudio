import { describe, expect, it } from 'vitest'
import { nextTapeIndex, typeAhead } from './tapeKeys'

const T = ['Alpha', 'Bravo', 'Brick', 'Charlie', 'Delta']

describe('tape keys', () => {
  it('arrows, Home and End stay inside the tape', () => {
    expect(nextTapeIndex('ArrowRight', 4, T, 3, -1)).toBe(4)
    expect(nextTapeIndex('ArrowLeft', 0, T, 3, -1)).toBe(0)
    expect(nextTapeIndex('Home', 3, T, 3, -1)).toBe(0)
    expect(nextTapeIndex('End', 1, T, 3, -1)).toBe(4)
  })
  it('pages by the visible count, or 10 when unknown', () => {
    expect(nextTapeIndex('PageDown', 0, T, 2, -1)).toBe(2)
    expect(nextTapeIndex('PageUp', 3, T, 2, -1)).toBe(1)
    expect(nextTapeIndex('PageDown', 0, T, 0, -1)).toBe(4)
  })
  it('p goes to the playing track, nowhere when none plays', () => {
    expect(nextTapeIndex('p', 0, T, 3, 3)).toBe(3)
    expect(nextTapeIndex('P', 0, T, 3, -1)).toBeNull()
  })
  it('type-ahead finds the next title with the prefix, wrapping', () => {
    expect(nextTapeIndex('b', 0, T, 3, -1, 'b')).toBe(1)
    expect(nextTapeIndex('b', 1, T, 3, -1, 'b')).toBe(2)
    expect(nextTapeIndex('r', 1, T, 3, -1, 'bri')).toBe(2)
    expect(nextTapeIndex('a', 3, T, 3, -1, 'a')).toBe(0)
    expect(nextTapeIndex('z', 0, T, 3, -1, 'z')).toBeNull()
    expect(nextTapeIndex('x', 0, [], 3, -1, 'x')).toBeNull()
  })
  it('letters within 500 ms build a prefix, later ones start over', () => {
    const a = typeAhead({ text: '', at: 0 }, 'B', 1000)
    expect(typeAhead(a, 'r', 1300).text).toBe('br')
    expect(typeAhead(a, 'r', 1600).text).toBe('r')
  })
})
