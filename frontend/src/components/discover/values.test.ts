import { describe, expect, it } from 'vitest'
import type { FilterField } from '../../api'
import { pickCatalog } from '../../useCatalogs'
import {
  folded, labelOf, landingValues, matchOf, offered, presetOn, quickOptions, setValues, toggled, togglePreset, typedRange,
  valueOf, waysOut, withValue,
} from './values'

const sort: FilterField = {
  key: 'sort', label: 'Sort', type: 'select', options: [], default: 'trending',
  min: 0, max: 0, step: 1, reload: false, max_selected: 0, quick: false,
  lead: '', common: [], modifies: '', shelves: false, hint: '', sets: {},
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

describe('what is set', () => {
  const opts = (...pairs: string[][]) => pairs.map(([value, label]) => ({ value, label }))
  const kind: FilterField = { ...sort, key: 'kind', lead: 'switch', default: 'movie', options: opts(['movie', 'Films'], ['tv', 'Series']) }
  const genres: FilterField = {
    ...sort, key: 'genres', label: 'Genres', type: 'multi', quick: true, default: '', common: ['3', '1'],
    options: opts(['1', 'Action'], ['2', 'Crime'], ['3', 'Drama'], ['4', 'War']),
  }
  const match: FilterField = { ...sort, key: 'match', default: 'any', modifies: 'genres', options: opts(['any', 'Any'], ['all', 'All']) }
  const years: FilterField = {
    ...sort, key: 'years', label: 'Years', type: 'range', default: '1900,2031', min: 1900, max: 2031,
    options: opts(['last:12', 'Last 12 months'], ['1990,1999', '1990s']),
  }
  const score: FilterField = { ...sort, key: 'score', label: 'Score', default: '0,10', options: opts(['0,10', 'Any'], ['7,10', '7+']) }
  const preset: FilterField = { ...sort, key: 'good', type: 'preset', sets: { years: 'last:12', score: '7,10' } }
  const fields: FilterField[] = [kind, { ...sort, lead: 'menu' }, preset, genres, match, years, score]

  it('gives each genre and each filter a pill, but not the first row', () => {
    const set = setValues(fields, { kind: 'tv', sort: 'new', genres: '2,4', match: 'all', years: '1990,1999', score: '7,10' })
    expect(set.map(s => s.label)).toEqual(['Crime', 'War', '1990s', 'Score 7+'])
    expect(set.map(s => s.without)).toEqual(['4', '2', '1900,2031', '0,10'])
  })

  it('names a typed range', () => {
    expect(['1995,2031', '1900,1960', '1995,1998', '1995,1995'].map(v => labelOf(years, v))).toEqual(['≥ 1995', '≤ 1960', '1995–1998', '1995'])
  })

  it('taps a genre on and off, and a single choice back to its default', () => {
    expect(toggled(genres, '2', '4')).toBe('2,4')
    expect(toggled(genres, '2,4', '2')).toBe('4')
    expect(toggled(years, 'last:12', 'last:12')).toBe('1900,2031')
  })

  it('sets and removes both filters of Good & recent, and leaves the rest', () => {
    const on = togglePreset(preset, fields, { genres: '2', years: '1990,1999' })
    expect(on).toEqual({ genres: '2', years: 'last:12', score: '7,10' })
    expect(presetOn(preset, fields, on)).toBe(true)
    expect(presetOn(preset, fields, { ...on, score: '8,10' })).toBe(false)
    expect(togglePreset(preset, fields, on)).toEqual({ genres: '2' })
  })

  it('shows picked genres first, then the common ones', () => {
    expect(quickOptions(genres, '2').map(o => o.label)).toEqual(['Crime', 'Drama', 'Action'])
  })

  it('folds the long tail but never a picked choice', () => {
    expect(folded(genres, '4')).toEqual({ shown: [genres.options[0], genres.options[2], genres.options[3]], more: 1 })
    expect(folded(score, '0,10').more).toBe(0)
  })

  it('drops what an old link carries and the catalogue no longer offers', () => {
    expect(offered(fields, { votes: '200', sort: 'gone', score: '3,8', genres: '2,99', years: '1995,2031', kind: 'tv' }))
      .toEqual({ genres: '2', years: '1995,2031', kind: 'tv' })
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

describe('leaving an empty list', () => {
  const kind: FilterField = { ...sort, key: 'kind', default: 'movie', lead: 'switch', shelves: true, options: [{ value: 'movie', label: 'Films' }, { value: 'tv', label: 'Series' }] }
  const genres: FilterField = { ...sort, key: 'genres', label: 'Genres', type: 'multi', default: '', options: [{ value: '1', label: 'Western' }, { value: '2', label: 'Crime' }] }
  const match: FilterField = { ...sort, key: 'match', label: 'Match', default: 'any', modifies: 'genres', options: [{ value: 'any', label: 'Any of these' }, { value: 'all', label: 'All of these' }] }
  const fields = [kind, genres, match]

  it('offers any genre first, then each filter less, and leaves the type alone', () => {
    const ways = waysOut(fields, { kind: 'tv', genres: '1,2', match: 'all' })
    expect(ways.map(w => `${w.verb} ${w.label}`)).toEqual(['Match any genre, not all', 'Remove Western', 'Remove Crime'])
    expect(ways[0].values).toEqual({ kind: 'tv', genres: '1,2' })
    expect(ways[1].values).toEqual({ kind: 'tv', genres: '2', match: 'all' })
  })

  it('has nothing to loosen when genres already match on any', () => {
    expect(waysOut(fields, { genres: '1' }).map(w => w.label)).toEqual(['Western'])
    expect(waysOut(fields, { kind: 'tv' })).toEqual([])
  })

  it('names the two ways to combine, and only where there is one to combine', () => {
    expect(matchOf(fields)?.ways.map(w => w.label)).toEqual(['any genre', 'all genres'])
    expect(matchOf([kind, genres])).toBeNull()
  })

  it('keeps only what has shelves of its own', () => {
    expect(landingValues(fields, { kind: 'tv', genres: '1' })).toEqual({ kind: 'tv' })
  })
})
