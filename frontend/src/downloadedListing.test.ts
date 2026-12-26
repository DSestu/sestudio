import { afterEach, beforeEach, expect, it, vi } from 'vitest'

// The store alone, without a renderer: the first hook called is the one component mounted.
vi.mock('react', () => {
  let mounted = false
  return {
    useSyncExternalStore: (subscribe: (l: () => void) => void, get: () => unknown) => {
      if (!mounted) { mounted = true; subscribe(() => {}) }
      return get()
    },
  }
})
vi.mock('./privateMode', () => ({ onOpen: () => {} }))

const answer = (titles: object[], listing: string) =>
  new Response(JSON.stringify(titles), { headers: { 'X-Listing': listing } })

beforeEach(() => { vi.useFakeTimers(); vi.stubGlobal('window', { addEventListener: () => {} }) })
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals() })

it('asks again while the disk is read, and says empty only once it has been', async () => {
  const f = vi.fn()
    .mockResolvedValueOnce(answer([], 'checking'))
    .mockResolvedValueOnce(answer([{ key: 'a', files: [] }], 'checking'))
    .mockResolvedValueOnce(answer([{ key: 'a', files: [] }], 'fresh'))
    .mockRejectedValue(new Error('not asked a fourth time'))
  vi.stubGlobal('fetch', f)
  const lib = await import('./downloadedLibrary')
  lib.useDownloadedLibrary() // mounts: the first request
  await vi.advanceTimersByTimeAsync(0)
  expect([lib.downloadedSnapshot(), lib.useDownloadedLoaded(), lib.useDownloadedChecking()]).toEqual([[], false, true])
  await vi.advanceTimersByTimeAsync(2000)
  const listed = lib.downloadedSnapshot()
  expect([listed, lib.useDownloadedLoaded(), lib.useDownloadedChecking()]).toEqual([[{ key: 'a', files: [] }], true, true])
  await vi.advanceTimersByTimeAsync(2000)
  expect(lib.downloadedSnapshot()).toBe(listed) // the same list re-renders nothing
  expect(lib.useDownloadedChecking()).toBe(false)
  await vi.advanceTimersByTimeAsync(10000)
  expect(f).toHaveBeenCalledTimes(3)
})
