import type { VideoInfo } from './api'
import { shuffled } from './components/music/adding'

const NEWEST = 4

/**
 * A channel's videos for the watch page's side list: in turn one of its newest,
 * one of its most viewed and one older upload, the last two in random order.
 * Every video is kept, once: Up next looks for a series' parts in them all.
 * Without a popular list (Twitch, a failed feed) they stay newest first.
 */
export function channelMix(latest: VideoInfo[], popular: VideoInfo[], exceptUrl: string): VideoInfo[] {
  const uploads = latest.filter(v => v.page_url !== exceptUrl)
  if (!popular.length) return uploads
  const newest = uploads.slice(0, NEWEST)
  const taken = new Set([exceptUrl, ...newest.map(v => v.page_url)])
  const hits = shuffled(popular.filter(v => !taken.has(v.page_url)))
  hits.forEach(v => taken.add(v.page_url))
  const older = shuffled(uploads.filter(v => !taken.has(v.page_url)))
  const longest = Math.max(newest.length, hits.length, older.length)
  return Array.from({ length: longest }, (_, i) => [newest[i], hits[i], older[i]]).flat().filter(v => v !== undefined)
}
