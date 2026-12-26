import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { askCast, closeCastLock } from './castLock'
import { castEnded, playNext, startCastQueue } from './castQueue'
import { castProtected, isPrivateUrl, refreshPrivate } from './privateMode'
import type { PlayableEpisode } from './providers'

const FILE = '/api/downloaded/file?path=bVault%3Aa%2F1.mp4'
const ep = (number: number) => ({ number, title: `Ep ${number}`, series_name: 'Sintel', season: 1, page_url: 'p', lang: 'vo', embed_urls: {} }) as PlayableEpisode
const settled = () => new Promise(r => setTimeout(r))

/** The server: private mode open, with cast protection *on*; any pass is given. */
function server(on: boolean) {
  const f = vi.fn(async (url: string) => ({
    ok: true, status: 200,
    json: async () => (url.endsWith('/state')
      ? { set: true, open: true, cast_protection: on, storages: ['bVault'] }
      : { pt: 'pass' }),
  }))
  vi.stubGlobal('fetch', f)
  return f
}
const asked = (f: ReturnType<typeof server>) => f.mock.calls.filter(([u]) => u === '/api/private/cast').length

beforeEach(async () => { server(true); await refreshPrivate() })
afterEach(() => { closeCastLock(); vi.unstubAllGlobals() })

describe('a private video', () => {
  it('is known by the storage its URL names', () => {
    expect(isPrivateUrl(FILE)).toBe(true)
    expect(isPrivateUrl('/api/downloaded/file?path=a.mp4&storage=bVault')).toBe(true)
    expect(isPrivateUrl('/api/downloaded/file?path=a.mp4')).toBe(false)
    expect(isPrivateUrl('/api/stream/proxy?token=x')).toBe(false)
    expect(isPrivateUrl(null)).toBe(false)
  })

  it('goes nowhere until the dialog answers', async () => {
    const f = server(true)
    let pt: string | null | undefined
    void askCast({ url: FILE, name: 'x' }).then(v => { pt = v })
    await settled()
    expect(pt).toBeUndefined()
    closeCastLock()
    await settled()
    expect(pt).toBeNull()
    expect(asked(f)).toBe(0)
    expect(await askCast({ url: '/api/stream/proxy?token=x', name: 'x' })).toBe('')
  })

  it('stops autoplay, asks, and goes with its own pass', async () => {
    const cast = vi.fn(async () => {})
    startCastQueue({ episodes: [ep(1), ep(2), ep(3)], index: 0, autoplay: true, cast, fileUrl: () => FILE })
    await castEnded()
    expect(cast).not.toHaveBeenCalled()
    // Cancelled: still waiting. Given: played, and the one after asks again.
    let playing = playNext()
    closeCastLock()
    await playing
    expect(cast).not.toHaveBeenCalled()
    playing = playNext()
    closeCastLock('one')
    await playing
    expect(cast).toHaveBeenCalledExactlyOnceWith(ep(2), 'one', FILE)
    await castEnded()
    expect(cast).toHaveBeenCalledTimes(1)
  })

  it('that fails to start asks again for the same episode', async () => {
    const cast = vi.fn().mockRejectedValueOnce(new Error('TV off')).mockResolvedValue(undefined)
    startCastQueue({ episodes: [ep(1), ep(2)], index: 0, autoplay: true, cast, fileUrl: () => FILE })
    for (const pt of ['one', 'two']) {
      const playing = playNext()
      closeCastLock(pt)
      await playing
    }
    expect(cast.mock.calls.map(c => [c[0].number, c[1]])).toEqual([[2, 'one'], [2, 'two']])
  })

  it('goes on by itself with protection off, still with a pass', async () => {
    const f = server(false)
    await refreshPrivate()
    expect(castProtected()).toBe(false)
    const cast = vi.fn(async () => {})
    startCastQueue({ episodes: [ep(1), ep(2)], index: 0, autoplay: true, cast, fileUrl: () => FILE })
    await castEnded()
    expect(cast).toHaveBeenCalledWith(ep(2), 'pass', FILE)
    expect(asked(f)).toBe(1)
  })
})

it('any other video plays next as before', async () => {
  const cast = vi.fn(async () => {})
  startCastQueue({ episodes: [ep(1), ep(2)], index: 0, autoplay: true, cast })
  await castEnded()
  expect(cast).toHaveBeenCalledWith(ep(2), '', undefined)
})
