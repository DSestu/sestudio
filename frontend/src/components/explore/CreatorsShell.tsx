import { useEffect, useState, type ReactNode } from 'react'
import type { SeasonCard, VideoInfo } from '../../api'
import { searchVideos } from '../../api'
import { useWatchers } from '../../watchers'
import ChannelMatches from '../ChannelMatches'
import ManageFollows from '../ManageFollows'
import PageHeader from '../PageHeader'
import VideoGrid, { GRID } from '../VideoGrid'
import ChannelStrip from './ChannelStrip'

// People, not a gear: Settings' own button sits beside it on the phone card.
const people = (
  <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <circle cx="9" cy="8" r="3.5" /><path d="M2.5 20a6.5 6.5 0 0113 0M16 4.5a3.5 3.5 0 010 7M18 14.5a6.5 6.5 0 013.5 5.5" />
  </svg>
)

/** What Discover and a channel's page share: the header, the search, Manage
 *  follows and the followed channels, over the page's own rows. */
export default function CreatorsShell({ status, current = '', since, onBack, onOpen, children }: {
  status?: ReactNode
  /** The channel shown, '' on Discover. */
  current?: string
  since: number
  onBack?: () => void
  onOpen: (card: SeasonCard) => void
  children: ReactNode
}) {
  const follows = useWatchers().filter(w => w.kind === 'channel').length
  const [managing, setManaging] = useState(false)
  const [text, setText] = useState('')
  const [query, setQuery] = useState('')

  // Typing searches once it pauses; two characters at least.
  useEffect(() => {
    const t = setTimeout(() => setQuery(text.trim().length >= 2 ? text.trim() : ''), 500)
    return () => clearTimeout(t)
  }, [text])

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="YouTube &amp; Twitch"
        status={status}
        onBack={onBack}
        action={follows ? { label: 'Manage follows', onClick: () => setManaging(true), icon: people, quiet: true } : undefined}
      />
      {managing && <ManageFollows count={follows} onClose={() => setManaging(false)} />}
      {(follows > 0 || current) && <SearchBox text={text} setText={setText} />}
      {query ? <Found query={query} onOpen={onOpen} /> : (
        <>
          <ChannelStrip current={current} since={since} />
          {children}
        </>
      )}
    </div>
  )
}

function SearchBox({ text, setText }: { text: string; setText: (t: string) => void }) {
  return (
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
  )
}

/** Channels (followed first) and videos for what was typed. */
function Found({ query, onOpen }: { query: string; onOpen: (card: SeasonCard) => void }) {
  const [videos, setVideos] = useState<{ query: string; videos?: VideoInfo[]; error?: string } | null>(null)
  useEffect(() => {
    let alive = true
    searchVideos(query).then(
      v => { if (alive) setVideos({ query, videos: v }) },
      (e: Error) => { if (alive) setVideos({ query, error: e.message }) },
    )
    return () => { alive = false }
  }, [query])
  const found = videos?.query === query ? videos : null
  return (
    <>
      <ChannelMatches query={query} />
      <section aria-labelledby="creators-video-hits" className="flex flex-col gap-3">
        <h3 id="creators-video-hits" className="text-lg font-semibold tracking-tight">Videos</h3>
        {!found ? (
          <div aria-busy="true" className={GRID}>
            {Array.from({ length: 4 }, (_, i) => <div key={i} className="aspect-video rounded-box bg-base-300 animate-pulse motion-reduce:animate-none" />)}
          </div>
        ) : found.error ? (
          <p role="alert" className="text-sm text-error">{found.error}</p>
        ) : found.videos?.length ? (
          <VideoGrid videos={found.videos} onOpen={onOpen} faces actions />
        ) : (
          <p className="text-sm text-base-content/50">No videos match “{query}”.</p>
        )}
      </section>
    </>
  )
}
