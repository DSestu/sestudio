import { describe, expect, it } from 'vitest'
import { rivalsOf, verdict, type Entrant, type Measured } from './sourceRace'
import type { SourceListing } from './useSourceListings'

const entrant = (id: string, site?: string): Entrant => ({ id, source: site ?? 'fstream', provider: id, embed_url: id, site })
const is = (lines: number, duration = 1440, safe = true): Measured => ({ lines, duration, safe })
const order = [entrant('a'), entrant('b'), entrant('c', 'Other')]

describe('verdict', () => {
  it('ends at once when what plays fills the screen', () => {
    expect(verdict('a', order, { a: is(1080) }, 1080, false)).toEqual({ over: true, to: null })
    expect(verdict('a', order, { a: is(1072) }, 1080, false)).toEqual({ over: true, to: null })
  })
  it('moves at once to a picture that fills the screen', () => {
    expect(verdict('a', order, { a: is(480), c: is(1080) }, 1080, false)).toEqual({ over: true, to: 'c' })
  })
  it('waits for the rest before a picture that is only better', () => {
    const seen = { a: is(480), b: is(720) }
    expect(verdict('a', order, seen, 1080, false)).toEqual({ over: false, to: null })
    expect(verdict('a', order, seen, 1080, true)).toEqual({ over: true, to: 'b' })
  })
  it('stays when nothing is better, the preferred one on a tie', () => {
    expect(verdict('a', order, { a: is(720), b: is(720) }, 1080, true)).toEqual({ over: true, to: null })
    expect(verdict('a', order, { a: is(480), b: is(720), c: is(720) }, 1080, true).to).toBe('b')
  })
  it('counts nothing past what the screen shows', () => {
    expect(verdict('a', order, { a: is(1080), b: is(2160) }, 1080, true).to).toBeNull()
    expect(verdict('a', order, { a: is(1080), b: is(2160) }, 2160, false).to).toBe('b')
  })
  it('never moves to one a browser may not decode', () => {
    expect(verdict('a', order, { a: is(480), b: is(1080, 1440, false) }, 1080, true).to).toBeNull()
  })
  it('never moves to a video of another length', () => {
    expect(verdict('a', order, { a: is(480), b: is(1080, 1600) }, 1080, true).to).toBeNull()
  })
  it('takes another site only when the lengths are known to agree', () => {
    expect(verdict('a', order, { a: is(480), c: is(1080, 0) }, 1080, true).to).toBeNull()
    expect(verdict('a', order, { a: is(480), b: is(1080, 0) }, 1080, true).to).toBe('b')
  })
  it('stays while what plays is not measured', () => {
    expect(verdict('a', order, { b: is(1080) }, 1080, false)).toEqual({ over: false, to: null })
    expect(verdict('a', order, { b: is(1080) }, 1080, true)).toEqual({ over: true, to: null })
  })
})

describe('rivalsOf', () => {
  const listing = (source: string, over: Partial<SourceListing> = {}): SourceListing => ({
    source, label: source.toUpperCase(), page_url: `/${source}`, poster_url: '', series_name: 'Show', year: 2020,
    current: false, loading: false, failed: false, langs: ['vf'], epLangs: {}, hosts: {}, epTitles: {},
    embeds: { 3: { voe: `https://voe/${source}` } }, ...over,
  })
  const ids = (...ls: SourceListing[]) => rivalsOf(ls, 3, 'vf', 'Show', { uqload: 'https://u/1' }).map(e => e.id)

  it('takes the other sites that have the episode in the language', () => {
    expect(ids(
      listing('open', { current: true }), listing('x'), listing('down', { failed: true }),
      listing('vost', { epLangs: { 3: ['vostfr'] } }), listing('none', { embeds: {} }),
    )).toEqual(['x|/x|voe'])
  })
  it('tries an embed two sites share once', () => {
    expect(ids(listing('x', { embeds: { 3: { uqload: 'https://u/1' } } }))).toEqual([])
    const same = { embeds: { 3: { voe: 'https://voe/1' } } }
    expect(ids(listing('x', same), listing('y', same))).toEqual(['x|/x|voe'])
  })
  it('leaves out a listing that is another title', () => {
    expect(ids(listing('open', { current: true }), listing('x', { series_name: 'Else', year: 1972 }))).toEqual([])
  })
})
