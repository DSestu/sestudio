import { describe, expect, it, vi } from 'vitest'
import type { StorageInfo } from './api'

const calls: ((v: StorageInfo[]) => void)[] = []
vi.mock('./api', () => ({ getStorages: () => new Promise<StorageInfo[]>(r => calls.push(r)) }))
const { refreshStorages } = await import('./storageChoice')

describe('refreshStorages', () => {
  it('asked during a refresh, fetches again after it instead of reusing a stale answer', async () => {
    const first = refreshStorages()
    const second = refreshStorages()
    const third = refreshStorages()
    expect(calls).toHaveLength(1)
    calls[0]([])
    await first
    await Promise.resolve(); await Promise.resolve()
    expect(calls).toHaveLength(2) // one follow-up for both late askers
    calls[1]([])
    await Promise.all([second, third])
  })
})
