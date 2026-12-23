import { describe, expect, it } from 'vitest'
import { diagnose, IDLE, type Reading } from './playbackDiagnosis'

const base: Reading = {
  serverAhead: 40,
  working: true,
  clientAhead: 30,
  link: 20e6,
  need: { label: 'Now 1080p24', bps: 6e6 },
  others: [
    { label: 'Best rate 1080p48', bps: 8.5e6 },
    { label: 'Best of both 2160p48', bps: 25e6 },
  ],
  load: [{ label: 'GPU', value: 40 }],
}

describe('diagnose', () => {
  it('blames nobody when the player asks for nothing', () => {
    expect(diagnose({ ...base, serverAhead: 0, clientAhead: 0, working: false })).toEqual({ warn: false, text: IDLE })
    // The end of the video: all made, nothing more to ask for.
    expect(diagnose({ ...base, serverAhead: 3, working: false })?.text).not.toMatch(/slow part/)
  })

  it('blames the server when it has little ready, naming a part that is maxed out', () => {
    const v = diagnose({ ...base, serverAhead: 2, clientAhead: 2, load: [{ label: 'GPU', value: 97 }] })
    expect(v?.warn).toBe(true)
    expect(v?.text).toMatch(/^The server is the slow part: it has 2 s ready past the playhead, GPU at 97%\./)
  })

  it('blames the connection when it is slower than the quality playing needs', () => {
    const v = diagnose({ ...base, link: 4e6 })
    expect(v).toEqual({
      warn: true,
      text: 'Your connection is the slow part: 4.0 Mb/s, but now 1080p24 needs 6.0 Mb/s. Lower the quality or the frame rate.',
    })
  })

  it('offers the most demanding setting the link carries with room to spare', () => {
    expect(diagnose(base)?.text).toBe('Nothing is limiting playback. Your connection could carry best rate 1080p48.')
    expect(diagnose({ ...base, link: 40e6 })?.text).toMatch(/best of both 2160p48\.$/)
  })

  it('says the buffer is filling when it is low but nothing is slow', () => {
    expect(diagnose({ ...base, clientAhead: 2 })).toMatchObject({ warn: false, text: expect.stringMatching(/^Filling the buffer, 2 s/) })
  })

  it('on a TV, points at the TV once the server keeps up', () => {
    expect(diagnose({ ...base, clientAhead: null, link: null, need: null, others: [] })?.text).toMatch(/Stutter on the TV/)
  })

  it('says nothing before anything is measured', () => {
    expect(diagnose({ serverAhead: null, working: null, clientAhead: null, link: null, need: null, others: [], load: [] })).toBeNull()
  })
})
