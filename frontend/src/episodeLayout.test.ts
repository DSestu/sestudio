import { beforeEach, describe, expect, it } from 'vitest'
import { episodeSource, readEpisodeLayout, setEpisodeLayout } from './episodeLayout'
import { mistRuns } from './components/watch/mist'

beforeEach(() => localStorage.clear())

describe('the kept layout', () => {
  it('is the plain list until one is chosen', () => expect(readEpisodeLayout()).toBe('list'))
  it('is the one chosen', () => {
    setEpisodeLayout('grid')
    expect(readEpisodeLayout()).toBe('grid')
  })
  it('is the plain list when the kept value means nothing', () => {
    localStorage.setItem('sestudio.episodeLayout.v1', 'wall')
    expect(readEpisodeLayout()).toBe('list')
  })
})

describe('an episode picture', () => {
  const still = 'https://image.tmdb.org/t/p/w500/a.jpg'
  it('is its file when it is on disk, whatever TMDB has', () => {
    expect(episodeSource({ path: 'a.mp4' }, still)).toEqual({ path: 'a.mp4' })
  })
  it("is TMDB's when it is online", () => expect(episodeSource(undefined, still)).toEqual({ still }))
  it('is the artwork for a sound file or when TMDB has none', () => {
    expect(episodeSource({ path: 'a.mp3', kind: 'audio' }, still)).toBeNull()
    expect(episodeSource(undefined, undefined)).toBeNull()
  })
})

it('puts a mist of its own round each picture of a grid', () => {
  const grid: [number, number, number, number][] = [[0, 0, 180, 100], [188, 0, 180, 100], [0, 104, 180, 100]]
  expect(mistRuns(grid)).toEqual(grid)
})
