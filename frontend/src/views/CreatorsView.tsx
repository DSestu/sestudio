import { useEffect, useMemo, useState } from 'react'
import type { SeasonCard, VideoInfo } from '../api'
import { fetchCreatorsLatest, fetchForYou, searchVideos } from '../api'
import ChannelMatches from '../components/ChannelMatches'
import FollowSearch from '../components/FollowSearch'
import ImportFollows from '../components/ImportFollows'
import LiveNow from '../components/LiveNow'
import ManageFollows from '../components/ManageFollows'
import PageHeader from '../components/PageHeader'
import SourceIcon from '../components/SourceIcon'
import VideoGrid from '../components/VideoGrid'
import { dayLabel, recentYouTube, useLastVisit } from '../creatorsFeed'
import type { Navigate } from '../nav'
import { channelHref } from '../videoLinks'
import { useWatchers } from '../watchers'
import { useWatchState, watchKey } from '../watchState'

const FILTERS = [
  { value: '', label: 'All' },
  { value: 'youtube', label: 'YouTube' },
  { value: 'twitch', label: 'Twitch' },
]

/** Cards before "Show N more" (phones show five of them). */
const FIRST = 8
const PHONE_FIRST = 5
const SHELF = 5

interface Props {
  /** 'youtube' or 'twitch' to show one site only; '' for both. */
  source: string
  onOpen: (card: SeasonCard) => void
  navigate: Navigate
}

// People, not a gear: Settings' own button sits beside it on the phone card.
const people = (
  <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <circle cx="9" cy="8" r="3.5" /><path d="M2.5 20a6.5 6.5 0 0113 0M16 4.5a3.5 3.5 0 010 7M18 14.5a6.5 6.5 0 013.5 5.5" />
  </svg>
)

/**
 * YouTube and Twitch in one place (docs/SPEC-youtube-browsing.md §3.1): what
 * is new since the last visit first, then For you and one shelf per followed
 * channel. Following is managed in a panel. Without any follows yet, the page
 * is the way to start.
 */
export default function CreatorsView({ source, onOpen, navigate }: Props) {
  const follows = useWatchers().filter(w => w.kind === 'channel')
  const watch = useWatchState()
  const [latest, setLatest] = useState<{ videos?: VideoInfo[]; error?: string } | null>(null)
  const [since, markSeen] = useLastVisit()
  const [unwatchedOnly, setUnwatchedOnly] = useState(true)
  const [expanded, setExpanded] = useState(false)
  const [managing, setManaging] = useState(false)
  const [text, setText] = useState('')
  const [query, setQuery] = useState('')

  useEffect(() => {
    if (!follows.length) return
    let alive = true
    fetchCreatorsLatest().then(
      videos => { if (alive) setLatest({ videos }) },
      (e: Error) => { if (alive) setLatest({ error: e.message }) },
    )
    return () => { alive = false }
  }, [follows.length])

  // Typing searches once it pauses; two characters at least.
  useEffect(() => {
    const t = setTimeout(() => setQuery(text.trim().length >= 2 ? text.trim() : ''), 500)
    return () => clearTimeout(t)
  }, [text])

  const site = FILTERS.find(f => f.value === source)?.label ?? 'All'
  const isWatched = (v: VideoInfo) => !!watch[watchKey(v.title, 0, 1)]?.watched
  const ofSite = (latest?.videos ?? []).filter(v => !source || v.source === source)
  const playable = ofSite.filter(v => !v.restricted)
  const restricted = ofSite.length - playable.length
  const fresh = playable.filter(v => v.timestamp > since)
  const newList = unwatchedOnly ? fresh.filter(v => !isWatched(v)) : fresh
  const isNew = (v: VideoInfo) => v.timestamp > since
  const day = dayLabel(since)

  const shelves = useMemo(() => follows
    .filter(w => !source || w.config.source === source)
    .map(w => {
      const url = String(w.config.channel_url ?? '')
      const videos = playable.filter(v => v.channel_url === url)
      return {
        id: w.id,
        url,
        source: String(w.config.source ?? ''),
        name: String(w.config.name || w.label),
        avatar: String(w.config.avatar ?? ''),
        videos: videos.slice(0, SHELF),
        fresh: videos.filter(v => v.timestamp > since).length,
        newest: videos[0]?.timestamp ?? 0,
      }
    })
    .filter(s => s.videos.length)
    .sort((a, b) => b.newest - a.newest),
  // eslint-disable-next-line react-hooks/exhaustive-deps
  [follows, latest, source, since])

  const status = follows.length
    ? <>{latest?.videos && <><em className="not-italic text-primary font-semibold">{fresh.length} new</em> since {day} · </>}{follows.length} followed</>
    : undefined

  return (
    <div className="flex flex-col gap-8">
      <PageHeader
        title="YouTube &amp; Twitch"
        status={status}
        tabs={FILTERS.map(f => ({ id: f.value || 'all', label: f.label }))}
        tab={source || 'all'}
        onTab={id => navigate('creators', { src: id === 'all' ? undefined : id })}
        action={follows.length ? { label: 'Manage follows', onClick: () => setManaging(true), icon: people, quiet: true } : undefined}
      />
      {managing && <ManageFollows count={follows.length} source={source} onClose={() => setManaging(false)} />}

      {!follows.length ? (
        <>
          {/* No follows yet: the way in is the whole page. */}
          <FollowSearch source={source} autoFocus />
          <section className="max-w-xl rounded-box border border-base-300 px-4 py-3 flex flex-col gap-3">
            <h3 className="text-sm font-medium">Import many at once<span className="font-normal text-base-content/50 max-sm:hidden">: your YouTube subscriptions, or a list of Twitch names</span></h3>
            <ImportFollows />
          </section>
        </>
      ) : (
        <>
          <PageSearch text={text} setText={setText} query={query} onOpen={onOpen} />

          {!query && (
            <>
              {source !== 'youtube' && <LiveNow onOpen={onOpen} followLink={false} />}

              <section aria-labelledby="creators-new" className="flex flex-col gap-3">
                <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                  <h3 id="creators-new" className="text-lg font-semibold tracking-tight">
                    <span className="sm:hidden">New</span><span className="max-sm:hidden">New since {day}</span>
                  </h3>
                  {latest?.videos && <span className="text-sm text-base-content/50 tabular-nums">{newList.length}</span>}
                  <div role="group" aria-label="Which new videos" className="join max-sm:ml-auto">
                    {([true, false] as const).map(on => (
                      <button
                        key={String(on)}
                        type="button"
                        aria-pressed={unwatchedOnly === on}
                        onClick={() => setUnwatchedOnly(on)}
                        className={`join-item btn btn-xs h-7 ${unwatchedOnly === on ? 'btn-primary' : 'btn-ghost border-base-300'}`}
                      >
                        {on ? 'Unwatched' : 'All'}
                      </button>
                    ))}
                  </div>
                  {fresh.length > 0 && (
                    <button type="button" onClick={() => { markSeen(); setExpanded(false) }} className="btn btn-ghost btn-xs h-7 sm:ml-auto text-base-content/70">
                      Mark all as seen
                    </button>
                  )}
                </div>
                {!latest ? (
                  <div aria-busy="true" aria-label="Loading the latest videos" className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
                    {Array.from({ length: FIRST }, (_, i) => (
                      <div key={i} className={`aspect-video rounded-box bg-base-300 animate-pulse motion-reduce:animate-none ${i >= PHONE_FIRST ? 'max-sm:hidden' : ''}`} />
                    ))}
                  </div>
                ) : latest.error ? (
                  <p role="alert" className="text-sm text-error">{latest.error}</p>
                ) : newList.length ? (
                  <>
                    <NewList videos={newList} expanded={expanded} isNew={isNew} onOpen={onOpen} />
                    {newList.length > PHONE_FIRST && !expanded && (
                      <button type="button" onClick={() => setExpanded(true)} className={`btn btn-sm self-start max-sm:w-full ${newList.length <= FIRST ? 'sm:hidden' : ''}`}>
                        <span className="sm:hidden">Show {newList.length - PHONE_FIRST} more</span>
                        <span className="max-sm:hidden">Show {newList.length - FIRST} more</span>
                      </button>
                    )}
                  </>
                ) : (
                  <>
                    <p className="text-sm text-base-content/60">
                      {fresh.length ? `You've watched everything new since ${day}.` : `Nothing new since ${day}${site === 'All' ? '' : ` on ${site}`}.`}
                      {playable.length > 0 && ' The latest:'}
                    </p>
                    {playable.length > 0 && <VideoGrid videos={playable.slice(0, FIRST)} onOpen={onOpen} showChannel actions />}
                  </>
                )}
                {restricted > 0 && (
                  <p className="text-xs text-base-content/50">
                    {restricted} subscriber-only Twitch {restricted === 1 ? 'VOD' : 'VODs'} hidden: {restricted === 1 ? "it can't" : "they can't"} be played without a subscription.
                  </p>
                )}
              </section>

              {source !== 'twitch' && <ForYou onOpen={onOpen} />}

              {shelves.length > 0 && (
                <section aria-labelledby="creators-channels" className="flex flex-col gap-6">
                  <div className="flex items-baseline gap-3">
                    <h3 id="creators-channels" className="text-lg font-semibold tracking-tight">Your channels</h3>
                    <span className="text-xs text-base-content/50 max-sm:hidden">Newest upload first</span>
                  </div>
                  {shelves.map(s => {
                    const siteName = s.source === 'twitch' ? 'Twitch' : 'YouTube'
                    return (
                      <div key={s.id} className="flex flex-col gap-3">
                        <a href={channelHref(s.url, s.source)} className="group flex items-center gap-2.5 min-w-0 self-stretch">
                          {s.avatar
                            ? <img src={s.avatar} alt="" loading="lazy" className="h-8 w-8 shrink-0 rounded-full object-cover" />
                            : <span className="block h-8 w-8 shrink-0 rounded-full bg-base-300" />}
                          <span className="truncate font-medium group-hover:underline">{s.name}</span>
                          <SourceIcon id={s.source} label={siteName} className="w-4 h-4 shrink-0" />
                          {s.fresh > 0 && <span className="shrink-0 text-xs font-semibold text-primary tabular-nums">{s.fresh} new</span>}
                          <span className="ml-auto shrink-0 text-sm text-base-content/60 group-hover:text-base-content">
                            <span className="max-sm:hidden">See channel </span>›
                          </span>
                        </a>
                        <VideoGrid videos={s.videos} onOpen={onOpen} isNew={isNew} strip actions />
                      </div>
                    )
                  })}
                </section>
              )}
            </>
          )}
        </>
      )}
    </div>
  )
}

/** The new videos: eight cards on desktop, five rows on phones, then all once expanded. */
function NewList({ videos, expanded, isNew, onOpen }: { videos: VideoInfo[]; expanded: boolean; isNew: (v: VideoInfo) => boolean; onOpen: (card: SeasonCard) => void }) {
  const shown = expanded ? videos : videos.slice(0, FIRST)
  return (
    <div className={expanded ? '' : 'max-sm:[&>ul>li:nth-child(n+6)]:hidden'}>
      <VideoGrid videos={shown} onOpen={onOpen} showChannel isNew={isNew} actions />
    </div>
  )
}

/** Related to what was watched lately, from channels not followed yet. Hidden when empty. */
function ForYou({ onOpen }: { onOpen: (card: SeasonCard) => void }) {
  const watch = useWatchState()
  const urls = recentYouTube(watch)
  const key = urls.join('|')
  const [videos, setVideos] = useState<VideoInfo[]>([])
  useEffect(() => {
    let alive = true
    // A failure (YouTube's rate limit among them) just hides the row.
    fetchForYou(key ? key.split('|') : []).then(v => { if (alive) setVideos(v) }, () => { if (alive) setVideos([]) })
    return () => { alive = false }
  }, [key])
  if (!videos.length) return null
  return (
    <section aria-labelledby="creators-for-you" className="flex flex-col gap-3">
      <div className="flex items-baseline gap-3 min-w-0">
        <h3 id="creators-for-you" className="text-lg font-semibold tracking-tight">For you</h3>
        <span className="truncate text-xs text-base-content/50">
          <span className="max-sm:hidden">Related to what you watched lately, from </span>channels you don't follow yet
        </span>
      </div>
      <VideoGrid videos={videos} onOpen={onOpen} showChannel strip follow />
    </section>
  )
}

/** One box for videos and channels: typing shows Channels (followed first) and Videos as it pauses. */
function PageSearch({ text, setText, query, onOpen }: { text: string; setText: (t: string) => void; query: string; onOpen: (card: SeasonCard) => void }) {
  const [videos, setVideos] = useState<{ query: string; videos?: VideoInfo[]; error?: string } | null>(null)
  useEffect(() => {
    if (!query) return
    let alive = true
    searchVideos(query).then(
      v => { if (alive) setVideos({ query, videos: v }) },
      (e: Error) => { if (alive) setVideos({ query, error: e.message }) },
    )
    return () => { alive = false }
  }, [query])
  const found = videos?.query === query ? videos : null
  return (
    <div className="flex flex-col gap-6">
      <label className="input input-bordered flex items-center gap-2 w-full max-w-xl bg-base-200 border-base-300">
        <svg className="w-4 h-4 shrink-0 opacity-60" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden="true">
          <circle cx="11" cy="11" r="7" /><path strokeLinecap="round" d="M20 20l-3.5-3.5" />
        </svg>
        <input
          type="search"
          value={text}
          onChange={e => setText(e.target.value)}
          onKeyDown={e => { if (e.key === 'Escape') setText('') }}
          placeholder="Search videos and channels"
          aria-label="Search YouTube and Twitch videos and channels"
          className="grow min-w-0"
        />
      </label>
      {query && (
        <>
          <ChannelMatches query={query} />
          <section aria-labelledby="creators-video-hits" className="flex flex-col gap-3">
            <h3 id="creators-video-hits" className="text-lg font-semibold tracking-tight">Videos</h3>
            {!found ? (
              <div aria-busy="true" className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
                {Array.from({ length: 4 }, (_, i) => <div key={i} className="aspect-video rounded-box bg-base-300 animate-pulse motion-reduce:animate-none" />)}
              </div>
            ) : found.error ? (
              <p role="alert" className="text-sm text-error">{found.error}</p>
            ) : found.videos?.length ? (
              <VideoGrid videos={found.videos} onOpen={onOpen} showChannel actions />
            ) : (
              <p className="text-sm text-base-content/50">No videos match “{query}”.</p>
            )}
          </section>
        </>
      )}
    </div>
  )
}
