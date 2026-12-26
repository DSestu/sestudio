import { describe, expect, it, vi } from 'vitest'
import type { SeasonCard } from './api'
import { listingKey, normalize, onOtherSites } from './useAlternateSources'

// As TMDB answers: both of the show's names give one id, a namesake another.
vi.mock('./useTmdb', () => ({
  lookupTmdb: async (name: string) => ({ tmdb_id: name.startsWith('The Bear') ? 136315 : 1 }),
}))

describe('normalize', () => {
  // Real pairs captured from /api/search: the same film as spelled by fstream
  // and by senpai. Matching sources across sites depends on these agreeing.
  it.each([
    [
      'Harry Potter et les Reliques de la mort - 1ère partie', // nbsp
      'Harry Potter et les Reliques de la mort - 1ère partie',
    ],
    [
      "Harry Potter et l\\'Ordre du Phénix", // backslash-escaped apostrophe
      "Harry Potter et l'Ordre du Phénix",
    ],
    ['Harry Potter à l\\\'école des sorciers', "Harry Potter à l'école des sorciers"],
  ])('treats %s and %s as the same title', (a, b) => {
    expect(normalize(a)).toBe(normalize(b))
  })

  it('ignores accents and case', () => {
    expect(normalize('Le Prisonnier d’Azkaban')).toBe(normalize('LE PRISONNIER DAZKABAN'))
  })

  it('still separates genuinely different titles', () => {
    expect(normalize('Naruto')).not.toBe(normalize('Naruto Shippuden'))
    expect(normalize('Harry Potter et la Coupe de feu')).not.toBe(
      normalize('Harry Potter et la Chambre des secrets'),
    )
  })
})

describe('listingKey', () => {
  it('matches one page served from two mirror hosts', () => {
    expect(listingKey('french-manga', 'https://french-manga.net/1497644-x.html')).toBe(
      listingKey('french-manga', 'https://w16.french-manga.net/1497644-x.html'),
    )
  })

  it('keeps different pages and different sites apart', () => {
    const key = listingKey('french-manga', 'https://w16.french-manga.net/1-a.html')
    expect(listingKey('french-manga', 'https://w16.french-manga.net/2-b.html')).not.toBe(key)
    expect(listingKey('fstream', 'https://w16.french-manga.net/1-a.html')).not.toBe(key)
  })
})

describe('onOtherSites', () => {
  const card = (source: string, series_name: string, season_number: number) =>
    ({ source, series_name, season_number, page_url: `https://${source}.test/${season_number}`, is_film: false }) as SeasonCard
  const cards = [
    card('flemmix', 'The Bear : sur place ou à emporter', 5),
    card('fstream', 'The Bear', 5),
    card('bflix', 'The Bear', 5),
    card('bflix', 'The Bear', 4),
    card('kisskh', 'Teddy Bear', 5),
  ]
  const open = {
    seriesName: 'The Bear : sur place ou à emporter', season: 5, isFilm: false,
    source: 'flemmix', pageUrl: 'https://flemmix.test/5',
  }

  it('finds the season on sites that name the show differently, by TMDB id', async () => {
    const found = await onOtherSites(cards, { ...open, tmdbId: 136315 })
    expect(found.map(c => c.source)).toEqual(['fstream', 'bflix'])
  })

  it('compares names alone until the id is known', async () => {
    expect(await onOtherSites(cards, open)).toEqual([])
  })
})
