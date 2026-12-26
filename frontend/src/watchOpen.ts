export type WatchRecord = Record<string, string | number | undefined>

/** Whether *opened* (what the watch URL says) is to be taken up: another page, or the
 *  same one asked for again. `ask` numbers the openings; it is 0 when the page was only
 *  come back to (browser back, the mini-player), which asks for nothing. */
export function isNewOpening(browsed: WatchRecord | null, opened: WatchRecord): boolean {
  if (!browsed) return true
  if (opened.ask) return browsed.ask !== opened.ask
  // Every field, not just the URL. Switching source by clicking a language
  // badge can land on the same page_url with a different lang, and comparing
  // `u` alone dropped that navigation entirely — the hash changed and the
  // view did not.
  return [...new Set([...Object.keys(browsed), ...Object.keys(opened)])]
    .some(key => key !== 'ask' && browsed[key] !== opened[key])
}

/** What owns the player once *opened* is taken up. */
export function playerAfter(playing: WatchRecord | null, opened: WatchRecord, playOnOpen: boolean): WatchRecord | null {
  // Play on open, but never over something: whatever is already playing keeps the
  // player until it is closed, and this title is only browsed.
  if (!playing) return playOnOpen ? opened : null
  // Another file or episode of the title playing: the player moves to it, as from the playlist.
  if (opened.ask && playing.u === opened.u && (opened.f || opened.ep !== undefined)) {
    return { ...playing, lang: opened.lang, ep: opened.ep, f: opened.f, v: opened.v, ask: opened.ask }
  }
  return playing
}
