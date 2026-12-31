import { useState } from 'react'
import type { ChannelInfo, SeasonCard, VideoInfo } from '../../api'
import { fetchRelated, fetchSimilar, fetchTopic } from '../../api'
import { IN_ROW, mix, useDistinct, WHY, type Group } from '../../exploreRows'
import { useList } from '../../useList'
import type { VideoNext } from '../../useVideoNext'
import { VideoRow } from '../VideoGrid'

/** Games of the channel among the mixed videos; the others are only chips. */
const GAMES_MIXED = 3
const CHIP = 'btn btn-sm h-8 shrink-0 gap-1.5 rounded-full border-0 px-3 text-xs font-medium shadow-none'

/**
 * Where a video leads, under Up next (docs/SPEC-youtube-explore.md §2.4): one
 * list that mixes other channels with its own, each video saying why it is
 * there, and chips to keep to one reason or to the channel.
 */
export default function ExploreHere({ video, channel, upNext, onOpen }: {
  video: VideoInfo
  channel: ChannelInfo
  upNext: VideoNext
  onOpen: (card: SeasonCard) => void
}) {
  const [picked, setPicked] = useState('')
  const youtube = channel.source === 'youtube'
  const only = upNext.only || !youtube
  // The series is only about a game when the channel's titles say so.
  const game = upNext.games.flatMap(g => g.videos).find(v => v.page_url === video.page_url)?.game
  const similar = useList(youtube ? `similar:${channel.url}` : null, () => fetchSimilar(channel.url))
  const others = useList(youtube ? (game ? `topic:all:${game.toLowerCase()}` : `related:${video.page_url}`) : null,
    () => (game ? fetchTopic(game, 'all') : fetchRelated(video.page_url)))

  const classics: Group = { id: 'classics', title: 'Their classics', label: 'Classic', tone: 'classic', videos: channel.popular ?? [] }
  const games = upNext.games.slice(0, IN_ROW).map((g): Group => ({ id: `game:${g.name}`, title: g.name, label: g.name, tone: 'game', videos: g.videos }))
  const groups: Group[] = only
    ? [
        { id: 'newest', title: 'Newest', label: 'New', tone: 'new', videos: channel.videos },
        classics,
        ...games,
      ]
    : [
        { id: 'like', title: 'Channels like this', label: 'Like this', tone: 'like', videos: similar, follow: true },
        {
          id: 'others',
          title: game ? `${game} by others` : 'Related to this video',
          label: game ?? 'Related',
          tone: 'game',
          videos: others && others.filter(v => v.channel_url !== channel.url),
          follow: true,
        },
        classics,
      ]
  const offered = groups.filter(g => g.videos?.length !== 0)
  const extra = games.slice(GAMES_MIXED)
  const mixed = mix(useDistinct(offered.filter(g => !extra.includes(g)), video.page_url))
  // A single group has nothing to be mixed with.
  const [one] = useDistinct(offered.filter(g => g.id === picked || offered.length < 2), video.page_url)
  const rows = one
    ? one.videos?.map(v => ({ key: v.page_url, group: one, video: v })) ?? Array.from({ length: IN_ROW }, (_, i) => ({ key: String(i), group: one, video: null }))
    : mixed

  return (
    <section aria-label="Explore from here" className="@container flex min-h-0 flex-1 flex-col border-t border-base-300">
      {youtube || offered.length > 1 ? (
        <div
          role="group"
          aria-label="What to show"
          // A mouse has no other way along the chips than its wheel.
          onWheel={e => { if (!e.deltaX) e.currentTarget.scrollLeft += e.deltaY }}
          className="flex shrink-0 gap-1.5 overflow-x-auto no-scrollbar py-2.5 pl-3 pr-10 scroll-pl-3 scroll-pr-10 mask-[linear-gradient(to_right,#000_calc(100%-2.5rem),transparent)]"
        >
          <button type="button" aria-pressed={!one} onClick={() => setPicked('')} className={`${CHIP} ${one ? 'bg-base-300' : 'bg-base-content text-base-100'}`}>All</button>
          {youtube && (
            <button
              type="button"
              aria-pressed={only}
              onClick={() => { setPicked(''); upNext.setOnly(!only) }}
              className={`${CHIP} max-w-40 @sm:max-w-52 ${only ? 'bg-primary/20 inset-ring inset-ring-primary' : 'bg-base-300'}`}
            >
              {channel.avatar && <img src={channel.avatar} alt="" referrerPolicy="no-referrer" className="h-4 w-4 shrink-0 rounded-full object-cover" />}
              <span className="truncate">Only {channel.name}</span>
              {only && <svg className="h-3 w-3 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5} strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" /></svg>}
            </button>
          )}
          {offered.map(g => (
            <button
              key={g.id}
              type="button"
              aria-pressed={g.id === one?.id}
              onClick={e => { setPicked(g.id); e.currentTarget.scrollIntoView({ block: 'nearest', inline: 'nearest' }) }}
              className={`${CHIP} ${WHY[g.tone]} hover:brightness-125 ${g.id === one?.id ? 'inset-ring-2 inset-ring-white' : ''}`}
            >
              {g.title}
            </button>
          ))}
        </div>
      ) : one && <h3 className="px-3 pt-3 pb-1.5 text-[13px] font-semibold">{one.title}</h3>}
      {/* From the top again for another choice. */}
      <ul key={`${only}${picked}`} className="flex flex-col gap-0.5 px-1.5 pb-2 lg:min-h-0 lg:flex-1 lg:overflow-y-auto lg:overscroll-contain lg:[scrollbar-width:thin]">
        {rows.map(({ key, group, video: v }) => v ? (
          <VideoRow key={key} video={v} why={one ? undefined : group} follow={group.follow} onOpen={onOpen} />
        ) : (
          <li key={key} aria-hidden="true" className="flex gap-2.5 p-1.5">
            <div className="aspect-video w-28 @sm:w-40 shrink-0 rounded-md bg-base-300 animate-pulse motion-reduce:animate-none" />
            <div className="flex flex-1 flex-col gap-2 pt-0.5">
              <div className="h-3 w-11/12 rounded bg-base-300 animate-pulse motion-reduce:animate-none" />
              <div className="h-3 w-1/2 rounded bg-base-300 animate-pulse motion-reduce:animate-none" />
            </div>
          </li>
        ))}
        {!rows.length && <li className="px-1.5 py-6 text-center text-xs text-base-content/60">Nothing here right now.</li>}
      </ul>
    </section>
  )
}
