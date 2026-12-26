import { describe, expect, it } from 'vitest'
import { marks, voicesAhead } from './aiPhrases'
import type { VoicesState } from './api'

const phrase = { a: 10, b: 12, dub: true, sub: true, late: false }

describe('marks', () => {
  it('outlines what is made and fills what the browser holds', () => {
    expect(marks([phrase], 'dub', 11, null)).toEqual([{ start: 10, end: 12, drawn: 1, held: 0.5 }])
    expect(marks([{ ...phrase, dub: false }], 'dub', 30, null)[0]).toMatchObject({ drawn: 0, held: 0 })
  })
  it('never fills a phrase the browser took without its dub', () => {
    expect(marks([{ ...phrase, late: true }], 'dub', 30, null)[0]).toMatchObject({ drawn: 1, held: 0 })
  })
  it('has subtitles as soon as they are written', () => {
    expect(marks([phrase], 'sub', 0, null)[0].held).toBe(1)
  })
  it('is one mark over what is ready where nobody knows when people speak', () => {
    expect(marks([], 'dub', 20, { from: 10, until: 30 })).toEqual([{ start: 10, end: 30, drawn: 1, held: 0.5 }])
    expect(marks([], 'dub', 20, null)).toEqual([])
  })
})

describe('voicesAhead', () => {
  const state = (more: Partial<VoicesState>) => ({ dub: true, subtitles: true, balance: true, setup: null, starts: 0, until: 60, ...more }) as VoicesState
  it('counts from the playhead, or from where they start', () => {
    expect(voicesAhead(state({}), 20, 15)).toEqual({ made: 40, held: 15 })
    expect(voicesAhead(state({ starts: 10 }), 20, 15)).toEqual({ made: 30, held: 5 })
  })
  it('stops at a phrase the browser holds without its dub', () => {
    expect(voicesAhead(state({ speech: [{ a: 25, b: 27, dub: true, sub: true, late: true }] }), 20, 15).held).toBe(5)
  })
  it('is nothing before there is a time to tell', () => {
    expect(voicesAhead(state({ starts: null, until: null }), 20, 15)).toEqual({ made: 0, held: 0 })
  })
})
