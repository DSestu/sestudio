import { describe, expect, it } from 'vitest'
import { isNewOpening, playerAfter, titleKey } from './watchOpen'

const file = (f: string, ask: number) => ({ u: 'folder:local|Clips', t: 'Clips', src: 'folder', lang: 'vf', ep: undefined, f, v: undefined, ask })

describe('opening another file of a folder', () => {
  it('moves the player to it while the first one plays', () => {
    expect(playerAfter(file('a.mp4', 1), file('b.mp4', 2), true)).toEqual(file('b.mp4', 2))
  })

  it('moves to it when the folder is sorted another way since, and takes the new order', () => {
    const sorted = { ...file('b.mp4', 2), u: 'folder:local,-added|Clips' }
    expect(playerAfter(file('a.mp4', 1), sorted, true)).toEqual(sorted)
  })

  it('plays it after the first one was stopped', () => {
    expect(isNewOpening(file('a.mp4', 1), file('b.mp4', 2))).toBe(true)
    expect(playerAfter(null, file('b.mp4', 2), true)).toEqual(file('b.mp4', 2))
  })

  it('plays the same file again after it was stopped', () => {
    expect(isNewOpening(file('a.mp4', 1), file('a.mp4', 2))).toBe(true)
  })

  it('does the same for an episode, and forgets the file asked for before', () => {
    const next = playerAfter({ ...file('a.mp4', 1), alt: 'x' }, { ...file('', 2), f: undefined, ep: 2 }, true)
    expect(next).toMatchObject({ ep: 2, f: undefined, ask: 2, alt: 'x' })
  })
})

describe('what must not take the player', () => {
  const playing = file('a.mp4', 1)

  it('coming back to the page', () => {
    expect(isNewOpening(playing, file('a.mp4', 0))).toBe(false)
    expect(playerAfter(playing, file('b.mp4', 0), true)).toBe(playing)
  })

  it('taking up one opening twice', () => {
    expect(isNewOpening(file('b.mp4', 2), file('b.mp4', 2))).toBe(false)
  })

  it('another title, or this one with no episode asked for', () => {
    expect(playerAfter(playing, { ...file('b.mp4', 2), u: 'folder:local|Other' }, true)).toBe(playing)
    expect(playerAfter(playing, { ...file('', 2), f: undefined }, true)).toBe(playing)
  })

  it('anything, with play on open off', () => {
    expect(playerAfter(null, file('a.mp4', 1), false)).toBeNull()
  })
})

describe('the view a title is shown in', () => {
  const a = { u: 'yt/a', t: 'A', src: 'youtube' }

  it('is its own for each title, and one for its seasons', () => {
    expect(titleKey({ ...a, u: 'yt/b', t: 'B' })).not.toBe(titleKey(a))
    expect(titleKey({ ...a, u: 'yt/a2' })).toBe(titleKey(a))
  })

  it('goes on from video to video through Up next, which keeps full screen', () => {
    const b = { u: 'yt/b', t: 'B', src: 'youtube', view: titleKey(a) }
    const c = { u: 'tw/c', t: 'C', src: 'twitch', view: titleKey(b) }
    expect(titleKey(c)).toBe(titleKey(a))
  })
})
