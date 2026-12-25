// Pasted links: which site they are on, what they point at,
// and how a video's details read.

import { useEffect, useState } from 'react'
import type { VideoInfo } from './api'
import { fetchLink, WEB_SOURCE } from './api'
import { timeAgo } from './notifications'

// Mirrors the hosts the server's YouTube and Twitch sites own.
const HOSTS: Record<string, string> = {
  'youtube.com': 'youtube',
  'music.youtube.com': 'youtube',
  'youtu.be': 'youtube',
  'twitch.tv': 'twitch',
  'clips.twitch.tv': 'twitch',
}

/** The source that plays a pasted link: 'youtube', 'twitch', or 'web' for any
 *  other web address; null for text that is no link. */
export function linkSource(text: string): string | null {
  try {
    const url = new URL(text.trim())
    if (!/^https?:$/.test(url.protocol)) return null
    return HOSTS[url.hostname.replace(/^(www|m)\./, '')] ?? WEB_SOURCE
  } catch {
    return null
  }
}

/** The site a link is on, as shown: its host without "www.". */
export function linkHost(url: string): string {
  try {
    return new URL(url.trim()).hostname.replace(/^www\./, '')
  } catch {
    return ''
  }
}

/** Wait after the last keystroke before a typed link is looked up: the server
 *  fetches whatever address it is given, so not every half of one. */
export const LINK_WAIT_MS = 400

export interface LinkState {
  info?: VideoInfo
  error?: string
  loading: boolean
}

/** What a pasted link points at; null for no link. *wait* is for a field still
 *  being typed in (see LINK_WAIT_MS). */
export function useLink(url: string | null, wait = 0): LinkState {
  const [state, setState] = useState<{ url: string; info?: VideoInfo; error?: string } | null>(null)
  useEffect(() => {
    if (!url) return
    let live = true
    const timer = setTimeout(() => {
      fetchLink(url).then(
        info => { if (live) setState({ url, info }) },
        (e: Error) => { if (live) setState({ url, error: e.message }) },
      )
    }, wait)
    return () => { live = false; clearTimeout(timer) }
  }, [url, wait])
  const current = url && state?.url === url ? state : null
  return { info: current?.info, error: current?.error, loading: !!url && !current }
}

function views(n: number, live: boolean): string {
  const short = n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `${Math.round(n / 1e3)}k` : String(n)
  return live ? `${short} watching` : `${short} views`
}

/** Channel · when · views, whichever are known. */
export function videoMeta(info: VideoInfo): string {
  return [
    info.channel,
    info.timestamp ? (info.is_live ? `live since ${timeAgo(info.timestamp).replace(' ago', '')}` : timeAgo(info.timestamp)) : null,
    info.view_count ? views(info.view_count, info.is_live) : null,
  ].filter(Boolean).join(' · ')
}

/** What a page of several videos holds, for the label over its card. */
export function pageCount({ count = 0, listed = 0 }: VideoInfo): string {
  return listed > count ? `${count} of ${listed} videos` : `${count} videos`
}

/** How a page's videos are sorted and how long they are, whichever are known. */
export function pageMeta({ longest_first, duration }: VideoInfo): string {
  const min = Math.max(1, Math.round(duration / 60))
  const long = min < 60 ? `${min} min` : `${Math.floor(min / 60)} h ${String(min % 60).padStart(2, '0')}`
  return [longest_first && 'Longest first', duration && `${long} in all`].filter(Boolean).join(' · ')
}

/** Where a YouTube or Twitch channel's page opens in the app. A plain link,
 *  so it works from anywhere without passing navigation down. */
export function channelHref(url: string, source: string): string {
  return `#/channel?u=${encodeURIComponent(url)}&src=${source}`
}

/** "New video every ~4 days", from the typical gap between dated uploads;
 *  '' with too few dates to say. */
export function uploadCadence(videos: VideoInfo[], noun = 'video'): string {
  const times = videos.map(v => v.timestamp).filter(Boolean).sort((a, b) => b - a)
  if (times.length < 3) return ''
  const gaps = times.slice(1).map((t, i) => times[i] - t).sort((a, b) => a - b)
  const days = gaps[Math.floor(gaps.length / 2)] / 86_400
  if (days < 1) return `several ${noun}s a day`
  const n = Math.round(days)
  return n === 1 ? `new ${noun} every day` : `new ${noun} every ~${n} days`
}
