/** Least time between two swaps: a segment's length (the server's 6 s), so
 *  the first refetch has landed before a second is asked for. */
const SWAP_EVERY_MS = 6000

/** Whether to fetch again, as AI frames, what was buffered at the source's
 *  rate: *last* is when that was last done, and where the video was.
 *  *pausedAt*: where it is paused, null while it plays. Paused, once per place:
 *  hls.js may keep the next segment as it was, the server then goes on asking
 *  for it, and a long pause would fetch the same video over and over. */
export function swapDue(now: number, pausedAt: number | null, last: { when: number; at: number } | null): boolean {
  return !last || (now - last.when > SWAP_EVERY_MS && pausedAt !== last.at)
}
