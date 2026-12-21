import { useEffect, useMemo, useRef, useState } from 'react'
import type { WatcherEvent } from '../api'
import EmptyState from '../components/EmptyState'
import PageHeader from '../components/PageHeader'
import WatchersAccordion from '../components/WatchersAccordion'
import WatchersIntro from '../components/WatchersIntro'
import type { Navigate } from '../nav'
import {
  CATEGORIES,
  clock,
  category,
  groupByDay,
  langsOf,
  summarize,
  type Category,
  type Filter,
  type Group,
} from '../activityGroups'
import {
  loadMoreNotifications,
  markRead,
  markUnread,
  useNotifications,
} from '../notifications'
import { useWatchers } from '../watchers'

interface Props {
  /** Open the title an event points at, at that episode and language. */
  onOpen: (event: WatcherEvent) => void
  /** Whether TMDB is configured, for the criteria-watcher form. */
  tmdbConfigured?: boolean
  navigate: Navigate
}

const unreadIds = (events: WatcherEvent[]) => events.filter(e => e.read_at === null).map(e => e.id)

function CheckIcon({ className = 'w-5 h-5' }: { className?: string }) {
  return (
    <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden="true">
      <circle cx="12" cy="12" r="9" />
      <path strokeLinecap="round" strokeLinejoin="round" d="M8.5 12.5l2.5 2.5 4.5-5" />
    </svg>
  )
}

/**
 * Activity: what your watchers found, to watch. A place to explore what you
 * asked for, not a log — a watcher's problems show on the watcher, not here.
 *
 * One row per title per day, so a season drop is one row rather than ten. Days
 * stay open: a feed exists to be scanned. Everything can be cleared at once, a
 * day at a time or a row at a time, and a bulk clear can be undone.
 */
export default function NotificationsView({ onOpen, tmdbConfigured, navigate }: Props) {
  const { events: all, unread, loaded, hasMore } = useNotifications()
  // The server already leaves watcher problems out; this guards an older one.
  const events = useMemo(() => all.filter(e => e.event_type === 'new_item'), [all])
  const watchers = useWatchers()
  const [filter, setFilter] = useState<Filter>('all')
  const [unreadOnly, setUnreadOnly] = useState(false)
  const [busy, setBusy] = useState(false)
  const [undo, setUndo] = useState<{ text: string; ids: number[] } | null>(null)
  const undoTimer = useRef(0)

  useEffect(() => () => window.clearTimeout(undoTimer.current), [])

  const counts = useMemo(() => {
    const out: Record<Category, { all: number; unread: number }> = {
      episodes: { all: 0, unread: 0 }, films: { all: 0, unread: 0 },
      channels: { all: 0, unread: 0 }, searches: { all: 0, unread: 0 },
    }
    for (const e of events) {
      const c = out[category(e)]
      c.all++
      if (e.read_at === null) c.unread++
    }
    return out
  }, [events])

  const shown = useMemo(
    () => events.filter(e =>
      (filter === 'all' || category(e) === filter) && (!unreadOnly || e.read_at === null)),
    [events, filter, unreadOnly],
  )
  const days = useMemo(() => groupByDay(shown), [shown])

  async function clear(ids: number[] | 'all', what: string) {
    const marked = await markRead(ids === 'all' ? { all: true } : { ids })
    if (marked.length === 0) return
    // "All" also clears watcher problems the feed never shows; count what was seen.
    const count = ids === 'all' ? unread : marked.length
    window.clearTimeout(undoTimer.current)
    setUndo({ text: `${count} ${what} marked read`, ids: marked })
    undoTimer.current = window.setTimeout(() => setUndo(null), 6000)
  }

  function open(group: Group, target: WatcherEvent) {
    // Watching it is seeing it: the whole row's news is read.
    const ids = unreadIds(group.events)
    if (ids.length) void markRead({ ids })
    onOpen(target)
  }

  async function loadMore() {
    setBusy(true)
    try {
      await loadMoreNotifications()
    } finally {
      setBusy(false)
    }
  }

  const empty = loaded && events.length === 0
  const usedCategories = CATEGORIES.filter(c => counts[c.id].all > 0)

  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        title="Activity"
        status={unread > 0 ? <><em className="not-italic text-primary font-semibold">{unread}</em> new</> : undefined}
        action={unread > 0 ? {
          label: 'Mark all read',
          quiet: true,
          icon: <CheckIcon />,
          onClick: () => void clear('all', unread === 1 ? 'item' : 'items'),
        } : undefined}
      />

      <div className="flex flex-col gap-4 lg:grid lg:grid-cols-[minmax(0,1fr)_20rem] lg:gap-8 lg:items-start">
        {/* What is being watched, and whether any of it needs a hand: beside the
            feed on a desktop, one line above it on a phone. */}
        <aside className="flex flex-col gap-3 lg:col-start-2 lg:row-start-1 lg:sticky lg:top-6">
          <WatchersAccordion tmdbConfigured={tmdbConfigured} />
          <WatchersIntro navigate={navigate} hasWatchers={watchers.length > 0} />
        </aside>

        <div className="flex flex-col gap-2 min-w-0 lg:col-start-1 lg:row-start-1">
          {empty && (
            <EmptyState
              title="Nothing new yet"
              message="New episodes, new languages and new releases show up here. A watcher's first check only records what already exists, so only what arrives after that is reported."
            />
          )}

          {!empty && (
            <div className="flex gap-2 overflow-x-auto no-scrollbar -mx-4 px-4 sm:mx-0 sm:px-0 pb-1" role="group" aria-label="Filter">
              <Chip on={filter === 'all'} onClick={() => setFilter('all')} label="All" count={unread} />
              {usedCategories.length > 1 && usedCategories.map(c => (
                <Chip key={c.id} on={filter === c.id} onClick={() => setFilter(c.id)} label={c.label} count={counts[c.id].unread} />
              ))}
              <Chip on={unreadOnly} onClick={() => setUnreadOnly(v => !v)} label="Unread only" />
            </div>
          )}

          {days.map(day => {
            const dayUnread = day.groups.flatMap(g => unreadIds(g.events))
            return (
              <section key={day.label} className="flex flex-col">
                <div className="flex items-center gap-2 pt-3 pb-1">
                  <h3 className="flex-1 text-xs font-semibold uppercase tracking-wide text-base-content/65">
                    {day.label}
                  </h3>
                  {dayUnread.length > 0 && (
                    <button
                      className="btn btn-ghost btn-sm min-h-11 h-11 -mr-2 text-primary font-medium"
                      onClick={() => void clear(dayUnread, dayUnread.length === 1 ? 'item' : 'items')}
                    >
                      Mark read
                    </button>
                  )}
                </div>
                {day.groups.map(group => (
                  <GroupRow
                    key={group.key}
                    group={group}
                    onOpen={open}
                    onMarkRead={ids => void markRead({ ids })}
                  />
                ))}
              </section>
            )
          })}

          {!empty && loaded && shown.length === 0 && (
            <p className="text-sm text-base-content/65 py-8 text-center">
              {unreadOnly ? 'All caught up.' : 'Nothing here.'}
            </p>
          )}

          {hasMore && (
            <button className="btn btn-sm btn-ghost self-center min-h-11 h-11" disabled={busy} onClick={loadMore}>
              {busy ? <span className="loading loading-spinner loading-xs" /> : 'Load older'}
            </button>
          )}
        </div>
      </div>

      {undo && (
        <div
          role="status"
          className="fixed left-1/2 -translate-x-1/2 z-50 bottom-[calc(5.5rem+env(safe-area-inset-bottom))] md:bottom-6 flex items-center gap-4 rounded-box bg-neutral text-neutral-content shadow-lg pl-4 pr-1 h-12 text-sm max-w-[calc(100vw-2rem)]"
        >
          <span className="truncate">{undo.text}</span>
          <button
            className="btn btn-ghost btn-sm h-10 text-primary font-semibold"
            onClick={() => {
              window.clearTimeout(undoTimer.current)
              void markUnread(undo.ids)
              setUndo(null)
            }}
          >
            Undo
          </button>
        </div>
      )}
    </div>
  )
}

function Chip({ on, onClick, label, count }: { on: boolean; onClick: () => void; label: string; count?: number }) {
  return (
    <button
      aria-pressed={on}
      onClick={onClick}
      className={`shrink-0 h-9 px-3.5 rounded-full text-sm font-medium inline-flex items-center gap-1.5 transition-colors ${
        on ? 'bg-primary/15 text-primary' : 'bg-base-200 text-base-content/80 hover:text-base-content'
      }`}
    >
      {label}
      {count ? <span className="text-xs tabular-nums opacity-80">{count}</span> : null}
    </button>
  )
}

function DownloadNote({ events }: { events: WatcherEvent[] }) {
  const states = new Set(events.map(e => e.download_state))
  if (states.has('error')) return <span className="badge badge-error badge-soft badge-sm">Download failed</span>
  if (states.has('queued')) return <span className="badge badge-info badge-soft badge-sm">Downloading</span>
  if (states.has('skipped')) return <span className="badge badge-success badge-soft badge-sm">On disk</span>
  return null
}

function GroupRow({
  group,
  onOpen,
  onMarkRead,
}: {
  group: Group
  onOpen: (group: Group, target: WatcherEvent) => void
  onMarkRead: (ids: number[]) => void
}) {
  const { title, what, target } = summarize(group)
  const first = group.events[0]
  const wide = first.watcher_kind === 'channel'
  const ids = unreadIds(group.events)
  const unread = ids.length > 0
  const langs = langsOf(group)
  const poster = group.events.find(e => e.poster_url)?.poster_url ?? ''

  return (
    <div className={`flex items-center gap-3 py-2 sm:px-2 sm:-mx-2 rounded-box sm:hover:bg-base-200/60 transition-opacity ${unread ? '' : 'opacity-60'}`}>
      <button
        onClick={() => onOpen(group, target)}
        aria-label={`Open ${title}`}
        className={`shrink-0 self-start ${wide ? 'w-24' : 'w-14'} rounded-box overflow-hidden bg-base-300 ring-1 ring-white/5`}
      >
        {poster ? (
          <img src={poster} alt="" loading="lazy" className={`w-full ${wide ? 'aspect-video' : 'aspect-[2/3]'} object-cover`} />
        ) : (
          <div className={`w-full ${wide ? 'aspect-video' : 'aspect-[2/3]'}`} />
        )}
      </button>

      <button onClick={() => onOpen(group, target)} className="min-w-0 flex-1 text-left">
        <p className="font-semibold leading-snug line-clamp-2 tracking-tight">
          {unread && <span className="inline-block w-2 h-2 rounded-full bg-primary mr-1.5 align-middle" aria-label="New" />}
          {title}
        </p>
        <p className="text-sm text-base-content/75 truncate mt-0.5">{what}</p>
        <span className="flex items-center gap-1.5 flex-wrap mt-1.5 text-xs text-base-content/65">
          {langs.map(l => (
            <span key={l} className="px-2 rounded-full bg-primary/15 text-primary font-semibold leading-5">{l}</span>
          ))}
          <DownloadNote events={group.events} />
          <span className="tabular-nums">{clock(first.created_at)}</span>
        </span>
      </button>

      <button
        className={`btn btn-sm shrink-0 ${unread ? 'btn-primary' : 'btn-ghost'}`}
        onClick={() => onOpen(group, target)}
      >
        Watch
      </button>
      {unread ? (
        <button
          className="btn btn-ghost btn-square shrink-0 w-11 h-11 -mr-2 sm:mr-0 text-base-content/70 hover:text-primary"
          aria-label={`Mark ${title} read`}
          title="Mark read"
          onClick={() => onMarkRead(ids)}
        >
          <CheckIcon />
        </button>
      ) : (
        <span className="w-11 shrink-0 -mr-2 sm:mr-0" aria-hidden="true" />
      )}
    </div>
  )
}
