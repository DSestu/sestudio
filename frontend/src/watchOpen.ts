import { FOLDER_SOURCE, parseFolderUrl } from './api'

export type WatchRecord = Record<string, string | number | undefined>

/** A show's seasons are separate pages but one title: the view is keyed by the
 *  title, so moving between its seasons keeps the page (and the player) mounted.
 *  A video reached by Up next takes over the view of the one before (`view`). */
export function titleKey(rec: WatchRecord): string {
  return rec.view ? String(rec.view) : `${rec.src ?? 'fstream'}|${rec.t}`
}

/** Whether two pages are one, a folder being the same one in whatever order it is listed. */
function samePage(a: WatchRecord, b: WatchRecord): boolean {
  if (a.u === b.u) return true
  if (a.src !== FOLDER_SOURCE || b.src !== FOLDER_SOURCE) return false
  const x = parseFolderUrl(String(a.u)), y = parseFolderUrl(String(b.u))
  return x.storage === y.storage && x.path === y.path
}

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
  if (opened.ask && samePage(playing, opened) && (opened.f || opened.ep !== undefined)) {
    return { ...playing, u: opened.u, lang: opened.lang, ep: opened.ep, f: opened.f, after: opened.after, v: opened.v, ask: opened.ask }
  }
  return playing
}
