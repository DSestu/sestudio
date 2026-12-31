import { useMemo, useRef, useState } from 'react'
import type { ActivityShow, ReadTarget, Watcher, WatcherEvent } from '../api'
import { useActivity } from '../activity'
import { groupByDay, groupByWeek, unreadIds, type Row, type Section } from '../activityGroups'
import { useActivityToast } from '../activityToast'
import { useBarsHidden } from '../barsHidden'
import { ActivityCard, ActivityRow } from '../components/activity/ActivityEntry'
import ActivityFilters from '../components/activity/ActivityFilters'
import ActivityToast from '../components/activity/ActivityToast'
import WatchersPanel from '../components/activity/WatchersPanel'
import EmptyState from '../components/EmptyState'
import PageHeader from '../components/PageHeader'
import { useLibraryLayout } from '../libraryLayout'
import { useLiveCheck } from '../liveNow'
import type { Navigate } from '../nav'
import { nameOf } from '../watcherKinds'
import { removeWatcher, useWatchers } from '../watchers'

interface Props {
  /** Open the title an event points at, at that episode and language. */
  onOpen: (event: WatcherEvent) => void
  /** Whether TMDB is configured, for the criteria-watcher form. */
  tmdbConfigured?: boolean
  navigate: Navigate
}

const items = (n: number) => `${n} item${n === 1 ? '' : 's'}`

/**
 * Activity: what your watchers found, to watch (docs/SPEC-activity.md). A place
 * to explore what you asked for, not a log — a watcher's problems show on the
 * watcher, not here.
 */
export default function NotificationsView({ onOpen, tmdbConfigured = false, navigate }: Props) {
  const [show, setShow] = useState<ActivityShow>('all')
  const [unreadOnly, setUnreadOnly] = useState(false)
  const feed = useActivity(show, unreadOnly)
  const { items: loaded, counts, failed, current } = feed
  const { note, show: toast, act } = useActivityToast()
  const grid = useLibraryLayout().activity === 'grid'
  const barsHidden = useBarsHidden()
  const feedRef = useRef<HTMLDivElement>(null)

  // Removed on screen; the server hears of it once the Undo has gone by.
  const [removing, setRemoving] = useState<Set<number>>(new Set())
  const everyone = useWatchers()
  const watchers = useMemo(() => everyone.filter(w => !removing.has(w.id)), [everyone, removing])
  const live = useLiveCheck(everyone.filter(w => w.kind === 'channel').length)

  const sections = useMemo(() => {
    const shown = unreadOnly && current ? loaded.filter(i => unreadIds(i).length) : loaded
    return grid ? groupByWeek(shown) : groupByDay(shown)
  }, [loaded, current, unreadOnly, grid])

  function choose(next: ActivityShow, unread = unreadOnly) {
    setShow(next)
    setUnreadOnly(unread)
    // Another list starts at its top, not where the last one was left.
    if (feedRef.current && feedRef.current.getBoundingClientRect().top < 0) feedRef.current.scrollIntoView()
  }

  async function clear(target: ReadTarget, count: number) {
    try {
      const ids = await feed.read(target)
      if (ids.length) toast({ text: `${items(count)} marked read`, run: () => void restore(ids, count) })
    } catch {
      toast({ text: `Couldn’t mark ${items(count)} read`, failed: true, run: () => void clear(target, count) })
    }
  }

  async function restore(ids: number[], count: number) {
    try {
      await feed.undoRead(ids)
    } catch {
      toast({ text: `Couldn’t bring back ${items(count)}`, failed: true, run: () => void restore(ids, count) })
    }
  }

  const clearRows = (rows: Row[]) => {
    const unread = rows.filter(r => unreadIds(r).length)
    void clear({ ids: unread.flatMap(unreadIds) }, unread.reduce((n, r) => n + r.unreadItems, 0))
  }

  function open(row: Row, target: WatcherEvent) {
    // Watching it is seeing it: the whole row's news is read.
    const ids = unreadIds(row)
    if (ids.length) feed.read({ ids }).catch(() => {})
    onOpen(target)
  }

  const setHidden = (id: number, hidden: boolean) => setRemoving(s => {
    const next = new Set(s)
    if (hidden) next.add(id)
    else next.delete(id)
    return next
  })

  function remove(watcher: Watcher) {
    if (show === `${watcher.id}`) choose('all')
    setHidden(watcher.id, true)
    toast({
      text: `${nameOf(watcher)} removed`,
      run: () => setHidden(watcher.id, false),
      onEnd: () => void removeWatcher(watcher.id)
        .then(feed.reload)
        .catch(() => toast({ text: `Couldn’t remove ${nameOf(watcher)}`, failed: true, run: () => remove(watcher) }))
        .finally(() => setHidden(watcher.id, false)),
    })
  }

  const [paging, setPaging] = useState(false)
  async function loadMore() {
    setPaging(true)
    try {
      await feed.loadMore()
    } catch {
      toast({ text: 'Couldn’t load older items', failed: true, run: () => void loadMore() })
    } finally {
      setPaging(false)
    }
  }

  const chosen = watchers.find(w => `${w.id}` === show)
  const nothing = current && !feed.more && sections.length === 0
  const neverAny = nothing && show === 'all' && !unreadOnly
  const markAll = () => void clear(
    show === 'all' ? { all: true } : { show },
    chosen ? counts.watchers[show] ?? 0 : counts[show as 'all' | 'titles' | 'channels'],
  )

  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        title="Activity"
        status={counts.all > 0 ? <><em className="not-italic text-primary font-semibold">{counts.all}</em> new</> : undefined}
      />

      <div className="flex flex-col gap-2 lg:grid lg:grid-cols-[minmax(0,1fr)_20rem] lg:gap-8 lg:items-start">
        <WatchersPanel
          {...{ watchers, show, counts, tmdbConfigured, navigate }}
          onShow={choose}
          onRemove={remove}
          onChecked={feed.reload}
        />

        <div ref={feedRef} className="min-w-0 lg:col-start-1 lg:row-start-1 scroll-mt-[calc(var(--top-card-h,4.25rem)+env(safe-area-inset-top)+0.625rem)] md:scroll-mt-22">
          {!neverAny && (
            <div className={`sticky z-20 mx-[calc(-1*var(--gutter))] px-(--gutter) lg:mx-0 lg:px-0 py-2 bg-base-100/95 backdrop-blur transition-[top] duration-180 ease-smooth motion-reduce:transition-none ${
              barsHidden
                ? 'top-[env(safe-area-inset-top)]'
                : 'top-[calc(var(--top-card-h,4.25rem)+env(safe-area-inset-top)+0.625rem)] md:top-20'
            }`}
            >
              <ActivityFilters
                {...{ show, unreadOnly, counts, watchers }}
                onShow={choose}
                onUnreadOnly={on => choose(show, on)}
                onMarkAll={markAll}
              />
            </div>
          )}

          {failed && (
            <div role="alert" className="my-3 flex flex-wrap items-center gap-x-4 gap-y-1 rounded-box ring-1 ring-error/40 bg-error/7 px-4 py-2 text-sm">
              <span className="flex-1 min-w-48">Couldn’t load your activity: the server didn’t answer.</span>
              <button className="btn btn-ghost btn-sm h-11 lg:h-9 -mr-2 text-primary font-semibold" onClick={feed.reload}>Try again</button>
            </div>
          )}

          {neverAny && (
            <EmptyState
              title="Nothing new yet"
              message="New episodes, new languages and new releases show up here. A watcher's first check only records what already exists, so only what arrives after that is reported."
            />
          )}
          {nothing && !neverAny && (
            <p className="py-12 px-5 text-center text-sm text-base-content/70">
              {unreadOnly ? 'You’re caught up.'
                : `Nothing ${chosen ? `from ${nameOf(chosen)}` : show === 'titles' ? 'in series and films' : 'from your channels'} yet.`}
            </p>
          )}

          {!current && sections.length === 0 && !failed && <Loading grid={grid} />}

          {/* The last filter's rows stay, dimmed, until the next one's arrive. */}
          <div aria-busy={!current} className={!current ? (failed ? 'hidden' : 'opacity-50 pointer-events-none') : ''}>
            {sections.map(section => (
              <FeedSection key={section.label} section={section} onMarkRead={clearRows}>
                {grid
                  ? <div className="grid grid-cols-2 md:grid-cols-3 gap-x-3 gap-y-4.5 sm:gap-x-4 sm:gap-y-5.5 pt-1 pb-2.5">
                      {section.rows.map(row => <ActivityCard key={row.key} {...{ row, live, watchers }} onOpen={open} onMarkRead={r => clearRows([r])} />)}
                    </div>
                  : section.rows.map(row => <ActivityRow key={row.key} {...{ row, live, watchers }} onOpen={open} onMarkRead={r => clearRows([r])} />)}
              </FeedSection>
            ))}
          </div>

          {feed.more && (
            <button className="btn btn-sm btn-ghost flex mx-auto mt-3 h-11" disabled={paging} onClick={() => void loadMore()}>
              {paging ? <span className="loading loading-spinner loading-xs" /> : 'Load older'}
            </button>
          )}
        </div>
      </div>

      <ActivityToast note={note} onAct={act} />
    </div>
  )
}

function FeedSection({ section, onMarkRead, children }: { section: Section; onMarkRead: (rows: Row[]) => void; children: React.ReactNode }) {
  const unread = section.rows.some(r => unreadIds(r).length)
  return (
    <section className="flex flex-col">
      <div className="flex items-center gap-2 min-h-11 pt-1.5">
        <h3 className="flex-1 text-[13px] font-semibold text-base-content/65">{section.label}</h3>
        {unread && (
          <button
            className="btn btn-ghost btn-sm h-11 lg:h-9 -mr-2 text-primary font-medium"
            aria-label={`Mark ${section.label} read`}
            onClick={() => onMarkRead(section.rows)}
          >
            Mark read
          </button>
        )}
      </div>
      {children}
    </section>
  )
}

/** The page's own shapes while the first items load. */
function Loading({ grid }: { grid: boolean }) {
  return (
    <div role="status" aria-label="Loading activity" className={`mt-12 motion-safe:animate-pulse ${grid ? 'grid grid-cols-2 md:grid-cols-3 gap-4' : 'flex flex-col gap-5'}`}>
      {Array.from({ length: 6 }, (_, i) => (
        <div key={i} className={grid ? '' : 'flex items-center gap-3.5'}>
          <div className={`${grid ? 'w-full' : 'w-28 shrink-0'} aspect-video rounded-box bg-base-200`} />
          <div className={`flex-1 ${grid ? 'mt-2' : ''}`}>
            <div className="h-4 w-3/4 max-w-96 rounded bg-base-200" />
            <div className="h-3 w-1/3 mt-2 rounded bg-base-200" />
          </div>
        </div>
      ))}
    </div>
  )
}
