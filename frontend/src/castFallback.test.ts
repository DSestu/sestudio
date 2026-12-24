import { expect, it, vi } from 'vitest'
import { loadOrPlain } from './cast'

const request = () => ({ media: { contentId: 'http://s/hls', contentType: 'application/x-mpegurl' }, currentTime: 12 })
const plain = { url: 'http://s/file', mime: 'video/mp4' }

it('loads the untouched video once when the re-encoded one fails', async () => {
  const seen: string[] = []
  const loadMedia = vi.fn(async (r: ReturnType<typeof request>) => {
    seen.push(`${r.media.contentId} ${r.media.contentType} ${r.currentTime}`)
    if (seen.length === 1) throw new Error('load_media_failed')
  })
  await loadOrPlain({ loadMedia }, request(), plain)
  expect(seen).toEqual(['http://s/hls application/x-mpegurl 12', 'http://s/file video/mp4 12'])
})

it('says so when that fails too, or there is nothing to fall back on', async () => {
  const loadMedia = vi.fn(async () => { throw new Error('load_media_failed') })
  await expect(loadOrPlain({ loadMedia }, request(), plain)).rejects.toThrow()
  expect(loadMedia).toHaveBeenCalledTimes(2)
  await expect(loadOrPlain({ loadMedia }, request(), null)).rejects.toThrow()
  expect(loadMedia).toHaveBeenCalledTimes(3)
})
