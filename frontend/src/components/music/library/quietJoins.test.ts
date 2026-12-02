import { describe, expect, it } from 'vitest'
import { itemOrder, loudJoins } from './quietJoins'

describe('quiet joins', () => {
  it('speaks only for rough joins that still have a problem', () => {
    const marks = [{ mark: 'close' }, { mark: 'rough' }, { mark: 'rough' }, { mark: 'smooth' }, undefined]
    const problems = (i: number) => (i === 2 ? [] : ['clash']) // join 2 was kept
    expect(loudJoins(marks, problems, 6)).toEqual([1])
    expect(loudJoins(undefined, problems, 6)).toEqual([])
  })
  it('maps a track order back to items, a track in twice included, unnamed items last', () => {
    const items = [{ item_id: 'i1', track_id: 'a' }, { item_id: 'i2', track_id: 'b' }, { item_id: 'i3', track_id: 'a' }, { item_id: 'i4', track_id: 'x' }]
    expect(itemOrder(['b', 'a', 'a'], items)).toEqual(['i2', 'i1', 'i3', 'i4'])
  })
})
