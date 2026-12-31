import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('./downloadedLibrary', async original => ({
  ...await original<typeof import('./downloadedLibrary')>(),
  downloadedSnapshot: vi.fn(() => []),
  refreshDownloadedLibrary: vi.fn(() => Promise.resolve()),
}))
import { folderPageUrl, type DownloadedFile, type DownloadedTitle, type FolderOrder } from './api'
import { downloadedSnapshot } from './downloadedLibrary'
import { folderSeason } from './folderOrder'

// The server lists by file name: a, b, c.
const names = ['a.mkv', 'b.mkv', 'c.mkv']
const season = {
  season: 1, is_film: false, available_langs: [], source: 'downloaded',
  episodes: names.map((filename, i) => ({
    number: i + 1, title: filename[0], filename, providers: [], embed_urls: {}, path: `Clips/${filename}`, storage: 'nas',
  })),
}
const browsed = names.map((name, i) => ({ name, path: `Clips/${name}`, mtime: [2, 3, 1][i], size: [10, 30, 20][i] }))
const answers: Record<string, unknown> = {}
const asked = vi.fn()

beforeEach(() => {
  vi.mocked(downloadedSnapshot).mockReturnValue([])
  asked.mockReset()
  Object.assign(answers, {
    'folder-season': season,
    browse: { folders: [], files: browsed },
    lengths: { total: 3, lengths: { 'Clips/a.mkv': 60, 'Clips/c.mkv': 90 } },
  })
  vi.stubGlobal('fetch', vi.fn((url: string) => {
    const what = Object.keys(answers).find(k => url.includes(`/${k}?`))!
    asked(what)
    return Promise.resolve(new Response(JSON.stringify(answers[what]), { status: 200 }))
  }))
})
afterEach(() => vi.unstubAllGlobals())

const played = async (order?: FolderOrder) => {
  const { episodes } = await folderSeason(folderPageUrl('nas', 'Clips', order), 'vf')
  expect(episodes.map(e => e.number)).toEqual([1, 2, 3])
  return episodes.map(e => e.filename[0]).join('')
}

describe('a folder plays in the order it was listed in', () => {
  it('as the server lists it when no order was picked', async () => {
    expect(await played()).toBe('abc')
    expect(asked.mock.calls).toEqual([['folder-season']])
  })

  it('by date, size and name, both ways round', async () => {
    expect(await played({ by: 'added', flip: false })).toBe('bac')
    expect(await played({ by: 'added', flip: true })).toBe('cab')
    expect(await played({ by: 'size', flip: false })).toBe('bca')
    expect(await played({ by: 'name', flip: true })).toBe('cba')
  })

  it('by length, what is not read yet last', async () => {
    expect(await played({ by: 'length', flip: false })).toBe('cab')
  })

  it('by name while the storage cannot say more', async () => {
    answers.browse = undefined
    expect(await played({ by: 'added', flip: false })).toBe('abc')
  })

  it('from the library alone when it knows the files, by the names Media shows', async () => {
    const film = (name: string, file: string): DownloadedTitle => ({
      key: name, kind: 'film', series: name, season: 0, is_film: true, folder: '', poster_url: '', page_url: '', source: '',
      langs: [], size: 0, mtime: 0, show: name,
      files: [{ path: `nas:Clips/${file}`, rel: `Clips/${file}`, storage: 'nas', number: 0, title: file, lang: '', size: 1, mtime: 1 } as DownloadedFile],
    })
    vi.mocked(downloadedSnapshot).mockReturnValue([film('Zulu', 'a.mkv'), film('Alpha', 'b.mkv'), film('Mike', 'c.mkv')])
    expect(await played({ by: 'name', flip: false })).toBe('bca')
    expect(asked.mock.calls).toEqual([['folder-season']])
  })
})
