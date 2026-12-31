import type { GameGroup, VideoInfo } from './api'

// What series a video belongs to (docs/SPEC-youtube-explore.md §2.4): the
// playlist it was opened from, a number in its title, or the game its channel
// put at the end of the title.

/** What makes two addresses the same video: YouTube has several for one. */
export function videoId(url: string): string {
  return url.match(/(?:[?&]v=|youtu\.be\/|\/shorts\/|\/live\/)([\w-]{11})/)?.[1] ?? url
}

// "[6/10]", "#6", "Partie 6", "Part 6", "Ep 6" / "Ep. 6", the rest of the
// title being the same for every part.
const MARKS = [/\[(\d+)\s*\/\s*\d+\]/, /#(\d+)\b/, /\bpartie\s+(\d+)\b/i, /\bpart\s+(\d+)\b/i, /\bep\.?\s*(\d+)\b/i]

/** The series a title belongs to and its part number, or null. */
export function seriesPart(title: string): { key: string; n: number; name: string } | null {
  for (const mark of MARKS) {
    const m = title.match(mark)
    if (m) {
      const before = title.slice(0, m.index), after = title.slice(m.index! + m[0].length)
      const key = `${before}\u0000${after}`.toLowerCase().replace(/\s+/g, ' ').trim()
      // Its name is what stands before the number, else after it, without what joined them.
      const name = [before, after].map(s => s.replace(/^[^\p{L}\p{N}]+|[\s([{\-–—:|/,.#]+$/gu, '')).find(Boolean)
      return { key: `${mark.source}|${key}`, n: Number(m[1]), name: name ?? 'Series' }
    }
  }
  return null
}

/** Whether a title ends on a name in brackets, so its channel's games are worth asking for. */
export const endsOnName = (title: string) => /\([^()]{2,60}\)[^()]*$/.test(title)

export interface Series {
  name: string
  /** In the order they are watched, this one among them. */
  videos: VideoInfo[]
  /** Where this one is. */
  at: number
}

const seriesAt = (name: string, videos: VideoInfo[], url: string): Series | null => {
  const at = videos.findIndex(v => videoId(v.page_url) === videoId(url))
  return at >= 0 && videos.length > 1 ? { name, videos, at } : null
}

function numbered(video: VideoInfo, others: VideoInfo[]): Series | null {
  const me = seriesPart(video.title)
  if (!me) return null
  const parts = new Map([[me.n, video]])
  for (const v of others) {
    const p = seriesPart(v.title)
    if (p && p.key === me.key && !parts.has(p.n)) parts.set(p.n, v)
  }
  return seriesAt(me.name, [...parts].sort((a, b) => a[0] - b[0]).map(([, v]) => v), video.page_url)
}

function ofGame(url: string, games: GameGroup[]): Series | null {
  const all = games.flatMap(g => g.videos)
  const game = all.find(v => videoId(v.page_url) === videoId(url))?.game
  // The channel's list is newest first.
  return game ? seriesAt(game, all.filter(v => v.game === game).reverse(), url) : null
}

/** The first series that has this video: its playlist, its numbers, its game. */
export function seriesOf(video: VideoInfo, { list, others, games }: {
  list: { name: string; videos: VideoInfo[] } | null
  others: VideoInfo[]
  games: GameGroup[]
}): Series | null {
  return (list && seriesAt(list.name, list.videos, video.page_url)) ?? numbered(video, others) ?? ofGame(video.page_url, games)
}
