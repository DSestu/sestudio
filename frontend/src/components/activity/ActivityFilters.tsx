import { useEffect, useRef, type ReactNode } from 'react'
import type { ActivityCounts, ActivityShow, Watcher } from '../../api'
import { setLibraryLayout, useLibraryLayout } from '../../libraryLayout'
import { fullNameOf, nameOf } from '../../watcherKinds'
import LayoutToggle from '../LayoutToggle'
import { Avatar } from './WatcherPicture'

interface Props {
  show: ActivityShow
  onShow: (show: ActivityShow) => void
  unreadOnly: boolean
  onUnreadOnly: (on: boolean) => void
  counts: ActivityCounts
  watchers: Watcher[]
  onMarkAll: () => void
}

function Chip({ on, onClick, label, count, chosen, children }: {
  on: boolean
  /** The watcher the feed is narrowed to. */
  chosen?: boolean
  onClick: () => void
  /** What a screen reader says, when the words shown are not enough. */
  label?: string
  count?: number
  children: ReactNode
}) {
  return (
    <button
      aria-pressed={on}
      data-chosen={chosen || undefined}
      aria-label={label && `${label}${count ? `, ${count} new` : ''}`}
      onClick={onClick}
      className={`shrink-0 h-11 lg:h-9 px-3.5 rounded-full text-sm font-medium inline-flex items-center gap-1.5 transition-colors ${
        on ? 'bg-primary/15 text-primary' : 'bg-base-200 text-base-content/80 hover:text-base-content'
      }`}
    >
      {children}
      {count ? <span className="text-xs tabular-nums opacity-80">{count}</span> : null}
    </button>
  )
}

/** What the feed shows, how it is laid out, and clearing it. Beside the
 *  watchers' column (lg) the channels are picked there, so only the chosen one
 *  is here; without it, they are chips. */
export default function ActivityFilters({ show, onShow, unreadOnly, onUnreadOnly, counts, watchers, onMarkAll }: Props) {
  const layout = useLibraryLayout().activity
  const strip = useRef<HTMLDivElement>(null)
  // A channel picked in the watchers' list may sit past the edge of the strip.
  useEffect(() => {
    // Drawn for both widths; only one of the two is on screen.
    const chip = [...strip.current?.querySelectorAll<HTMLElement>('[data-chosen]') ?? []].find(c => c.offsetParent)
    if (chip && strip.current) strip.current.scrollLeft += chip.getBoundingClientRect().left - strip.current.getBoundingClientRect().left - 24
  }, [show])
  const chosen = watchers.find(w => String(w.id) === show)
  const count = chosen ? counts.watchers[show] ?? 0 : counts[show as 'all' | 'titles' | 'channels']
  const watcherChip = (w: Watcher) => {
    const on = w === chosen
    return (
      <Chip
        key={w.id}
        on={on}
        onClick={() => onShow(on ? 'all' : `${w.id}`)}
        label={on ? `Stop showing only ${fullNameOf(w)}` : `Only ${fullNameOf(w)}`}
        count={on ? 0 : counts.watchers[w.id]}
        chosen={on}
      >
        {w.kind === 'channel' && <Avatar src={String(w.config.avatar ?? '')} name={nameOf(w)} className="size-5.5 -ml-1.5" />}
        <span className="truncate max-w-48">{nameOf(w)}</span>
        {on && (
          <svg className="size-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.4} strokeLinecap="round" aria-hidden="true">
            <path d="M6 6l12 12M18 6L6 18" />
          </svg>
        )}
      </Chip>
    )
  }
  const tools = (
    <>
      <LayoutToggle compact layout={layout} onChange={next => setLibraryLayout('activity', next)} />
      {count > 0 && (
        <button className="btn btn-ghost btn-sm h-11 lg:h-9 -mr-2 text-primary font-medium" onClick={onMarkAll}>
          {show === 'all' ? 'Mark all read' : `Mark ${count} read`}
        </button>
      )}
    </>
  )
  return (
    <>
      <div ref={strip} className="flex items-center gap-2 max-lg:overflow-x-auto no-scrollbar max-lg:mx-[calc(-1*var(--gutter))] max-lg:px-(--gutter)" role="group" aria-label="Filter">
        <Chip on={show === 'all'} onClick={() => onShow('all')}>All</Chip>
        <Chip on={show === 'titles'} onClick={() => onShow('titles')}>Series & films</Chip>
        <span className="hidden lg:contents">
          <Chip on={show === 'channels'} onClick={() => onShow('channels')}>Channels</Chip>
          {chosen && watcherChip(chosen)}
        </span>
        <span className="contents lg:hidden">
          {chosen && chosen.kind !== 'channel' && watcherChip(chosen)}
          {watchers.filter(w => w.kind === 'channel').map(watcherChip)}
        </span>
        <Chip on={unreadOnly} onClick={() => onUnreadOnly(!unreadOnly)}>Unread only</Chip>
        <span className="max-lg:hidden ml-auto flex items-center gap-2">{tools}</span>
      </div>
      <div className="lg:hidden flex items-center gap-2 min-h-11">
        <span className="flex-1 min-w-0 truncate text-[13px] text-base-content/70 tabular-nums">
          {count > 0 ? `${count} new` : 'Nothing new'}{chosen ? ` from ${nameOf(chosen)}` : ''}
        </span>
        {tools}
      </div>
    </>
  )
}
