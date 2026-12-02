/** Which of the three sources names a track: loaded files, then the queue item itself, then the library lists. */
export function pickTrackInfo<T extends { title: string }>(
  id: string, loaded: Map<string, T>, item: Map<string, T>, library: Map<string, T>,
): T | undefined {
  const own = item.get(id)
  // An item with no title still carries the audio url, so it is the last resort rather than skipped.
  return loaded.get(id) ?? (own?.title ? own : undefined) ?? library.get(id) ?? own
}
