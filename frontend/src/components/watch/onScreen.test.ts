import { expect, it } from 'vitest'
import type { StreamSource } from '../../api'
import { isOnScreen } from './onScreen'

const source = (url: string) => ({ url, kind: 'mp4', provider: 'x', subtitles: [] }) as unknown as StreamSource
const a = source('a')

it('the video before is not the next episode\'s while that one\'s source is looked for', () => {
  const shown = { key: 'A', source: a }
  expect(isOnScreen(shown, 'A', a)).toBe(true)
  // B was picked: no source yet, then its own, not loaded yet.
  expect(isOnScreen(shown, 'B', null)).toBe(false)
  expect(isOnScreen(shown, 'B', source('b'))).toBe(false)
})

it('another source of the same episode is, and so is an episode whose key changed', () => {
  expect(isOnScreen({ key: 'A', source: a }, 'A', null)).toBe(true)
  expect(isOnScreen({ key: 'A', source: a }, 'A renamed', a)).toBe(true)
  expect(isOnScreen(null, 'A', null)).toBe(false)
})
