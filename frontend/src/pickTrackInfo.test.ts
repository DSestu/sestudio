import { describe, expect, it } from 'vitest'
import { pickTrackInfo } from './pickTrackInfo'

const m = (...t: [string, string][]) => new Map(t.map(([id, title]) => [id, { id, title }]))

describe('pickTrackInfo', () => {
  it('prefers the loaded track', () => {
    expect(pickTrackInfo('a', m(['a', 'loaded']), m(['a', 'item']), m(['a', 'lib']))?.title).toBe('loaded')
  })
  it('then the queue item own title', () => {
    expect(pickTrackInfo('a', m(), m(['a', 'item']), m(['a', 'lib']))?.title).toBe('item')
  })
  it('then the library track when the item has no title', () => {
    expect(pickTrackInfo('a', m(), m(['a', '']), m(['a', 'lib']))?.title).toBe('lib')
  })
  it('keeps a titleless item when nothing names it, and is undefined for an unknown id', () => {
    expect(pickTrackInfo('a', m(), m(['a', '']), m())?.title).toBe('')
    expect(pickTrackInfo('z', m(), m(), m())).toBeUndefined()
  })
})
