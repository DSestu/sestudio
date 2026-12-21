import { describe, expect, it } from 'vitest'
import { splitPrivate, withStorage } from './privateLists'

describe('splitPrivate', () => {
  it('keeps order and puts private storages in their own group', () => {
    const list: { id: string; private?: boolean }[] = [{ id: 'a' }, { id: 'p', private: true }, { id: 'b', private: false }, { id: 'q', private: true }]
    const { pub, priv } = splitPrivate(list)
    expect(pub.map(s => s.id)).toEqual(['a', 'b'])
    expect(priv.map(s => s.id)).toEqual(['p', 'q'])
  })
  it('has no private group when none are private', () => {
    expect(splitPrivate<{ id: string; private?: boolean }>([{ id: 'a' }]).priv).toEqual([])
  })
})

describe('withStorage', () => {
  const items: { n: number; storage?: string }[] = [{ n: 1 }, { n: 2 }]
  it('sets the storage on every item while private mode is open', () => {
    expect(withStorage(items, 'p1', true)).toEqual([{ n: 1, storage: 'p1' }, { n: 2, storage: 'p1' }])
  })
  it('sends nothing when locked, or when no private storage was picked', () => {
    expect(withStorage(items, 'p1', false)).toBe(items)
    expect(withStorage(items, undefined, true)).toBe(items)
  })
})
