import type { ReactNode } from 'react'
import { parseFolderUrl, type DownloadedTitle, type TmdbMeta } from '../../api'
import type { Filters } from '../../libraryFilters'
import type { Layout } from '../../libraryLayout'
import { byAge, type Going } from '../../libraryShows'
import { LISTEN_SOURCE, fileOf } from '../../listen'
import Picture from '../media/listen/Picture'
import { Poster } from '../MediaCard'
import ShowCard, { type Picking } from './ShowCard'
import { artFor, fileToPlay, goingDetail, goingProgress } from './watchingLabels'
import { wide } from './pictures'

/** Beside the big card, on a grid of four: its two rows hold as many. */
const BESIDE = 4

interface Props extends Picking {
  /** What the filters leave, in order. */
  shows: Going[]
  metas: ReadonlyMap<string, TmdbMeta>
  files: DownloadedTitle[]
  filters: Filters
  onOlder: (open: boolean) => void
  layout: Layout
  onOpen: (show: Going) => void
  onActions: (show: Going, at: HTMLElement) => void
}

/** What is under way: the last one big, then the rest by when it was watched (docs/SPEC-library.md §3). */
export default function WatchingTab({ shows, metas, files, filters, onOlder, layout, selecting, picked, onPick, onOpen, onActions }: Props) {
  const cards = layout === 'grid'
  const dated = filters.sort === 'watched.desc'
  const card = (show: Going, shape: 'lead' | 'row' | 'wide', className = '') => {
    const heard = show.source === LISTEN_SOURCE ? fileOf(show.file_key) : null
    const big = shape === 'lead' ? 'w1280' : shape === 'row' ? 'w300' : 'w780'
    return (
      <ShowCard
        key={show.key}
        shape={shape}
        name={show.series}
        verb={goingProgress(show) ? 'Resume' : 'Play'}
        picture={wide(metas.get(show.key), big) || artFor(show)}
        art={heard && <Picture storage={heard.storage} folder={parseFolderUrl(show.page_url).path} path={heard.path} at={show.resume.position} />}
        file={fileToPlay(show, files)}
        lang={show.lang}
        rating={metas.get(show.key)?.rating}
        detail={goingDetail(show)}
        progress={goingProgress(show)}
        selecting={selecting}
        picked={picked.has(show.key)}
        className={className}
        onPick={() => onPick(show.key)}
        onOpen={() => onOpen(show)}
        onActions={at => onActions(show, at)}
      />
    )
  }
  const plain = cards ? 'wide' : 'row'
  const list = (items: Going[]) => (
    <div className={cards ? 'grid grid-cols-2 gap-x-3 gap-y-5 sm:gap-x-4 lg:grid-cols-4' : 'grid gap-x-6 gap-y-3.5 lg:grid-cols-2'}>
      {items.map(s => card(s, plain))}
    </div>
  )

  if (!dated) return list(shows)

  const [first, ...rest] = shows
  // While selecting every title weighs the same, and today has its name like the other days.
  const led = !selecting
  const ages = byAge(led ? rest : shows)
  const lead = card(first, 'lead', cards ? 'col-span-2 lg:row-span-2' : '')
  let top: ReactNode = null
  if (led && cards) {
    // The big card's own two rows are filled first, with what comes next.
    const beside = rest.slice(0, Math.max(BESIDE, ages.today.length))
    const there = new Set(beside)
    for (const age of ['today', 'week', 'month', 'older'] as const) ages[age] = ages[age].filter(s => !there.has(s))
    top = <div className="grid grid-cols-2 gap-x-3 gap-y-5 sm:gap-x-4 lg:grid-cols-4">{lead}{beside.map(s => card(s, 'wide'))}</div>
  } else if (led) {
    top = (
      <div className="flex flex-col gap-5">
        <div className="lg:max-w-3xl">{lead}</div>
        {ages.today.length > 0 && list(ages.today)}
      </div>
    )
  }
  const nothingElse = !top && !ages.today.length && !ages.week.length && !ages.month.length
  const older = filters.older || selecting || nothingElse
  return (
    <div className="flex flex-col gap-7">
      {top}
      {!led && <Group name="Today" items={ages.today}>{list}</Group>}
      <Group name="This week" items={ages.week}>{list}</Group>
      <Group name="This month" items={ages.month}>{list}</Group>
      {ages.older.length > 0 && (
        <section aria-label="Older than a month">
          <button
            type="button"
            aria-expanded={older}
            disabled={selecting || nothingElse}
            onClick={() => onOlder(!older)}
            className="flex w-full items-center gap-4 rounded-box bg-base-200 px-4 py-3.5 text-left hover:bg-base-300/70 disabled:pointer-events-none"
          >
            <span className="min-w-0 flex-1">
              <span className="block font-semibold tracking-tight">Older than a month</span>
              <span className="text-[13px] text-base-content/70 tabular-nums">{ages.older.length} {ages.older.length === 1 ? 'title' : 'titles'}</span>
            </span>
            {!older && (
              <span className="flex -space-x-2" aria-hidden="true">
                {ages.older.map(s => wide(metas.get(s.key), 'w300') || artFor(s)).filter(Boolean).slice(0, 3).map(url => (
                  <Poster key={url} url={url} className="aspect-video w-13 rounded-sm ring-2 ring-base-200" />
                ))}
              </span>
            )}
            <svg className={`h-4 w-4 shrink-0 text-base-content/70 transition-transform ${older ? 'rotate-180' : ''}`} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.2} aria-hidden="true"><path strokeLinecap="round" strokeLinejoin="round" d="M19 9l-7 7-7-7" /></svg>
          </button>
          {older && <div className="mt-4">{list(ages.older)}</div>}
        </section>
      )}
    </div>
  )
}

function Group({ name, items, children }: { name: string; items: Going[]; children: (items: Going[]) => ReactNode }) {
  if (!items.length) return null
  return (
    <section aria-label={name}>
      <h2 className="mb-3 flex items-baseline gap-2.5 text-lg font-semibold tracking-tight">{name}<span className="text-sm font-normal text-base-content/60 tabular-nums">{items.length}</span></h2>
      {children(items)}
    </section>
  )
}
