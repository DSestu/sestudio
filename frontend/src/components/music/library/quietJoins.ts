// Quiet joins (SPEC-music-queue-room): only a rough join with a problem the user hasn't kept says
// anything; Fix all moves each one's second track to its better spot and applies the result once.

/** The joins worth a word: rough, with a problem still counted (a kept join has none). */
export function loudJoins(marks: readonly ({ mark: string } | undefined)[] | undefined, problems: (i: number) => string[], rows: number): number[] {
  const out: number[] = []
  for (let i = 0; i < rows - 1; i++) if (marks?.[i]?.mark === 'rough' && problems(i).length > 0) out.push(i)
  return out
}

/** A new order of track ids as playlist item ids: a track in twice takes its items in turn, and items
 *  the order doesn't name (a track not loaded) keep their place at the end. */
export function itemOrder(order: readonly string[], items: readonly { item_id: string; track_id: string }[]): string[] {
  const pool = new Map<string, string[]>()
  for (const it of items) pool.set(it.track_id, [...(pool.get(it.track_id) ?? []), it.item_id])
  const ids = order.flatMap(t => pool.get(t)?.shift() ?? [])
  const used = new Set(ids)
  return [...ids, ...items.filter(it => !used.has(it.item_id)).map(it => it.item_id)]
}
