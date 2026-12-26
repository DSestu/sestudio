import { describe, expect, it } from 'vitest'
import type { DownloadedFile, DownloadedTitle } from './api'
import {
  continuing, copyToPlay, findIn, isWatched, itemsOf, keepOrder, nextOf, topFolders, versionLabels,
} from './mediaItems'
import type { WatchEntry } from './watchState'

const file = (rel: string, over: Partial<DownloadedFile> = {}): DownloadedFile =>
  ({ path: rel, rel, storage: 'local', number: 0, title: rel, lang: 'vf', size: 10, mtime: 1, ...over })
const title = (series: string, season: number, files: DownloadedFile[], over: Partial<DownloadedTitle> = {}): DownloadedTitle => ({
  key: `${series}|S${season}`, kind: season ? 'show' : 'film', series, season, is_film: !season, folder: '', poster_url: '',
  page_url: '', source: '', langs: ['vf'], files, size: 0, mtime: 0, ...over,
})
const eps = (series: string, season: number, n: number) =>
  title(series, season, Array.from({ length: n }, (_, i) => file(`${series}/S${season}/${i + 1}.mkv`, { number: i + 1 })), { show: series })
const entry = (series: string, season: number, number: number, updatedAt: number, over: Partial<WatchEntry> = {}): Record<string, WatchEntry> => ({
  [`${series}|S${season}|E${number}`]: {
    series, season, number, title: '', poster_url: '', page_url: '', lang: 'vf', position: 60, duration: 600, watched: false, updatedAt, ...over,
  },
})
const code = (e?: { season: number; number: number }) => e && `S${e.season}E${e.number}`

describe('itemsOf', () => {
  it('makes one card of a show kept in several seasons and spellings', () => {
    const [show, ...rest] = itemsOf([
      title('saga-vf', 2, [file('b/1.mkv', { number: 1 })], { show: 'tv:1' }),
      title('Saga', 1, [file('a/1.mkv', { number: 1 }), file('a/bonus.mkv')], { show: 'tv:1', meta: { id: 1, kind: 'tv', title: 'La Saga', original: 'Saga', year: 2001, poster: 'p', rating: 8, genres: ['Drame'] } }),
      title('saga', 1, [file('c/1.mkv', { number: 1, lang: 'vostfr' })], { show: 'tv:1' }),
    ])
    expect(rest).toEqual([])
    expect([show.name, show.year, show.poster]).toEqual(['La Saga', 2001, 'p'])
    // The same episode twice is one row with two versions; a file with no number is last.
    expect(show.episodes.map(e => [code(e), e.copies.length])).toEqual([['S1E1', 2], ['S2E1', 1], ['S1E0', 1]])
  })

  it('keeps recordings apart, the newest first, and the copies of a film together', () => {
    const rec = (day: string) => title(`News ${day}`, 0, [file(`tv/${day}.ts`, { recorded: day })], { kind: 'other', show: 'other|news|', name: 'News' })
    const [news] = itemsOf([rec('2025-01-01'), rec('2025-02-01')])
    expect(news.episodes.map(e => e.copies[0].file.recorded)).toEqual(['2025-02-01', '2025-01-01'])
    const [film] = itemsOf([title('Film.VF', 0, [file('f1.mkv')], { show: 'film|f|' }), title('Film', 0, [file('f2.mkv', { lang: 'vo' })], { show: 'film|f|' })])
    expect(film.episodes).toHaveLength(1)
    expect(film.episodes[0].copies).toHaveLength(2)
  })
})

describe('the Continue rule', () => {
  const [show] = itemsOf([eps('Show', 1, 3), eps('Show', 2, 2)])

  it('starts at the first episode when nothing was watched', () => {
    expect(nextOf(show, {}).started).toBe(false)
    expect(code(nextOf(show, {}).episode)).toBe('S1E1')
  })
  it('resumes what is not finished', () => {
    const w = entry('Show', 1, 2, 5)
    expect(code(nextOf(show, w).episode)).toBe('S1E2')
    expect(nextOf(show, w).entry?.position).toBe(60)
  })
  it('goes to the next one not watched, over a season', () => {
    const w = { ...entry('Show', 1, 3, 9, { watched: true }), ...entry('Show', 2, 1, 4, { watched: true }) }
    expect(code(nextOf(show, w).episode)).toBe('S2E2')
    expect(nextOf(show, w).entry).toBeUndefined()
  })
  it('follows what was watched last, not the highest number', () => {
    const w = { ...entry('Show', 2, 1, 4), ...entry('Show', 1, 1, 9, { watched: true }) }
    expect(code(nextOf(show, w).episode)).toBe('S1E2')
  })
  it('reads the progress of a file played in its folder', () => {
    const w = { 'file|local|Show/S1/2.mkv': { ...entry('S1', 1, 2, 9)['S1|S1|E2'], file_key: 'file|local|Show/S1/2.mkv' } }
    expect(code(nextOf(show, w).episode)).toBe('S1E2')
  })
  it('leaves out what is finished, never started, or taken off the list', () => {
    const [film] = itemsOf([title('Film', 0, [file('f.mkv')])])
    expect(continuing([show, film], {})).toEqual([])
    expect(continuing([film], entry('Film', 0, 0, 5, { watched: true }))).toEqual([])
    expect(continuing([film], entry('Film', 0, 0, 5, { dismissedAt: 6 }))).toEqual([])
    expect(continuing([film], entry('Film', 0, 0, 7, { dismissedAt: 6 }))).toHaveLength(1)
    expect(isWatched(film, entry('Film', 0, 0, 5, { watched: true }))).toBe(true)
  })
  it('does not go on to another recording', () => {
    const rec = (day: string) => title(`News ${day}`, 0, [file(`${day}.ts`, { recorded: day })], { kind: 'other', show: 'news' })
    const [news] = itemsOf([rec('01'), rec('02')])
    expect(continuing([news], entry('News 01', 0, 0, 5, { watched: true }))).toEqual([])
    expect(continuing([news], entry('News 01', 0, 0, 5))[0].episode.copies[0].file.recorded).toBe('01')
  })
})

it('names each version of an episode apart', () => {
  const [film] = itemsOf([title('F', 0, [
    file('a.mkv'), file('a (120).mkv', { ai_fps: 120 }), file('b.mkv', { lang: 'other' }), file('c.mkv', { lang: 'other' }), file('n.mkv', { storage: 'nas' }),
  ])])
  expect(versionLabels(film.episodes[0], id => id.toUpperCase())).toEqual(['VF · LOCAL', 'VF · 120 fps', 'Unknown', 'Unknown 2', 'VF · NAS'])
  expect(copyToPlay(film.episodes[0], {}, 'vf', new Set(['local'])).file.storage).toBe('nas')
  expect(copyToPlay(film.episodes[0], {}, 'vf', new Set(['local', 'nas'])).file.path).toBe('a.mkv')
  // Nothing to go by: a version whose language is known.
  const [mixed] = itemsOf([title('G', 0, [file('x.mkv', { lang: 'other' }), file('y.mkv')])])
  expect(copyToPlay(mixed.episodes[0], {}, undefined, new Set()).file.path).toBe('y.mkv')
  // What was started goes on in the version it was started in.
  expect(copyToPlay(film.episodes[0], entry('F', 0, 0, 5, { lang: 'other' }), 'vf', new Set()).file.path).toBe('b.mkv')
})

it('finds a card by its names or its files, without accents or case', () => {
  const items = itemsOf([
    title('x264.release', 0, [file('dir/x264.release.mkv')], { name: 'Amélie', meta: { id: 1, kind: 'movie', title: 'Le Fabuleux Destin', original: 'Amélie', year: 2001, poster: '', rating: 0, genres: [] } }),
    title('Other', 0, [file('other.mkv')]),
  ])
  for (const q of ['amelie', 'FABULEUX', 'release', 'x264']) expect(findIn(items, q).map(i => i.name)).toEqual(['Le Fabuleux Destin'])
  expect(findIn(items, 'dir')).toEqual([])
  expect(findIn(items, ' ')).toHaveLength(2)
})

it('moves nothing when a file is found while the page is open', () => {
  const [a, b, c] = itemsOf([title('A', 0, [file('a', { mtime: 3 })]), title('B', 0, [file('b', { mtime: 2 })]), title('C', 0, [file('c')])])
  expect(keepOrder([c, a, { ...b, key: 'movie:1' }], [a, b]).map(i => i.name)).toEqual(['A', 'B', 'C'])
})

it('makes a card of each top folder', () => {
  const items = itemsOf([
    title('Show', 1, [file('Show/1.mkv', { number: 1 }), file('Show/2.mkv', { number: 2 })]),
    title('v1', 0, [file('Mix/v1.mkv')]), title('v2', 0, [file('Deep/x/v2.mkv')]), title('loose', 0, [file('loose.mkv')]),
  ])
  expect(topFolders(items).map(f => [f.name, f.videos, f.folders, f.item?.name])).toEqual([
    ['Deep', 1, 1, undefined], ['Mix', 1, 0, undefined], ['Show', 2, 0, 'Show'],
  ])
})

it('gathers 3,000 files well within a frame or two', () => {
  const titles = Array.from({ length: 300 }, (_, i) => eps(`Show ${i}`, 1, 10))
  const t0 = performance.now()
  expect(itemsOf(titles)).toHaveLength(300)
  expect(performance.now() - t0).toBeLessThan(200)
})
