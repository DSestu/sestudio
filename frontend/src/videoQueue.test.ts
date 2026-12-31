import { expect, it, vi } from 'vitest'
import type { VideoInfo } from './api'
import { dropAdded, openList, playNext, setOpenList, useAdded } from './videoQueue'

vi.mock('react', () => ({ useSyncExternalStore: (_: unknown, get: () => unknown) => get() }))
const kept = new Map<string, string>()
vi.stubGlobal('sessionStorage', { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, s: string) => kept.set(k, s) })

const v = (id: string) => ({ page_url: `https://www.youtube.com/watch?v=${id.repeat(11)}`, title: id } as VideoInfo)
const useTitles = () => useAdded().map(a => a.title)

it('plays the last added first, each once, until it plays', () => {
  playNext(v('a'))
  playNext(v('b'))
  playNext(v('a'))
  expect(useTitles()).toEqual(['a', 'b'])
  dropAdded(`https://youtu.be/${'a'.repeat(11)}`)
  expect(useTitles()).toEqual(['b'])
})

it('remembers the playlist a video was opened from', () => {
  expect(openList()).toBeNull()
  setOpenList({ name: 'REACT', videos: [v('a')] })
  expect(openList()?.videos[0].title).toBe('a')
})
