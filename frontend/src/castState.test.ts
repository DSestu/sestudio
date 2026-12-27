import { afterEach, expect, it, vi } from 'vitest'
import { castNotice, castVerdict, follow, nearestFrame, paced, pictureOf, piecesSent, reachOf, sayOfCast, sendVerdict } from './castState'

afterEach(() => { vi.useRealTimers() })

it('one answer missed says nothing, two say who does not answer', () => {
  expect([0, 1, 2, 9].map(n => reachOf(n, 'tv'))).toEqual(['ok', 'ok', 'tv', 'tv'])
  expect(reachOf(2, 'server')).toBe('server')
})

it('the position goes on between answers, is eased under a second and jumps past it', () => {
  expect(follow(null, 40, 0.1, true)).toBe(40)
  expect(follow(10, 10.1, 0.1, true)).toBeCloseTo(10.1)
  const eased = follow(10, 10.6, 0.1, true)
  expect(eased).toBeGreaterThan(10.1)
  expect(eased).toBeLessThan(10.6)
  expect(follow(10, 300, 0.1, true)).toBe(300)
  expect(follow(10, 10, 5, false)).toBe(10)
})

it('a DLNA TV has one piece of AI frames, up to the last sent, and none without them', () => {
  expect(piecesSent('ai', 100, 18)).toEqual([{ start: 100, end: 118, sent: true, drawing: null }])
  expect(piecesSent('reencoded', 100, 18)).toEqual([])
  expect(piecesSent('ai', 100, null)).toEqual([])
})

it('the picture is the nearest of the ten frames, which lie at 5 to 90 % of the video', () => {
  expect([0, 5, 9, 11, 50, 89, 100].map(at => nearestFrame(at, 100))).toEqual([0, 0, 0, 1, 5, 9, 9])
  expect(nearestFrame(30, 0)).toBe(0)
})

it('a frame comes before the still, the still before the poster, and a private video shows none', () => {
  const frame = { src: 'blob:1', at: 3 }
  expect(pictureOf({ locked: false, frame, still: 's', poster: 'p' })).toBe(frame)
  expect(pictureOf({ locked: false, still: 's', poster: 'p' })).toEqual({ src: 's', at: null })
  expect(pictureOf({ locked: false, still: '', poster: 'p' })).toEqual({ src: 'p', at: null })
  expect(pictureOf({ locked: false })).toBeNull()
  expect(pictureOf({ locked: true, frame, still: 's' })).toBe('lock')
})

it('a drag of a second sends six values at most, the last among them', () => {
  vi.useFakeTimers()
  const sent: number[] = []
  const send = paced<number>(v => sent.push(v), 200)
  for (let i = 1; i <= 50; i++) { send(i); vi.advanceTimersByTime(20) }
  vi.advanceTimersByTime(1000)
  expect(sent.length).toBeLessThanOrEqual(6)
  expect(sent[0]).toBe(1)
  expect(sent.at(-1)).toBe(50)
})

it('what the TV did not do is said for a while', () => {
  vi.useFakeTimers()
  sayOfCast('The TV did not pause')
  vi.advanceTimersByTime(5000)
  expect(castNotice()).toBe('The TV did not pause')
  vi.advanceTimersByTime(5000)
  expect(castNotice()).toBeNull()
})

const cell = (rate: number, speed: number | null) => ({ height: 1080, rate, drawn: speed !== null, bps: 4e6, speed })
const calm: Parameters<typeof castVerdict>[0] = {
  tv: 'LG', reach: 'ok', long: false, notice: null, place: null, refused: null, changed: null, waiting: null, slow: null, subtitles: true,
  playing: {
    failed: false, paused: false, cells: [cell(24, null), cell(48, 1.6)], current: cell(48, 1.6), height: 1080, best: true, link: null, behind: false,
    aiShown: true, aiIn: null, serverAhead: 18, working: null, clientAhead: 99, sourceFps: 24, shown: null, dropped: { lately: 0, minute: 0 },
    voices: { clash: false, say: null, dub: 'French voices' },
  },
}

it('the first trouble of a cast is said, in the order of the spec', () => {
  // From the least to the most: each added one takes the place of the last.
  const say = { tone: 'warn' as const, title: 'French voices fell behind', line: '', behind: true }
  const steps: [Partial<typeof calm>, Partial<typeof calm.playing>, string][] = [
    [{}, {}, 'Playing smoothly'],
    [{}, { voices: { clash: false, say, dub: null } }, 'French voices fell behind'],
    [{}, { serverAhead: 3 }, 'The server can’t keep up'],
    [{}, { behind: true, aiShown: false }, '48 fps is too heavy'],
    [{ waiting: 'frames' }, {}, 'Drawing the first frames'],
    [{}, { voices: { clash: true, say, dub: null } }, 'This graphics card can’t do both'],
    [{}, { paused: true }, 'Paused'],
    [{ refused: { asked: '720p', still: 'at 1080p' } }, {}, 'Still at 1080p'],
    [{ reach: 'tv' }, {}, 'LG isn’t answering'],
  ]
  let now = calm
  for (const [cast, playing, title] of steps) {
    now = { ...now, ...cast, playing: { ...now.playing, ...playing } }
    expect(castVerdict(now).title).toBe(title)
  }
})

it('each trouble of a cast has its way out', () => {
  const fix = (cast: Partial<typeof calm>, playing: Partial<typeof calm.playing> = {}) =>
    castVerdict({ ...calm, ...cast, playing: { ...calm.playing, ...playing } }).fix
  expect(fix({ reach: 'tv' })).toBeUndefined()
  expect(fix({ reach: 'server', long: true })).toEqual({ to: 'here' })
  expect(fix({ refused: { asked: '720p', still: 'at 1080p' } })).toEqual({ to: 'again' })
  expect(fix({ place: 572 })).toEqual({ to: 'place', at: 572 })
  expect(fix({}, { behind: true })).toEqual({ to: 'rate', rate: 24 })
  const say = { tone: 'warn' as const, title: '', line: '', behind: true }
  expect(fix({}, { voices: { clash: false, say, dub: null } })).toEqual({ to: 'subs' })
  expect(castVerdict({ ...calm, changed: { to: '720p', secs: 18 } }).line).toBe('On the TV in about 18 s.')
})

it('Send to TV: one thing said at a time, and a button that is its way out', () => {
  const calm = {
    tv: 'Salon', last: 'Salon', looking: false, lookFailed: null, found: 2, source: true, clash: false, replaces: null,
    sending: null, failed: null, drawn: false, plays: '1080p at 24 fps', cost: null,
  }
  const of = (s: Partial<Parameters<typeof sendVerdict>[0]>) => {
    const { title, button } = sendVerdict({ ...calm, ...s })
    return [title, button && `${button.text}${button.off ? ' (off)' : ''}`]
  }
  expect(of({})).toEqual(['Ready to play', 'Play on Salon'])
  expect(of({ tv: null, looking: true })).toEqual(['Looking for TVs', 'Play on Salon (off)'])
  expect(of({ tv: null, found: 0 })).toEqual(['No TV found', 'Look again'])
  expect(of({ tv: null, found: 0, lookFailed: 'The server did not answer.' })).toEqual(['Could not look for TVs', 'Look again'])
  expect(of({ tv: null })).toEqual(['Pick a TV', 'Play (off)'])
  expect(of({ clash: true, replaces: 'Bleach' })).toEqual(['This graphics card can’t do both', null])
  expect(of({ replaces: 'Bleach, episode 2' })).toEqual(['Replaces Bleach, episode 2 on this TV', 'Play on Salon'])
  expect(of({ sending: 3, looking: true })).toEqual(['Waiting for the TV to start', 'Cancel'])
  expect(of({ failed: 'It refused it.' })).toEqual(['The TV did not start the video', 'Try again'])
  expect(of({ source: false })).toEqual(['Nothing to play yet', 'Play (off)'])
  // Its length only once it is long; the way without AI's frames only when they were asked.
  expect(sendVerdict({ ...calm, sending: 15 }).line).not.toMatch(/15/)
  expect(sendVerdict({ ...calm, sending: 16 }).line).toMatch(/^16 s/)
  expect([true, false].map(drawn => sendVerdict({ ...calm, failed: 'x', drawn }).plain)).toEqual([true, false])
  expect(sendVerdict({ ...calm, cost: { rate: 48, speed: 1.62 } }).line).toBe('48 fps is drawn 1.6× faster than it plays')
  expect(sendVerdict({ ...calm, cost: { rate: 48, speed: 0.8 } }).tone).toBe('warn')
})
