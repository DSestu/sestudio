import { expect, it, vi } from 'vitest'
import type { VideoInfo } from './api'
import { mix, useDistinct, type Group } from './exploreRows'

const url = (id: string) => `https://www.youtube.com/watch?v=${id.repeat(11)}`
vi.mock('./creatorsPrefs', () => ({ useHiddenVideos: () => [`https://youtu.be/${'h'.repeat(11)}`] }))

const row = (id: string, ids: string[] | null) => ({ id, title: id, videos: ids && ids.map(i => ({ page_url: url(i) } as VideoInfo)), onSeeAll: () => {} })

it('keeps a video in the first row that has it, and none that is hidden or playing', () => {
  const rows = useDistinct([row('one', ['a', 'h', 'b']), row('waiting', null), row('two', ['b', 'p', 'c'])], url('p'))
  expect(rows.map(r => r.videos?.map(v => v.page_url) ?? null)).toEqual([[url('a'), url('b')], null, [url('c')]])
})

it('mixes the groups one video at a time, keeping the places of one that loads', () => {
  const group = (id: string, ids: string[] | null) => ({ ...row(id, ids), label: id, tone: 'like' }) as Group
  const mixed = mix([group('one', ['a', 'b', 'c']), group('empty', []), group('two', ['d'])])
  expect(mixed.map(m => [m.group.id, m.video?.page_url])).toEqual([['one', url('a')], ['two', url('d')], ['one', url('b')], ['one', url('c')]])

  const loading = mix([group('one', ['a']), group('two', null)])
  expect(loading.slice(0, 3).map(m => [m.group.id, m.video?.page_url ?? null])).toEqual([['one', url('a')], ['two', null], ['two', null]])
  expect(new Set(loading.map(m => m.key)).size).toBe(loading.length)
})
