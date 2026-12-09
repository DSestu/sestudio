import type { VideoInfo } from './api'

// Numbered series in video titles (docs/SPEC-youtube-browsing.md §3.3):
// "[6/10]", "#6", "Partie 6", "Part 6", "Ep 6" / "Ep. 6", the rest of the
// title being the same for every part.
const MARKS = [/\[(\d+)\s*\/\s*\d+\]/, /#(\d+)\b/, /\bpartie\s+(\d+)\b/i, /\bpart\s+(\d+)\b/i, /\bep\.?\s*(\d+)\b/i]

/** The series a title belongs to and its part number, or null. */
export function seriesPart(title: string): { key: string; n: number } | null {
  for (const mark of MARKS) {
    const m = title.match(mark)
    if (m) {
      const key = (title.slice(0, m.index) + '\u0000' + title.slice(m.index! + m[0].length)).toLowerCase().replace(/\s+/g, ' ').trim()
      return { key: `${mark.source}|${key}`, n: Number(m[1]) }
    }
  }
  return null
}

/** The other parts of *title*'s series among *videos*, by part number. */
export function seriesParts(title: string, videos: VideoInfo[]): { next: VideoInfo | null; earlier: VideoInfo[] } {
  const me = seriesPart(title)
  if (!me) return { next: null, earlier: [] }
  const parts = new Map<number, VideoInfo>()
  for (const v of videos) {
    const p = seriesPart(v.title)
    if (p && p.key === me.key && !parts.has(p.n)) parts.set(p.n, v)
  }
  const earlier = [...parts.entries()].filter(([n]) => n < me.n).sort((a, b) => b[0] - a[0]).map(([, v]) => v)
  return { next: parts.get(me.n + 1) ?? null, earlier }
}
