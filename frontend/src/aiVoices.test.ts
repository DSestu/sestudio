import { describe, expect, it, vi } from 'vitest'
import type { VoicesState } from './api'

const { getPreference, putPreference } = vi.hoisted(() => ({
  getPreference: vi.fn(async () => null as unknown), putPreference: vi.fn(async () => {}),
}))
vi.mock('./api', () => ({ getPreference, putPreference, voicesState: vi.fn() }))
const { askOf, castAsk, NO_VOICES, pickVoices, readAsk, realLanguages, voicesAsk, voicesLine, voicesPreference, writeAsk } = await import('./aiVoices')

const ep = (number: number, more = {}) => ({
  number, title: '', embed_urls: {}, series_name: 'Loki', season: 1, poster_url: '', page_url: '', lang: 'vo', ...more,
})
const none = { audio: new Set<'fr' | 'en'>(), subs: new Set<'fr' | 'en'>() }

describe('the choice of AI voices', () => {
  it('reads what it writes, and nothing it does not know', () => {
    for (const text of ['fr,30,en', ',-100,', ',0,src']) expect(writeAsk(readAsk(text))).toBe(text)
    for (const bad of [null, '', 'de,0,', 'fr', 3]) expect(readAsk(bad)).toEqual(NO_VOICES)
    expect(writeAsk(NO_VOICES)).toBe('')
  })
  it('keeps one preference a series, whatever its spelling', () => {
    expect(voicesPreference('Loki : Saison 1!')).toBe('ai_voices:loki-saison-1')
    expect(voicesPreference('夜空 / ERASED')).toBe('ai_voices:夜空-erased')
  })
  it('knows what is already there in French or English', () => {
    expect(realLanguages(ep(1, { lang: 'vostfr' }), null).subs.has('fr')).toBe(true)
    expect(realLanguages(ep(1, { lang: 'vostfr' }), null).audio.size).toBe(0)
    const found = realLanguages(ep(1), {
      audioLangs: ['jpn', 'eng'], subtitles: [{ proxy_url: '', lang: 'fre', label: '', default: false }],
    })
    expect([[...found.audio], [...found.subs]]).toEqual([['en'], ['fr']])
  })
  it('gives way to the real thing, except where it was picked by hand', () => {
    const ask = readAsk('fr,30,fr')
    const real = { audio: new Set<'fr' | 'en'>(['fr']), subs: new Set<'fr' | 'en'>() }
    expect(askOf({ ask }, 'e2', real)).toEqual({ dub: '', balance: 30, subs: 'fr' })
    expect(askOf({ ask, on: 'e1', dub: true }, 'e2', real).dub).toBe('')
    expect(askOf({ ask, on: 'e1', dub: true }, 'e1', real).dub).toBe('fr')
    expect(askOf({ ask, on: 'e1', subs: true }, 'e1', real).dub).toBe('')
    expect(askOf({ ask }, 'e2', none).dub).toBe('fr')
  })
  it('follows the series to its next episode, and is saved but for private titles', () => {
    pickVoices(ep(1), { dub: 'fr' })
    pickVoices(ep(1), { subs: 'en' })
    expect(voicesAsk(ep(2), null)).toBe('fr,0,en')
    expect(voicesAsk(ep(2, { lang: 'vf' }), null)).toBe(',0,en')
    expect(putPreference).toHaveBeenLastCalledWith('ai_voices:loki', 'fr,0,en')
    putPreference.mockClear()
    pickVoices(ep(1, { series_name: 'Secret', private: true }), { dub: 'en' })
    expect(putPreference).not.toHaveBeenCalled()
    expect(voicesAsk(ep(2, { series_name: 'Secret', private: true }), null)).toBe('en,0,')
  })
})

describe('the line of state', () => {
  const ask = readAsk('fr,0,')
  const state = (more: Partial<VoicesState>): VoicesState =>
    ({ dub: true, subtitles: true, balance: true, setup: null, starts: 0, until: 100, done: false, ...more })
  it.each([
    [{ starts: null, until: null }, 'French voices on their way. Original voices until then.'],
    [{ starts: 11.2, until: 60 }, 'French voices in about 12 s. Original voices until then.'],
    [{ until: 860, speed: 2.11 }, 'French voices ready up to 14:20, made 2.1× faster than playback.'],
    [{ until: 13, speed: 0.6 }, 'French voices fell behind, made 0.6× the speed of playback. Original voices until they catch up.'],
    [{ done: true }, 'French voices ready to the end.'],
    [{ error: 'out of memory.' }, 'French voices stopped: out of memory. The original plays.'],
    [{ plain: true, done: true }, 'French voices loaded too slowly, so the original plays. Trying again by itself.'],
    [{ live: true, starts: null, until: null }, 'French voices on their way. Live plays 30 s late from now on, the time they take.'],
    [{ live: true, until: 28, speed: 1.4 }, 'French voices on, 30 s behind the live, made 1.4× faster than playback.'],
    [{ dub: false }, 'AI dubbing is off in Settings.'],
  ])('says one thing for %j', (more, line) => {
    expect(voicesLine(ask, state(more), 10)).toBe(line)
  })
  it('is silent when nothing is asked', () => {
    expect(voicesLine(NO_VOICES, state({}), 0)).toBe('')
    expect(voicesLine(ask, null, 0)).toBe('')
  })
})

it('asks a Chromecast for subtitles in the picture, a TV as the browser is', () => {
  expect(castAsk('fr,0,en', 'chromecast')).toBe('fr,0,en,b')
  expect(castAsk('fr,0,en', 'dlna')).toBe('fr,0,en')
  expect(castAsk('', 'chromecast')).toBe('')
  expect(readAsk('fr,0,en,b')).toEqual({ dub: 'fr', balance: 0, subs: 'en' })
})
