import { useState, type MouseEvent } from 'react'
import type { LiveStream, Watcher, WatcherEvent } from '../../api'
import {
  clock, describeChannel, isChannel, langsOf, summarize, unreadIds,
  type ChannelState, type Person, type Row,
} from '../../activityGroups'
import { dayLabel } from '../../notifications'
import { Avatar } from './WatcherPicture'

interface Props {
  row: Row
  /** Null while nobody knows who is live. */
  live: LiveStream[] | null
  watchers: Watcher[]
  /** Play *target*; the whole row's news is then read. */
  onOpen: (row: Row, target: WatcherEvent) => void
  onMarkRead: (row: Row) => void
}

const WORDS: Record<ChannelState, string> = {
  video: 'New video',
  live: 'Live now',
  streamed: 'Streamed',
  started: 'Went live',
  ended: 'Stream ended, no recording yet',
  lost: 'Stream ended, no recording',
}

/** What both layouts say about a row. */
function useRow({ row, live }: Pick<Props, 'row' | 'live'>) {
  const unread = unreadIds(row).length > 0
  if (isChannel(row)) {
    const { state, at, people, target } = describeChannel(row, live)
    // A recording's own picture outlives the live one, which stops existing.
    const pictured = [target, ...row.events].find(e => e?.poster_url)
    return {
      unread, target, people, state, at,
      title: row.events[0].title,
      what: WORDS[state],
      langs: [] as string[],
      picture: target ? pictured?.poster_url ?? '' : '',
      poster: false,
    }
  }
  const { title, what, target } = summarize(row)
  return {
    unread, target, title, what, langs: langsOf(row),
    people: [] as Person[],
    state: null,
    at: row.events[0].created_at,
    picture: row.events.find(e => e.poster_url)?.poster_url ?? '',
    poster: true,
  }
}

/** A 16:9 frame. A poster stands whole on a blurred copy of itself. */
function Picture({ src, poster, gone }: { src: string; poster: boolean; gone: boolean }) {
  const [broken, setBroken] = useState('')
  if (!src || src === broken) {
    return (
      <span className="absolute inset-0 grid place-items-center text-base-content/50">
        {gone && (
          <svg className="size-6" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M4 6h11v12H4zM15 10l5-3v10l-5-3M3 3l18 18" />
          </svg>
        )}
      </span>
    )
  }
  return (
    <>
      {poster && <img src={src} alt="" loading="lazy" className="absolute -inset-[12%] size-[124%] max-w-none object-cover blur-md brightness-50" />}
      <img
        src={src}
        alt=""
        loading="lazy"
        onError={() => setBroken(src)}
        className={`absolute inset-0 size-full ${poster ? 'object-contain' : 'object-cover transition-opacity duration-150 sm:group-hover:opacity-85'}`}
      />
    </>
  )
}

function Title({ title, unread }: { title: string; unread: boolean }) {
  return (
    <>
      {unread && <span className="inline-block size-2 rounded-full bg-primary mr-1.5 align-middle" role="img" aria-label="New" />}
      {title}
    </>
  )
}

/** Who it comes from: plain for one channel, one button each when shared. */
function People({ people, title, row, watchers, onOpen }: { people: Person[]; title: string } & Pick<Props, 'row' | 'watchers' | 'onOpen'>) {
  const avatar = (url: string) =>
    String(watchers.find(w => w.kind === 'channel' && w.config.channel_url === url)?.config.avatar ?? '')
  return people.map(({ name, url, play }) => {
    const face = <><Avatar src={avatar(url)} name={name} className="size-5" /><span className="truncate">{name}</span></>
    if (people.length < 2) return <span key={url} className="inline-flex items-center gap-1.5 min-w-0 max-w-full text-base-content/90">{face}</span>
    return (
      <button
        key={url}
        disabled={!play}
        onClick={() => play && onOpen(row, play)}
        aria-label={play ? `Watch ${title} on ${name}’s channel` : `${name}: no recording`}
        title={play ? `Watch on ${name}’s channel` : undefined}
        className="relative hit inline-flex items-center gap-1.5 min-w-0 max-w-full h-6 pl-0.5 pr-2 rounded-full bg-base-200 border border-base-300 text-base-content/90 enabled:hover:border-primary transition-colors"
      >
        {face}
      </button>
    )
  })
}

function DownloadNote({ events }: { events: WatcherEvent[] }) {
  const states = new Set(events.map(e => e.download_state))
  if (states.has('error')) return <span className="badge badge-error badge-soft badge-sm">Download failed</span>
  if (states.has('queued')) return <span className="badge badge-info badge-soft badge-sm">Downloading</span>
  if (states.has('skipped')) return <span className="badge badge-success badge-soft badge-sm">On disk</span>
  return null
}

const Langs = ({ langs }: { langs: string[] }) => langs.map(l => (
  <span key={l} className="px-2 rounded-full bg-primary/15 text-primary text-xs font-semibold leading-5">{l}</span>
))

/** The check goes once pressed: leave the keyboard on the item's title. */
function markAndStay(e: MouseEvent, mark: () => void) {
  e.currentTarget.closest('[data-item]')?.querySelector<HTMLElement>('[data-title]')?.focus()
  mark()
}

const Check = () => (
  <svg className="size-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <circle cx="12" cy="12" r="9" />
    <path d="M8.5 12.5l2.5 2.5 4.5-5" />
  </svg>
)

const quiet = 'text-xs sm:text-[13px] text-base-content/70'

export function ActivityRow(props: Props) {
  const { row, watchers, onOpen, onMarkRead } = props
  const { unread, target, people, state, at, title, what, langs, picture, poster } = useRow(props)
  const play = target ? () => onOpen(row, target) : undefined
  const isLive = state === 'live'
  return (
    <div data-item className="group flex items-start sm:items-center gap-3 sm:gap-3.5 py-2.5 sm:py-2 sm:px-2 sm:-mx-2 rounded-box sm:hover:bg-base-200/60">
      {/* The title is the button people reach; the picture repeats it for a pointer. */}
      <button
        tabIndex={-1}
        aria-hidden="true"
        disabled={!play}
        onClick={play}
        className={`relative shrink-0 w-28 aspect-video rounded-box overflow-hidden bg-base-300 ring-1 ring-white/5 ${unread ? '' : 'opacity-70'}`}
      >
        <Picture src={picture} poster={poster} gone={!target} />
      </button>

      <div className="min-w-0 flex-1">
        <button
          data-title
          aria-disabled={!play}
          onClick={play}
          className={`w-full wrap-anywhere text-left text-[15px] leading-snug tracking-tight line-clamp-3 sm:line-clamp-2 ${play ? '' : 'cursor-default'} ${unread ? 'font-semibold' : 'font-medium text-base-content/70'}`}
        >
          <Title title={title} unread={unread} />
        </button>
        <div className="flex items-end sm:block">
          <div className={`min-w-0 flex-1 flex items-center gap-x-2 gap-y-1 mt-1.5 ${state === 'video' ? '' : 'flex-wrap'} ${quiet}`}>
            <People {...{ people, title, row, watchers, onOpen }} />
            {/* On a phone, a video with its channel and time says it already. */}
            <span className={isLive ? 'text-error font-semibold inline-flex items-center gap-1.5' : state === 'video' ? 'max-sm:hidden' : ''}>
              {isLive && <span className="size-1.5 rounded-full bg-current" aria-hidden="true" />}
              {what}
            </span>
            <Langs langs={langs} />
            <DownloadNote events={row.events} />
            <span className="tabular-nums whitespace-nowrap">{isLive ? `since ${clock(at)}` : clock(at)}</span>
          </div>
          {unread && (
            <button
              className="sm:hidden btn btn-ghost btn-square size-11 -mr-2.5 -my-2 text-base-content/70"
              aria-label={`Mark ${title} read`}
              onClick={e => markAndStay(e, () => onMarkRead(row))}
            >
              <Check />
            </button>
          )}
        </div>
      </div>

      {play && (
        <button
          tabIndex={-1}
          aria-hidden="true"
          className={`max-sm:hidden btn btn-sm shrink-0 ${unread ? 'btn-primary' : 'btn-ghost'}`}
          onClick={play}
        >
          Watch
        </button>
      )}
      {unread ? (
        <button
          className="max-sm:hidden btn btn-ghost btn-square shrink-0 size-11 text-base-content/70 hover:text-primary"
          aria-label={`Mark ${title} read`}
          title="Mark read"
          onClick={e => markAndStay(e, () => onMarkRead(row))}
        >
          <Check />
        </button>
      ) : (
        <span className="max-sm:hidden w-11 shrink-0" aria-hidden="true" />
      )}
    </div>
  )
}

export function ActivityCard(props: Props) {
  const { row, watchers, onOpen, onMarkRead } = props
  const { unread, target, people, state, at, title, what, langs, picture, poster } = useRow(props)
  const play = target ? () => onOpen(row, target) : undefined
  const isLive = state === 'live'
  const when = isLive || state === 'started' ? `Since ${clock(at)}` : dayLabel(at)
  // LIVE is on the picture, and a plain video needs no word.
  const word = isLive || state === 'video' ? '' : state === 'lost' || state === 'ended' ? 'No recording' : what
  return (
    <div data-item className="group relative min-w-0">
      <div className={`relative aspect-video rounded-box overflow-hidden bg-base-300 ring-1 ring-white/5 ${unread ? '' : 'opacity-70'}`}>
        <Picture src={picture} poster={poster} gone={!target} />
        <button tabIndex={-1} aria-hidden="true" disabled={!play} onClick={play} className="absolute inset-0" />
        {isLive && <span className="absolute left-2 top-2 rounded-sm bg-error text-error-content px-1.5 text-[11px] font-bold leading-5 tracking-wide pointer-events-none">LIVE</span>}
        {play && (
          <span aria-hidden="true" className="max-sm:hidden absolute left-2 bottom-2 btn btn-primary btn-sm pointer-events-none opacity-0 group-hover:opacity-100 transition-opacity duration-150">Play</span>
        )}
      </div>
      <button
        data-title
        aria-disabled={!play}
        onClick={play}
        className={`mt-2 w-full wrap-anywhere text-left text-sm leading-snug tracking-tight line-clamp-3 sm:line-clamp-2 ${play ? '' : 'cursor-default'} ${unread ? 'font-semibold' : 'font-medium text-base-content/70'}`}
      >
        <Title title={title} unread={unread} />
      </button>
      {/* One long channel name gives way to the date beside it, given the room. */}
      <div className={`flex items-center flex-wrap gap-x-2 gap-y-1 mt-1 ${people.length === 1 ? 'sm:flex-nowrap' : ''} ${quiet}`}>
        <People {...{ people, title, row, watchers, onOpen }} />
        {word && <span className={people.length === 1 ? 'sm:whitespace-nowrap' : ''}>{word}</span>}
        <Langs langs={langs} />
        <DownloadNote events={row.events} />
        <span className="whitespace-nowrap">{when}</span>
      </div>
      {/* After the title in reading order, over the picture on screen. */}
      {unread && (
        <button
          className="group/check absolute right-0 top-0 size-11 grid place-items-center"
          aria-label={`Mark ${title} read`}
          title="Mark read"
          onClick={e => markAndStay(e, () => onMarkRead(row))}
        >
          <span className="size-7.5 rounded-full grid place-items-center bg-black/65 text-white transition-colors group-hover/check:bg-primary group-hover/check:text-primary-content">
            <svg className="size-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M5 12l5 5L19 7" />
            </svg>
          </span>
        </button>
      )}
    </div>
  )
}
