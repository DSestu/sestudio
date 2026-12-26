import { describe, expect, it } from 'vitest'
import type { DownloadItem, DownloadJob } from './api'
import { keyOf, makes, paint, pickWords, quickOf, resolvePick, runOf, toggleSeason, type TrackSeason } from './downloadPicks'

const item = (season: number, n: number) =>
  ({ season, episode_name: `S0${season}E0${n} - Episode ${n}.mp4` }) as DownloadItem
/** *n* episodes; those in *disk* are on it, those in *none* have nothing to download. */
const season = (s: number, n: number, disk: number[] = [], none: number[] = []): TrackSeason => ({
  season: s, name: `Season ${s}`, short: `S${s}`, status: 'ok',
  episodes: Array.from({ length: n }, (_, i) => ({
    key: keyOf(s, i + 1), number: i + 1, title: `Episode ${i + 1}`,
    item: none.includes(i + 1) ? null : item(s, i + 1), onDisk: disk.includes(i + 1),
  })),
})
const show = [season(1, 4, [1, 2]), season(2, 4), season(3, 4, [], [4])]
const at = { season: 2, number: 3 }
const onDisk = (e: { onDisk: boolean }) => e.onDisk
const never = () => false
const words = (keys: string[], seasons = show) => pickWords(new Set(keys), seasons, 'episode')

describe('quick picks', () => {
  const pick = (q: 'one' | 'from' | 'season' | 'all', skip = onDisk as typeof never) => [...resolvePick(q, show, at, skip)]
  it('take this one, from here, the season, or everything', () => {
    expect(pick('one')).toEqual(['2:3'])
    expect(pick('from')).toEqual(['2:3', '2:4'])
    expect(pick('season')).toEqual(['2:1', '2:2', '2:3', '2:4'])
    expect(pick('all')).toEqual(['1:3', '1:4', '2:1', '2:2', '2:3', '2:4', '3:1', '3:2', '3:3'])
  })
  it('leave out what is on disk, unless a copy of it is wanted or it is all there is', () => {
    expect(pick('all', never)).toHaveLength(11)
    expect([...resolvePick('season', [season(2, 2, [1, 2])], at, onDisk)]).toEqual(['2:1', '2:2'])
    expect([...resolvePick('all', [season(1, 1, [1]), season(2, 2, [1])], at, onDisk)]).toEqual(['2:2'])
  })
  it('light up when the same is picked by hand', () => {
    const lit = (keys: string[]) => quickOf(new Set(keys), new Set(keys), ['one', 'from', 'season', 'all'], show, at, onDisk)
    expect(lit(['2:3', '2:4'])).toBe('from')
    expect(lit(['2:1'])).toBeNull()
    expect(lit([])).toBeNull()
  })
})

it('forgets picks that are gone, as after a change of language', () => {
  expect([...resolvePick(new Set(['2:1', '3:4', '9:1']), show, at, never)]).toEqual(['2:1'])
})

it('picks a whole season by its label, then clears it', () => {
  const some = toggleSeason(new Set(['1:1', '2:1']), show[0], onDisk)
  expect([...some].sort()).toEqual(['1:3', '1:4', '2:1'])
  expect([...toggleSeason(some, show[0], onDisk)]).toEqual(['2:1'])
})

it('drags over a track either way, past what cannot be picked', () => {
  expect([...paint(new Set(['1:1']), show[2].episodes, 3, 1, true)]).toEqual(['1:1', '3:2', '3:3'])
  expect([...paint(new Set(['3:1', '3:2']), show[2].episodes, 1, 3, false)]).toEqual(['3:1'])
})

describe('what is picked, in words', () => {
  it('names a season, a run, one, some, or several seasons', () => {
    expect(words(['2:1', '2:2', '2:3', '2:4'])).toEqual({ title: 'Season 2', count: '4 episodes' })
    expect(words(['2:2', '2:3'])).toEqual({ title: 'Season 2, episodes 2 to 3', count: '2 episodes' })
    expect(words(['2:2'])).toEqual({ title: 'Season 2, episode 2', count: '1 episode' })
    expect(words(['2:1', '2:3'])).toEqual({ title: 'Season 2', count: '2 of 4 episodes' })
    expect(words(['1:3', '2:3'])).toEqual({ title: '2 seasons', count: '2 episodes' })
    expect(words([])).toEqual({ title: 'Nothing picked', count: 'Pick an episode' })
  })
  it('counts a season as whole without what is on disk or missing', () => {
    expect(words(['1:3', '1:4']).title).toBe('Season 1')
    expect(words(['3:1', '3:2', '3:3']).title).toBe('Season 3')
    expect(words([...resolvePick('all', show, at, onDisk)])).toEqual({ title: 'All 3 seasons', count: '9 episodes' })
  })
})

describe('downloads under way', () => {
  const job = (id: string, status: DownloadJob['status'], progress = 0) => ({ id, status, progress }) as DownloadJob
  it('are counted over all of them', () => {
    const run = runOf([job('a', 'done', 100), job('b', 'downloading', 50), job('c', 'failed'), job('d', 'queued'), job('x', 'queued')], ['a', 'b', 'c', 'd'])
    expect(run).toMatchObject({ total: 4, done: 1, failed: 1, progress: 0.625 })
    expect(run?.active.map(j => j.id)).toEqual(['b', 'd'])
    expect(runOf([job('x', 'queued')], [])).toBeNull()
  })
  it('are matched to their episode, improved or not', () => {
    const of = (episode_name: string, s = 2) => ({ episode_name, season: s }) as DownloadJob
    expect(makes(of('S02E01 - Episode 1.mp4'), item(2, 1))).toBe(true)
    expect(makes(of('S02E01 - Episode 1 (60 fps AI, 720p).mkv'), item(2, 1))).toBe(true)
    expect(makes(of('S02E01 - Episode 10.mp4'), item(2, 1))).toBe(false)
    expect(makes(of('S02E01 - Episode 1.mp4', 3), item(2, 1))).toBe(false)
  })
})
