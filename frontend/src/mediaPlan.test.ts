import { afterEach, describe, expect, it, vi } from 'vitest'
import { mediaPlan, type MediaPlan } from './api'
import { castPath } from './cast'

const answers = (body: unknown, status = 200) => {
  const f = vi.fn().mockImplementation(() => Promise.resolve(new Response(JSON.stringify(body), { status })))
  vi.stubGlobal('fetch', f)
  return f
}
const plan = (over: Partial<MediaPlan> = {}): MediaPlan => ({
  url: '/api/downloaded/hls?path=a&audio=0&pt=1.x', kind: 'hls', mime: '', mode: 'ai', fps: 60, pt: '1.x', untouched: null, ...over,
})
afterEach(() => vi.unstubAllGlobals())

describe('mediaPlan', () => {
  const ask = { url: '/api/downloaded/file?path=a', screen: 'browser' as const, quality: 0, fps: 0 }

  it('says to update a server without it, and passes on why a video cannot play', async () => {
    answers({ detail: 'Not Found' }, 404)
    await expect(mediaPlan(ask)).rejects.toThrow('too old')
    answers({ detail: 'File not found' }, 404)
    await expect(mediaPlan(ask)).rejects.toThrow('File not found')
  })
})

describe('what a Chromecast loads', () => {
  it('is the video itself when untouched, with nothing to steer', async () => {
    const f = answers({})
    const url = '/api/stream/proxy?token=t&best=1'
    expect(await castPath(plan({ url, mode: 'untouched', fps: 0 }), 720)).toBe(url)
    expect(f).not.toHaveBeenCalled()
  })

  it('is the re-encoding under an id holding its quality and rate', async () => {
    const f = answers({ restarted: false })
    const url = new URL(await castPath(plan(), 720), 'http://h')
    const sent = JSON.parse(f.mock.calls[0][1].body)
    expect(sent).toEqual({ id: url.searchParams.get('live'), quality: 720, fps: 60 })
    expect(url.searchParams.get('fps')).toBe('60')
    expect(url.searchParams.get('pt')).toBe('1.x')
  })
})
