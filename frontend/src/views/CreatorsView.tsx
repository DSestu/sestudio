import { useEffect, useRef } from 'react'
import type { SeasonCard, VideoInfo } from '../api'
import { fetchClassics, fetchLikeYours, fetchRelated } from '../api'
import CreatorsShell from '../components/explore/CreatorsShell'
import { ExploreRow, GroupVideos, OpenGroup } from '../components/explore/ExploreRow'
import { AllTopics, TopicPage, TopicsRow } from '../components/explore/Topics'
import FollowSearch from '../components/FollowSearch'
import ImportFollows from '../components/ImportFollows'
import { dayLabel, recentYouTube, useLastVisit, useLatest, useWatchedVideo } from '../creatorsFeed'
import { useDistinct, type RowSpec } from '../exploreRows'
import type { Navigate } from '../nav'
import { useList } from '../useList'
import { useWatchers } from '../watchers'
import { useWatchState } from '../watchState'

interface Props {
  /** The group opened with See all, '' for the rows. */
  open: string
  onOpen: (card: SeasonCard) => void
  navigate: Navigate
}

/**
 * YouTube and Twitch in one place (docs/SPEC-youtube-explore.md §2.2): the
 * followed channels, what they put out, and where they lead. Without any
 * follows yet, the page is the way to start.
 */
export default function CreatorsView({ open, onOpen, navigate }: Props) {
  const follows = useWatchers().filter(w => w.kind === 'channel')
  const [since, markSeen] = useLastVisit()
  const isWatched = useWatchedVideo()
  const latest = useLatest()
  const last = recentYouTube(useWatchState())[0]
  const any = follows.length > 0
  const like = useList(any ? 'like-yours' : null, fetchLikeYours)
  const related = useList(last ? `related:${last.page_url}` : null, () => fetchRelated(last.page_url))
  const classics = useList(any ? 'classics' : null, fetchClassics)

  // Opened from the rows, a group goes back to them where they were left.
  const fromRows = useRef(false)
  const go = (open?: string) => { fromRows.current = !!open; navigate('creators', { open }); if (open) window.scrollTo({ top: 0 }) }
  const back = () => { if (fromRows.current) history.back(); else go() }
  useEffect(() => { if (!open) fromRows.current = false }, [open])

  const day = dayLabel(since)
  const playable = latest && latest.filter(v => !v.restricted)
  const fresh = playable?.filter(v => v.timestamp > since) ?? []
  const isNew = (v: VideoInfo) => v.timestamp > since
  const unseen = (videos: VideoInfo[] | null) => videos && videos.filter(v => !isWatched(v))
  const news = unseen(fresh)!

  const rows = useDistinct([
    news.length || !latest
      ? { id: 'new', title: `New since ${day}`, videos: latest && news, isNew, onSeeAll: () => go('new') }
      : { id: 'new', title: 'Latest videos', reason: `Nothing new since ${day}`, videos: unseen(playable), onSeeAll: () => go('new') },
    { id: 'like', title: 'Channels like yours', reason: 'Several of your channels lead here', videos: unseen(like), follow: true, onSeeAll: () => go('like') },
    ...(last ? [{ id: 'because', title: `Because you watched ${last.title || last.series}`, videos: unseen(related), onSeeAll: () => go('because') }] : []),
    { id: 'classics', title: 'Classics you missed', reason: 'The most viewed videos of your channels', videos: unseen(classics), onSeeAll: () => go('classics') },
  ] satisfies RowSpec[])

  const status = any
    ? <>{latest && <><em className="not-italic text-primary font-semibold">{news.length} new</em> since {day} · </>}{follows.length} followed</>
    : undefined

  const page = () => {
    if (open.startsWith('topic:')) return <TopicPage key={open} name={open.slice(6)} onOpen={onOpen} onBack={back} />
    if (open === 'topics') return <AllTopics onOpen={name => go(`topic:${name}`)} onBack={back} />
    if (open === 'new') {
      const restricted = (latest?.length ?? 0) - (playable?.length ?? 0)
      return (
        <OpenGroup
          title={fresh.length ? `New since ${day}` : 'Latest videos'}
          onBack={back}
          aside={fresh.length > 0 && <button type="button" onClick={markSeen} className="btn btn-ghost btn-sm text-base-content/70 sm:ml-auto">Mark all as seen</button>}
        >
          <GroupVideos videos={latest && (fresh.length ? fresh : playable)} onOpen={onOpen} isNew={isNew} empty="Your channels have nothing to show yet." />
          {restricted > 0 && (
            <p className="text-xs text-base-content/50">
              {restricted} subscriber-only Twitch {restricted === 1 ? 'VOD' : 'VODs'} hidden: {restricted === 1 ? "it can't" : "they can't"} be played without a subscription.
            </p>
          )}
        </OpenGroup>
      )
    }
    const row = rows.find(r => r.id === open)
    if (row) return (
      <OpenGroup title={row.title} onBack={back}>
        <GroupVideos videos={row.videos} onOpen={onOpen} follow={row.follow} empty="Nothing here right now." />
      </OpenGroup>
    )
    return (
      <div className="flex flex-col gap-8">
        {rows.filter(r => r.id !== 'classics').map(r => <ExploreRow key={r.id} row={r} onOpen={onOpen} />)}
        <TopicsRow onOpen={name => go(`topic:${name}`)} onSeeAll={() => go('topics')} />
        {rows.filter(r => r.id === 'classics').map(r => <ExploreRow key={r.id} row={r} onOpen={onOpen} />)}
      </div>
    )
  }

  return (
    <CreatorsShell status={status} since={since} onOpen={onOpen}>
      {any ? page() : (
        <div className="flex flex-col gap-8">
          {/* No follows yet: the way in is the whole page. */}
          <FollowSearch autoFocus />
          <section className="max-w-xl rounded-box border border-base-300 px-4 py-3 flex flex-col gap-3">
            <h3 className="text-sm font-medium">Import many at once<span className="font-normal text-base-content/50 max-sm:hidden">: your YouTube subscriptions, or a list of Twitch names</span></h3>
            <ImportFollows />
          </section>
        </div>
      )}
    </CreatorsShell>
  )
}
