import { useEffect, useMemo, useState } from 'react'
import type { VideoInfo } from './api'
import { fetchChannel } from './api'
import { channelMix } from './channelMix'

const NONE = { url: '', videos: [] as VideoInfo[], popular: [] as VideoInfo[] }

/**
 * The other loaded videos of a video's own channel, for the watch page's side
 * list, mixed (channelMix) anew for each video opened.
 * The open video is left out. Empty while loading, on failure, and with no
 * channel to ask about: a list that can't be filled simply isn't shown.
 */
export function useChannelVideos(channelUrl: string | undefined, exceptUrl: string): VideoInfo[] {
  const [found, setFound] = useState(NONE)

  useEffect(() => {
    if (!channelUrl) return
    let cancelled = false
    fetchChannel(channelUrl)
      .then(c => { if (!cancelled) setFound({ url: channelUrl, videos: c.videos, popular: c.popular ?? [] }) })
      .catch(() => { if (!cancelled) setFound({ ...NONE, url: channelUrl }) })
    return () => { cancelled = true }
  }, [channelUrl])

  // Tagged with its channel, so another video's list is never shown against this one.
  return useMemo(
    () => (channelUrl && found.url === channelUrl ? channelMix(found.videos, found.popular, exceptUrl) : []),
    [channelUrl, found, exceptUrl],
  )
}
