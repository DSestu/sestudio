import { beforeEach, expect, it, vi } from 'vitest'
import type { DownloadedTitle } from './api'
import type { WatchEntry } from './watchState'

const held: { titles: Partial<DownloadedTitle>[]; watch: Record<string, Partial<WatchEntry>> } = { titles: [], watch: {} }
vi.mock('./downloadedLibrary', () => ({ downloadedSnapshot: () => held.titles, sanitizeName: (n: string) => n.replace(':', '-') }))
vi.mock('./watchState', () => ({ watchSnapshot: () => held.watch }))
const enrichTitle = vi.fn(async (_title: string, _year?: number, _isFilm?: boolean) => null)
vi.mock('./api', () => ({ enrichTitle: (...a: [string]) => enrichTitle(...a) }))

import { lookupTmdb } from './useTmdb'

beforeEach(() => {
  held.titles = [
    { series: 'Zebra', private: true },
    { series: 'Heist', private: true }, { series: 'Heist' },
    { series: 'A- B', private: true },
  ]
  held.watch = { 'file|p|x': { series: 'Folder played', private: true } }
  enrichTitle.mockClear()
})

it.each(['Zebra', 'A: B', 'Folder played'])('never asks TMDB about %s, known from a private storage only', async name => {
  expect(await lookupTmdb(name, 0, true)).toBeNull()
  expect(enrichTitle).not.toHaveBeenCalled()
})

it.each(['Heist', 'Unknown'])('asks about %s, which is public too', async name => {
  await lookupTmdb(name, 0, true)
  expect(enrichTitle).toHaveBeenCalledOnce()
})
