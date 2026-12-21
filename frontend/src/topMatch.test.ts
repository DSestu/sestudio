import { describe, expect, it } from 'vitest'
import type { SeasonCard } from './api'
import { matchKey, matchTier, pickTopMatch, rankByMatch, splitYear } from './topMatch'

const card = (newsid: string, series_name: string, year = 0, extra: Partial<SeasonCard> = {}): SeasonCard => ({
  newsid,
  title: series_name,
  series_name,
  season_number: 0,
  poster_url: '',
  page_url: `https://x.example/${newsid}`,
  is_film: true,
  is_anime: false,
  source: 'fstream',
  year,
  ...extra,
})

// Real "dune" results, with the TMDB vote counts they had.
const dune2021 = card('1', 'Dune', 2021)
const dune1984 = card('2', 'Dune', 1984)
const dune2 = card('3', 'Dune : Deuxième partie', 2024)
const dreams = card('4', 'Dune Dreams', 2021)
const votes = new Map([['1', 15805], ['2', 3586], ['3', 7000], ['4', 20]])
const none = new Set<string>()
const pick = (cards: SeasonCard[], query: string, extra: { onDisk?: Set<string>; watching?: Set<string>; votes?: Map<string, number> } = {}) =>
  pickTopMatch({ cards, query, votes: extra.votes ?? votes, years: new Map(), onDisk: extra.onDisk ?? none, watching: extra.watching ?? none })

describe('matchKey', () => {
  it('ignores case, accents, punctuation and a leading article', () => {
    expect(matchKey('Le Seigneur des Anneaux')).toBe(matchKey('seigneur des anneaux'))
    expect(matchKey('Ténèbres')).toBe('tenebres')
    expect(matchKey("L'Île")).toBe('ile')
    expect(matchKey('Dune : Deuxième partie')).toBe('dune deuxieme partie')
  })
})

describe('splitYear', () => {
  it('pulls a year out of the query', () => {
    expect(splitYear('dune 1984')).toEqual({ title: 'dune', year: 1984 })
    expect(splitYear('dune')).toEqual({ title: 'dune', year: 0 })
  })
})

describe('pickTopMatch', () => {
  const cards = [dune2021, dune1984, dune2, dreams]

  it('picks the most-voted exact match when it leads by 3× (Dune 2021 over 1984)', () => {
    expect(pick(cards, 'dune')).toBe(dune2021)
  })

  it('shows no hero when the lead is under 3×', () => {
    expect(pick(cards, 'dune', { votes: new Map([['1', 5000], ['2', 3000]]) })).toBeNull()
  })

  it('needs an exact title match: "one" picks nothing', () => {
    expect(pick([card('9', 'One Piece'), card('8', 'One-Punch Man')], 'one')).toBeNull()
  })

  it('takes a lone exact match without votes', () => {
    expect(pick(cards, 'dune deuxieme partie', { votes: new Map() })).toBe(dune2)
  })

  it('lets a year in the query decide', () => {
    expect(pick(cards, 'dune 1984')).toBe(dune1984)
  })

  it('needs no clear lead when the title is on disk or being watched', () => {
    const close = new Map([['1', 5000], ['2', 3000]])
    expect(pick(cards, 'dune', { votes: close })).toBeNull()
    expect(pick(cards, 'dune', { votes: close, onDisk: new Set(['dune']) })).toBe(dune2021)
    expect(pick(cards, 'dune', { votes: close, watching: new Set(['dune']) })).toBe(dune2021)
  })

  it('returns null with no votes at all to tell two exact matches apart', () => {
    expect(pick([dune2021, dune1984], 'dune', { votes: new Map() })).toBeNull()
  })

  it('returns null for an empty query', () => {
    expect(pick(cards, '  ')).toBeNull()
  })
})

describe('one title listed several times', () => {
  it('picks it when every exact match shares one TMDB id', () => {
    const a = card('a', 'Dexter', 2006, { is_film: false })
    const b = card('b', 'Dexter', 2006, { is_film: false, seasons: [card('b2', 'Dexter', 2007)] })
    const ids = new Map([['a', 1405], ['b', 1405]])
    const tie = new Map([['a', 4000], ['b', 4000]])
    expect(pickTopMatch({ cards: [a, b], query: 'dexter', votes: tie, years: new Map(), ids, onDisk: none, watching: none })).toBe(b)
  })

  it('still needs a clear lead when the ids differ', () => {
    const ids = new Map([['1', 438631], ['2', 841]])
    const close = new Map([['1', 5000], ['2', 3000]])
    expect(pickTopMatch({ cards: [dune2021, dune1984], query: 'dune', votes: close, years: new Map(), ids, onDisk: none, watching: none })).toBeNull()
  })
})

describe('best match', () => {
  it('tiers exact, prefix, whole word, then the rest', () => {
    expect(matchTier('Dexter', 'dexter')).toBe(0)
    expect(matchTier('Dexter: New Blood', 'dexter')).toBe(1)
    expect(matchTier('Le Laboratoire de Dexter', 'dexter')).toBe(2)
    expect(matchTier('Dexterity', 'dexter')).toBe(3)
  })

  it('ranks by tier and keeps the sites order inside one', () => {
    const list = [card('1', 'Dexter Dickie'), card('2', 'Dexterity'), card('3', 'Dexter: Resurrection'), card('4', 'Dexter')]
    expect(rankByMatch(list, 'dexter').map(c => c.newsid)).toEqual(['4', '1', '3', '2'])
  })

  it('lifts the year a query names', () => {
    expect(rankByMatch([dune2021, dune1984], 'dune 1984')[0]).toBe(dune1984)
  })
})
