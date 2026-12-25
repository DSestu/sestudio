import { afterEach, expect, it, vi } from 'vitest'
import { musicCall } from './musicApi'

afterEach(() => vi.unstubAllGlobals())
const answer = (status: number, body: string) => {
  const f = vi.fn().mockResolvedValue(new Response(body, { status }))
  vi.stubGlobal('fetch', f)
  return f
}

it('sends JSON and returns the answer', async () => {
  const f = answer(200, '{"id":1}')
  expect(await musicCall('playlists', '/playlists', 'POST', { name: 'A' })).toEqual({ id: 1 })
  expect(f.mock.calls[0]).toMatchObject(['/api/music/playlists', { method: 'POST', body: '{"name":"A"}' }])
})

it("throws the server's words, else the name and status", async () => {
  answer(400, '{"detail":"No such folder"}')
  await expect(musicCall('libraries', '/x')).rejects.toThrow('No such folder')
  answer(502, '<html>')
  await expect(musicCall('libraries', '/x')).rejects.toThrow('libraries: 502')
})
