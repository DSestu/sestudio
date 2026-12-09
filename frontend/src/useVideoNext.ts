import { useEffect, useState } from 'react'
import type { VideoInfo } from './api'
import { fetchCreatorsLatest, fetchRelated } from './api'
import { seriesParts } from './videoSeries'
import { useWatchState, watchKey } from './watchState'

const AUTOPLAY = 'video.autoplay'

export interface VideoNext {
  /** The video Up next plays, or null with nothing to offer. */
  next: VideoInfo | null
  /** The series' earlier parts, nearest first (the phone's Up next tab). */
  earlier: VideoInfo[]
  related: VideoInfo[]
  autoplay: boolean
  setAutoplay: (on: boolean) => void
}

/**
 * What plays after a YouTube or Twitch video (docs/SPEC-youtube-browsing.md
 * §3.3): the next part of its numbered series, from the channel's videos and
 * the related ones; without one, the newest unwatched video of the followed
 * channels. Plus YouTube's related list (Twitch has none).
 */
export function useVideoNext(video: { title: string; page_url: string; source: string } | null, channelVideos: VideoInfo[]): VideoNext {
  const url = video?.page_url ?? ''
  const youtube = video?.source === 'youtube'
  const watch = useWatchState()
  const [related, setRelated] = useState<{ url: string; videos: VideoInfo[] }>({ url: '', videos: [] })
  const [latest, setLatest] = useState<VideoInfo[]>([])
  const [autoplay, setAuto] = useState(() => localStorage.getItem(AUTOPLAY) !== '0')

  useEffect(() => {
    if (!url || !youtube) return
    let alive = true
    fetchRelated(url).then(v => { if (alive) setRelated({ url, videos: v }) }, () => { if (alive) setRelated({ url, videos: [] }) })
    return () => { alive = false }
  }, [url, youtube])

  useEffect(() => {
    if (!url) return
    let alive = true
    fetchCreatorsLatest().then(v => { if (alive) setLatest(v) }, () => {})
    return () => { alive = false }
  }, [url])

  const rel = related.url === url ? related.videos.filter(v => v.page_url !== url) : []
  const { next: part, earlier } = video ? seriesParts(video.title, [...channelVideos, ...rel]) : { next: null, earlier: [] }
  const unwatched = latest.find(v => v.page_url !== url && !v.restricted && !watch[watchKey(v.title, 0, 1)]?.watched) ?? null
  return {
    next: video ? part ?? unwatched : null,
    earlier,
    related: rel,
    autoplay,
    setAutoplay: on => { localStorage.setItem(AUTOPLAY, on ? '1' : '0'); setAuto(on) },
  }
}
