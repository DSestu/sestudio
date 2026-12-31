import { describe, expect, it } from 'vitest'
import { NO_FILTERS, passes } from './libraryFilters'

const show = { name: 'Ténèbres', langs: ['VF', 'vostfr'], genres: ['Drama', 'Crime'] }
const left = (over: Partial<typeof NO_FILTERS>) => passes({ ...NO_FILTERS, ...over }, show)

describe('passes', () => {
  it('lets everything through without a filter', () => {
    expect(left({})).toBe(true)
  })

  it('ignores accents and capitals in the name', () => {
    expect(left({ find: ' TENEB ' })).toBe(true)
    expect(left({ find: 'lumière' })).toBe(false)
  })

  it('takes any of the languages and any of the genres, but both kinds of filter', () => {
    expect(left({ langs: new Set(['vostfr', 'vo']), genres: new Set(['Horror', 'Crime']) })).toBe(true)
    expect(left({ langs: new Set(['vf']), genres: new Set(['Horror']) })).toBe(false)
    expect(left({ langs: new Set(['vo']) })).toBe(false)
  })
})
