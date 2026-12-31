import { expect, it, vi } from 'vitest'

const kept = new Map<string, string>()
vi.stubGlobal('localStorage', { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, s: string) => kept.set(k, s) })
const { visitStart } = await import('./creatorsFeed')

const HOUR = 3600, DAY = 86400, NOW = 1_800_000_000

it('keeps what is new while the pages are gone through, and starts again after four hours', () => {
  // Before any visit: the last three days.
  expect(visitStart(NOW)).toBe(NOW - 3 * DAY)
  // A channel opened, or a long video watched, then back.
  expect(visitStart(NOW + HOUR)).toBe(NOW - 3 * DAY)
  expect(visitStart(NOW + 4 * HOUR)).toBe(NOW - 3 * DAY)
  // The next morning: new since the page was last seen.
  expect(visitStart(NOW + 14 * HOUR)).toBe(NOW + 4 * HOUR)
})
