import { expect, it } from 'vitest'
import { TWITCH_TOKEN_SNIPPET } from './twitchToken'

it('is one valid line that survives the address bar', () => {
  expect(() => new Function(`j${TWITCH_TOKEN_SNIPPET}`)).not.toThrow()
  expect(TWITCH_TOKEN_SNIPPET).not.toMatch(/^javascript:|[%#\n]/)
})
