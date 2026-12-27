import { describe, expect, it } from 'vitest'
import type { DownloadedFile, DownloadedTitle, Said, Span, VoicesState } from './api'
import {
  PLAIN, POINTS, againFrom, aiSay, audioFolders, bandsOf, choiceKey, coloursOf, dubbedOf, goingFolders, inOrder, lastPlayed, lineAt, long, markIn, openingOf, pageAsk, pictured, readChoice, readWhole, readyLine,
  rowAt, rowsOf, shownOf, sooner, soundAsk, stepFrom, tongues, tonguesOf, withNextHeard, type Dubbed,
} from './listen'
import { watching, type WatchEntry } from './watchState'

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
    const rows = rowsOf(LINES, READ, 90, () => ({ hear: 'src', other: 'fr' }))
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
    expect(readyLine(PLAIN, null, { ...ON, starts: 0, until: 860 }, 300)).toBe('Read up to 14:20')
    expect(readyLine(PLAIN, null, { ...ON, dub: false, subtitles: false, balance: false }, 0)).toBe('')
  })
})

describe('the voices AI makes', () => {
  const FR = { choice: { ...PLAIN, dub: 'fr' as const }, language: 'English', screen: null }
  const say = (state: object, more: object = {}, heard = true) => aiSay({ ...FR, ...more }, { ...ON, ...state }, 300, heard)
  it('are told of only where they are asked for and to be had', () => {
    expect(aiSay(FR, null, 0, true)).toBeNull()
    expect(say({ starts: 0, until: 400 }, { choice: PLAIN })).toBeNull()
    expect(say({ starts: 0, until: 400 }, { language: 'French' })).toBeNull()
    expect(say({ starts: 0, until: 400, dub: false })).toBeNull()
  })
  it('say when they start, how far they are, and why they are not heard', () => {
    expect(say({ starts: 7.4, until: 330 }, {}, false)).toMatchObject({ kind: 'wait', tone: 'ai', title: 'French voices start in 8 s', fix: null })
    expect(say({ starts: 0, until: 395 })).toMatchObject({ tone: 'made', title: 'French voices', line: 'Made 95 s ahead.' })
    expect(say({ starts: 0, until: 860 })!.line).toBe('Made up to 14:20.')
    expect(say({ starts: 0, until: 900, done: true })!.line).toBe('Ready to the end.')
    expect(say({ starts: 0, until: 395 }, {}, false)).toMatchObject({ kind: 'next', tone: 'ai', title: 'French voices from the next line' })
    expect(say({ error: 'worker died' })).toMatchObject({ tone: 'warn', title: 'French voices stopped', line: 'You hear the original.', fix: 'retry' })
  })
  it('offer 1× only where a faster speed is what they cannot follow', () => {
    const late = { starts: 0, until: 302 }, fast = { ...FR.choice, speed: 1.5 }
    expect(say(late)).toMatchObject({ kind: 'behind', fix: null })
    expect(say(late, { choice: fast })!.fix).toBe('slower')
    expect(say(late, { choice: fast, screen: {} })!.fix).toBeNull()
  })
  it('are counted down between two answers, and started by the server alone', () => {
    const wait = { ...ON, starts: 9, until: 340 }
    expect(sooner(wait, 0, 1.5).starts).toBe(6)
    expect(sooner(wait, 3, 1).starts).toBe(6)
    expect(sooner(wait, 7.9, 1).starts).toBeCloseTo(1.1)
    expect(sooner({ ...ON, starts: 3 }, 5, 1).starts).toBeGreaterThan(1)
    expect(sooner(wait, -200, 1).starts).toBe(9)
  })

  const p = (a: number, dub: boolean, late = false) => ({ a, b: a + 2, dub, sub: false, late })
  const on = (state: object, at: number, was: Dubbed = new Map(), dub: '' | 'fr' = 'fr') => dubbedOf(LINES, dub, { ...ON, ...state }, at, was)
  it('are heard from where they start, and up to where they fell behind', () => {
    expect([...on({ starts: 9, until: 70 }, 5).values()]).toEqual([false, false, true, true])
    expect([...on({ starts: null, until: null }, 5).values()]).toEqual([false, false, false, false])
    // Made up to 18: what comes after is the original.
    expect([...on({ starts: 0, until: 18, speech: [p(4, true), p(15, true)] }, 14).values()]).toEqual([false, true, true, false])
  })
  it('leave a line sent without them, and what was heard stays as it was', () => {
    const first = on({ starts: 0, until: 70, speech: [p(1, true, true), p(4, true)] }, 2)
    expect([...first.values()]).toEqual([false, true, true, true])
    // Out of what the server speaks of; and the same answer is the same map.
    expect(on({ starts: 0, until: 90, speech: [p(15, true)] }, 16, first)).toBe(first)
    expect(on({}, 16, first, '').size).toBe(0)
  })
  it('swap the two languages of a line they do not say', () => {
    const of = (dubbed: Dubbed | null) => tonguesOf({ ...FR, dubbed }, LINES[0])
    expect(of(null)).toEqual({ hear: 'fr', other: 'src' })
    expect(of(new Map([[1, true]]))).toEqual({ hear: 'fr', other: 'src' })
    expect(of(new Map([[1, false]]))).toEqual({ hear: 'src', other: 'fr' })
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

describe('folders of audio in Watch', () => {
  const file = (rel: string, minutes: number, sound = true) =>
    ({ path: `nas:${rel}`, rel, storage: 'nas', title: rel, duration: minutes * 60, mtime: 1, ...(sound && { kind: 'audio' }) }) as DownloadedFile
  const titles = (...files: DownloadedFile[]) => [{ files } as DownloadedTitle]
  const entry = (path: string, more: Partial<WatchEntry> = {}) => ({
    [`file|nas|${path}`]: {
      series: 'Radio', season: 0, number: 0, title: path, source: 'listen', page_url: 'folder:nas|Radio', file_key: `file|nas|${path}`,
      position: 600, duration: 1800, watched: false, updatedAt: 5, ...more,
    } as WatchEntry,
  })
  const radio = titles(file('Radio/1.mp3', 30), file('Radio/2.mp3', 30), file('Radio/10.mp3', 8))
  const songs = titles(file('Songs/a.mp3', 3), file('Songs/b.mp3', 12), file('Songs/c.mp4', 90, false))
  const names = (t: DownloadedTitle[], w = {}) => audioFolders(t, w).map(f => f.name)

  it('takes a folder whose files last ten minutes on average, and leaves songs out', () => {
    expect(names([...radio, ...songs])).toEqual(['Radio'])
    expect(names(titles(file('A/a.mp3', 10)))).toEqual(['A'])
    expect(names(titles(file('A/a.mp3', 9.9)))).toEqual([])
    expect(names(titles(file('A/a.mp3', 0)))).toEqual([])
  })
  it('takes a folder of songs once one was played from Media', () => {
    expect(names(songs, entry('Songs/a.mp3'))).toEqual(['Songs'])
  })
  it('goes on with the file stopped halfway, then with the one after', () => {
    const going = (w: Record<string, WatchEntry>) => goingFolders(audioFolders(radio, w), w).map(g => [g.path, g.kind, g.at])
    expect(going({})).toEqual([])
    expect(going(entry('Radio/2.mp3'))).toEqual([['Radio/2.mp3', 'resume', 600]])
    expect(going(entry('Radio/2.mp3', { watched: true }))).toEqual([['Radio/10.mp3', 'next', 0]])
    expect(going(entry('Radio/10.mp3', { watched: true }))).toEqual([])
    expect(going(entry('Radio/2.mp3', { dismissedAt: 6 }))).toEqual([])
  })
  it('puts the next file in the list of what is under way, once', () => {
    const list = (w: Record<string, WatchEntry>) => withNextHeard(watching(w), audioFolders(radio, w), w).map(i => [i.series, i.resume.title, i.isNextUp, i.file_key])
    expect(list(entry('Radio/2.mp3', { title: '2' }))).toEqual([['Radio', '2', false, 'file|nas|Radio/2.mp3']])
    expect(list(entry('Radio/2.mp3', { watched: true }))).toEqual([['Radio', '10', true, 'file|nas|Radio/10.mp3']])
  })
  it('keeps apart two folders with one name', () => {
    expect(watching({ ...entry('Radio/1.mp3'), ...entry('B/Radio/1.mp3', { page_url: 'folder:nas|B/Radio' }) })).toHaveLength(2)
  })
  it('is pictured by the file to go on with, else the first one read', () => {
    const f = (path: string, read: Span[]) => ({ path, read, duration: 9, language: null, voices: [] })
    const files = [f('10', [[0, 9]]), f('2', [[0, 9]]), f('3', [])]
    expect(pictured(files, '10')!.path).toBe('10')
    expect(pictured(files, '3')!.path).toBe('2')
    expect(pictured([f('3', [])], '3')).toBeUndefined()
  })
})
