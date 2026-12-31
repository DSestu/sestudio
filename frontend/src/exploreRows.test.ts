import { expect, it, vi } from 'vitest'
import type { VideoInfo } from './api'
import { useDistinct } from './exploreRows'

const url = (id: string) => `https://www.youtube.com/watch?v=${id.repeat(11)}`
vi.mock('./creatorsPrefs', () => ({ useHiddenVideos: () => [`https://youtu.be/${'h'.repeat(11)}`] }))

const row = (id: string, ids: string[] | null) => ({ id, title: id, videos: ids && ids.map(i => ({ page_url: url(i) } as VideoInfo)), onSeeAll: () => {} })

it('keeps a video in the first row that has it, and none that is hidden or playing', () => {
  const rows = useDistinct([row('one', ['a', 'h', 'b']), row('waiting', null), row('two', ['b', 'p', 'c'])], url('p'))
  expect(rows.map(r => r.videos?.map(v => v.page_url) ?? null)).toEqual([[url('a'), url('b')], null, [url('c')]])
})
