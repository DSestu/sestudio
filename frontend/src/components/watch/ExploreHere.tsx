import { useState } from 'react'
import type { ChannelInfo, SeasonCard, VideoInfo } from '../../api'
import { fetchRelated, fetchSimilar, fetchTopic } from '../../api'
import { countOf, useDistinct, type RowSpec } from '../../exploreRows'
import { useList } from '../../useList'
import type { VideoNext } from '../../useVideoNext'
import { ExploreRow, GroupVideos, OpenGroup, TileRow, Tiles } from '../explore/ExploreRow'
import { Segmented } from '../PageHeader'

/**
 * Where a video leads, under its player (docs/SPEC-youtube-explore.md §2.4):
 * to other channels, or further into its own.
 */
export default function ExploreHere({ video, channel, upNext, onOpen }: {
  video: VideoInfo
  channel: ChannelInfo
  upNext: VideoNext
  onOpen: (card: SeasonCard) => void
}) {
  const [open, setOpen] = useState('')
  const youtube = channel.source === 'youtube'
  const only = upNext.only || !youtube
  // The series is only about a game when the channel's titles say so.
  const game = upNext.games.flatMap(g => g.videos).find(v => v.page_url === video.page_url)?.game
  const similar = useList(youtube ? `similar:${channel.url}` : null, () => fetchSimilar(channel.url))
  const others = useList(youtube ? (game ? `topic:all:${game.toLowerCase()}` : `related:${video.page_url}`) : null,
    () => (game ? fetchTopic(game, 'all') : fetchRelated(video.page_url)))
  const back = () => setOpen('')

  const classics: RowSpec = { id: 'classics', title: 'Their classics', videos: channel.popular ?? [], oneChannel: true, onSeeAll: () => setOpen('classics') }
  const rows = useDistinct(only
    ? [{ id: 'newest', title: 'Newest', videos: channel.videos, oneChannel: true, onSeeAll: () => setOpen('newest') }, classics]
    : [
        { id: 'like', title: 'Channels like this', videos: similar, follow: true, onSeeAll: () => setOpen('like') },
        {
          id: 'others',
          title: game ? `${game} by others` : 'Related to this video',
          videos: others && others.filter(v => v.channel_url !== channel.url),
          follow: true,
          onSeeAll: () => setOpen('others'),
        },
        classics,
      ], video.page_url)

  const games = upNext.games.map(g => ({ id: g.name, name: g.name, thumbnail: g.videos[0].thumbnail, detail: countOf(g.videos.length) }))
  const pick = (t: { id: string }) => setOpen(`game:${t.id}`)
  const opened = rows.find(r => r.id === open)
  const group = open.startsWith('game:') && upNext.games.find(g => g.name === open.slice(5))

  return (
    <section aria-labelledby="explore-here" className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
        <h2 id="explore-here" className="text-xl font-semibold tracking-tight">Explore from here</h2>
        {youtube && (
          <div className="w-full sm:ml-auto sm:w-fit sm:max-w-[70%]">
            <Segmented
              tabs={[{ id: 'all', label: 'Everyone' }, { id: 'only', label: `Only ${channel.name}` }]}
              tab={only ? 'only' : 'all'}
              onTab={id => { back(); upNext.setOnly(id === 'only') }}
            />
          </div>
        )}
      </div>
      {open === 'games' ? (
        <OpenGroup title="By game" onBack={back}><Tiles all tiles={games} onPick={pick} /></OpenGroup>
      ) : group ? (
        <OpenGroup title={group.name} onBack={back}><GroupVideos videos={group.videos} oneChannel onOpen={onOpen} empty="" /></OpenGroup>
      ) : opened ? (
        <OpenGroup title={opened.title} onBack={back}><GroupVideos videos={opened.videos} oneChannel={opened.oneChannel} follow={opened.follow} onOpen={onOpen} empty="Nothing here right now." /></OpenGroup>
      ) : (
        <>
          {rows.map(r => <ExploreRow key={r.id} row={r} onOpen={onOpen} />)}
          {only && youtube && <TileRow title="By game" tiles={games} onPick={pick} onSeeAll={() => setOpen('games')} />}
        </>
      )}
    </section>
  )
}
