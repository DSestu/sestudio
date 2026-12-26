import { useState } from 'react'
import type { VideoInfo } from '../../api'
import type { VideoNext } from '../../useVideoNext'
import { clock } from '../../browsePath'
import { useWatchers } from '../../watchers'
import SwipeTabs from '../SwipeTabs'
import { VideoRows } from './SideLists'

type Tab = 'up' | 'related' | 'channel'

/**
 * Up next and the lists beside a video: on desktop the Up next card above
 * Related / More from <channel>; on phones three tabs, Up next · Related ·
 * Channel. Twitch has no Related.
 */
export function VideoSide({ layout, upNext, channel, channelLink, channelVideos, onOpen, top }: {
  layout: 'desk' | 'phone'
  upNext: VideoNext
  channel: string
  channelLink: string
  channelVideos: VideoInfo[]
  onOpen: (v: VideoInfo) => void
  /** See SwipeTabs. */
  top?: () => number
}) {
  const followed = new Set(useWatchers().filter(w => w.kind === 'channel').map(w => String(w.config.channel_url ?? '')))
  const hasRelated = upNext.related.length > 0
  const tabs: { id: Tab; label: string }[] = [
    ...(layout === 'phone' ? [{ id: 'up' as const, label: 'Up next' }] : []),
    ...(hasRelated ? [{ id: 'related' as const, label: 'Related' }] : []),
    ...(channelVideos.length ? [{ id: 'channel' as const, label: layout === 'phone' ? 'Channel' : `More from ${channel}` }] : []),
  ]
  const [picked, setTab] = useState<Tab | null>(null)
  const tab = tabs.find(t => t.id === picked)?.id ?? tabs[0]?.id

  const card = upNext.next && (
    <div className="flex flex-col gap-2">
      <div className="flex items-center gap-2">
        <p className="flex-1 text-[13px] font-semibold">Up next</p>
        <label className="flex items-center gap-2 text-xs text-base-content/60 cursor-pointer">
          Autoplay
          <input
            type="checkbox"
            className="toggle toggle-primary toggle-xs"
            checked={upNext.autoplay}
            onChange={e => upNext.setAutoplay(e.target.checked)}
          />
        </label>
      </div>
      <button type="button" onClick={() => onOpen(upNext.next!)} className="group flex gap-3 items-start text-left rounded-box bg-base-300/50 p-2">
        <span className="relative w-36 shrink-0">
          {upNext.next.thumbnail
            ? <img src={upNext.next.thumbnail} alt="" className="w-full aspect-video rounded-md object-cover bg-base-300" />
            : <span className="block w-full aspect-video rounded-md bg-base-300" />}
          {upNext.next.duration > 0 && (
            <span className="absolute right-1 bottom-1 rounded bg-black/80 px-1 text-[10px] tabular-nums text-white">{clock(upNext.next.duration)}</span>
          )}
        </span>
        <span className="min-w-0 text-xs leading-snug">
          <span className="block line-clamp-3 font-medium group-hover:text-primary">{upNext.next.title}</span>
          <span className="block mt-0.5 truncate text-[11px] text-base-content/55">{upNext.next.channel}</span>
        </span>
      </button>
    </div>
  )

  if (!card && !tabs.some(t => t.id !== 'up')) return null
  return (
    <div className="flex flex-col gap-4">
      {layout === 'desk' && card}
      {tabs.length === 1 && layout === 'desk' && tab === 'channel' && (
        <p className="text-[13px] font-semibold">More from {channel}</p>
      )}
      {tab && <SwipeTabs
        tabs={tabs}
        tab={tab}
        onTab={setTab}
        top={top}
        className="[--bleed:0.75rem]"
        page={id => id === 'up' ? (
          <div className="flex flex-col gap-4">
            {card ?? <p className="text-sm text-base-content/55">Nothing queued after this one.</p>}
            {upNext.earlier.length > 0 && (
              <div className="flex flex-col gap-2.5">
                <p className="text-[13px] font-semibold">Earlier parts</p>
                <VideoRows videos={upNext.earlier} onOpen={onOpen} />
              </div>
            )}
          </div>
        ) : id === 'related' ? (
          <VideoRows videos={upNext.related} onOpen={onOpen} followed={followed} channel />
        ) : (
          <div className="flex flex-col gap-2.5">
            <VideoRows videos={channelVideos.slice(0, 12)} onOpen={onOpen} />
            <a href={channelLink} className="text-xs text-base-content/55 hover:text-base-content self-start">See all on {channel} ›</a>
          </div>
        )}
      />}
    </div>
  )
}
