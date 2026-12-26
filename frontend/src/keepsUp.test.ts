import { afterEach, expect, it, vi } from 'vitest'
import { keepsUp } from './keepsUp'

const MASTER = '#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=1\nhls?token=a&rung=720\n'
const MEDIA = `#EXTM3U\n${[0, 1, 2, 3, 4, 5].map(i => `#EXTINF:6.0,\nsegment?i=${i}`).join('\n')}\n`

/** A server whose segments take *took* seconds each, or fail. */
function serve(took: number, status = 200) {
  let now = 0
  vi.stubGlobal('window', { location: { href: 'http://server/' } })
  vi.spyOn(performance, 'now').mockImplementation(() => now)
  const asked: string[] = []
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    if (!url.includes('/segment?')) return new Response(url.includes('rung=') ? MEDIA : MASTER)
    asked.push(url.split('i=')[1])
    now += took * 1000
    return new Response('x', { status })
  }))
  return asked
}
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks() })

it('tries the two segments past the next one', async () => {
  const asked = serve(2)
  expect(await keepsUp('/api/stream/hls?token=a', 7)).toBe(true)
  expect(asked).toEqual(['3', '4'])
})
it('says no when they come slower than they play, or not at all', async () => {
  serve(7)
  expect(await keepsUp('/api/stream/hls?token=a', 0)).toBe(false)
  serve(1, 502)
  expect(await keepsUp('/api/stream/hls?token=a', 0)).toBe(false)
  serve(1)
  expect(await keepsUp('/api/stream/hls?token=a', 34)).toBe(false)
})
