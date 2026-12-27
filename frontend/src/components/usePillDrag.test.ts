import { describe, expect, it } from 'vitest'
import { HELD } from './magnet'
import { pullPill } from './usePillDrag'

const start = { here: 1, dir: 1, grip: HELD }
const drag = (...raws: number[]) => raws.reduce((was, raw) => pullPill(raw, was), { ...start, at: 0 })

describe('pullPill', () => {
  it('holds to its tab, then clicks onto the next', () => {
    expect(drag(1.1)).toMatchObject({ here: 1, at: expect.closeTo(0.03), grip: { free: false } })
    expect(drag(1.1, 1.5, 1.8)).toMatchObject({ here: 1, dir: 1, at: 1, grip: { latched: true } })
  })
  it('goes over several tabs in one drag', () => {
    expect(drag(1.5, 2.9, 3.05)).toMatchObject({ here: 3, dir: 1, grip: HELD })
  })
  it('comes back the other way', () => {
    expect(drag(1.5, 0.2)).toMatchObject({ here: 1, dir: -1, at: 1 })
  })
})
