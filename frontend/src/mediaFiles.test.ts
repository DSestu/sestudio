import { describe, expect, it } from 'vitest'
import type { DownloadedFile, DownloadedTitle } from './api'
import { buildFolders, folderAt } from './downloadedFolders'
import { asPosters, chooseSort, extraRows, fileRow, rowsFound, rowsIn, sortRows, unknownRows, whatGoes, type FileSort, type Reading, type SortBy } from './mediaFiles'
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

describe('extra versions', () => {
  const twice = [
    title('Saga', 1, [
      file('Saga/1.small.mkv', { number: 1, size: 20, duration: 1440 }),
      file('Saga/1.large.mkv', { number: 1, size: 90, duration: 1450 }),
      // Numbered alike by mistake: another length, so another thing.
      file('Saga/1.other.mkv', { number: 1, size: 70, duration: 5000 }),
      file('Saga/2.a.mkv', { number: 2, size: 200, duration: 1440 }),
      file('Saga/2.b.mkv', { number: 2, size: 100 }),
    ]),
    title('Alpha', 0, [file('alpha.fr.mkv', { size: 300, duration: 6000 }), file('alpha.en.mkv', { size: 250, duration: 6010 })]),
  ]
  const { rows, extra } = extraRows(itemsOf(twice), read(twice), { by: 'size', flip: false })
  it('keeps the versions of one thing together, the most room first', () => {
    expect(rows.map(r => r.copies[0].file.path)).toEqual(['alpha.fr.mkv', 'alpha.en.mkv', 'Saga/1.large.mkv', 'Saga/1.small.mkv'])
  })
  it('says where they are when their files are called the same', () => {
    const same = [title('Alpha', 0, [file('A/x.mkv', { duration: 60 }), file('B/x.mkv', { duration: 60, storage: 'nas' })])]
    expect(extraRows(itemsOf(same), read(same), { by: 'name', flip: false }, id => id.toUpperCase()).rows.map(r => r.detail))
      .toEqual(['LOCAL · A · x.mkv', 'NAS · B · x.mkv'])
  })
  it('counts what is past the largest of each, and leaves out a length nobody knows', () => {
    expect(extra).toBe(250 + 20)
  })
})

describe('what deleting takes away', () => {
  const lib = [
    title('Saga', 1, [
      file('Saga/1.a.mkv', { number: 1, size: 5 }), file('Saga/1.b.mkv', { number: 1, size: 6 }), file('Saga/2.mkv', { number: 2, size: 7 }),
    ]),
    title('Alpha', 0, [file('alpha.fr.mkv', { size: 300 }), file('alpha.en.mkv', { size: 250 })]),
  ]
  const items = itemsOf(lib)
  const files = lib.flatMap(t => t.files)
  const going = (paths: string[], seenFiles = {}) => whatGoes(files.filter(f => paths.includes(f.path)), items, seenFiles)
  it('says a line per title, the largest first, with what is not watched yet', () => {
    const lines = going(['Saga/1.a.mkv', 'Saga/2.mkv', 'alpha.fr.mkv'], seen('Saga/2.mkv', 5))
    expect(lines.map(l => [l.name, l.says, l.size])).toEqual([['Alpha', 'alpha.fr.mkv · Not watched yet', 300], ['Saga', '2 files · 1 of 2 watched', 12]])
    expect(lines.every(l => !l.warns)).toBe(true)
  })
  it('warns when no version of an episode or a film is left', () => {
    expect(going(['Saga/1.a.mkv', 'Saga/1.b.mkv'])[0].warns).toBe('No version is left of 1 episode')
    expect(going(['alpha.fr.mkv', 'alpha.en.mkv'])[0].warns).toBe('No version of it is left')
    // A show that goes as a whole is what was asked.
    expect(going(['Saga/1.a.mkv', 'Saga/1.b.mkv', 'Saga/2.mkv'])[0].warns).toBeUndefined()
  })
  it('names a file of a folder that is never scanned', () => {
    expect(whatGoes([file('x/clip.mp4')], [], {})).toMatchObject([{ name: 'clip', says: 'Not watched yet' }])
  })
})

describe('cards', () => {
  const film = (name: string, poster = '', over: Partial<DownloadedTitle> = {}) => title(name, 0, [file(`${over.folder ?? 'In'}/${name}.mkv`)], { poster_url: poster, ...over })
  const cardOf = (lib: DownloadedTitle[]) => rowsIn(buildFolders(lib), read(lib))[0].pictures
  it('shows the posters of three titles in name order, then frames of the others', () => {
    expect(cardOf(['d', 'a', 'c', 'b'].map(n => film(n, `${n}.jpg`)))).toEqual([{ poster: 'a.jpg' }, { poster: 'b.jpg' }, { poster: 'c.jpg' }])
    expect(cardOf([film('b', 'b.jpg'), film('a'), film('c')])).toEqual([{ poster: 'b.jpg' }, { path: 'In/a.mkv' }, { path: 'In/c.mkv' }])
  })
  it('shows one title by its poster and a single frame, or by three frames', () => {
    const saga = (poster: string) => [title('Saga', 1, [1, 2, 3, 4].map(n => file(`Saga/${n}.mkv`, { number: n })), { poster_url: poster })]
    expect(cardOf(saga('s.jpg'))).toEqual([{ poster: 's.jpg' }, { path: 'Saga/1.mkv' }])
    expect(cardOf(saga(''))).toHaveLength(3)
  })
  it('shows a private folder by its frames only', () => {
    const lib = [film('a', 'a.jpg', { private: true } as Partial<DownloadedTitle>)]
    expect(cardOf(lib)).toEqual([{ path: 'In/a.mkv' }])
  })
  it('stands files as posters when most are films and one has a poster', () => {
    const rows = (lib: DownloadedTitle[]) => rowsIn(buildFolders(lib).folders.get('In')!, read(lib))
    const episodes = title('Saga', 1, [1, 2].map(n => file(`In/${n}.mkv`, { number: n })), { poster_url: 's.jpg' })
    expect(asPosters(rows([film('a', 'a.jpg'), film('b'), film('c')]))).toBe(true)
    expect(asPosters(rows([film('a', 'a.jpg'), film('b'), episodes]))).toBe(false)
    expect(asPosters(rows([film('a'), film('b')]))).toBe(false)
  })
})
