import { useRef, useState } from 'react'
import type { SeasonCard, VideoInfo } from '../api'
import { postDownloads, videoSeasonCard, warmVideo } from '../api'
import { requestCast, videoDownloadItem } from '../creatorsFeed'
import { videoMeta } from '../videoLinks'
import { addWatcher, useWatchers, watcherForChannel } from '../watchers'
import { useWatchState, watchKey } from '../watchState'
import { VideoThumb } from './search/LinkCard'

interface Props {
  videos: VideoInfo[]
  onOpen: (card: SeasonCard) => void
  /** Name each video's channel: off on a channel's own page, where it is all one. */
  showChannel?: boolean
  /** One scrolling row of cards instead of a grid (shelves, For you). */
  strip?: boolean
  /** Badge the videos published since the last visit. */
  isNew?: (v: VideoInfo) => boolean
  /** Play · Cast · Download on each card: on hover, or behind ⋯ on phones. */
  actions?: boolean
  /** A Follow button under each card for its channel (For you). */
  follow?: boolean
}

const icon = (d: string) => (
  <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={d} /></svg>
)
const PLAY = 'M7 5v14l11-7z'
const CAST = 'M3 5a2 2 0 012-2h14a2 2 0 012 2v14a2 2 0 01-2 2h-5M3 11a6 6 0 016 6M3 15a2 2 0 012 2M3 19h.01'
const DOWNLOAD = 'M12 4v11m0 0l-4-4m4 4l4-4M5 20h14'

/** YouTube and Twitch videos with their watch progress: a grid on desktop,
 *  rows with the thumbnail on the left on phones, or one scrolling strip. */
export default function VideoGrid({ videos, onOpen, showChannel = false, strip = false, isNew, actions = false, follow = false }: Props) {
  const watch = useWatchState()
  const rest = useRef<ReturnType<typeof setTimeout>>(undefined)
  // Phones keep the row layout in a grid; a strip is cards at any width.
  const row = !strip
  return (
    <ul className={strip
      ? 'flex gap-3 sm:gap-4 overflow-x-auto snap-x pb-2 -mx-(--gutter) px-(--gutter) scroll-px-(--gutter) [scrollbar-width:thin]'
      : 'grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3 sm:gap-x-4 sm:gap-y-6'}
    >
      {videos.map(v => {
        const entry = watch[watchKey(v.title, 0, 1)]
        const fraction = entry ? (entry.watched ? 1 : entry.duration ? entry.position / entry.duration : 0) : 0
        const fresh = isNew?.(v) && !entry?.watched
        return (
          <li key={v.page_url} className={`group relative flex flex-col ${strip ? 'w-56 sm:w-64 shrink-0 snap-start' : ''}`}>
            <button
              type="button"
              onClick={() => onOpen(videoSeasonCard(v))}
              // Only a pointer that rests: sweeping across the grid must not look
              // every tile up (YouTube rate-limits an IP that asks too much).
              onPointerEnter={() => { clearTimeout(rest.current); rest.current = setTimeout(() => warmVideo(v.page_url), 400) }}
              onPointerLeave={() => clearTimeout(rest.current)}
              className={`flex ${row ? 'sm:flex-col gap-3 sm:gap-2' : 'flex-col gap-2'} w-full text-left rounded-box focus-visible:outline-2 focus-visible:outline-primary ${entry?.watched ? 'opacity-60' : ''}`}
            >
              <div className={`relative shrink-0 ${row ? 'w-40 sm:w-full' : 'w-full'}`}>
                <VideoThumb info={v} className="w-full transition-opacity group-hover:opacity-90" />
                {fresh && (
                  <span className="absolute left-1.5 top-1.5 rounded bg-primary px-1.5 text-[10px] font-bold text-primary-content">NEW</span>
                )}
                {fraction > 0 && (
                  <div className="absolute inset-x-0 bottom-0 h-1 bg-black/50 rounded-b-box overflow-hidden">
                    <div className="h-full bg-primary" style={{ width: `${Math.min(100, fraction * 100)}%` }} />
                  </div>
                )}
              </div>
              <div className={`min-w-0 flex-1 ${actions && row ? 'max-sm:pr-8' : ''}`}>
                <p className="text-sm font-medium leading-snug line-clamp-2">{v.title}</p>
                <p className="mt-0.5 text-xs text-base-content/50 line-clamp-2">
                  {[videoMeta(showChannel ? v : { ...v, channel: '' }), entry?.watched ? 'Watched' : null].filter(Boolean).join(' · ')}
                </p>
              </div>
            </button>
            {actions && <CardActions video={v} onOpen={onOpen} row={row} />}
            {follow && <FollowChip video={v} />}
          </li>
        )
      })}
    </ul>
  )
}

type Queued = 'idle' | 'busy' | 'done' | 'failed'

/** Play · Cast · Download over the thumbnail on hover; a ⋯ menu on phones. */
function CardActions({ video, onOpen, row }: { video: VideoInfo; onOpen: (card: SeasonCard) => void; row: boolean }) {
  const [queued, setQueued] = useState<Queued>('idle')
  const [menu, setMenu] = useState(false)
  const play = () => onOpen(videoSeasonCard(video))
  const cast = () => { requestCast(video.page_url); play() }
  const download = () => {
    setQueued('busy')
    postDownloads([videoDownloadItem(video)]).then(() => setQueued('done'), () => setQueued('failed'))
  }
  const dlLabel = queued === 'done' ? 'Queued' : queued === 'failed' ? 'Retry download' : 'Download'
  const items: [string, string, () => void, boolean][] = [
    ['Play', PLAY, play, false],
    ['Cast', CAST, cast, false],
    [dlLabel, DOWNLOAD, download, queued === 'busy' || queued === 'done'],
  ]
  return (
    <>
      {/* Desktop: over the thumbnail while the card is hovered or focused within. */}
      <div className={`max-sm:hidden absolute inset-x-0 top-0 aspect-video flex items-end justify-start gap-1.5 p-2 rounded-box bg-gradient-to-t from-black/70 via-black/10 to-transparent opacity-0 pointer-events-none transition-opacity duration-200 ease-out group-hover:opacity-100 group-hover:pointer-events-auto group-focus-within:opacity-100 group-focus-within:pointer-events-auto motion-reduce:transition-none`}>
        {items.map(([label, d, run, off], i) => (
          <button
            key={label}
            type="button"
            onClick={run}
            disabled={off}
            aria-label={`${label} ${video.title}`}
            title={label}
            className={i === 0
              ? 'btn btn-primary btn-xs h-7 gap-1 px-2.5'
              : 'btn btn-xs h-7 w-7 px-0 bg-black/60 border-0 text-white hover:bg-black/80 disabled:bg-black/40 disabled:text-white/60'}
          >
            {icon(d)}{i === 0 && 'Play'}
          </button>
        ))}
        {queued === 'done' && <span className="ml-1 self-center text-xs font-medium text-white">Queued</span>}
      </div>
      {/* Phone: a ⋯ at the row's end unfolds the same three. */}
      <div className={`sm:hidden absolute ${row ? 'right-0 top-0' : 'right-1 top-1'}`}>
        <button
          type="button"
          onClick={() => setMenu(m => !m)}
          aria-expanded={menu}
          aria-label={`More for ${video.title}`}
          className={`btn btn-ghost btn-sm btn-square ${row ? '' : 'bg-black/50 text-white'}`}
        >
          {icon('M5 12h.01M12 12h.01M19 12h.01')}
        </button>
        {menu && (
          <ul className="menu absolute right-0 top-full z-30 mt-1 w-44 rounded-box bg-base-200 border border-base-300 p-1" onClick={() => setMenu(false)}>
            {items.map(([label, d, run, off]) => (
              <li key={label} className={off ? 'menu-disabled' : ''}>
                <button type="button" onClick={run} disabled={off} className="gap-2.5">{icon(d)}{label}</button>
              </li>
            ))}
          </ul>
        )}
      </div>
      {queued === 'failed' && <p role="alert" className="mt-1 text-xs text-error">The download did not start. Try again.</p>}
    </>
  )
}

/** Follow the card's channel, in place; "Following" once done. */
export function FollowChip({ video }: { video: VideoInfo }) {
  const followed = !!watcherForChannel(useWatchers(), video.channel_url)
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  if (!video.channel_url) return null
  const follow = () => {
    setBusy(true)
    setFailed(false)
    addWatcher({
      kind: 'channel',
      label: video.channel,
      config: { channel_url: video.channel_url, source: video.source, name: video.channel, avatar: video.channel_avatar ?? '' },
    }).catch(() => setFailed(true)).finally(() => setBusy(false))
  }
  return (
    <div className="mt-1.5 flex items-center gap-2">
      {followed ? (
        <span className="inline-flex items-center gap-1 text-xs text-base-content/60">
          {icon('M5 12l5 5L20 7')}Following {video.channel}
        </span>
      ) : (
        <button
          type="button"
          onClick={follow}
          disabled={busy}
          className="btn btn-xs h-7 gap-1 rounded-full border-base-300 bg-base-200 min-w-0 max-w-full"
          title={`Follow ${video.channel}`}
        >
          {icon('M12 5v14M5 12h14')}<span className="truncate">Follow</span>
        </button>
      )}
      {failed && <span role="alert" className="text-xs text-error">Did not go through</span>}
    </div>
  )
}
