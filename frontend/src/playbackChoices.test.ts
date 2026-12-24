import { describe, expect, it } from 'vitest'
import type { MediaOptions } from './api'
import { choicesOf, playingNow } from './playbackChoices'

const options = (over: Partial<MediaOptions>): MediaOptions => ({
  heights: [1080, 720, 480], bandwidths: [8e6, 4e6, 2e6], fps: 24, frame_rates: [30, 60, 120],
  ai: 'ready', drawable_rates: [30, 60, 120], ...over,
})

// What each kind of source answers, once the server has read it.
const FAMILIES: [string, MediaOptions][] = [
  ['own qualities (YouTube, BFlix)', options({ own_heights: [1080, 720] })],
  ['live (Twitch)', options({ own_heights: [1080, 480] })],
  ['a host with one quality', options({ own_heights: [1080] })],
  ['a stored file', options({ own_heights: [] })],
]

describe('choicesOf', () => {
  it.each(FAMILIES)('offers the same for %s', (_name, found) => {
    expect(choicesOf(found, 720, 60)).toEqual({
      best: 1080, lighter: [720, 480], quality: '720', source: 24, rates: [30, 60, 120],
      fps: 60, drawn: true, ai: true, noAi: null,
    })
  })

  it('shows a saved quality as this source plays it', () => {
    const shown = (quality?: number) => choicesOf(options({}), quality, 0).quality
    expect(shown()).toBe('source')
    expect(shown(2160)).toBe('source')
    expect(shown(0)).toBe('auto')
    expect(shown(600)).toBe('480')
    expect(shown(144)).toBe('480')
  })

  it('shows a rate the source does not offer as its own', () => {
    expect(choicesOf(options({}), undefined, 90)).toMatchObject({ fps: 0, drawn: false })
  })

  it('keeps both pickers for a video nothing is known of', () => {
    expect(choicesOf(null, 720, 60)).toMatchObject({ best: 0, quality: 'source', rates: [], fps: 0, noAi: null })
    expect(choicesOf(options({ heights: [] }), 720, 0, [1080, 720])).toMatchObject({ best: 1080, quality: '720' })
  })

  it('says why no AI rate is offered', () => {
    const why = (over: Partial<MediaOptions>) => choicesOf(options({ frame_rates: [], ...over }), undefined, 60).noAi
    expect(why({ ai: 'no_gpu' })).toMatch(/GPU on the server/)
    expect(why({ ai: 'disabled' })).toMatch(/Settings/)
    expect(why({ ai: 'preparing' })).toMatch(/prepared/)
    expect(why({})).toMatch(/too heavy/)
    expect(why({ fps: 0, measuring: true })).toMatch(/Measuring/)
    expect(why({ fps: 0 })).toMatch(/could not measure/)
    expect(why({ fps: 120, drawable_rates: [] })).toBeNull()
  })
})

it('playingNow shows a fallback for what it is', () => {
  expect(playingNow('untouched', false)).toBe('Original')
  expect(playingNow('reencoded', false)).toBe('Re-encoded')
  expect(playingNow('reencoded', false, true)).toMatch(/fell behind/)
  expect(playingNow('ai', false)).toBe('AI frames on their way')
  expect(playingNow('ai', true)).toBe('AI frames')
})
