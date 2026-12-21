import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { castToken, withPt } from './api'
import type { PlayableEpisode } from './providers'
import { removeEntry, saveProgress, watchKey } from './watchState'

const ok = (body: unknown = {}) => vi.fn().mockResolvedValue(new Response(JSON.stringify(body), { status: 200 }))
const ep = (over: Partial<PlayableEpisode> = {}) => ({
  series_name: 'Secret', season: 1, number: 1, title: 'T', page_url: 'p', lang: 'vf', source: 's', ...over,
}) as PlayableEpisode

beforeEach(() => localStorage.clear())
afterEach(() => vi.unstubAllGlobals())

describe('private watch progress', () => {
  it('goes to the private endpoint, never the shared history, and never to localStorage', () => {
    const f = ok()
    vi.stubGlobal('fetch', f)
    saveProgress(ep({ private: true }), 120, 1000)
    const urls = f.mock.calls.map(c => c[0] as string)
    expect(urls).toEqual([`/api/private/watch/${encodeURIComponent(watchKey('Secret', 1, 1))}`])
    expect(f.mock.calls[0][1].method).toBe('PUT')
    expect(localStorage.getItem('sestudio.watch.v1') ?? '').not.toContain('Secret')
  })

  it('keeps an ordinary entry on the shared history', () => {
    const f = ok()
    vi.stubGlobal('fetch', f)
    saveProgress(ep({ series_name: 'Plain' }), 120, 1000)
    expect(f.mock.calls.map(c => c[0] as string)).toEqual([`/api/library/watch/${encodeURIComponent(watchKey('Plain', 1, 1))}`])
  })

  it('stays private once marked, and removal goes to the private endpoint', () => {
    const f = ok()
    vi.stubGlobal('fetch', f)
    saveProgress(ep({ series_name: 'Marked', private: true }), 120, 1000)
    saveProgress(ep({ series_name: 'Marked' }), 240, 1000) // a caller without the flag
    expect(f.mock.calls.every(c => (c[0] as string).startsWith('/api/private/watch/'))).toBe(true)
    f.mockClear()
    removeEntry({ series: 'Marked', season: 1, number: 1, private: true } as never)
    expect(f.mock.calls[0][0]).toContain('/api/private/watch/')
    expect(f.mock.calls[0][1].method).toBe('DELETE')
  })
})

describe('the cast token on private URLs', () => {
  it('is appended to a URL, with the right separator', () => {
    expect(withPt('/api/downloaded/hls?path=a', 'tok.sig')).toBe('/api/downloaded/hls?path=a&pt=tok.sig')
    expect(withPt('/x', 't')).toBe('/x?pt=t')
    expect(withPt('/x?a=1', '')).toBe('/x?a=1')
  })

  it('is asked of the server only for a private storage, from the file URL', async () => {
    const f = ok({ pt: '123.abc' })
    vi.stubGlobal('fetch', f)
    const hls = '/api/downloaded/hls?path=priv1%3AFilm%2Fx.mkv&audio=0'
    expect(await castToken(hls, new Set(['priv1']))).toBe('123.abc')
    const [url, init] = f.mock.calls[0]
    expect(url).toBe('/api/cast/plan')
    expect(JSON.parse(init.body).proxy_url).toBe('/api/downloaded/file?path=priv1%3AFilm%2Fx.mkv')

    f.mockClear()
    expect(await castToken('/api/downloaded/hls?path=Show%2Fx.mkv', new Set(['priv1']))).toBe('')
    expect(f).not.toHaveBeenCalled()
  })
})
