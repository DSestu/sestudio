import { expect, it, vi } from 'vitest'

it('a TV is shown the choices it is sent, also those that come from the server late', async () => {
  vi.stubGlobal('window', { setTimeout: () => 0, clearTimeout: () => {} })
  const seen: number[] = []
  let read = () => 0
  vi.doMock('react', () => ({
    useSyncExternalStore: (subscribe: (l: () => void) => void, get: () => number) => {
      read = get
      subscribe(() => seen.push(get()))
      return get()
    },
  }))
  const { setTvQuality, useTvQuality } = await import('./browserFps')
  const { hydratePlayerPrefs, loadPlayerPrefs } = await import('./playerPrefs')
  expect(useTvQuality()).toBe(0)
  hydratePlayerPrefs({ ...loadPlayerPrefs(), tvQuality: 720 })
  setTvQuality(480)
  expect(seen).toEqual([720, 480])
  expect(read()).toBe(loadPlayerPrefs().tvQuality)
})

it('a speed is told to who shows it, and never saved', async () => {
  const { setBrowserSpeed, useBrowserSpeed } = await import('./browserFps')
  const { loadPlayerPrefs } = await import('./playerPrefs')
  const before = JSON.stringify(loadPlayerPrefs())
  setBrowserSpeed(0.25)
  expect(useBrowserSpeed()).toBe(0.25)
  expect(JSON.stringify(loadPlayerPrefs())).toBe(before)
  setBrowserSpeed(1)
})
