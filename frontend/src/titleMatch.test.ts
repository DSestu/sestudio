import { describe, expect, it } from 'vitest'
import { isOtherTitle } from './titleMatch'

describe('isOtherTitle', () => {
  it('matches the same name spelled differently', () => {
    expect(isOtherTitle('M.A.S.H.', 1972, 'M*A*S*H', 1972)).toBe(false)
  })
  it('flags a different name from a different year', () => {
    expect(isOtherTitle('H', 1998, 'M*A*S*H', 1972)).toBe(true)
  })
  it('keeps a different name from the same year (another language’s title)', () => {
    expect(isOtherTitle('Shingeki no Kyojin', 2013, "L'Attaque des Titans", 2013)).toBe(false)
  })
  it('keeps a longer name that starts with the open one', () => {
    expect(isOtherTitle('Naruto Shippuden', 2007, 'Naruto', 2002)).toBe(false)
  })
  it('flags a different name when the same site also has the exact one', () => {
    expect(isOtherTitle('M.A.S.H.', 1972, 'H', 0, true)).toBe(true)
  })
  it('keeps a listing when a year is unknown', () => {
    expect(isOtherTitle('H', 0, 'M*A*S*H', 1972)).toBe(false)
  })
})
