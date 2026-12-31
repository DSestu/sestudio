// How the Activity feed turns items into rows, and what each row says
// (docs/SPEC-activity.md §1, §3).

import type { ActivityItem, LiveStream, WatcherEvent } from './api'
import { dayLabel } from './notifications'

/** One row: an item, or one title's new episodes of a day. */
export interface Row {
  key: string
  /** How many of its items are unread: what the counts count. */
  unreadItems: number
  /** Newest first. */
  events: WatcherEvent[]
}

export interface Section {
  label: string
  rows: Row[]
}

export const isChannel = (row: { events: WatcherEvent[] }) => row.events[0].watcher_kind === 'channel'

export const unreadIds = (row: { events: WatcherEvent[] }) =>
  row.events.filter(e => e.read_at === null).map(e => e.id)

/** Findings for the same title by the same watcher share a day's row; a
 *  channel's items are each their own thing. */
function rowKey(item: ActivityItem): string {
  const e = item.events[0]
  if (isChannel(item) || !e.data.page_url) return `item:${item.key}`
  return `${e.watcher_id ?? ''}|${e.data.page_url}`
}

export function groupByDay(items: ActivityItem[], now = new Date()): Section[] {
  const days: (Section & { byKey: Map<string, Row> })[] = []
  for (const item of items) {
    const label = dayLabel(item.events[0].created_at, now)
    let day = days[days.length - 1]
    if (!day || day.label !== label) {
      day = { label, rows: [], byKey: new Map() }
      days.push(day)
    }
    const key = rowKey(item)
    const row = day.byKey.get(key)
    const unread = Number(unreadIds(item).length > 0)
    if (row) {
      row.unreadItems += unread
      row.events.push(...item.events)
    } else {
      const fresh = { key, unreadItems: unread, events: [...item.events] }
      day.byKey.set(key, fresh)
      day.rows.push(fresh)
    }
  }
  return days.map(({ label, rows }) => ({ label, rows }))
}

/** The same rows under one heading per week (Monday first), for the grid: most
 *  days hold one or two cards, which would leave each line nearly empty. */
export function groupByWeek(items: ActivityItem[], now = new Date()): Section[] {
  const monday = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate() - ((d.getDay() + 6) % 7))
  const weeks: Section[] = []
  for (const { rows } of groupByDay(items, now)) {
    const start = monday(new Date(rows[0].events[0].created_at * 1000))
    // Rounded: a clock change makes a week an hour longer or shorter.
    const ago = Math.round((monday(now).getTime() - start.getTime()) / (7 * 86_400_000))
    const label = ago <= 0 ? 'This week' : ago === 1 ? 'Last week'
      : `Week of ${start.toLocaleDateString(undefined, { day: 'numeric', month: 'long' })}`
    const week = weeks[weeks.length - 1]
    if (week?.label === label) week.rows.push(...rows)
    else weeks.push({ label, rows: [...rows] })
  }
  return weeks
}

/** The distinct episodes in a row, in watching order. A VF and a VOSTFR of
 *  the same episode are one episode. */
function episodesOf(events: WatcherEvent[]): { season: number; number: number; event: WatcherEvent }[] {
  const seen = new Map<string, { season: number; number: number; event: WatcherEvent }>()
  for (const e of events) {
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

/** A series or film row: what is new, and what Watch opens. */
export function summarize({ events }: { events: WatcherEvent[] }): { title: string; what: string; target: WatcherEvent } {
  const first = events[0]
  const eps = episodesOf(events)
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

export function langsOf({ events }: { events: WatcherEvent[] }): string[] {
  const out = new Set<string>()
  for (const e of events) if (e.data.lang) out.add(LANG_LABEL[e.data.lang] ?? e.data.lang.toUpperCase())
  return [...out]
}

/** A channel in a row, and its own copy of the stream; null when it has none. */
export interface Person {
  name: string
  url: string
  play: WatcherEvent | null
}

export type ChannelState =
  | 'video'
  | 'live'
  | 'streamed'
  /** Went live, and nobody knows whether it still is. */
  | 'started'
  /** Over; its recording is only reported at the channel's next check. */
  | 'ended'
  | 'lost'

/** After this long, a recording that has not come is not coming (as the server's STREAM_WINDOW). */
const WAIT = 36 * 3600

const login = (url = '') => url.replace(/\/$/, '').split('/').pop()!.toLowerCase()

/** A channel row: what became of it, and what each channel can play. *live* is
 *  null while the live check has no answer. */
export function describeChannel(
  { events }: { events: WatcherEvent[] },
  live: LiveStream[] | null,
  now = Date.now(),
): { state: ChannelState; at: number; people: Person[]; target: WatcherEvent | null } {
  const start = (e: WatcherEvent) => Number(e.item_key.split(':')[1])
  const onAir = (e: WatcherEvent) => e.data.kind === 'live'
    && !!live?.some(s => login(s.channel_url) === login(e.data.channel_url) && s.timestamp === start(e))
  const starts = events.filter(e => e.data.kind === 'live')
  const recording = events.find(e => e.data.kind !== 'live')
  const airing = starts.filter(onAir)

  const state: ChannelState = airing.length ? 'live'
    : recording ? (recording.data.source === 'twitch' ? 'streamed' : 'video')
    : now / 1000 - events[0].created_at > WAIT ? 'lost'
    // A channel no longer followed is not in the live check either.
    : !live || starts.every(e => e.watcher_id === null) ? 'started'
    : 'ended'

  const people = new Map<string, Person>()
  for (const e of events) {
    const url = e.data.channel_url ?? ''
    if (people.has(url)) continue
    const own = events.filter(x => (x.data.channel_url ?? '') === url)
    people.set(url, {
      name: e.data.channel ?? '',
      url,
      play: own.find(onAir) ?? own.find(x => x.data.kind !== 'live')
        ?? (state === 'started' ? own[0] : null),
    })
  }
  return {
    state,
    at: state === 'live' ? Math.min(...airing.map(start))
      : state === 'started' ? Math.min(...starts.map(start))
      : events[0].created_at,
    people: [...people.values()],
    target: airing[0] ?? recording ?? (state === 'started' ? events[0] : null),
  }
}

export function clock(unixSeconds: number): string {
  return new Date(unixSeconds * 1000).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
}
