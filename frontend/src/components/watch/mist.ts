/** Left, top, width, height, in px. */
export type Box = [number, number, number, number]

/** Rows closer than this share one outline. */
const TOUCH = 6

/** Neighbouring rows as one outline round them all, those side by side in a grid
 *  each with its own. *rows*: top to bottom. */
export function mistRuns(rows: Box[]): Box[] {
  const runs: Box[] = []
  for (const row of rows) {
    const last = runs.at(-1)
    if (last && Math.abs(row[0] - last[0]) < 1 && row[1] - (last[1] + last[3]) < TOUCH) last[3] = row[1] + row[3] - last[1]
    else runs.push([...row])
  }
  return runs
}

/** What the mist says, for those who don't see it. */
export const aiSaved = (fps: number): string => `${fps} fps, AI frames saved`
