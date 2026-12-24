import { describe, expect, it } from 'vitest'
import { framesOfMaster, framesUrlOf, isOwnQualityCut, withHeight } from './frameRates'

describe('withHeight', () => {
  const master = 'http://h:8080/api/stream/proxy?token=a%2Bb'

  it('cuts to the best variant for Best, never the whole master', () => {
    const url = withHeight(master, 0)
    expect(url).toBe('http://h:8080/api/stream/proxy?token=a%2Bb&best=1')
    expect(isOwnQualityCut(url)).toBe(true)
  })

  it('swaps one pick for another', () => {
    expect(withHeight(withHeight(master, 0), 720)).toBe('http://h:8080/api/stream/proxy?token=a%2Bb&height=720')
  })

  it('leaves the server ladders and the bare master out', () => {
    expect(isOwnQualityCut(master)).toBe(false)
    expect(isOwnQualityCut('http://h/api/stream/hls?token=x&live=1')).toBe(false)
  })
})

describe('framesUrlOf', () => {
  it('is the re-encoding played, else the one a master switches to for frame rates', () => {
    const ladder = '/api/stream/hls?token=t'
    expect(framesUrlOf({ kind: 'hls', proxy_url: ladder })).toBe(ladder)
    expect(framesUrlOf({ kind: 'hls', proxy_url: '/api/stream/proxy?token=t', frames_url: ladder })).toBe(ladder)
    expect(framesUrlOf({ kind: 'hls', proxy_url: '/api/stream/proxy?token=t' })).toBeNull()
  })
})

describe('framesOfMaster', () => {
  it('turns a cut master into its re-encoded playlist, keeping its token', () => {
    expect(framesOfMaster('http://h:8080/api/stream/proxy?token=a%2Bb&height=720&pt=x'))
      .toBe('http://h:8080/api/stream/hls?token=a%2Bb&pt=x')
  })
})
