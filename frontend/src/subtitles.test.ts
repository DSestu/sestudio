import { afterEach, expect, it, vi } from 'vitest'
import { subtitlesOf } from './subtitles'

const fr = { proxy_url: '/api/stream/proxy?token=fr', lang: 'fr', label: 'Français', default: true }
afterEach(() => vi.unstubAllGlobals())

it('gives those a source came with, and asks nothing', async () => {
  const asked = vi.fn()
  vi.stubGlobal('fetch', asked)
  expect(await subtitlesOf({ subtitles: [fr] })).toEqual([fr])
  expect(asked).not.toHaveBeenCalled()
})

it('asks for late ones once, for the player and a cast of it alike', async () => {
  const asked = vi.fn(async () => new Response(JSON.stringify([fr])))
  vi.stubGlobal('fetch', asked)
  const source = { subtitles: [], subtitles_url: '/api/stream/subtitles?token=a' }
  expect(await subtitlesOf(source)).toEqual([fr])
  expect(await subtitlesOf({ ...source })).toEqual([fr])
  expect(asked).toHaveBeenCalledTimes(1)
})

it('has none when the server cannot tell', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => new Response('', { status: 502 })))
  expect(await subtitlesOf({ subtitles_url: '/api/stream/subtitles?token=b' })).toEqual([])
})
