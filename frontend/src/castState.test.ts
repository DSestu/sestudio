import { afterEach, expect, it, vi } from 'vitest'
import { castNotice, follow, nearestFrame, paced, pictureOf, piecesSent, reachOf, sayOfCast } from './castState'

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
