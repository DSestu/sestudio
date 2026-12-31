import { useSyncExternalStore } from 'react'
import type { VideoInfo } from './api'
import { videoId } from './videoSeries'

// What plays after a YouTube or Twitch video because the user said so: the
// videos added with "Play next", and the playlist one was opened from
// (docs/SPEC-youtube-explore.md §2.4).

let added: VideoInfo[] = []
const listeners = new Set<() => void>()
const changed = () => listeners.forEach(l => l())
const subscribe = (cb: () => void) => { listeners.add(cb); return () => { listeners.delete(cb) } }
const set = (next: VideoInfo[]) => { added = next; changed() }

/** Put a video next, before the ones added earlier. */
export const playNext = (v: VideoInfo) => set([v, ...added.filter(a => a.page_url !== v.page_url)])

/** Take a video off, once it plays. */
export function dropAdded(url: string) {
  const id = videoId(url)
  if (added.some(v => videoId(v.page_url) === id)) set(added.filter(v => videoId(v.page_url) !== id))
}

export const useAdded = () => useSyncExternalStore(subscribe, () => added)

/** The channel the user keeps to ("Only <channel>"), '' for everyone: kept from
 *  one of its videos to the next, off again on another channel's. */
let onlyOn = ''
export const useOnlyOn = () => useSyncExternalStore(subscribe, () => onlyOn)
export const setOnlyOn = (channelUrl: string) => { onlyOn = channelUrl; changed() }

const OPEN_LIST = 'sestudio.videoList'
export interface VideoList { name: string; videos: VideoInfo[] }

/** The playlist whose videos follow each other, kept through a reload. */
export function setOpenList(list: VideoList) {
  try { sessionStorage.setItem(OPEN_LIST, JSON.stringify(list)) } catch { /* full or blocked: Up next goes by the title */ }
}

export function openList(): VideoList | null {
  try { return JSON.parse(sessionStorage.getItem(OPEN_LIST) ?? 'null') as VideoList | null } catch { return null }
}
