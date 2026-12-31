import { describe, expect, it, vi } from 'vitest'
import { minutesLeft, openWatching, relativeTime } from './rowItems'
import type { WatchingItem } from './watchState'

const DAY = 86_400_000
const NOW = 1_700_000_000_000

describe('relativeTime', () => {
  it('reads "today" for anything inside the last day', () => {
    expect(relativeTime(NOW, NOW)).toBe('today')
    expect(relativeTime(NOW - DAY / 2, NOW)).toBe('today')
  })

  it('names yesterday, then counts days inside the week', () => {
    expect(relativeTime(NOW - DAY, NOW)).toBe('yesterday')
    expect(relativeTime(NOW - 3 * DAY, NOW)).toBe('3 days ago')
  })

  it('switches to weeks, then months', () => {
    expect(relativeTime(NOW - 7 * DAY, NOW)).toBe('last week')
    expect(relativeTime(NOW - 21 * DAY, NOW)).toBe('3 weeks ago')
    expect(relativeTime(NOW - 90 * DAY, NOW)).toBe('3 months ago')
  })

  it('does not report a negative age for a clock skewed forward', () => {
    expect(relativeTime(NOW + DAY, NOW)).toBe('today')
  })
})

describe('minutesLeft', () => {
  it('rounds the remaining time to whole minutes', () => {
    expect(minutesLeft(600, 1320)).toBe('12 min left')
  })

  it('never goes negative when position overshoots duration', () => {
    expect(minutesLeft(1400, 1320)).toBe('0 min left')
  })
})

describe('openWatching', () => {
  const item = (over: Partial<WatchingItem>) => ({
    series: 'Clips', season: 1, poster_url: '', page_url: 'folder:nas|Clips', lang: 'vf', source: 'folder',
    resume: { number: 2, title: '', position: 0, duration: 0 }, isNextUp: false, watchedCount: 0, updatedAt: 1, ...over,
  }) as WatchingItem
  const askedOf = (i: WatchingItem) => {
    const open = vi.fn()
    openWatching(open)(i)
    return open.mock.calls[0][3]
  }

  it('opens a folder at its file, whose number may have moved', () => {
    expect(askedOf(item({ file_key: 'file|nas|Clips/b.mkv' }))).toEqual({ f: 'Clips/b.mkv', after: undefined })
    expect(askedOf(item({ isNextUp: true, after_key: 'file|nas|Clips/a.mkv' }))).toEqual({ f: undefined, after: 'Clips/a.mkv' })
  })

  it('opens any other title by its number', () => {
    expect(askedOf(item({ source: 'web', file_key: 'file|nas|Clips/b.mkv' }))).toEqual({})
  })
})
