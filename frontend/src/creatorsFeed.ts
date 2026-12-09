import { useEffect, useState } from 'react'
import type { DownloadItem, VideoInfo } from './api'
import { fetchForYou } from './api'
import { sanitizeName } from './downloadedLibrary'
import type { WatchEntry } from './watchState'
import { useWatchState } from './watchState'

// The YouTube & Twitch page's memory of what is new (docs/SPEC-youtube-browsing.md §3.1).

const LAST_VISIT = 'creators.lastVisit'
/** Before any visit, "new" means the last three days. */
const FIRST_WINDOW = 3 * 86400

function stored(): number {
  const n = Number(localStorage.getItem(LAST_VISIT))
  return n > 0 ? n : Date.now() / 1000 - FIRST_WINDOW
}

/**
 * Unix seconds of the last visit, read once when the page opens so "new" stays
 * put while it is open; leaving the page moves it to now. *markSeen* moves it
 * at once.
 */
export function useLastVisit(): [number, () => void] {
  const [since, setSince] = useState(stored)
  useEffect(() => () => localStorage.setItem(LAST_VISIT, String(Math.floor(Date.now() / 1000))), [])
  const markSeen = () => {
    const now = Math.floor(Date.now() / 1000)
    localStorage.setItem(LAST_VISIT, String(now))
    setSince(now)
  }
  return [since, markSeen]
}

/** "Tuesday" within the week, "today", else "12 Nov". */
export function dayLabel(unix: number): string {
  const d = new Date(unix * 1000)
  const now = new Date()
  if (d.toDateString() === now.toDateString()) return 'today'
  if (now.getTime() - d.getTime() < 6 * 86400_000) return d.toLocaleDateString('en-GB', { weekday: 'long' })
  return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })
}

/** The last five YouTube videos watched, most recent first, for For you. */
export function recentYouTube(watch: Record<string, WatchEntry>): string[] {
  return Object.values(watch)
    .filter(e => e.source === 'youtube' && e.page_url && e.position > 0)
    .sort((a, b) => b.updatedAt - a.updatedAt)
    .slice(0, 5)
    .map(e => e.page_url)
}

/** For you: videos related to the recently watched YouTube ones, from channels
 *  not followed yet. Empty while loading and on failure (YouTube's rate limit
 *  among them), so a row with nothing to show simply isn't drawn. */
export function useForYouVideos(): VideoInfo[] {
  const key = recentYouTube(useWatchState()).join('|')
  const [found, setFound] = useState<{ key: string; videos: VideoInfo[] }>({ key: '', videos: [] })
  useEffect(() => {
    if (!key) return
    let alive = true
    fetchForYou(key.split('|')).then(v => { if (alive) setFound({ key, videos: v }) }, () => { if (alive) setFound({ key, videos: [] }) })
    return () => { alive = false }
  }, [key])
  return found.key === key ? found.videos : []
}

/** A video queued for download the way its watch page queues it. */
export function videoDownloadItem(v: VideoInfo): DownloadItem {
  return {
    embed_url: v.page_url,
    provider: v.source,
    all_providers: { [v.source]: v.page_url },
    episode_name: sanitizeName(v.title) + '.mp4',
    series_name: v.title,
    season: 0,
    lang: '',
    source: v.source,
    poster_url: v.thumbnail,
    page_url: v.page_url,
  }
}

// A card's Cast opens the video's page with the device picker unfolded.
let castWanted: string | null = null
export function requestCast(pageUrl: string) { castWanted = pageUrl }
/** True once for the page a card asked to cast. */
export function takeCastRequest(pageUrl: string | undefined): boolean {
  if (!pageUrl || castWanted !== pageUrl) return false
  castWanted = null
  return true
}
