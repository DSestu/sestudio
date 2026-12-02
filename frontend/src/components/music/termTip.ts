// The timing and placement of a Term tooltip, kept pure so node tests can reach them.

export const HOVER_MS = 400
export const PRESS_MS = 500

/** A long-press timer: start() on touch down, cancel() on up/move/leave; `fired()` tells the click that follows to stand down. */
export function longPress(fire: () => void, ms = PRESS_MS) {
  let timer: ReturnType<typeof setTimeout> | undefined
  let done = false
  return {
    start() { done = false; clearTimeout(timer); timer = setTimeout(() => { done = true; fire() }, ms) },
    cancel() { clearTimeout(timer) },
    /** True once the press fired; reading it clears it (one click is swallowed). */
    fired() { const d = done; done = false; return d },
  }
}

/** Where a card of `w` x `h` goes for a trigger box: above it when there is room, else below; clamped to the viewport. */
export function place(r: { left: number; right: number; top: number; bottom: number }, w: number, h: number, vw: number, vh: number) {
  const left = Math.max(8, Math.min(vw - w - 8, (r.left + r.right) / 2 - w / 2))
  const above = r.top - h - 8 >= 8 || r.bottom + h + 8 > vh
  const top = above ? Math.max(8, r.top - h - 8) : r.bottom + 8
  return { left, top, above }
}
