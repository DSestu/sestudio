import type { SourceListing } from './useSourceListings'
import { isOtherListing } from './titleMatch'

/** One stream host to try for an episode, on the open site or another. */
export interface Entrant {
  /** The host's name on the open site; `rivalId` on another. */
  id: string
  source: string
  provider: string
  embed_url: string
  /** The site's name, for one on another site. */
  site?: string
}

/** What a stream turned out to be, once it loaded. */
export interface Measured {
  /** The picture's height, as 16:9: a wide film's 800 lines are 1080. */
  lines: number
  /** Seconds; 0 when unknown. */
  duration: number
  /** Whether any browser decodes it. */
  safe: boolean
}

export const rivalId = (listing: Pick<SourceListing, 'source' | 'page_url'>, host: string) =>
  `${listing.source}|${listing.page_url}|${host}`

/** The other sites' hosts for this episode in this language. A listing that
 *  looks like another title is left out: only the viewer can pick it. */
export function rivalsOf(
  listings: SourceListing[], episode: number, lang: string, seriesName: string, own: Record<string, string>,
): Entrant[] {
  // Sites share hosts: the same embed is tried once.
  const seen = new Set(Object.values(own))
  const found: Entrant[] = []
  for (const l of listings) {
    if (l.current || l.loading || l.failed || isOtherListing(l, listings, seriesName)) continue
    if (!(l.epLangs[episode] ?? l.langs).includes(lang)) continue
    for (const [host, url] of Object.entries(l.embeds[episode] ?? {})) {
      if (seen.has(url)) continue
      seen.add(url)
      found.push({ id: rivalId(l, host), source: l.source, provider: host, embed_url: url, site: l.label })
    }
  }
  return found
}

/** Taller by less than this is the same picture: 1072 lines and 1080. */
const TALLER = 1.1
/** Two lengths further apart than this are not the same video. */
const SAME_LENGTH = 0.02

/** Whether *to* plays on from where *from* is: another site may have filed
 *  another cut, or another title, under this episode. */
function sameVideo(from: Measured, to: Measured, otherSite: boolean): boolean {
  if (!from.duration || !to.duration) return !otherSite
  return Math.abs(from.duration - to.duration) <= SAME_LENGTH * from.duration
}

/**
 * Whether to leave *playing* for a better picture, and whether the race is over.
 *
 * One move at most: at once to a picture as tall as *enough* (what the screen
 * shows, or the quality picked), else to the best there is when all answered
 * (`final`). *order*: every entrant, the preferred first, which settles ties.
 */
export function verdict(
  playing: string, order: Entrant[], measured: Record<string, Measured>, enough: number, final: boolean,
): { over: boolean; to: string | null } {
  const from = measured[playing]
  if (!from?.lines) return { over: final, to: null }
  const shown = (m: Measured) => Math.min(m.lines, enough)
  if (shown(from) * TALLER > enough) return { over: true, to: null }
  const site = order.find(e => e.id === playing)?.site
  let best: Entrant | null = null
  for (const e of order) {
    const m = measured[e.id]
    if (!m?.safe || shown(m) < shown(from) * TALLER || !sameVideo(from, m, e.site !== site)) continue
    if (!best || shown(m) > shown(measured[best.id])) best = e
  }
  const over = final || (!!best && shown(measured[best.id]) * TALLER > enough)
  return { over, to: over ? best?.id ?? null : null }
}
