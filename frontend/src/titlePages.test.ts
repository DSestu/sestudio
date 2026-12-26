import { expect, it } from 'vitest'
import type { SeasonCard } from './api'
import { otherPages, rememberPages } from './titlePages'

const card = (source: string, season: number, more: Partial<SeasonCard> = {}): SeasonCard => ({
  newsid: `${source}-${season}`, series_name: 'The Bear', season_number: season,
  page_url: `https://${source}.test/bear-${season}`, source, is_film: false, is_anime: false,
  poster_url: '', ...more,
} as SeasonCard)

it('gives a folded season the pages search merged into it, from any of its sites', () => {
  rememberPages(card('flemmix', 1, {
    alts: [card('bflix', 1)],
    seasons: [card('flemmix', 5, { alts: [card('fstream', 5), card('bflix', 5)] })],
  }))
  expect(otherPages('flemmix', 'https://flemmix.test/bear-5').map(p => p.source)).toEqual(['fstream', 'bflix'])
  expect(otherPages('bflix', 'https://bflix.test/bear-5').map(p => p.source)).toEqual(['flemmix', 'fstream'])
  expect(otherPages('bflix', 'https://bflix.test/bear-1').map(p => p.source)).toEqual(['flemmix'])
  expect(otherPages('bflix', 'https://bflix.test/bear-9')).toEqual([])
})
