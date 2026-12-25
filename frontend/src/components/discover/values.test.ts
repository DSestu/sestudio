import { describe, expect, it } from 'vitest'
import type { FilterField } from '../../api'
import { pickCatalog } from '../../useCatalogs'
import { typedRange, valueOf, withValue } from './values'

const sort: FilterField = {
  key: 'sort', label: 'Sort', type: 'select', options: [], default: 'trending',
  min: 0, max: 0, step: 1, reload: false, max_selected: 0, quick: false,
}

describe('catalogue filter values', () => {
  it('reads the default until a value is chosen', () => {
    expect(valueOf(sort, {})).toBe('trending')
    expect(valueOf(sort, { sort: 'new' })).toBe('new')
  })

  it('drops a value set back to its default, so the URL stays clean', () => {
    const chosen = withValue({}, sort, 'new')
    expect(chosen).toEqual({ sort: 'new' })
    expect(withValue(chosen, sort, 'trending')).toEqual({})
  })
})

describe('typing into a range', () => {
  const years: FilterField = { ...sort, key: 'years', type: 'range', default: '1900,2031', min: 1900, max: 2031 }
  const score: FilterField = { ...years, key: 'score', default: '0,10', min: 0, max: 10 }
  const typing = (field: FilterField, value: string, bound: 0 | 1, texts: string[]) =>
    texts.map(t => typedRange(field, value, bound, t, false))

  it('waits for a whole year instead of clamping each digit', () => {
    expect(typing(years, '1900,2031', 0, ['1', '19', '199', '1995'])).toEqual([null, null, null, '1995,2031'])
  })

  it('does not let the "1" of "10" drag the other bound down', () => {
    expect(typing(score, '7,9', 1, ['1', '10'])).toEqual([null, '7,10'])
  })

  it('clamps and pushes the other bound once the field is left', () => {
    expect(typedRange(years, '1900,2031', 0, '3000', true)).toBe('2031,2031')
    expect(typedRange(score, '7,9', 1, '5', true)).toBe('5,5')
    expect(typedRange(score, '2,4', 0, '6', true)).toBe('6,6')
  })

  it('ignores an emptied field', () => {
    expect(typedRange(years, '1995,2031', 0, '', true)).toBeNull()
  })
})

describe('pickCatalog', () => {
  const catalogs = [
    { id: 'uniquestream', label: 'UniqueStream', description: '', url: '' },
    { id: 'tmdb', label: 'TMDB', description: '', url: '' },
  ]

  it('prefers the asked-for catalogue, else falls back to the first', () => {
    expect(pickCatalog(catalogs, 'tmdb')).toBe('tmdb')
    expect(pickCatalog(catalogs, 'gone')).toBe('uniquestream')
    expect(pickCatalog([], null)).toBe('')
  })
})
