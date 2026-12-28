import { describe, expect, it } from 'vitest'
import { cellTrouble, verdictOf, type Cell, type Situation } from './perfMatrix'

// Bandwidth (Mb/s) and GPU speed per quality and rate.
const G: Record<number, Record<number, [number, number | null]>> = {
  720: { 24: [3.2, null], 30: [3.6, 3.0], 48: [4.9, 1.9], 60: [5.5, 1.5] },
  1080: { 24: [6.0, null], 30: [6.7, 1.25], 48: [8.5, 0.9], 60: [9.5, 0.7] },
  2160: { 24: [13.2, null], 30: [14.8, 0.5], 48: [18.7, 0.3], 60: [20.9, 0.25] },
}
const cells: Cell[] = Object.entries(G).flatMap(([h, row]) =>
  Object.entries(row).map(([r, [bps, speed]]) => ({ height: +h, rate: +r, drawn: +r > 24, bps: bps * 1e6, speed })))
const at = (h: number, r: number) => cells.find(c => c.height === h && c.rate === r)!
const base = (h: number, r: number, over: Partial<Situation> = {}): Situation => ({
  failed: false, paused: false, cells, current: at(h, r), height: h, best: h === 2160, link: 30e6, behind: false,
  aiShown: true, aiIn: null, serverAhead: 40, working: true, clientAhead: 25, sourceFps: 24, shown: r,
  dropped: { lately: 0, minute: 0 }, ...over,
})
const say = (s: Situation) => { const v = verdictOf(s); return [v.title, v.line, v.fix] }

describe('cellTrouble', () => {
  it('says why a choice would not play well, and nothing when it would', () => {
    const why = (h: number, r: number) => cellTrouble(at(h, r), 14e6, 24)
    expect(why(720, 60)).toBeNull()
    expect(why(1080, 48)).toBe('too heavy for the GPU, plays at 24 fps')
    expect(why(2160, 24)).toBe('close to what your connection carries')
    expect(why(2160, 30)).toBe("needs 14.8 Mb/s, more than your connection's 14.0")
    expect(cellTrouble({ ...at(720, 60), speed: 1.1 }, 14e6, 24)).toBe('close to what the GPU can draw')
    // Nothing measured yet: nothing to warn of.
    expect(cellTrouble(at(2160, 24), null, 24)).toBeNull()
  })
})

describe('verdictOf', () => {
  it('nothing plays: offers another source, whatever else is wrong', () => {
    expect(say(base(1080, 24, { failed: true, paused: true, clientAhead: 0 })))
      .toEqual(['Nothing is playing', 'No source answered.', { to: 'source' }])
  })

  it('paused comes before what the server or the buffer are at', () => {
    expect(say(base(1080, 30, { paused: true, serverAhead: 0, clientAhead: 0, shown: 0 }))).toEqual(['Paused', '1080p at 30 fps', undefined])
  })

  it('a player asking for nothing is not a slow server', () => {
    const stuck = { serverAhead: 0, clientAhead: 0 }
    expect(say(base(1080, 24, { ...stuck, working: false }))).toEqual(['Waiting for the player', 'Press play.', undefined])
    // An older server doesn't say.
    expect(verdictOf(base(1080, 24, { ...stuck, working: null })).kind).toBe('server')
  })

  it('a slow server: why, and the next choice down', () => {
    expect(say(base(1080, 24, { serverAhead: 2, busy: { label: 'CPU', value: 97.4 } })))
      .toEqual(['The server can’t keep up', '2 s ready, CPU at 97%', { to: 'height', height: 720 }])
    // Already the lowest quality: a lower rate.
    expect(verdictOf(base(720, 48, { serverAhead: 2 })).fix).toEqual({ to: 'rate', rate: 30 })
    // Already the lightest: no button.
    expect(verdictOf(base(720, 24, { serverAhead: 2 })).fix).toBeUndefined()
  })

  it('a slow connection: what it needs, and what fits', () => {
    expect(say(base(2160, 48, { link: 13.6e6 })))
      .toEqual(['Your connection is too slow', 'needs 18.7, you have 13.6 Mb/s', { to: 'height', height: 720 }])
    expect(verdictOf(base(720, 24, { link: 1e6 })).fix).toBeUndefined()
  })

  it('a GPU behind: the best rate that fits at this quality', () => {
    expect(say(base(1080, 60, { behind: true, aiShown: false })))
      .toEqual(['60 fps is too heavy', 'Playing at 24 fps instead.', { to: 'rate', rate: 30 }])
    expect(say(base(1080, 60, { behind: true })))
      .toEqual(['60 fps is too heavy', 'Shown in stretches, 24 fps in between.', { to: 'rate', rate: 30 }])
  })

  it('a buffer filling comes before the frames dropped or missing meanwhile', () => {
    expect(say(base(1080, 24, { clientAhead: 3.2, shown: 0, dropped: { lately: 3, minute: 3 } })))
      .toEqual(['Filling the buffer', '3 s so far', undefined])
  })

  it('dropped frames are named with the server and the connection fine', () => {
    expect(say(base(1080, 24, { dropped: { lately: 2, minute: 12 } })))
      .toEqual(['This device is dropping frames', '12 in the last minute', { to: 'height', height: 720 }])
    // The last ones are over 10 s old.
    expect(verdictOf(base(1080, 24, { dropped: { lately: 0, minute: 12 } })).kind).toBe('smooth')
  })

  it('is never smooth at 0 fps shown', () => {
    expect(say(base(1080, 24, { shown: 0 }))).toEqual(['Waiting for the player', 'No new frames on screen yet.', undefined])
    expect(verdictOf(base(1080, 24, { shown: 0, dropped: { lately: 24, minute: 24 } })).kind).toBe('drops')
    // Before the first count, nothing says it is stuck.
    expect(verdictOf(base(1080, 24, { shown: null })).kind).toBe('smooth')
  })

  it('AI frames on their way: when they start', () => {
    expect(say(base(720, 48, { aiShown: false, aiIn: 6.2 }))).toEqual(['48 fps starts in 7 s', 'Playing 24 fps until then.', undefined])
    expect(verdictOf(base(720, 48, { aiShown: false })).title).toBe('48 fps starts soon')
    // Its moment came, and the player has yet to say so.
    expect(verdictOf(base(720, 48, { aiShown: false, aiIn: 0 })).title).toBe('48 fps starts soon')
  })

  it('smooth: what is on screen, and where it comes from', () => {
    expect(say(base(720, 48))).toEqual(['Playing smoothly', '720p at 48 fps, with AI frames', undefined])
    expect(say(base(2160, 24))).toEqual(['Playing smoothly', '2160p at 24 fps, same as the source', undefined])
    expect(say(base(1080, 24))).toEqual(['Playing smoothly', '1080p at 24 fps', undefined])
  })

  it('a video the server cannot measure still gets one', () => {
    const blind = { cells: [], current: null, link: null, serverAhead: null, working: null, sourceFps: 0 }
    expect(say(base(1080, 24, { ...blind }))).toEqual(['Playing smoothly', '1080p', undefined])
    expect(verdictOf(base(1080, 24, { ...blind, dropped: { lately: 1, minute: 1 } })).fix).toBeUndefined()
  })
})

describe('the voices in the verdict', () => {
  const voices = (over: Partial<NonNullable<Situation['voices']>>) => ({ voices: { clash: false, say: null, dub: null, ...over } })
  const behind = { tone: 'warn' as const, title: 'French voices fell behind', line: 'Original voices until they catch up.', behind: true }
  it('asks which to keep, only while AI draws frames', () => {
    expect(verdictOf(base(720, 60, voices({ clash: true }))).kind).toBe('clash')
    expect(verdictOf(base(720, 24, voices({ clash: true }))).kind).toBe('smooth')
  })
  it('gives the graphics card back to voices that fell behind', () => {
    expect(verdictOf(base(720, 60, voices({ say: behind })))).toMatchObject({ kind: 'voices-warn', fix: { to: 'rate', rate: 24 } })
    expect(verdictOf(base(720, 24, voices({ say: behind }))).fix).toBeUndefined()
  })
  it('says what matters more first', () => {
    expect(verdictOf(base(2160, 24, { link: 10e6, ...voices({ say: behind }) })).kind).toBe('link')
  })
  it('names them once they play', () => {
    expect(verdictOf(base(720, 60, voices({ dub: 'French voices' }))).line).toBe('720p at 60 fps, with AI frames and French voices')
  })
})

describe('slowed down', () => {
  const slow = (over: Partial<Situation> = {}) => base(720, 60, { speed: 0.25, sourceFps: 6.25, ...over })
  it('says what is real and what is drawn, once nothing is wrong', () => {
    expect(verdictOf(slow())).toEqual({ kind: 'slow', tone: 'made', title: 'Slow motion, 0.25×', line: '6 real fps, 54 drawn by AI. No sound.' })
    expect(verdictOf(slow({ speed: 0.5, sourceFps: 12.5 })).line).toBe('13 real fps, 47 drawn by AI. Slowed sound.')
    expect(verdictOf(slow({ aiShown: false, aiIn: 2.4 }))).toMatchObject({ title: '60 fps starts in 3 s', line: 'Playing 6 fps until then.' })
    expect(verdictOf(slow({ link: 1e6 })).kind).toBe('link')
  })
  it('has no AI mark on its own frames, nor calls saved AI frames real', () => {
    const own = base(720, 24, { speed: 0.1, sourceFps: 0.4 })
    expect(verdictOf(own)).toMatchObject({ tone: 'ok', line: '1 real fps. No sound.' })
    expect(verdictOf({ ...own, sourceFps: 6, saved: true }).line).toBe('6 fps. No sound.')
  })
})
