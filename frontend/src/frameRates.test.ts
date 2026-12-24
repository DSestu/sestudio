import { describe, expect, it } from 'vitest'
import { withFps } from './frameRates'

describe('withFps', () => {
  it('sets, replaces and drops the rate, keeping the rest of the URL', () => {
    const url = withFps('/api/stream/hls?token=a%2Bb', 60)
    expect(url).toBe('/api/stream/hls?token=a%2Bb&fps=60')
    expect(withFps(url, 120)).toBe('/api/stream/hls?token=a%2Bb&fps=120')
    expect(withFps(url, 0)).toBe('/api/stream/hls?token=a%2Bb')
  })
})
