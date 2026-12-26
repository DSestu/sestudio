import { expect, it, vi } from 'vitest'
import { onTaken, takeSound } from './oneSound'

it('is heard alone, and leaves the music and a video to each other', () => {
  const quiet = { video: vi.fn(), music: vi.fn(), listen: vi.fn() }
  for (const who of ['video', 'music', 'listen'] as const) onTaken(who, quiet[who])
  takeSound('music')
  takeSound('video')
  expect([quiet.video, quiet.music, quiet.listen].map(f => f.mock.calls.length)).toEqual([0, 0, 2])
  takeSound('listen')
  expect([quiet.video, quiet.music, quiet.listen].map(f => f.mock.calls.length)).toEqual([1, 1, 2])
})
