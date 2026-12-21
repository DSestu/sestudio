import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { isPrivateCommand, lock, onForget, privateOpenNow, submitSearch, tryUnlock } from './privateMode'
import { setStorageChoice } from './storageChoice'
import { saveProgress } from './watchState'
import type { PlayableEpisode } from './providers'

const reply = (status: number, body: unknown = {}) =>
  vi.fn().mockResolvedValue(new Response(JSON.stringify(body), { status }))

beforeEach(() => localStorage.clear())
afterEach(async () => {
  vi.stubGlobal('fetch', reply(200, { open: false }))
  await lock()
  vi.unstubAllGlobals()
})

describe('isPrivateCommand', () => {
  it.each(['/private', '  /Private ', '/PRIVATE\n'])('matches %j', t => expect(isPrivateCommand(t)).toBe(true))
  it.each(['private', '/private now', '/privat', ''])('rejects %j', t => expect(isPrivateCommand(t)).toBe(false))
})

describe('tryUnlock', () => {
  it('is true on 200 and opens private mode', async () => {
    vi.stubGlobal('fetch', reply(200, { open: true }))
    expect(await tryUnlock('velvet')).toBe(true)
    expect(privateOpenNow()).toBe(true)
  })
  it('is false on 401', async () => {
    vi.stubGlobal('fetch', reply(401, { detail: 'no' }))
    expect(await tryUnlock('nope')).toBe(false)
    expect(privateOpenNow()).toBe(false)
  })
  it('is false, without throwing, when the network fails', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('offline')))
    expect(await tryUnlock('x')).toBe(false)
  })
})

describe('submitSearch', () => {
  it('runs the normal search on a wrong phrase', async () => {
    vi.stubGlobal('fetch', reply(401))
    const normal = vi.fn(), done = vi.fn()
    await submitSearch('dune', normal, done)
    expect(normal).toHaveBeenCalledOnce()
    expect(done).not.toHaveBeenCalled()
  })
  it('swallows the term on a right phrase: no normal search', async () => {
    vi.stubGlobal('fetch', reply(200))
    const normal = vi.fn(), done = vi.fn()
    await submitSearch('velvet', normal, done)
    expect(normal).not.toHaveBeenCalled()
    expect(done).toHaveBeenCalledOnce()
  })
  it('/private never reaches the server or the normal search', async () => {
    const f = reply(401)
    vi.stubGlobal('fetch', f)
    const normal = vi.fn(), done = vi.fn()
    await submitSearch('/private', normal, done)
    expect(f).not.toHaveBeenCalled()
    expect(normal).not.toHaveBeenCalled()
    expect(done).toHaveBeenCalledOnce()
  })
})

describe('memory only while open', () => {
  const ep = { series_name: 'Secret', season: 1, number: 1, title: 'T', page_url: 'p', lang: 'vf', source: 's' } as PlayableEpisode
  it('writes localStorage again once closed, and not while open', async () => {
    vi.stubGlobal('fetch', reply(200))
    await tryUnlock('velvet')
    setStorageChoice('private-1')
    saveProgress(ep, 120, 1000)
    expect(localStorage.length).toBe(0)
    await lock()
    setStorageChoice('local')
    expect(localStorage.length).toBe(1)
  })
  it('runs the forget hooks when it closes', async () => {
    vi.stubGlobal('fetch', reply(200))
    await tryUnlock('velvet')
    const hook = vi.fn()
    const off = onForget(hook)
    await lock()
    off()
    expect(hook).toHaveBeenCalledOnce()
  })
})
