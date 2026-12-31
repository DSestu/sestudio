import { useSyncExternalStore } from 'react'
import {
  getNotifications,
  markNotificationsRead,
  markNotificationsUnread,
  type ReadTarget,
  type WatcherEvent,
} from './api'

// The latest notifications, held once for the whole app: the nav badge needs the
// unread count on every screen, and Home needs the rows. A shared store rather
// than a per-caller hook, so both cost one request — and so marking something
// read updates the badge without a refetch. The Activity page has its own,
// filtered and paged (activity.ts), and marks through here.

const LATEST = 50

interface State {
  events: WatcherEvent[]
  unread: number
  loaded: boolean
}

let state: State = { events: [], unread: 0, loaded: false }
let inflight: Promise<void> | null = null
const listeners = new Set<() => void>()

const onFocus = () => {
  void refreshNotifications()
}

function set(next: Partial<State>): void {
  state = { ...state, ...next }
  listeners.forEach(l => l())
}

/** Reload the latest events. Concurrent callers share the one request in flight. */
export function refreshNotifications(): Promise<void> {
  if (inflight) return inflight
  inflight = getNotifications(LATEST)
    .then(page => set({ ...page, loaded: true }))
    .catch(() => {
      // Server down: keep whatever is on screen rather than blanking it.
    })
    .finally(() => {
      inflight = null
    })
  return inflight
}

/** *events* with the given ones read (or unread again). */
export function stamped<T extends WatcherEvent>(events: T[], ids: Set<number>, read: boolean): T[] {
  const at = read ? Math.floor(Date.now() / 1000) : null
  return events.map(e => (ids.has(e.id) && (e.read_at !== null) !== read ? { ...e, read_at: at } : e))
}

/**
 * Mark events read, and keep Home's rows and the nav badge in step. Resolves to
 * what the server changed, which is what an Undo has to restore; rejects when
 * it could not be saved.
 */
export async function markRead(target: ReadTarget) {
  // Rows on screen answer at once; the refresh below puts back a wrong guess.
  if ('ids' in target) set({ events: stamped(state.events, new Set(target.ids), true) })
  try {
    const result = await markNotificationsRead(target)
    set({ events: stamped(state.events, new Set(result.ids), true), unread: result.unread })
    return result
  } catch (error) {
    void refreshNotifications()
    throw error
  }
}

/** Undo a markRead with the ids it resolved to. */
export async function markUnread(ids: number[]) {
  const result = await markNotificationsUnread(ids)
  set({ events: stamped(state.events, new Set(ids), false), unread: result.unread })
  return result
}

function subscribe(cb: () => void): () => void {
  listeners.add(cb)
  // Watchers fire on the server's schedule and nothing pushes the result, so
  // returning to the tab is when it is worth looking again.
  if (listeners.size === 1) window.addEventListener('focus', onFocus)
  if (!state.loaded) void refreshNotifications()
  return () => {
    listeners.delete(cb)
    if (listeners.size === 0) window.removeEventListener('focus', onFocus)
  }
}

export function useNotifications(): State {
  return useSyncExternalStore(subscribe, () => state)
}

/** Just the badge count, for chrome that does not render the list. */
export function useUnreadCount(): number {
  return useSyncExternalStore(subscribe, () => state.unread)
}

/**
 * Watch-route params for an event.
 *
 * Shared by the Activity feed and Home's peek so the two cannot drift: an event
 * already carries everything the route needs, so opening one costs no lookup.
 */
export function watchParamsForEvent(
  event: WatcherEvent,
  fallbackLang: string,
): Record<string, string | number | undefined> {
  const data = event.data
  return {
    u: data.page_url,
    t: data.series_name || event.title,
    p: event.poster_url,
    lang: data.lang ?? fallbackLang,
    ep: data.number || undefined,
    src: data.source,
  }
}

/**
 * Home's New episodes: the findings unseen when Home first showed them,
 * newest first. A channel's videos and live streams are not findings here
 * (Live now and the channels widget show those), nor are watcher problems.
 *
 * *shown* keeps, for the life of the view, every finding that was unseen: one
 * opened from Home stays in place as seen rather than vanishing under the
 * thumb (spec §2). A remount starts afresh.
 */
export function newFindings(events: WatcherEvent[], shown: Set<number>): WatcherEvent[] {
  const found = events.filter(e => e.event_type === 'new_item' && e.watcher_kind !== 'channel')
  for (const e of found) if (e.read_at === null) shown.add(e.id)
  return found.filter(e => shown.has(e.id))
}

/** A short relative age, e.g. "4h ago". Timeline rows are scanned, not read. */
export function timeAgo(unixSeconds: number, now = Date.now()): string {
  const seconds = Math.max(0, Math.floor(now / 1000) - unixSeconds)
  if (seconds < 60) return 'just now'
  const minutes = Math.floor(seconds / 60)
  if (minutes < 60) return `${minutes}m ago`
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return `${hours}h ago`
  const days = Math.floor(hours / 24)
  if (days < 30) return `${days}d ago`
  const months = Math.floor(days / 30)
  return months < 12 ? `${months}mo ago` : `${Math.floor(months / 12)}y ago`
}

/** Day bucket for grouping the timeline, in the viewer's own timezone. */
export function dayLabel(unixSeconds: number, now = new Date()): string {
  const date = new Date(unixSeconds * 1000)
  const midnight = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()
  const days = Math.round((midnight(now) - midnight(date)) / 86_400_000)
  if (days <= 0) return 'Today'
  if (days === 1) return 'Yesterday'
  if (days < 7) return date.toLocaleDateString(undefined, { weekday: 'long' })
  return date.toLocaleDateString(undefined, { day: 'numeric', month: 'long' })
}
