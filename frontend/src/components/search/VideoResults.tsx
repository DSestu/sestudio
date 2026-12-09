import { useEffect, useState } from 'react'
import type { SeasonCard, VideoInfo } from '../../api'
import { searchVideos } from '../../api'
import EmptyState from '../EmptyState'
import VideoGrid from '../VideoGrid'

interface Fetched {
  query: string
  videos?: VideoInfo[]
  error?: string
}

/** Search's Videos kind: YouTube's own results, asked only when picked so the
 *  title search stays as fast as it was. */
export default function VideoResults({ query, onOpen }: { query: string; onOpen: (card: SeasonCard) => void }) {
  const [fetched, setFetched] = useState<Fetched | null>(null)
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    let live = true
    searchVideos(query).then(
      videos => { if (live) setFetched({ query, videos }) },
      (e: Error) => { if (live) setFetched({ query, error: e.message }) },
    )
    return () => { live = false }
  }, [query, attempt])

  const current = fetched?.query === query ? fetched : null
  if (!current) {
    return (
      <div aria-busy="true" aria-label="Searching YouTube" className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
        {Array.from({ length: 8 }, (_, i) => (
          <div key={i} className="aspect-video rounded-box bg-base-300 animate-pulse motion-reduce:animate-none" style={{ animationDelay: `${i * 60}ms` }} />
        ))}
      </div>
    )
  }
  if (!current.videos) {
    return (
      <EmptyState
        title="YouTube didn't answer"
        message={current.error ?? 'Try again in a moment.'}
        action={{ label: 'Retry', onClick: () => { setFetched(null); setAttempt(a => a + 1) } }}
      />
    )
  }
  if (!current.videos.length) {
    return <EmptyState title={`No videos for “${query}”`} message="YouTube found nothing by that name." />
  }
  return <VideoGrid videos={current.videos} onOpen={onOpen} showChannel />
}

/** Everything's row of YouTube videos (docs/SPEC-youtube-browsing.md §3.4),
 *  with a way to the Videos kind. Hidden when YouTube fails or finds nothing. */
export function VideoRow({ query, onOpen, onSeeAll }: { query: string; onOpen: (card: SeasonCard) => void; onSeeAll: () => void }) {
  const [fetched, setFetched] = useState<Fetched | null>(null)
  useEffect(() => {
    let live = true
    searchVideos(query).then(
      videos => { if (live) setFetched({ query, videos }) },
      (e: Error) => { if (live) setFetched({ query, error: e.message }) },
    )
    return () => { live = false }
  }, [query])
  const current = fetched?.query === query ? fetched : null
  if (current && !current.videos?.length) return null
  return (
    <section aria-labelledby="video-row" className="flex flex-col gap-3">
      <div className="flex items-baseline gap-3">
        <h2 id="video-row" className="text-lg font-semibold tracking-tight">Videos</h2>
        <button type="button" onClick={onSeeAll} className="ml-auto text-sm text-base-content/60 hover:text-base-content">
          See all<span className="max-sm:hidden"> on YouTube &amp; Twitch</span> ›
        </button>
      </div>
      {current?.videos ? (
        <VideoGrid videos={current.videos.slice(0, 10)} onOpen={onOpen} showChannel strip actions />
      ) : (
        <div aria-busy="true" aria-label="Searching YouTube" className="flex gap-4 overflow-hidden">
          {Array.from({ length: 5 }, (_, i) => (
            <div key={i} className="w-56 sm:w-64 shrink-0 aspect-video rounded-box bg-base-300 animate-pulse motion-reduce:animate-none" />
          ))}
        </div>
      )}
    </section>
  )
}
