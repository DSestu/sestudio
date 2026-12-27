import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { keepTop } from './usePlace'

let page: EventTarget & { scrollY: number; history: { state: unknown; replaceState: (s: unknown) => void }; scrollTo: (x: number, y: number) => void }

beforeEach(() => {
  page = Object.assign(new EventTarget(), {
    scrollY: 0,
    history: { state: null as unknown, replaceState(s: unknown) { this.state = s } },
    scrollTo(_x: number, y: number) { page.scrollY = y },
  })
  vi.stubGlobal('window', page)
})
afterEach(() => vi.unstubAllGlobals())

const scroll = (y: number) => { page.scrollY = y; page.dispatchEvent(new Event('scroll')) }

it('finds a place as far down as it was left, on Back', () => {
  const stop = keepTop('films')
  scroll(2500)
  const left = page.history.state
  // The player's page, where the browser scrolls before this one has gone.
  page.history.state = null
  scroll(0)
  stop()
  page.history.state = left
  keepTop('films')
  expect(page.scrollY).toBe(2500)
})

it('starts at the top when the same place is opened anew', () => {
  const stop = keepTop('shows')
  scroll(2500)
  stop()
  page.history.state = { __seen: 'elsewhere' }
  scroll(0)
  keepTop('shows')
  expect(page.scrollY).toBe(0)
  // And that visit is the one remembered.
  page.scrollY = 40
  keepTop('shows')
  expect(page.scrollY).toBe(0)
})
