// Keyboard moves along the tape (F12): the next index for a key, as a pure function.

export const TYPEAHEAD_MS = 500

export interface TypeAhead { text: string; at: number }

/** Letters typed within 500 ms build one prefix. */
export function typeAhead(prev: TypeAhead, key: string, now: number): TypeAhead {
  return { text: (now - prev.at < TYPEAHEAD_MS ? prev.text : '') + key.toLowerCase(), at: now }
}

/**
 * Where focus goes for `key` from track `i`, or null when the key is not one of ours.
 * `page` is the tracks visible in the viewport; `playing` the playing track's index (-1 if none);
 * `typed` the type-ahead prefix, matched from the track after `i` and wrapping round.
 */
export function nextTapeIndex(key: string, i: number, titles: string[], page: number, playing: number, typed = ''): number | null {
  const last = titles.length - 1
  if (last < 0) return null
  const clamp = (n: number) => Math.min(last, Math.max(0, n))
  switch (key) {
    case 'ArrowRight': return clamp(i + 1)
    case 'ArrowLeft': return clamp(i - 1)
    case 'Home': return 0
    case 'End': return last
    case 'PageDown': return clamp(i + (page > 0 ? page : 10))
    case 'PageUp': return clamp(i - (page > 0 ? page : 10))
    case 'p': case 'P': return playing >= 0 ? playing : null
  }
  if (!typed) return null
  const p = typed.toLowerCase()
  for (let k = 1; k <= titles.length; k++) {
    const j = (i + k) % titles.length
    if (titles[j].toLowerCase().startsWith(p)) return j
  }
  return null
}
