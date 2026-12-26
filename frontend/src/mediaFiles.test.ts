import { describe, expect, it } from 'vitest'
import type { DownloadedFile, DownloadedTitle } from './api'
import { buildFolders, folderAt } from './downloadedFolders'
import { chooseSort, fileRow, rowsFound, rowsIn, sortRows, unknownRows, type FileSort, type Reading, type SortBy } from './mediaFiles'
import { itemsOf } from './mediaItems'
import type { WatchEntry } from './watchState'

const file = (rel: string, over: Partial<DownloadedFile> = {}): DownloadedFile =>
  ({ path: rel, rel, storage: 'local', number: 0, title: rel.split('/').pop()!.replace(/\.\w+$/, ''), lang: 'vf', size: 10, mtime: 1, ...over })
const title = (series: string, season: number, files: DownloadedFile[], over: Partial<DownloadedTitle> = {}): DownloadedTitle => ({
  key: `${series}|S${season}`, kind: season ? 'show' : 'film', series, season, is_film: !season, folder: '', poster_url: '',
  page_url: '', source: '', langs: ['vf'], files, size: 0, mtime: 0, show: series, ...over,
})
const read = (titles: DownloadedTitle[], watched: Record<string, WatchEntry> = {}): Reading => ({
  itemOf: new Map(itemsOf(titles).flatMap(i => i.files.map(f => [f.path, i] as const))), watched, secondsOf: f => f.duration,
})
const seen = (path: string, updatedAt: number, watched = true): Record<string, WatchEntry> => ({
  [`file|local|${path}`]: { series: '', season: 0, number: 0, title: '', poster_url: '', page_url: '', lang: '', position: 1, duration: 9, watched, updatedAt },
})

const titles = [
  title('Saga', 1, [2, 10, 1].map(n => file(`Saga/${n}.mkv`, { number: n, size: n, mtime: n, duration: n * 60 }))),
  title('Alpha', 0, [file('Films/alpha.mkv', { size: 500, mtime: 50 })]),
  title('Beta', 0, [file('Films/beta.2001.mkv', { size: 300, mtime: 70, duration: 5400 })]),
  title('Loose', 0, [file('loose.mkv', { size: 5, mtime: 90, duration: 60 })]),
]
const watched = { ...seen('Saga/1.mkv', 100), ...seen('Saga/2.mkv', 200, false), ...seen('Films/beta.2001.mkv', 50) }
const root = buildFolders(titles)
const reading = read(titles, watched)
const order = (by: SortBy, flip = false, at: string[] = []) =>
  sortRows(rowsIn(folderAt(root, at)!, reading), { by, flip }).map(r => r.name)

describe('sorting files', () => {
  it('keeps folders above files, both in the same order', () => {
    expect(order('name')).toEqual(['Films', 'Saga', 'Loose'])
    expect(order('name', true)).toEqual(['Saga', 'Films', 'Loose'])
    expect(order('size')).toEqual(['Films', 'Saga', 'Loose'])
    expect(order('added', true)).toEqual(['Saga', 'Films', 'Loose'])
  })
  it('counts everything in a folder', () => {
    const [films, saga] = sortRows(rowsIn(root, reading), { by: 'name', flip: false })
    expect([films.size, films.mtime, films.length, films.done, films.watchedAt, films.detail]).toEqual([800, 70, 5400, 1, 50, '2 films'])
    expect([saga.size, saga.length, saga.done, saga.watchedAt, saga.detail, saga.item?.name]).toEqual([13, 780, 1, 200, '3 episodes', 'Saga'])
  })
  it('puts episode 2 before 10', () => {
    expect(order('name', false, ['Saga'])).toEqual(['S1 E1', 'S1 E2', 'S1 E10'])
    expect(order('length', false, ['Saga'])).toEqual(['S1 E10', 'S1 E2', 'S1 E1'])
  })
  it('puts what has no value last, both ways round', () => {
    expect(order('length', false, ['Films'])).toEqual(['Beta', 'Alpha'])
    expect(order('length', true, ['Films'])).toEqual(['Beta', 'Alpha'])
    // Watched longest ago first: what can go.
    expect(order('watched', false, ['Saga'])).toEqual(['S1 E1', 'S1 E2', 'S1 E10'])
    expect(order('watched', true, ['Saga'])).toEqual(['S1 E2', 'S1 E1', 'S1 E10'])
  })
  it('reverses when chosen again', () => {
    const size: FileSort = chooseSort({ by: 'name', flip: true }, 'size')
    expect(size).toEqual({ by: 'size', flip: false })
    expect(chooseSort(chooseSort(size, 'size'), 'size')).toEqual(size)
  })
  it('orders 3,000 files in under 100 ms', () => {
    const many = title('Big', 1, Array.from({ length: 3000 }, (_, i) => file(`Big/${i}.mkv`, { number: i + 1, size: (i * 7919) % 3001 })))
    const rows = rowsIn(folderAt(buildFolders([many]), ['Big'])!, read([many]))
    const start = performance.now()
    for (const by of ['name', 'size'] as const) sortRows(rows, { by, flip: false })
    expect((performance.now() - start) / 2).toBeLessThan(100)
  })
})

it('finds folders and files under the open one, by title or file name', () => {
  expect(rowsFound(root, reading, 'SAGA').map(r => r.name)).toEqual(['Saga', 'Saga · S1 E2', 'Saga · S1 E10', 'Saga · S1 E1'])
  expect(rowsFound(root, reading, '2001').map(r => r.name)).toEqual(['Beta'])
  expect(rowsFound(folderAt(root, ['Films'])!, reading, 'saga')).toEqual([])
})

it('lists what TMDB did not name, once each, and nothing private', () => {
  const meta = { id: 1, kind: 'movie' as const, title: 'Alpha', original: '', year: 1, poster: '', rating: 0, genres: [] }
  const all = [titles[0], { ...titles[1], meta }, { ...titles[2], private: true }, titles[3]]
  expect(unknownRows(itemsOf(all), read(all)).map(r => [r.name, r.folder])).toEqual([['Loose', undefined], ['Saga', 'Saga']])
})

it('names a file by its film, or its episode', () => {
  const show = title('Saga', 2, [file('S/x.mkv', { number: 3, title: 'The End' })])
  const copy = { title: show, file: show.files[0] }
  expect(fileRow(copy, read([show]), false).name).toBe('S2 E3 · The End')
  expect(fileRow(copy, read([show]), true).name).toBe('Saga · S2 E3')
})
