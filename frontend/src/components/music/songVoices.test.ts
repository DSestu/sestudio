import { describe, expect, it } from 'vitest'
import { applyEvent, EMPTY_QUEUE, type QueueItem, type QueueState } from '../../musicQueue'
import { lineAt, ready, songAsk, voicedUrl } from './songVoices'

const item = (id: string): QueueItem => ({ item_id: id, library: 'local', track_id: `t ${id}` })
const queue: QueueState = { ...EMPTY_QUEUE, items: [item('a'), item('b')], current: 0 }

describe('what is asked of a track', () => {
  it('is the queue’s, with the dub of the one item', () => {
    const next = applyEvent(queue, { rev: 1, op: 'voices', voices: '-100,fr', dub: 'en', item_ids: ['a'] }, 0)!
    expect(songAsk(next, next.items[0])).toEqual({ dub: 'en', balance: -100, subs: 'fr' })
    expect(songAsk(next, next.items[1])).toEqual({ dub: '', balance: -100, subs: 'fr' })
    expect(voicedUrl(next.items[1], songAsk(next, next.items[1]))).toBe('/api/music/voiced.wav?library=local&track=t+b&ask=%2C-100%2Cfr')
    // A balance changed alone leaves each dub as it was.
    const after = applyEvent(next, { rev: 2, op: 'voices', voices: '', dub: '', item_ids: [] }, 0)!
    expect(songAsk(after, after.items[0])).toEqual({ dub: 'en', balance: 0, subs: '' })
  })
})

describe('going over to the AI sound', () => {
  const at = { dub: true, subtitles: true, balance: true, setup: null }
  it('waits for enough of it to be made', () => {
    expect(ready(null, 0)).toBe(false)
    expect(ready({ ...at, starts: 0, until: 105 }, 100)).toBe(false)
    expect(ready({ ...at, starts: 0, until: 110 }, 100)).toBe(true)
    expect(ready({ ...at, starts: 3, until: 130 }, 100)).toBe(false)
    expect(ready({ ...at, done: true }, 100)).toBe(true)
    expect(ready({ ...at, done: true, error: 'no' }, 100)).toBe(false)
  })
})

it('keeps the last line sung in light until the next', () => {
  const lines = [{ a: 1, b: 3, text: 'x' }, { a: 5, b: 7, text: 'y' }]
  expect([0, 1, 4, 5, 60].map(t => lineAt(lines, t))).toEqual([-1, 0, 0, 1, 1])
})
