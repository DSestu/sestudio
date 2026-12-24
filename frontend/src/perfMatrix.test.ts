import { describe, expect, it } from 'vitest'
import { cellStatus, verdictOf, type Cell, type Situation } from './perfMatrix'

// The mockups' table: bandwidth (Mb/s) and GPU speed per quality and rate.
const G: Record<number, Record<number, [number, number | null]>> = {
  720: { 24: [3.2, null], 30: [3.6, 3.0], 48: [4.9, 1.9], 60: [5.5, 1.5] },
  1080: { 24: [6.0, null], 30: [6.7, 1.25], 48: [8.5, 0.9], 60: [9.5, 0.7] },
  2160: { 24: [13.2, null], 30: [14.8, 0.5], 48: [18.7, 0.3], 60: [20.9, 0.25] },
}
const cells = (rates: number[], source = 24): Cell[] => Object.entries(G).flatMap(([h, row]) =>
  rates.map(r => ({ height: +h, rate: r, drawn: r > source, bps: row[r][0] * 1e6, speed: r > source ? row[r][1] : null })))
const L = 14e6
const at = (all: Cell[], h: number, r: number) => all.find(c => c.height === h && c.rate === r)!
const base = (all: Cell[], h: number, r: number, over: Partial<Situation> = {}): Situation => ({
  cells: all, current: at(all, h, r), link: L, behind: false, aiShown: true, serverAhead: 40, working: true, clientAhead: 25,
  sourceFps: 24, preparing: false, hasAi: all.some(c => c.drawn), ...over,
})

describe('cellStatus', () => {
  const all = cells([24, 30, 48, 60])
  it('reads the mockup matrix', () => {
    const word = (h: number, r: number) => cellStatus(at(all, h, r), L, 24).word
    expect([word(720, 60), word(1080, 48), word(2160, 24), word(2160, 30)]).toEqual(['Fits', '24 fps', 'Tight', "Won't fit"])
  })
})

describe('verdictOf', () => {
  const all = cells([24, 30, 48, 60])

  it('names the GPU, and the settings that keep AI frames on screen', () => {
    const v = verdictOf(base(all, 1080, 48, { behind: true }))
    expect(v.tone).toBe('warn')
    expect(v.lead).toBe('AI frames are the slow part: the GPU draws 1080p48 at 0.9× real time, so you see the source’s 24 fps.')
    expect(v.hint).toBe('720p48 or 1080p30 keep the AI frames on screen.')
  })

  it('names the server only while it is making video', () => {
    const stuck = { serverAhead: 0, clientAhead: 0 }
    expect(verdictOf(base(all, 1080, 48, stuck)).key).toMatch(/^server/)
    expect(verdictOf(base(all, 1080, 48, { ...stuck, working: false })).key).toMatch(/^idle/)
    // An older server doesn't say.
    expect(verdictOf(base(all, 1080, 48, { ...stuck, working: null })).key).toMatch(/^server/)
  })

  it('names the connection, and what fits at the same rate', () => {
    const v = verdictOf(base(all, 2160, 48, { link: 13.6e6 }))
    expect(v.lead).toBe('Your connection is the slow part: 13.6 Mb/s, but 2160p48 needs 18.7.')
    expect(v.hint).toBe('The buffer is draining; 720p48 fits.')
    expect(v.shortHint).toBe('Try 720p48.')
  })

  it('offers more when nothing limits', () => {
    expect(verdictOf(base(all, 720, 48)).lead).toBe('AI frames on screen: the GPU draws 720p48 at 1.9× real time, with room to spare.')
    expect(verdictOf(base(all, 1080, 24)).hint).toBe('Your connection could carry 1080p30 with AI.')
  })

  it('says AI frames are on their way until they are on screen', () => {
    const v = verdictOf(base(all, 720, 48, { aiShown: false }))
    expect(v.lead).toBe('AI frames on their way: the GPU draws 720p48 at 1.9× real time.')
    expect(v.hint).toBe('You see the source’s 24 fps until then.')
    expect(v.shortLead).toMatch(/^AI frames on their way/)
  })

  it('keeps one key while only the figures change', () => {
    const a = verdictOf(base(all, 2160, 48, { link: 13.6e6 }))
    const b = verdictOf(base(all, 2160, 48, { link: 13.8e6 }))
    expect(a.lead).not.toBe(b.lead)
    expect(a.key).toBe(b.key)
  })

  it('without AI, says how the next quality up fares', () => {
    expect(verdictOf(base(cells([24]), 1080, 24)).hint).toBe('2160p would be tight on your connection.')
    const thirty = cells([24, 30], 30)
    expect(verdictOf(base(thirty, 1080, 30, { sourceFps: 30 })).hint).toBe("2160p at 30 fps won't fit; at 24 fps it would be tight.")
  })

  it('while AI is being set up, says so', () => {
    const v = verdictOf(base(cells([24]), 1080, 24, { preparing: true }))
    expect(v.hint).toBe('AI frame rates are being set up.')
    expect(v.shortLead).toBe('AI frame rates are being set up.')
  })
})
