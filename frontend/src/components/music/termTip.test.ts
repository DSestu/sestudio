import { afterEach, describe, expect, it, vi } from 'vitest'
import { longPress, place } from './termTip'

afterEach(() => vi.useRealTimers())

describe('longPress', () => {
  it('fires after the delay, and the click that follows is flagged once', () => {
    vi.useFakeTimers()
    const fire = vi.fn()
    const p = longPress(fire, 500)
    p.start()
    vi.advanceTimersByTime(499)
    expect(fire).not.toHaveBeenCalled()
    vi.advanceTimersByTime(1)
    expect(fire).toHaveBeenCalledOnce()
    expect(p.fired()).toBe(true)
    expect(p.fired()).toBe(false)
  })
  it('a lifted finger cancels it', () => {
    vi.useFakeTimers()
    const fire = vi.fn()
    const p = longPress(fire, 500)
    p.start(); vi.advanceTimersByTime(300); p.cancel(); vi.advanceTimersByTime(500)
    expect(fire).not.toHaveBeenCalled()
    expect(p.fired()).toBe(false)
  })
})

describe('place', () => {
  const box = { left: 100, right: 140, top: 300, bottom: 320 }
  it('goes above, centred, when there is room', () => {
    expect(place(box, 200, 80, 1000, 800)).toEqual({ left: 20, top: 212, above: true })
  })
  it('goes below near the top of the screen', () => {
    const p = place({ ...box, top: 20, bottom: 40 }, 200, 80, 1000, 800)
    expect(p.above).toBe(false); expect(p.top).toBe(48)
  })
  it('is clamped to the viewport sides', () => {
    expect(place({ ...box, left: 0, right: 10 }, 200, 80, 1000, 800).left).toBe(8)
    expect(place({ ...box, left: 990, right: 1000 }, 200, 80, 1000, 800).left).toBe(792)
  })
})
