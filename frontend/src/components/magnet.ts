// The pull between two tabs (useSwipeTabs): a page holds at first, comes free and
// catches up with the finger, then clicks onto the next tab before the finger is there.

export interface Grip { free: boolean; latched: boolean }
export const HELD: Grip = { free: false, latched: false }

// Each pair is the way in and the way back out, apart so a still finger never flickers.
const FREE = [0.16, 0.09]
const LATCH = [0.72, 0.62]

/** Where the page goes when the finger is `d` of a page towards the next tab (0 to 1). */
export function magnet(d: number, was: Grip): Grip & { at: number } {
  const free = d > FREE[was.free ? 1 : 0]
  const latched = free && d > LATCH[was.latched ? 1 : 0]
  return { free, latched, at: latched ? 1 : free ? d : Math.max(0, d) * 0.3 }
}

/** Whether letting go changes tab. `flick` is the finger's speed towards the next tab, in px/ms. */
export const lands = (grip: Grip, flick: number) => (grip.free ? flick > -0.45 : flick > 0.45)

/** The tab pill, in tabs from the left, `t` of the way from tab `a` to tab `b`: its front edge leads. */
export function pillAt(a: number, b: number, t: number): { left: number; width: number } {
  const lead = 1 - (1 - t) ** 1.9
  const trail = t ** 1.9
  const [l, r] = b > a ? [trail, lead] : [lead, trail]
  const left = a + (b - a) * l
  return { left, width: 1 + (b - a) * (r - l) }
}
