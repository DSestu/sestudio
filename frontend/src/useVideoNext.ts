import { useEffect, useMemo, useState } from 'react'
import type { ChannelInfo, GameGroup, VideoInfo } from './api'
import { fetchChannel, fetchGames } from './api'
import { useLatest, useWatchedVideo } from './creatorsFeed'
import { useVisible } from './exploreRows'
import { useList } from './useList'
import { dropAdded, openList, setOnlyOn, useAdded, useOnlyOn } from './videoQueue'
import { endsOnName, seriesOf, videoId, type Series } from './videoSeries'

const AUTOPLAY = 'video.autoplay'
const NO_GAMES: GameGroup[] = []

export interface VideoNext {
  /** What plays after, or null with nothing to offer. */
  next: VideoInfo | null
  /** Added with Play next, the first of them being *next*. */
  added: VideoInfo[]
  series: Series | null
  autoplay: boolean
  setAutoplay: (on: boolean) => void
  /** The video's channel, once read; null without one. */
  channel: ChannelInfo | null
  games: GameGroup[]
  /** Whether what is offered keeps to this channel. */
  only: boolean
  setOnly: (on: boolean) => void
}

/**
 * What plays after a YouTube or Twitch video (docs/SPEC-youtube-explore.md
 * §2.4): what the user added, else what follows in its series, else the newest
 * unwatched video of the followed channels, or of its own when the user keeps
 * to that one.
 */
export function useVideoNext(video: VideoInfo | null): VideoNext {
  const url = video?.page_url ?? ''
  const channelUrl = video?.channel_url ?? ''
  const isWatched = useWatchedVideo()
  const added = useAdded().filter(v => videoId(v.page_url) !== videoId(url))
  const latest = useLatest()
  const [autoplay, setAuto] = useState(() => localStorage.getItem(AUTOPLAY) !== '0')
  const only = useOnlyOn()
  const keep = !!channelUrl && only === channelUrl

  useEffect(() => { if (url) dropAdded(url) }, [url])
  useEffect(() => { if (channelUrl && only && channelUrl !== only) setOnlyOn('') }, [channelUrl, only])

  const channel = useList(channelUrl ? `channel:${channelUrl}` : null, async () => [await fetchChannel(channelUrl)])?.[0] ?? null
  const wantsGames = video?.source === 'youtube' && channelUrl && (keep || endsOnName(video.title))
  const games = useList(wantsGames ? `games:${channelUrl}` : null, () => fetchGames(channelUrl)) ?? NO_GAMES

  const series = useMemo(
    () => video && seriesOf(video, { list: openList(), others: [...(channel?.videos ?? []), ...(channel?.popular ?? [])], games }),
    // The page renders at every second of playback; the video changes with its address.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [url, video?.title, channel, games],
  )
  const ofChannel = useVisible(channel?.videos ?? null)
  const fresh = (keep ? ofChannel : latest)?.find(v => videoId(v.page_url) !== videoId(url) && !v.restricted && !isWatched(v))
  return {
    next: video ? added[0] ?? series?.videos[series.at + 1] ?? fresh ?? null : null,
    added,
    series,
    autoplay,
    setAutoplay: on => { localStorage.setItem(AUTOPLAY, on ? '1' : '0'); setAuto(on) },
    channel,
    games,
    only: keep,
    setOnly: on => setOnlyOn(on ? channelUrl : ''),
  }
}
