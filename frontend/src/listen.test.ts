import { describe, expect, it } from 'vitest'
import type { Said, Span, VoicesState } from './api'
import {
  PLAIN, POINTS, againFrom, bandsOf, choiceKey, coloursOf, inOrder, lastPlayed, lineAt, long, markIn, openingOf, pageAsk, readChoice, readWhole, readyLine,
  rowAt, rowsOf, shownOf, soundAsk, stepFrom, tongues,
} from './listen'
import type { WatchEntry } from './watchState'

const line = (a: number, b: number, who = 0): Said => ({ a, b, who, src: `at ${a}` })
// Nobody speaks from 8 to 15; read up to 30, then from 60.
const LINES = [line(1, 3), line(4, 8, 1), line(15, 18), line(62, 64, 2)]
const READ: Span[] = [[0, 30], [60, 70]]
const ON = { dub: true, subtitles: true, balance: true, setup: null } as VoicesState

describe('lines', () => {
  it('finds the line being said, or the last one said', () => {
    expect([0, 1, 3.5, 10, 100].map(t => lineAt(LINES, t))).toEqual([-1, 0, 0, 1, 3])
  })
  it('moves by a line across a silence, and by 15 s where nothing is read', () => {
    expect(stepFrom(LINES, READ, 5, 1)).toBe(15)
    expect(stepFrom(LINES, READ, 5, -1)).toBe(1)
    expect(stepFrom(LINES, READ, 12, -1)).toBe(4)
    expect(stepFrom(LINES, READ, 20, 1)).toBe(35)
    expect(stepFrom(LINES, READ, 50, 1)).toBe(62)
    expect(stepFrom(LINES, READ, 50, -1)).toBe(35)
    expect(stepFrom([], [], 5, -1)).toBe(0)
    expect(stepFrom([], [], 5, 1)).toBe(20)
  })
  it('says a line again, or the last 15 s', () => {
    expect(againFrom(LINES, READ, 7)).toBe(4)
    expect(againFrom(LINES, READ, 12)).toBe(4)
    expect(againFrom(LINES, READ, 50)).toBe(35)
  })
  it('shows the silences and what is not read', () => {
    const rows = rowsOf(LINES, READ, 90)
    expect(rows.map(r => [r.kind, r.a, r.b])).toEqual([
      ['line', 1, 3], ['line', 4, 8], ['silence', 8, 15], ['line', 15, 18], ['unread', 18, 62], ['line', 62, 64], ['unread', 64, 90],
    ])
    expect([0, 9, 16, 80].map(t => rowAt(rows, t))).toEqual([0, 2, 3, 6])
  })
})

describe('colours', () => {
  it('are given as voices are heard, a seventh voice sharing the last', () => {
    const many = [4, 2, 9, 4, 7].map((who, i) => line(i, i + 1, who))
    expect([...coloursOf(many)]).toEqual([[4, 0], [2, 1], [9, 6], [7, 6]])
    const bands = bandsOf(many, 5)
    expect(bands).toHaveLength(7)
    expect(bands[0][0]).toBeCloseTo(1)
    expect(bands[0][POINTS * 0.3]).toBe(0)
    expect(Math.max(...bands[3])).toBe(0)
  })
})

describe('languages', () => {
  it('reads the original beside the dub, and French beside the original', () => {
    expect(tongues(PLAIN, 'English')).toEqual({ hear: 'src', other: 'fr' })
    expect(tongues(PLAIN, 'French')).toEqual({ hear: 'src', other: 'en' })
    expect(tongues({ ...PLAIN, dub: 'fr' }, 'Japanese')).toEqual({ hear: 'fr', other: 'src' })
  })
  it('never dubs a file in its own language', () => {
    expect(soundAsk({ ...PLAIN, dub: 'fr' }, 'French', ON)).toBe('')
    expect(soundAsk({ ...PLAIN, dub: 'fr' }, 'English', ON)).toBe('fr,0,')
  })
  it('asks nothing that is switched off, and the words with what is', () => {
    const asked = { ...PLAIN, dub: 'fr' as const, balance: 30 }
    expect(soundAsk(asked, null, { dub: false, subtitles: true, balance: false })).toBe('')
    expect(pageAsk(asked, null, ON)).toEqual({ dub: 'fr', balance: 30, subs: '' })
    expect(pageAsk(PLAIN, null, ON)).toEqual({ dub: '', balance: 0, subs: 'fr' })
    expect(pageAsk({ ...PLAIN, both: false }, null, ON).subs).toBe('src')
  })
  it('reads a choice back, whatever was kept', () => {
    expect(readChoice(null)).toEqual(PLAIN)
    expect(readChoice({ dub: 'de', speed: 9, balance: 500, both: false })).toEqual({ ...PLAIN, balance: 100, both: false })
    expect(choiceKey('local', 'Radio/Été 1954')).toBe('listen:local-radio-été-1954')
  })
})

describe('states', () => {
  const at = (more: object) => shownOf({ state: ON, lines: [], read: [], duration: 90, ...more })
  it('names each', () => {
    expect(at({ state: null })).toBe('waiting')
    expect(at({ state: null, lines: LINES })).toBe('lines')
    expect(at({})).toBe('first')
    expect(at({ read: [[0, 90]] })).toBe('silent')
    expect(at({ lines: LINES })).toBe('lines')
    expect(at({ lines: LINES, state: { ...ON, dub: false, subtitles: false } })).toBe('off')
    expect(at({ state: { ...ON, error: 'worker died' } })).toBe('off')
    expect(at({ lines: LINES, state: { ...ON, error: 'worker died' } })).toBe('lines')
  })
  it('says how far it is in one line', () => {
    const fr = { ...PLAIN, dub: 'fr' as const }
    expect(readyLine(fr, null, { ...ON, starts: 0, until: 860 }, 300)).toBe('French ready up to 14:20')
    expect(readyLine(fr, null, { ...ON, starts: 0, until: 302 }, 300)).toMatch(/^French fell behind/)
    expect(readyLine(PLAIN, null, { ...ON, starts: 0, until: 860 }, 300)).toBe('Read up to 14:20')
    expect(readyLine(PLAIN, null, { ...ON, dub: false, subtitles: false, balance: false }, 0)).toBe('')
  })
})

describe('a folder', () => {
  it('is in natural order', () => {
    expect(inOrder(['10.mp3', '2.mp3', '1.mp3'].map(path => ({ path }))).map(f => f.path)).toEqual(['1.mp3', '2.mp3', '10.mp3'])
  })
  it('resumes at the file played last', () => {
    const entry = (path: string, updatedAt: number, page_url = 'folder:nas|R') =>
      ({ source: 'listen', page_url, updatedAt, file_key: `file|nas|${path}` }) as WatchEntry
    expect(lastPlayed('folder:nas|R', [entry('R/a|b.mp3', 5), entry('R/2.mp3', 3), entry('X/9.mp3', 9, 'folder:nas|X')])).toEqual({ storage: 'nas', path: 'R/a|b.mp3' })
    expect(lastPlayed('folder:nas|Z', [])).toBeNull()
  })
})

describe('a folder', () => {
  const seen = (at: number, position: number, watched = false) => ({ updatedAt: at, position, duration: 100, watched }) as WatchEntry
  const open = (kept: Record<string, WatchEntry>) => openingOf(['a', 'b', 'c'], p => kept[p])
  it('opens where it stopped, on the next file, or at the top', () => {
    expect(openingOf([], () => undefined)).toBeNull()
    expect(open({})).toEqual({ path: 'a', kind: 'start', at: 0 })
    expect(open({ a: seen(5, 40), b: seen(9, 12) })).toEqual({ path: 'b', kind: 'resume', at: 12 })
    expect(open({ a: seen(9, 99, true) })).toEqual({ path: 'b', kind: 'next', at: 0 })
    expect(open({ a: seen(9, 99, true), b: seen(3, 99, true) })).toEqual({ path: 'c', kind: 'next', at: 0 })
    expect(open({ a: seen(9, 99, true), b: seen(3, 30) })).toEqual({ path: 'b', kind: 'resume', at: 30 })
    expect(open({ c: seen(9, 99, true) })).toEqual({ path: 'a', kind: 'start', at: 0 })
  })
  it('knows what is left to read', () => {
    expect(readWhole({ read: [], duration: 90 })).toBe(false)
    expect(readWhole({ read: [[0, 40]], duration: 90 })).toBe(false)
    expect(readWhole({ read: [[0, 40], [40, 89]], duration: 90 })).toBe(true)
  })
  it('says how long it is', () => {
    expect([20, 47 * 60, 9 * 3600 + 52 * 60, 7200].map(long)).toEqual(['1 min', '47 min', '9 h 52', '2 h 00'])
  })
})

it('marks what was looked for, whatever its accents', () => {
  expect(markIn('Il monta l\u2019Escalier très vite', "L'ESCALIER  tres")).toEqual(['Il monta ', 'l\u2019Escalier très', ' vite'])
  expect(markIn('Rien ici', 'marche')).toBeNull()
  expect(markIn('Rien ici', ' ')).toBeNull()
})
