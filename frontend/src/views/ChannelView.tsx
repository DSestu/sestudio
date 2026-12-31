import { useEffect, useRef, useState, type ReactNode } from 'react'
import type { ChannelInfo, ChannelPlaylist, SeasonCard, VideoInfo } from '../api'
import { downloadVideo, fetchChannel, fetchGames, fetchPlaylist, fetchPlaylists, fetchSimilar, videoSeasonCard } from '../api'
import EmptyState from '../components/EmptyState'
import CreatorsShell from '../components/explore/CreatorsShell'
import { ExploreRow, GroupVideos, OpenGroup, TileRow, Tiles } from '../components/explore/ExploreRow'
import { Segmented } from '../components/PageHeader'
import { SWIPE_PAGE, useSwipeTabs } from '../components/useSwipeTabs'
import { goBack } from '../pageHeader'
import FollowButton from '../components/FollowButton'
import VideoGrid from '../components/VideoGrid'
import { VideoThumb } from '../components/search/LinkCard'
import { useLastVisit } from '../creatorsFeed'
import { countOf, useDistinct } from '../exploreRows'
import type { Navigate } from '../nav'
import { sourceIcon } from '../sourceLook'
import { useList } from '../useList'
import { uploadCadence, videoMeta } from '../videoLinks'
import { setOpenList } from '../videoQueue'
import { useWatchers, watcherForChannel } from '../watchers'

interface Props {
  url: string
  source: string
  /** Which tab to list: every video of the channel. '' for its rows (YouTube). */
  tab: string
  /** The group opened with See all or by its tile, '' for the rows. */
  open: string
  onOpen: (card: SeasonCard) => void
  navigate: Navigate
}

interface Fetched {
  url: string
  tab: string
  channel?: ChannelInfo
  error?: string
}

/**
 * A YouTube or Twitch channel: Discover one level closer
 * (docs/SPEC-youtube-explore.md §2.3). Its live stream when it is on, then rows
 * of its videos and of where it leads; every video by its tabs behind the first
 * row's See all. Twitch has only its lists, so it goes straight to them.
 */
export default function ChannelView({ url, source, tab, open, onOpen, navigate }: Props) {
  const [fetched, setFetched] = useState<Fetched | null>(null)
  const [attempt, setAttempt] = useState(0)
  // Every video loaded on any tab so far, which the search box looks through.
  const [seen, setSeen] = useState<{ url: string; videos: VideoInfo[] }>({ url: '', videos: [] })
  // What each tab lists, so one dragged into sight again is already there.
  const [lists, setLists] = useState<Record<string, VideoInfo[]>>({})
  const [search, setSearch] = useState('')

  useEffect(() => {
    let live = true
    fetchChannel(url, tab).then(
      channel => {
        if (!live) return
        setFetched({ url, tab, channel })
        setLists(prev => ({ ...prev, [channel.tab]: channel.videos }))
        setSeen(prev => {
          const known = prev.url === url ? prev.videos : []
          const urls = new Set(known.map(v => v.page_url))
          return { url, videos: [...known, ...channel.videos.filter(v => !urls.has(v.page_url))] }
        })
      },
      (e: Error) => { if (live) setFetched({ url, tab, error: e.message }) },
    )
    return () => { live = false }
  }, [url, tab, attempt])

  const [since] = useLastVisit()
  const follow = watcherForChannel(useWatchers(), url)
  // Opened from the rows, a group goes back to them where they were left.
  const fromRows = useRef(false)
  const go = (params: { open?: string; tab?: string }) => {
    const within = !!(params.open || params.tab)
    if (!open && !tab) fromRows.current = within
    navigate('channel', { u: url, src: source, ...params })
    if (within && !tab) window.scrollTo({ top: 0 })
  }
  const back = () => { if (fromRows.current) history.back(); else go({}) }

  // Switching tabs keeps the header up; only the list waits.
  const current = fetched?.url === url ? fetched : null
  const listReady = current?.tab === tab
  const channel = current?.channel
  const shell = (children: ReactNode) => (
    <CreatorsShell current={channel?.url ?? url} since={since} onBack={goBack} onOpen={onOpen} status={channel?.name ?? (follow && String(follow.config.name || follow.label))}>
      {children}
    </CreatorsShell>
  )
  if (!current) {
    const avatar = String(follow?.config.avatar ?? '')
    return shell(
      <div className="flex flex-col gap-6" aria-busy="true" aria-label="Loading channel">
        <div className="flex items-center gap-4">
          {avatar ? <img src={avatar} alt="" referrerPolicy="no-referrer" className={FACE} /> : <div className={`${FACE} animate-pulse motion-reduce:animate-none`} />}
          {follow
            ? <h2 className="text-xl sm:text-2xl font-semibold tracking-tight truncate">{String(follow.config.name || follow.label)}</h2>
            : <div className="h-6 w-48 rounded bg-base-300 animate-pulse motion-reduce:animate-none" />}
        </div>
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          {Array.from({ length: 8 }, (_, i) => (
            <div key={i} className="aspect-video rounded-box bg-base-300 animate-pulse motion-reduce:animate-none" />
          ))}
        </div>
      </div>,
    )
  }
  const query = search.trim().toLowerCase()
  const found = query && seen.url === url ? seen.videos.filter(v => v.title.toLowerCase().includes(query)) : []
  if (!channel) {
    return shell(
      <EmptyState
        title="Channel unavailable"
        message={current.error ?? 'It could not be loaded.'}
        action={{ label: 'Try again', onClick: () => { setFetched(null); setAttempt(a => a + 1) } }}
      />,
    )
  }

  const icon = sourceIcon(channel.source)
  const site = channel.source === 'twitch' ? 'Twitch' : 'YouTube'
  const youtube = channel.source === 'youtube'

  return shell(
    <div className="flex flex-col gap-6">
      <header className="flex items-center gap-4">
        {channel.avatar ? <img src={channel.avatar} alt="" referrerPolicy="no-referrer" className={FACE} /> : <div className={FACE} />}
        <div className="min-w-0 flex-1">
          <h2 className="text-xl sm:text-2xl font-semibold tracking-tight line-clamp-2 sm:line-clamp-1">{channel.name}</h2>
          <p className="mt-0.5 flex items-center gap-1.5 text-xs text-base-content/50">
            {icon && <img src={icon} alt="" className="h-3.5 w-3.5" />}
            {site}
          </p>
        </div>
        <FollowButton channel={channel} autoDownload />
      </header>

      {channel.live && (
        <section aria-labelledby="channel-live">
          <h3 id="channel-live" className="sr-only">Live now</h3>
          <div className="flex flex-col sm:flex-row gap-3 sm:gap-4 rounded-box border border-error/40 bg-base-200 p-3">
            <button type="button" onClick={() => onOpen(videoSeasonCard(channel.live!))} className="w-full sm:w-80 shrink-0" aria-label={`Watch ${channel.live.title}`}>
              <VideoThumb info={channel.live} className="w-full" />
            </button>
            <div className="min-w-0 flex flex-col gap-1">
              <p className="text-xs font-semibold text-error">Live now</p>
              <p className="font-semibold leading-snug line-clamp-2">{channel.live.title}</p>
              <p className="text-xs text-base-content/50">{videoMeta({ ...channel.live, channel: '' })}</p>
              <div className="mt-2 flex gap-2">
                <button type="button" className="btn btn-primary btn-sm" onClick={() => onOpen(videoSeasonCard(channel.live!))}>Watch</button>
                <RecordButton live={channel.live} />
              </div>
            </div>
          </div>
        </section>
      )}

      {youtube && !tab ? <ChannelRows channel={channel} open={open} go={go} onBack={back} onOpen={onOpen} /> : <ChannelTabs
        onBack={youtube ? back : undefined}
        tabs={channel.tabs}
        tab={listReady ? channel.tab : tab || channel.tabs[0]?.id}
        onTab={id => go({ tab: id })}
        search={
          <label className="input input-sm input-bordered sm:ml-auto flex items-center gap-2 w-full sm:w-64 bg-base-200 border-base-300">
            <svg className="w-4 h-4 shrink-0 opacity-60" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden="true">
              <circle cx="11" cy="11" r="7" /><path strokeLinecap="round" d="M20 20l-3.5-3.5" />
            </svg>
            <input
              type="search"
              value={search}
              onChange={e => setSearch(e.target.value)}
              onKeyDown={e => { if (e.key === 'Escape') setSearch('') }}
              placeholder={`Search ${channel.name}`}
              aria-label={`Search ${channel.name}'s videos`}
              className="grow min-w-0"
            />
          </label>
        }
        found={query ? (
          found.length ? (
            <>
              <p className="text-xs text-base-content/50">{found.length} of the {seen.videos.length} videos loaded so far</p>
              <VideoGrid videos={found} onOpen={onOpen} />
            </>
          ) : (
            <EmptyState title={`Nothing matches “${search.trim()}”`} message={`Only the ${seen.videos.length} videos loaded so far are searched. Open another tab to add its videos.`} />
          )
        ) : null}
        page={id => !lists[id] ? (
          <div aria-busy="true" aria-label="Loading videos" className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
            {Array.from({ length: 8 }, (_, i) => <div key={i} className="aspect-video rounded-box bg-base-300 animate-pulse" />)}
          </div>
        ) : lists[id].length ? (
          <>
            <p className="mb-3 text-xs text-base-content/50 empty:hidden first-letter:uppercase">
              {uploadCadence(lists[id], id === 'highlights' ? 'highlight' : id === 'streams' || channel.source === 'twitch' ? 'stream' : 'video')}
            </p>
            <VideoGrid videos={lists[id]} onOpen={onOpen} />
          </>
        ) : (
          <EmptyState title="Nothing here yet" message={`${channel.name} has nothing on this tab for now.`} />
        )}
      />}
    </div>,
  )
}

const FACE = 'h-12 w-12 sm:h-16 sm:w-16 shrink-0 rounded-full object-cover bg-base-300'

/** A YouTube channel's rows, or one of them opened. */
function ChannelRows({ channel, open, go, onBack, onOpen }: {
  channel: ChannelInfo
  open: string
  go: (params: { open?: string; tab?: string }) => void
  onBack: () => void
  onOpen: (card: SeasonCard) => void
}) {
  const games = useList(`games:${channel.url}`, () => fetchGames(channel.url))
  const playlists = useList(`playlists:${channel.url}`, () => fetchPlaylists(channel.url))
  const similar = useList(`similar:${channel.url}`, () => fetchSimilar(channel.url))
  const [newest, classics, like] = useDistinct([
    { id: 'newest', title: 'Newest', videos: channel.videos, oneChannel: true, onSeeAll: () => go({ tab: channel.tabs[0].id }) },
    { id: 'classics', title: 'Their classics', videos: channel.popular ?? [], oneChannel: true, onSeeAll: () => go({ open: 'classics' }) },
    { id: 'like', title: 'Channels like this', videos: similar, follow: true, onSeeAll: () => go({ open: 'like' }) },
  ])
  const gameTiles = games && games.map(g => ({ id: `game:${g.name}`, name: g.name, thumbnail: g.videos[0].thumbnail, detail: countOf(g.videos.length) }))
  const listTiles = playlists && playlists.map(p => ({ id: `playlist:${p.url}`, name: p.title, thumbnail: p.thumbnail, detail: countOf(p.count) }))
  const pick = (t: { id: string }) => go({ open: t.id })

  if (open.startsWith('playlist:')) {
    const url = open.slice(9)
    return <PlaylistPage list={playlists?.find(p => p.url === url) ?? { title: 'Playlist', url, thumbnail: '', count: 0 }} onBack={onBack} onOpen={onOpen} />
  }
  if (open.startsWith('game:')) {
    const name = open.slice(5)
    return (
      <OpenGroup title={name} onBack={onBack}>
        <GroupVideos videos={games && (games.find(g => g.name === name)?.videos ?? [])} oneChannel onOpen={onOpen} empty={`Nothing on ${name} among the latest videos.`} />
      </OpenGroup>
    )
  }
  if (open === 'games' || open === 'playlists') {
    const tiles = open === 'games' ? gameTiles : listTiles
    return <OpenGroup title={open === 'games' ? 'By game' : 'Playlists'} onBack={onBack}>{tiles && <Tiles all tiles={tiles} onPick={pick} />}</OpenGroup>
  }
  const opened = open === 'classics' ? classics : open === 'like' ? like : null
  if (opened) return (
    <OpenGroup title={opened.title} onBack={onBack}>
      <GroupVideos videos={opened === classics ? channel.popular ?? [] : opened.videos} oneChannel={opened.oneChannel} follow={opened.follow} onOpen={onOpen} empty="Nothing here right now." />
    </OpenGroup>
  )
  return (
    <div className="flex flex-col gap-8">
      <ExploreRow row={newest} onOpen={onOpen} />
      <ExploreRow row={classics} onOpen={onOpen} />
      <TileRow title="By game" tiles={gameTiles} onPick={pick} onSeeAll={() => go({ open: 'games' })} />
      <TileRow title="Playlists" tiles={listTiles} onPick={pick} onSeeAll={() => go({ open: 'playlists' })} />
      <ExploreRow row={like} onOpen={onOpen} />
    </div>
  )
}

/** A playlist in its own order, which Up next then follows. */
function PlaylistPage({ list, onBack, onOpen }: { list: ChannelPlaylist; onBack: () => void; onOpen: (card: SeasonCard) => void }) {
  const videos = useList(`playlist:${list.url}`, () => fetchPlaylist(list.url))
  return (
    <OpenGroup title={list.title} onBack={onBack}>
      <GroupVideos
        videos={videos}
        oneChannel
        onOpen={card => { setOpenList({ name: list.title, videos: videos ?? [] }); onOpen(card) }}
        empty="This playlist could not be read, or is empty."
      />
    </OpenGroup>
  )
}

/** The channel's tabs over their videos, which make way for what the search box finds. */
function ChannelTabs({ onBack, tabs, tab, onTab, search, found, page }: {
  /** Back to the rows (YouTube). */
  onBack?: () => void
  tabs: ChannelInfo['tabs']
  tab: string
  onTab: (id: string) => void
  search: ReactNode
  found: ReactNode
  page: (id: string) => ReactNode
}) {
  const { pager, pick, pill } = useSwipeTabs({ tabs, tab, onTab, page, className: SWIPE_PAGE })
  const list = (
    <>
      <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
        {tabs.length > 1 && <div className="w-full sm:w-auto sm:min-w-72"><Segmented tabs={tabs} tab={tab} onTab={pick} pillRef={pill} /></div>}
        {search}
      </div>
      {found ?? pager}
    </>
  )
  return onBack ? <OpenGroup title="All videos" onBack={onBack}>{list}</OpenGroup> : list
}

/** Record a live stream from now until it ends, into the downloads folder. */
function RecordButton({ live }: { live: VideoInfo }) {
  const [state, setState] = useState<'idle' | 'busy' | 'done' | 'failed'>('idle')
  return (
    <button
      type="button"
      className="btn btn-sm"
      disabled={state === 'busy' || state === 'done'}
      onClick={() => {
        setState('busy')
        downloadVideo(live).then(() => setState('done'), () => setState('failed'))
      }}
    >
      {state === 'done' ? 'Recording' : state === 'failed' ? 'Retry recording' : 'Record'}
    </button>
  )
}
