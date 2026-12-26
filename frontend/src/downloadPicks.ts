import type { DownloadItem, DownloadJob } from './api'

// What the download panel picks from, and how (docs/SPEC-download-tracks.md).

export interface TrackEpisode {
  /** "season:number", unique in the title. */
  key: string
  number: number
  title: string
  /** Null when there is nothing to download in this language. */
  item: DownloadItem | null
  onDisk: boolean
}

export interface TrackSeason {
  season: number
  /** "Season 2", and "S2" where there is little room. */
  name: string
  short: string
  status: 'ok' | 'loading' | 'error'
  episodes: TrackEpisode[]
}

export const QUICK = ['one', 'from', 'season', 'all'] as const
export type Quick = (typeof QUICK)[number]
/** A quick pick is kept as one: it follows the seasons still loading. */
export type Pick = Quick | ReadonlySet<string>
export interface Playing { season: number; number: number | null }
type Skip = (e: TrackEpisode) => boolean

export const keyOf = (season: number, number: number) => `${season}:${number}`

/** What there is to pick, less what has nothing left to do, unless that is all. */
function fresh(episodes: TrackEpisode[], skip: Skip): TrackEpisode[] {
  const usable = episodes.filter(e => e.item)
  const left = usable.filter(e => !skip(e))
  return left.length ? left : usable
}

function quickPick(quick: Quick, seasons: TrackSeason[], playing: Playing, skip: Skip): string[] {
  if (quick === 'all') {
    const left = seasons.flatMap(s => s.episodes.filter(e => e.item && !skip(e)))
    return (left.length ? left : seasons.flatMap(s => fresh(s.episodes, skip))).map(e => e.key)
  }
  const here = seasons.find(s => s.season === playing.season)?.episodes ?? []
  const from = here.findIndex(e => e.number === playing.number)
  if (quick === 'one') return here.filter(e => e.item && e.number === playing.number).map(e => e.key)
  return fresh(quick === 'from' ? here.slice(Math.max(0, from)) : here, skip).map(e => e.key)
}

/** The keys picked, of the episodes there are. */
export function resolvePick(pick: Pick, seasons: TrackSeason[], playing: Playing, skip: Skip): Set<string> {
  if (typeof pick === 'string') return new Set(quickPick(pick, seasons, playing, skip))
  return new Set(seasons.flatMap(s => s.episodes.filter(e => e.item && pick.has(e.key)).map(e => e.key)))
}

const same = (a: ReadonlySet<string>, b: string[]) => a.size === b.length && b.every(k => a.has(k))

/** The quick pick that amounts to what is picked, to light it. */
export function quickOf(pick: Pick, picked: ReadonlySet<string>, quicks: readonly Quick[], seasons: TrackSeason[], playing: Playing, skip: Skip): Quick | null {
  if (typeof pick === 'string') return pick
  if (!picked.size) return null
  return quicks.find(q => same(picked, quickPick(q, seasons, playing, skip))) ?? null
}

/** A season's label: picks it whole, or clears it once it is. */
export function toggleSeason(picked: ReadonlySet<string>, season: TrackSeason, skip: Skip): Set<string> {
  const whole = fresh(season.episodes, skip).map(e => e.key)
  const next = new Set(picked)
  for (const e of season.episodes) next.delete(e.key)
  if (!whole.every(k => picked.has(k))) for (const k of whole) next.add(k)
  return next
}

/** *base* with the episodes from one index to another picked, or dropped. */
export function paint(base: ReadonlySet<string>, episodes: TrackEpisode[], from: number, to: number, on: boolean): Set<string> {
  const next = new Set(base)
  for (const e of episodes.slice(Math.min(from, to), Math.max(from, to) + 1)) {
    if (on && e.item) next.add(e.key)
    else next.delete(e.key)
  }
  return next
}

/** What is picked, in words; *noun* is what one is called. */
export function pickWords(picked: ReadonlySet<string>, seasons: TrackSeason[], noun: string): { title: string; count: string } {
  const count = (n: number) => `${n} ${noun}${n === 1 ? '' : 's'}`
  const touched = seasons.filter(s => s.episodes.some(e => picked.has(e.key)))
  const n = picked.size
  if (!n) return { title: 'Nothing picked', count: `Pick ${/^[aeiou]/.test(noun) ? 'an' : 'a'} ${noun}` }
  if (touched.length > 1) {
    const all = touched.length === seasons.length && seasons.every(s => s.episodes.every(e => !e.item || e.onDisk || picked.has(e.key)))
    return { title: all ? `All ${seasons.length} seasons` : `${touched.length} seasons`, count: count(n) }
  }
  const { name, episodes } = touched[0]
  const usable = episodes.filter(e => e.item)
  const at = usable.flatMap((e, i) => (picked.has(e.key) ? [i] : []))
  const [first, last] = [usable[at[0]], usable[at[at.length - 1]]]
  if (n === usable.length || usable.every(e => e.onDisk !== picked.has(e.key))) return { title: name, count: count(n) }
  if (n === 1) return { title: `${name}, ${noun} ${first.number}`, count: count(1) }
  if (at[at.length - 1] - at[0] === n - 1) return { title: `${name}, ${noun}s ${first.number} to ${last.number}`, count: count(n) }
  return { title: name, count: `${n} of ${count(usable.length)}` }
}

const OVER = new Set(['done', 'failed', 'skipped', 'cancelled'])
export const isOver = (job: DownloadJob) => OVER.has(job.status)

/** Whether *job* makes the file of *item*, or an improved one of it. */
export function makes(job: DownloadJob, item: DownloadItem): boolean {
  if (job.season !== item.season) return false
  return job.episode_name === item.episode_name
    || job.episode_name.startsWith(`${item.episode_name.replace(/\.\w+$/, '')} (`)
}

/** The downloads of a title under way, or just over. */
export interface Run {
  total: number
  done: number
  failed: number
  /** 0..1 over all of them. */
  progress: number
  active: DownloadJob[]
}

export function runOf(jobs: DownloadJob[], ids: readonly string[]): Run | null {
  const mine = jobs.filter(j => ids.includes(j.id))
  if (!mine.length) return null
  return {
    total: mine.length,
    done: mine.filter(j => j.status === 'done' || j.status === 'skipped').length,
    failed: mine.filter(j => j.status === 'failed').length,
    progress: mine.reduce((sum, j) => sum + (isOver(j) ? 1 : j.progress / 100), 0) / mine.length,
    active: mine.filter(j => !isOver(j)),
  }
}
