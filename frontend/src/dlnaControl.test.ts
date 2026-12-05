import { afterEach, expect, it, vi } from 'vitest'
import { refreshDlna } from './dlnaControl'

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

it('with no cast, keeps looking every 15 s so a cast started elsewhere shows up', async () => {
  vi.useFakeTimers()
  vi.stubGlobal('window', globalThis)
  vi.stubGlobal('document', { hidden: false })
  const fetch = vi.fn(async () => ({ json: async () => ({ connected: false }) }))
  vi.stubGlobal('fetch', fetch)

  await refreshDlna()
  expect(fetch).toHaveBeenCalledTimes(1)
  await vi.advanceTimersByTimeAsync(15000)
  expect(fetch).toHaveBeenCalledTimes(2)
})
