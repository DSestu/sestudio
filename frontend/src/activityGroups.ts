// How the Activity feed folds watcher findings into rows: one per title per day.

import type { WatcherEvent } from './api'
import { dayLabel } from './notifications'

export type Category = 'episodes' | 'films' | 'channels' | 'searches'
export type Filter = 'all' | Category

export const CATEGORIES: { id: Category; label: string }[] = [
  { id: 'episodes', label: 'Episodes' },
  { id: 'films', label: 'Films' },
  { id: 'channels', label: 'Channels' },
  { id: 'searches', label: 'Searches' },
]

export function category(e: WatcherEvent): Category {
  if (e.watcher_kind === 'channel') return 'channels'
  if (e.data.is_film) return 'films'
  if (e.watcher_kind === 'saved_search' || e.watcher_kind === 'tmdb_criteria') return 'searches'
  return 'episodes'
}

/** One title's findings within a day: three new episodes of a series are one row. */
export interface Group {
  key: string
  /** Newest first, as the server sends them. */
  events: WatcherEvent[]
}

/** Events found for the same title by the same watcher share a row; a channel's
 *  videos are each their own thing, so they never merge. */
function groupKey(e: WatcherEvent): string {
  if (e.watcher_kind === 'channel' || !e.data.page_url) return `id:${e.id}`
  return `${e.watcher_id ?? ''}|${e.data.page_url}`
}

export function groupByDay(events: WatcherEvent[], now = new Date()): { label: string; groups: Group[] }[] {
  const days: { label: string; groups: Group[]; byKey: Map<string, Group> }[] = []
  for (const event of events) {
    const label = dayLabel(event.created_at, now)
    let day = days[days.length - 1]
    if (!day || day.label !== label) {
      day = { label, groups: [], byKey: new Map() }
      days.push(day)
    }
    const key = groupKey(event)
    const group = day.byKey.get(key)
    if (group) group.events.push(event)
    else {
      const fresh = { key, events: [event] }
      day.byKey.set(key, fresh)
      day.groups.push(fresh)
    }
  }
  return days.map(({ label, groups }) => ({ label, groups }))
}

/** The distinct episodes in a group, in watching order. A VF and a VOSTFR of
 *  the same episode are one episode. */
function episodesOf(group: Group): { season: number; number: number; event: WatcherEvent }[] {
  const seen = new Map<string, { season: number; number: number; event: WatcherEvent }>()
  for (const e of group.events) {
    if (e.data.number == null || e.data.is_film) continue
    const season = e.data.season ?? 1
    const k = `${season}|${e.data.number}`
    const prev = seen.get(k)
    // Prefer an unread copy, so Watch lands on what is actually new.
    if (!prev || (prev.event.read_at !== null && e.read_at === null)) {
      seen.set(k, { season, number: e.data.number, event: e })
    }
  }
  return [...seen.values()].sort((a, b) => a.season - b.season || a.number - b.number)
}

export function summarize(group: Group): { title: string; what: string; target: WatcherEvent } {
  const first = group.events[0]
  const eps = episodesOf(group)
  const title = eps.length > 0 ? first.data.series_name || first.title : first.title
  if (eps.length === 0) return { title, what: first.subtitle, target: first }
  const target = (eps.find(ep => ep.event.read_at === null) ?? eps[0]).event
  if (eps.length === 1) {
    const ep = eps[0]
    const name = ep.event.title && ep.event.title !== title ? ` · ${ep.event.title}` : ''
    return { title, what: `S${ep.season} E${ep.number}${name}`, target }
  }
  const lo = eps[0]
  const hi = eps[eps.length - 1]
  const range = lo.season === hi.season ? ` · S${lo.season} E${lo.number}–E${hi.number}` : ''
  return { title, what: `${eps.length} new episodes${range}`, target }
}

const LANG_LABEL: Record<string, string> = { vf: 'VF', vostfr: 'VOSTFR', vo: 'VO' }

export function langsOf(group: Group): string[] {
  const out = new Set<string>()
  for (const e of group.events) if (e.data.lang) out.add(LANG_LABEL[e.data.lang] ?? e.data.lang.toUpperCase())
  return [...out]
}

export function clock(unixSeconds: number): string {
  return new Date(unixSeconds * 1000).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
}
