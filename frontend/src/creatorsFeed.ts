import { useEffect, useMemo, useState } from 'react'
import type { DownloadItem, VideoInfo } from './api'
import { fetchCreatorsLatest, fetchForYou } from './api'
import { sanitizeName } from './downloadedLibrary'
import { useVisible } from './exploreRows'
import type { WatchEntry } from './watchState'
import { useList } from './useList'
import { videoId } from './videoSeries'
import { useWatchers } from './watchers'
import { useWatchState, watchKey } from './watchState'

// What is new on the YouTube & Twitch pages (docs/SPEC-youtube-explore.md §2.2).

const LAST_VISIT = 'creators.lastVisit'
const LAST_SEEN = 'creators.lastSeen'
/** Before any visit, "new" means the last three days. */
const FIRST_WINDOW = 3 * 86400
/** Away longer than this, coming back is a new visit. */
const VISIT_GAP = 4 * 3600

const nowSeconds = () => Math.floor(Date.now() / 1000)
const read = (key: string) => Number(localStorage.getItem(key)) || 0
const write = (key: string, unix: number) => localStorage.setItem(key, String(unix))

/** When the visit before this one ended: what came out since is new. */
export function visitStart(now: number): number {
  const seen = read(LAST_SEEN)
  if (seen && now - seen > VISIT_GAP) write(LAST_VISIT, seen)
  else if (!read(LAST_VISIT)) write(LAST_VISIT, now - FIRST_WINDOW)
  write(LAST_SEEN, now)
  return read(LAST_VISIT)
}

/**
 * Unix seconds of the last visit, the same on Discover and every channel page
 * while they are gone through. *markSeen* moves it to now.
 */
export function useLastVisit(): [number, () => void] {
  const [since, setSince] = useState(() => visitStart(nowSeconds()))
  useEffect(() => () => write(LAST_SEEN, nowSeconds()), [])
  const markSeen = () => {
    const now = nowSeconds()
    write(LAST_VISIT, now)
    setSince(now)
  }
  return [since, markSeen]
}

/** Whether a video was watched, by its address or its title: YouTube gives the
 *  same one a translated title in some lists. */
export function useWatchedVideo(): (v: VideoInfo) => boolean {
  const watch = useWatchState()
  const urls = useMemo(() => new Set(Object.values(watch).filter(e => e.watched && e.page_url).map(e => videoId(e.page_url))), [watch])
  return v => urls.has(videoId(v.page_url)) || !!watch[watchKey(v.title, 0, 1)]?.watched
}

/** The followed channels' newest videos, without the hidden ones; null while they load. */
export function useLatest(): VideoInfo[] | null {
  const follows = useWatchers().filter(w => w.kind === 'channel').length
  return useVisible(useList(follows ? `latest:${follows}` : null, fetchCreatorsLatest))
}

/** "Tuesday" within the week, "today", else "12 Nov". */
export function dayLabel(unix: number): string {
  const d = new Date(unix * 1000)
  const now = new Date()
  if (d.toDateString() === now.toDateString()) return 'today'
  if (now.getTime() - d.getTime() < 6 * 86400_000) return d.toLocaleDateString('en-GB', { weekday: 'long' })
  return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })
}

/** The YouTube videos watched, most recent first. */
export function recentYouTube(watch: Record<string, WatchEntry>): WatchEntry[] {
  return Object.values(watch)
    .filter(e => e.source === 'youtube' && e.page_url && e.position > 0)
    .sort((a, b) => b.updatedAt - a.updatedAt)
}

/** For you: videos related to the recently watched YouTube ones, from channels
 *  not followed yet. Empty while loading and on failure (YouTube's rate limit
 *  among them), so a row with nothing to show simply isn't drawn. */
export function useForYouVideos(): VideoInfo[] {
  const key = recentYouTube(useWatchState()).slice(0, 5).map(e => e.page_url).join('|')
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
