import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { TmdbMeta } from './api'
import { editList, entries, hydrateCollections, refKey, type CollectionEntry } from './collections'
import { byAge, goingShows, inOrder, onEach, panelAfter, ranked, savedShows, showKey, watchlistRows } from './libraryShows'
import { dismissMany, hydrateWatch, setWatched, undoable, watching, watchSnapshot, type WatchEntry } from './watchState'

const saved = (series: string, season: number, addedAt: number, over: Partial<CollectionEntry> = {}): CollectionEntry =>
  ({ series, season, label: series, poster_url: `${series}.jpg`, page_url: `u/${series}/${season}`, lang: 'vf', addedAt, ...over })

const seen = (series: string, season: number, number: number, over: Partial<WatchEntry> = {}): WatchEntry =>
  ({ series, season, number, title: '', poster_url: '', page_url: 'u', lang: 'vf', position: 300, duration: 1000, watched: false, updatedAt: 100, ...over })

const store = (...all: WatchEntry[]) => Object.fromEntries(all.map(e => [`${e.series}|S${e.season}|E${e.number}`, e]))
const names = (shows: { name: string }[]) => shows.map(s => s.name)

describe('one card per show', () => {
  it('goes on with the season watched last', () => {
    const shows = goingShows(watching(store(seen('Dark', 1, 3), seen('Dark', 2, 1, { updatedAt: 200 }), seen('Heat', 0, 1))))
    expect(shows.map(s => [s.series, s.season, s.kind, s.seasons.length])).toEqual([['Dark', 2, 'series', 2], ['Heat', 0, 'films', 1]])
  })

  it('keeps a film and a series of the same name apart, and calls YouTube a video', () => {
    expect(showKey(saved('Her', 0, 1))).not.toBe(showKey(saved('Her', 1, 1)))
    expect(goingShows(watching(store(seen('A talk', 0, 1, { source: 'youtube' }))))[0].kind).toBe('videos')
  })

  it('merges saved seasons', () => {
    const [show, ...rest] = savedShows([saved('Dark', 1, 1), saved('Dark', 2, 5)], {})
    expect(rest).toEqual([])
    expect(show.entries.map(e => e.season)).toEqual([2, 1])
  })
})

it('groups by when it was watched', () => {
  const now = new Date('2026-12-31T18:00').getTime(), day = 86_400_000
  const at = (days: number) => ({ updatedAt: now - days * day })
  const ages = byAge([at(0.1), at(1), at(8), at(40)], now)
  expect([ages.today.length, ages.week.length, ages.month.length, ages.older.length]).toEqual([1, 1, 1, 1])
})

describe('the Watchlist rows', () => {
  const list = [
    saved('Film', 0, 1), saved('Anime', 1, 2), saved('Series', 1, 3), saved('Begun', 1, 4),
    saved('Done', 1, 5), saved('Seen film', 0, 6), saved('Marked', 1, 7, { seenAt: 500 }), saved('Queued', 1, 8, { next: 0 }),
  ]
  const watch = store(
    seen('Begun', 1, 1),
    seen('Done', 1, 1, { watched: true, seasonEpisodes: 1 }),
    seen('Seen film', 0, 1, { watched: true }),
    seen('Marked', 1, 1, { updatedAt: 400 }),
  )
  const metas = new Map([[showKey(list[1]), { anime: true } as TmdbMeta]])

  it('puts each show where it belongs', () => {
    const rows = watchlistRows(savedShows(list, watch), metas)
    expect(Object.fromEntries(Object.entries(rows).map(([id, s]) => [id, names(s).sort()]))).toEqual({
      next: ['Queued'], film: ['Film'], anime: ['Anime'], series: ['Series'], began: ['Begun'], seen: ['Done', 'Marked', 'Seen film'],
    })
  })

  it('takes a mark back once it is watched again', () => {
    const again = { ...watch, ...store(seen('Marked', 1, 1, { updatedAt: 600 })) }
    expect(names(watchlistRows(savedShows(list, again), metas).began)).toContain('Marked')
  })

  it('counts an episode offered again from its start as not started', () => {
    expect(savedShows([saved('Reset', 1, 1)], store(seen('Reset', 1, 1, { position: 0 })))[0].state).toBe('new')
  })

  it('needs every saved season to be finished', () => {
    const show = savedShows([saved('Done', 1, 1), saved('Done', 2, 1)], watch)[0]
    expect(show.state).toBe('started')
  })
})

describe('changing the lists', () => {
  beforeEach(() => { vi.stubGlobal('fetch', vi.fn(async () => new Response('{}'))) })
  afterEach(() => { vi.unstubAllGlobals() })

  const fill = (...all: CollectionEntry[]) =>
    hydrateCollections({ watchlist: Object.fromEntries(all.map(e => [refKey(e), e])), favourites: {} })

  it('ranks shows, leaves the others without a rank, and undoes it', async () => {
    fill(saved('A', 1, 1), saved('B', 1, 2, { next: 0 }), saved('B', 2, 3, { next: 0 }), saved('C', 1, 4, { next: 1 }))
    const all = savedShows(entries('watchlist'), {})
    const of = (name: string) => all.find(s => s.name === name)!
    const ranks = () => Object.fromEntries(entries('watchlist').map(e => [refKey(e), e.next]))
    const back = await editList('watchlist', ranked([of('C'), of('A')], all, 'next'))
    expect(ranks()).toEqual({ 'A|S1': 1, 'B|S1': undefined, 'B|S2': undefined, 'C|S1': 0 })
    await editList('watchlist', back)
    expect(ranks()).toEqual({ 'A|S1': undefined, 'B|S1': 0, 'B|S2': 0, 'C|S1': 1 })
  })

  it('removes every season, and puts them back', async () => {
    fill(saved('B', 1, 2), saved('B', 2, 3))
    const before = entries('watchlist')
    const back = await editList('watchlist', onEach(savedShows(before, {}), null))
    expect(entries('watchlist')).toEqual([])
    await editList('watchlist', back)
    expect(entries('watchlist')).toEqual(before)
  })

  it('changes nothing when the server refuses', async () => {
    fill(saved('B', 1, 2))
    vi.stubGlobal('fetch', vi.fn(async () => new Response('', { status: 500 })))
    await expect(editList('watchlist', { 'B|S1': null })).rejects.toThrow()
    expect(entries('watchlist')).toHaveLength(1)
  })

  it('undoes what was removed from Watching, and what was marked as watched', async () => {
    const records = store(seen('Dark', 1, 3), seen('Heat', 0, 1))
    hydrateWatch(records)
    await (await undoable(() => dismissMany([{ series: 'Dark', season: 1 }])))()
    expect(watchSnapshot()).toEqual(records)
    const mark = () => setWatched({ number: 4, title: '', embed_urls: {}, series_name: 'Dark', season: 1, poster_url: '', page_url: 'u', lang: 'vf' }, true)
    await (await undoable(mark))()
    expect(watchSnapshot()).toEqual(records)
  })
})

describe('the favourites', () => {
  it('stand in their own order, new ones first', () => {
    const shows = savedShows([saved('One', 0, 1, { order: 1 }), saved('Zero', 0, 2, { order: 0 }), saved('New', 0, 3)], {})
    expect(names(inOrder(shows))).toEqual(['New', 'Zero', 'One'])
  })

  it('open under their own row', () => {
    // 5 columns: the first poster and 3 + 3 beside it, then rows of 5.
    expect(panelAfter(0, 20, 5)).toBe(7)
    expect(panelAfter(6, 20, 5)).toBe(7)
    expect(panelAfter(7, 20, 5)).toBe(12)
    expect(panelAfter(18, 20, 5)).toBe(20)
    expect(panelAfter(1, 3, 5)).toBe(3)
  })
})
