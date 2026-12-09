import { useEffect, useState } from 'react'
import type { ChannelInfo, SeasonCard, VideoInfo } from '../api'
import { downloadVideo, fetchChannel, videoSeasonCard } from '../api'
import EmptyState from '../components/EmptyState'
import PageHeader from '../components/PageHeader'
import { goBack } from '../pageHeader'
import FollowButton from '../components/FollowButton'
import VideoGrid from '../components/VideoGrid'
import { VideoThumb } from '../components/search/LinkCard'
import { sourceIcon } from '../sourceLook'
import { channelHref, uploadCadence, videoMeta } from '../videoLinks'

interface Props {
  url: string
  /** Which tab to list ('' for the channel's first). */
  tab: string
  onOpen: (card: SeasonCard) => void
}

interface Fetched {
  url: string
  tab: string
  channel?: ChannelInfo
  error?: string
}

/**
 * A YouTube or Twitch channel, read like a show: its live stream when it is on,
 * then its latest videos. A grid on desktop, rows with the thumbnail on the
 * left on phones.
 */
export default function ChannelView({ url, tab, onOpen }: Props) {
  const [fetched, setFetched] = useState<Fetched | null>(null)
  const [attempt, setAttempt] = useState(0)
  // Every video loaded on any tab so far, which the search box looks through.
  const [seen, setSeen] = useState<{ url: string; videos: VideoInfo[] }>({ url: '', videos: [] })
  const [search, setSearch] = useState('')

  useEffect(() => {
    let live = true
    fetchChannel(url, tab).then(
      channel => {
        if (!live) return
        setFetched({ url, tab, channel })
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

  // Switching tabs keeps the header up; only the list waits.
  const current = fetched?.url === url ? fetched : null
  const listReady = current?.tab === tab
  if (!current) {
    return (
      <div className="flex flex-col gap-6" aria-busy="true" aria-label="Loading channel">
        <div className="flex items-center gap-4">
          <div className="h-16 w-16 rounded-full bg-base-300 animate-pulse" />
          <div className="h-6 w-48 rounded bg-base-300 animate-pulse" />
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
          {Array.from({ length: 8 }, (_, i) => (
            <div key={i} className="aspect-video rounded-box bg-base-300 animate-pulse" />
          ))}
        </div>
      </div>
    )
  }
  const channel = current.channel
  const query = search.trim().toLowerCase()
  const found = query && seen.url === url ? seen.videos.filter(v => v.title.toLowerCase().includes(query)) : []
  if (!channel) {
    return (
      <EmptyState
        title="Channel unavailable"
        message={current.error ?? 'It could not be loaded.'}
        action={{ label: 'Try again', onClick: () => { setFetched(null); setAttempt(a => a + 1) } }}
      />
    )
  }

  const icon = sourceIcon(channel.source)
  const site = channel.source === 'twitch' ? 'Twitch' : 'YouTube'

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title={channel.name} status={site} onBack={goBack} />
      <header className="flex items-center gap-4">
        {channel.avatar ? (
          <img src={channel.avatar} alt="" className="h-12 w-12 sm:h-16 sm:w-16 rounded-full object-cover bg-base-300" />
        ) : (
          <div className="h-12 w-12 sm:h-16 sm:w-16 rounded-full bg-base-300" />
        )}
        <div className="min-w-0 flex-1">
          <h2 className="text-xl sm:text-2xl font-semibold tracking-tight truncate">{channel.name}</h2>
          <p className="mt-0.5 flex items-center gap-1.5 text-xs text-base-content/50">
            {icon && <img src={icon} alt="" className="h-3.5 w-3.5" />}
            {[site, listReady && uploadCadence(channel.videos, channel.tab === 'highlights' ? 'highlight' : channel.tab === 'streams' || channel.source === 'twitch' ? 'stream' : 'video')].filter(Boolean).join(' · ')}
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

      <div className="flex flex-wrap items-end gap-x-6 gap-y-3 border-b border-base-300">
      <div role="tablist" aria-label="Channel" className="flex gap-5 text-sm">
        {channel.tabs.map(t => {
          const on = t.id === (tab || channel.tabs[0]?.id)
          return (
            <a
              key={t.id}
              role="tab"
              aria-selected={on}
              href={`${channelHref(url, channel.source)}&tab=${t.id}`}
              className={`-mb-px pb-2 border-b-2 transition-colors ${on ? 'border-primary text-base-content font-medium' : 'border-transparent text-base-content/60 hover:text-base-content'}`}
            >
              {t.label}
            </a>
          )
        })}
      </div>
      <label className="input input-sm input-bordered mb-2 sm:ml-auto flex items-center gap-2 w-full sm:w-64 bg-base-200 border-base-300">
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
      </div>

      {query ? (
        found.length ? (
          <>
            <p className="text-xs text-base-content/50">{found.length} of the {seen.videos.length} videos loaded so far</p>
            <VideoGrid videos={found} onOpen={onOpen} />
          </>
        ) : (
          <EmptyState title={`Nothing matches “${search.trim()}”`} message={`Only the ${seen.videos.length} videos loaded so far are searched. Open another tab to add its videos.`} />
        )
      ) : !listReady ? (
        <div aria-busy="true" aria-label="Loading videos" className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
          {Array.from({ length: 8 }, (_, i) => <div key={i} className="aspect-video rounded-box bg-base-300 animate-pulse" />)}
        </div>
      ) : channel.videos.length ? (
        <VideoGrid videos={channel.videos} onOpen={onOpen} />
      ) : (
        <EmptyState title="Nothing here yet" message={`${channel.name} has nothing on this tab for now.`} />
      )}
    </div>
  )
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
