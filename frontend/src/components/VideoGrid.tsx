import { useId, useRef, useState } from 'react'
import type { SeasonCard, VideoInfo } from '../api'
import { postDownloads, videoSeasonCard, warmVideo } from '../api'
import { requestCast, useWatchedVideo, videoDownloadItem } from '../creatorsFeed'
import { hideVideo } from '../creatorsPrefs'
import { WHY, type Group } from '../exploreRows'
import { timeAgo } from '../notifications'
import { useMedia } from '../useMedia'
import { channelHref, videoMeta } from '../videoLinks'
import { playNext } from '../videoQueue'
import { addWatcher, useWatchers, watcherForChannel } from '../watchers'
import { useWatchState, watchKey } from '../watchState'
import { toast } from './music/toast'
import { VideoThumb } from './search/LinkCard'
import BottomSheet from './watch/BottomSheet'
import Popover from './watch/Popover'

interface Props {
  videos: VideoInfo[]
  onOpen: (card: SeasonCard) => void
  /** Name each video's channel: off on a channel's own page, where it is all one. */
  showChannel?: boolean
  /** One scrolling row of cards instead of a grid. */
  strip?: boolean
  /** A strip whose first four cards fill the row from `lg:` up, the rest being behind See all. */
  four?: boolean
  /** Badge the videos published since the last visit. */
  isNew?: (v: VideoInfo) => boolean
  /** Play · Cast · Download on each card on hover, and behind its ⋯ with Play next. */
  actions?: boolean
  /** The channel on a line of its own, with its face, leading to its page. */
  faces?: boolean
  /** Follow in place of the age on that line. */
  follow?: boolean
  /** Offer "Not for me": where a hidden video does leave the list. */
  hides?: boolean
}

const icon = (d: string) => (
  <svg className="w-4 h-4 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={d} /></svg>
)
const PLAY = 'M7 5v14l11-7z'
const NEXT = 'M4 6h16M4 12h9M4 18h9M16 12.5v6l5-3z'
const CAST = 'M3 5a2 2 0 012-2h14a2 2 0 012 2v14a2 2 0 01-2 2h-5M3 11a6 6 0 016 6M3 15a2 2 0 012 2M3 19h.01'
const DOWNLOAD = 'M12 4v11m0 0l-4-4m4 4l4-4M5 20h14'
const HIDE = 'M4 4l16 16M10 5.2A9.6 9.6 0 0112 5c5 0 8.5 4 10 7a17 17 0 01-3 4M6.5 6.8A16.6 16.6 0 002 12c1.5 3 5 7 10 7a9.7 9.7 0 004-.9M9.9 9.9a3 3 0 004.2 4.2'

/** Cards of a row, sliding sideways; from `lg:` a *four* row fills it with the first four. */
export const STRIP = 'flex gap-3 sm:gap-4 overflow-x-auto snap-x pb-2 -mx-(--gutter) px-(--gutter) scroll-px-(--gutter) [scrollbar-width:thin]'
export const FOUR = `${STRIP} lg:grid lg:grid-cols-4 lg:overflow-visible lg:mx-0 lg:px-0 lg:pb-0 lg:[&>li:nth-child(n+5)]:hidden`
export const GRID = 'grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3 sm:gap-x-4 sm:gap-y-6'
export const STRIP_CARD = 'w-44 sm:w-64 shrink-0 snap-start'

/** YouTube and Twitch videos with their watch progress: a grid on desktop,
 *  rows with the thumbnail on the left on phones, or one scrolling strip. */
export default function VideoGrid({ videos, onOpen, showChannel = false, strip = false, four = false, isNew, actions = false, faces = false, follow = false, hides = false }: Props) {
  const progressOf = useProgress()
  const warm = useWarm()
  // Phones keep the row layout in a grid; a strip is cards at any width.
  const row = !strip
  return (
    <ul className={strip ? (four ? FOUR : STRIP) : GRID}>
      {videos.map(v => {
        const { watched, fraction } = progressOf(v)
        // One line in a phone's narrow cards: Watched takes the place of the views.
        const known = { ...v, channel: showChannel ? v.channel : '', view_count: strip && watched ? 0 : v.view_count }
        const meta = [videoMeta(known), watched ? 'Watched' : null].filter(Boolean).join(' · ')
        return (
          <li key={v.page_url} className={`group relative flex flex-col min-w-0 ${strip ? `${STRIP_CARD} ${four ? 'lg:w-auto' : ''}` : ''}`}>
            <button
              type="button"
              onClick={() => onOpen(videoSeasonCard(v))}
              {...warm(v)}
              className={`flex ${row ? 'sm:flex-col gap-3 sm:gap-2' : 'flex-col gap-2'} w-full text-left rounded-box focus-visible:outline-2 focus-visible:outline-primary ${watched ? 'opacity-60' : ''}`}
            >
              <div className={`relative shrink-0 ${row ? 'w-40 sm:w-full' : 'w-full'}`}>
                <VideoThumb info={v} className="w-full transition-opacity group-hover:opacity-90" />
                {isNew?.(v) && !watched && (
                  <span className="absolute left-1.5 top-1.5 rounded bg-primary px-1.5 text-[10px] font-bold text-primary-content">NEW</span>
                )}
                <Progress fraction={fraction} />
              </div>
              <div className={`min-w-0 flex-1 ${actions ? 'pr-8' : ''}`}>
                <p className="text-sm font-medium leading-snug line-clamp-2">{v.title}</p>
                {!faces && <p className="mt-0.5 text-xs text-base-content/50 line-clamp-2">{meta}</p>}
              </div>
            </button>
            {faces && <Face video={v} follow={follow} watched={watched} className={row ? 'max-sm:pl-43 max-sm:-mt-7' : ''} />}
            {actions && <CardActions video={v} onOpen={onOpen} row={row} hides={hides} />}
          </li>
        )
      })}
    </ul>
  )
}

/** How far each video was watched. */
function useProgress() {
  const watch = useWatchState()
  const isWatched = useWatchedVideo()
  return (v: VideoInfo) => {
    const entry = watch[watchKey(v.title, 0, 1)]
    const watched = isWatched(v)
    return { watched, fraction: watched ? 1 : entry?.duration ? entry.position / entry.duration : 0 }
  }
}

function Progress({ fraction }: { fraction: number }) {
  return fraction > 0 && (
    <div className="absolute inset-x-0 bottom-0 h-1 bg-black/50 rounded-b-box overflow-hidden">
      <div className="h-full bg-primary" style={{ width: `${Math.min(100, fraction * 100)}%` }} />
    </div>
  )
}

/** Looks a video up ahead of its click, once the pointer rests on it: sweeping
 *  across the grid must not look every tile up (YouTube rate-limits an IP that
 *  asks too much). */
function useWarm() {
  const rest = useRef<ReturnType<typeof setTimeout>>(undefined)
  return (v: VideoInfo) => ({
    onPointerEnter: () => { clearTimeout(rest.current); rest.current = setTimeout(() => warmVideo(v.page_url), 400) },
    onPointerLeave: () => clearTimeout(rest.current),
  })
}

/** One video of the list beside the player: small, with *why* it is offered
 *  when the list mixes several reasons (docs/SPEC-youtube-explore.md §2.4). */
export function VideoRow({ video, why, follow, onOpen }: { video: VideoInfo; why?: Group; follow?: boolean; onOpen: (card: SeasonCard) => void }) {
  const { watched, fraction } = useProgress()(video)
  const warm = useWarm()
  const when = watched ? 'Watched' : video.timestamp ? timeAgo(video.timestamp) : ''
  return (
    <li className="group relative flex flex-wrap items-start gap-x-2.5 rounded-lg p-1.5 hover:bg-base-300" {...warm(video)}>
      <div className={`relative w-28 @sm:w-40 shrink-0 ${watched ? 'opacity-60' : ''}`}>
        <VideoThumb info={video} className="w-full rounded-md!" />
        <Progress fraction={fraction} />
      </div>
      <div className="min-w-0 flex-1 text-xs max-lg:text-[13px] @sm:text-sm leading-snug">
        {/* The whole row opens it; what else is in the row sits above. */}
        <button
          type="button"
          onClick={() => onOpen(videoSeasonCard(video))}
          className="block w-full text-left font-medium outline-none after:absolute after:inset-0 after:rounded-lg focus-visible:after:outline-2 focus-visible:after:-outline-offset-2 focus-visible:after:outline-primary"
        >
          <span className={`line-clamp-2 ${watched ? 'text-base-content/60' : ''}`}>{video.title}</span>
        </button>
        <div className="mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11px] text-base-content/60">
          {why && <span className={`max-w-28 truncate rounded px-1.5 font-medium ${WHY[why.tone]}`}>{why.label}</span>}
          <span className="flex min-w-0 grow basis-full @[22rem]:basis-24 items-center gap-2">
            <a href={channelHref(video.channel_url, video.source)} className="relative min-w-0 truncate hover:text-base-content focus-visible:outline-2 focus-visible:outline-primary">{video.channel}</a>
            {follow ? <FollowLink video={video} /> : when && <span className="ml-auto shrink-0 tabular-nums">{when}</span>}
          </span>
        </div>
      </div>
      <CardActions video={video} onOpen={onOpen} hides />
    </li>
  )
}

/** The channel's face and name, leading to its page, then the video's age or Follow. */
function Face({ video, follow, watched, className }: { video: VideoInfo; follow: boolean; watched: boolean; className: string }) {
  const watcher = watcherForChannel(useWatchers(), video.channel_url)
  const avatar = video.channel_avatar || String(watcher?.config.avatar ?? '')
  const name = video.channel || String(watcher?.config.name ?? '')
  const when = watched ? 'Watched' : video.timestamp ? timeAgo(video.timestamp) : ''
  if (!name && !when) return null
  return (
    <div className={`mt-auto pt-1 flex h-7 items-center gap-2 text-xs text-base-content/60 ${className}`}>
      <a href={channelHref(video.channel_url, video.source)} className="flex min-w-0 items-center gap-1.5 rounded-full hover:text-base-content focus-visible:outline-2 focus-visible:outline-primary">
        {avatar && <img src={avatar} alt="" loading="lazy" referrerPolicy="no-referrer" className="h-5 w-5 shrink-0 rounded-full object-cover bg-base-300" />}
        <span className="truncate">{name}</span>
      </a>
      {follow ? <FollowLink video={video} /> : when && <span className="ml-auto shrink-0 text-base-content/50 tabular-nums">{when}</span>}
    </div>
  )
}

type Queued = 'idle' | 'busy' | 'done' | 'failed'

/** Play · Cast · Download over the thumbnail on hover, and the ⋯ menu beside the
 *  title: a popover, or a sheet on phones. Without *row*, it is the ⋯ alone, for
 *  a list that places it itself. */
function CardActions({ video, onOpen, row, hides }: { video: VideoInfo; onOpen: (card: SeasonCard) => void; row?: boolean; hides: boolean }) {
  const over = row !== undefined
  const [queued, setQueued] = useState<Queued>('idle')
  const [menu, setMenu] = useState(false)
  // The menu is built on its first opening: a page has a hundred cards.
  const [used, setUsed] = useState(false)
  const wide = useMedia('(min-width: 40rem)')
  const dots = useRef<HTMLButtonElement>(null)
  const id = useId()
  const play = () => onOpen(videoSeasonCard(video))
  const download = () => {
    setQueued('busy')
    postDownloads([videoDownloadItem(video)]).then(() => { setQueued('done'); if (!over) toast('Added to downloads') }, () => setQueued('failed'))
  }
  const quick: [string, string, () => void, boolean][] = [
    ['Play', PLAY, play, false],
    ['Cast', CAST, () => { requestCast(video.page_url); play() }, false],
    [queued === 'done' ? 'Queued' : queued === 'failed' ? 'Retry download' : 'Download', DOWNLOAD, download, queued === 'busy' || queued === 'done'],
  ]
  const items: typeof quick = [
    quick[0],
    ['Play next', NEXT, () => { playNext(video); toast('Plays next') }, false],
    ...quick.slice(1),
    ...(hides ? [['Not for me', HIDE, () => hideVideo(video.page_url), false] as (typeof quick)[number]] : []),
  ]
  const list = (
    <ul className="flex flex-col">
      {items.map(([label, d, run, off]) => (
        <li key={label}>
          <button
            type="button"
            onClick={() => { setMenu(false); run() }}
            disabled={off}
            className="flex w-full items-center gap-3 rounded-lg px-2.5 h-11 sm:h-9 text-sm text-left hover:bg-base-content/10 focus-visible:outline-2 focus-visible:outline-primary disabled:opacity-50"
          >
            {icon(d)}{label}
          </button>
        </li>
      ))}
    </ul>
  )
  const close = () => setMenu(false)
  const more = (
    <button
      ref={dots}
      type="button"
      onClick={() => { setUsed(true); setMenu(m => !m) }}
      aria-expanded={menu}
      aria-haspopup="dialog"
      aria-label={`More for ${video.title}`}
      className={`btn btn-ghost btn-sm btn-square pointer-events-auto text-base-content/60 hover:text-base-content ${over ? `mt-1 -mr-1.5 ${row ? 'max-sm:mt-0' : ''}` : 'relative -ml-2.5 -mr-1'}`}
    >
      {icon('M5 12h.01M12 12h.01M19 12h.01')}
    </button>
  )
  return (
    <>
      {over ? <>
        <div className="max-sm:hidden absolute inset-x-0 top-0 aspect-video flex items-end justify-start gap-1.5 p-2 rounded-box bg-gradient-to-t from-black/70 via-black/10 to-transparent opacity-0 pointer-events-none transition-opacity duration-200 ease-out group-hover:opacity-100 group-hover:pointer-events-auto group-focus-within:opacity-100 group-focus-within:pointer-events-auto motion-reduce:transition-none">
          {/* The rest of the picture still opens the video. */}
          <button type="button" tabIndex={-1} aria-hidden="true" onClick={play} className="absolute inset-0 cursor-pointer" />
          {quick.map(([label, d, run, off], i) => (
            <button
              key={label}
              type="button"
              onClick={run}
              disabled={off}
              aria-label={`${label} ${video.title}`}
              title={label}
              className={`relative ${i === 0
                ? 'btn btn-primary btn-xs h-7 gap-1 px-2.5'
                : 'btn btn-xs h-7 w-7 px-0 bg-black/60 border-0 text-white hover:bg-black/80 disabled:bg-black/40 disabled:text-white/60'}`}
            >
              {icon(d)}{i === 0 && 'Play'}
            </button>
          ))}
          {queued === 'done' && <span className="relative ml-1 self-center text-xs font-medium text-white">Queued</span>}
        </div>
        {/* Beside the title: under the picture, whose height only its width says. */}
        <div className="absolute inset-x-0 top-0 flex flex-col items-end pointer-events-none">
          <div className={`w-full aspect-video ${row ? 'max-sm:hidden' : ''}`} aria-hidden="true" />
          {more}
        </div>
      </> : more}
      {used && (wide ? (
        <Popover id={id} label={`More for ${video.title}`} open={menu} onClose={close} anchor={dots} own className="w-48 p-1.5">{list}</Popover>
      ) : (
        <BottomSheet title={video.title} open={menu} onClose={close}>{list}</BottomSheet>
      ))}
      {queued === 'failed' && <p role="alert" className="w-full mt-1 text-xs text-error">The download did not start. Try again.</p>}
    </>
  )
}

/** Following a card's channel, in place. */
function useFollow(video: VideoInfo) {
  const followed = !!watcherForChannel(useWatchers(), video.channel_url)
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const follow = () => {
    setBusy(true)
    setFailed(false)
    addWatcher({
      kind: 'channel',
      label: video.channel,
      config: { channel_url: video.channel_url, source: video.source, name: video.channel, avatar: video.channel_avatar ?? '' },
    }).catch(() => setFailed(true)).finally(() => setBusy(false))
  }
  return { followed, busy, failed, follow }
}

function FollowLink({ video }: { video: VideoInfo }) {
  const { followed, busy, failed, follow } = useFollow(video)
  if (followed) return <span className="ml-auto shrink-0 text-base-content/50">Following</span>
  return (
    <button
      type="button"
      onClick={follow}
      disabled={busy}
      aria-label={`Follow ${video.channel}`}
      className="relative hit ml-auto shrink-0 font-semibold text-primary hover:underline underline-offset-2 disabled:opacity-60"
    >
      {failed ? 'Try again' : 'Follow'}
    </button>
  )
}

/** Follow the card's channel, in place; "Following" once done. */
export function FollowChip({ video }: { video: VideoInfo }) {
  const { followed, busy, failed, follow } = useFollow(video)
  if (!video.channel_url) return null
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
