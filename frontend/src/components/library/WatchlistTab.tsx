import type { ReactNode } from 'react'
import type { DownloadedTitle, TmdbMeta } from '../../api'
import { titleFor } from '../../downloadedLibrary'
import { watchlistRows, type RowId, type Saved } from '../../libraryShows'
import Shelf from '../media/Shelf'
import { posterOf, wide } from './pictures'
import ShowCard, { type Picking } from './ShowCard'

const ROWS: { id: RowId; name: string; wide?: boolean }[] = [
  { id: 'next', name: 'Next', wide: true },
  { id: 'film', name: 'A film tonight', wide: true },
  { id: 'anime', name: 'Start an anime' },
  { id: 'series', name: 'Start a series' },
  { id: 'began', name: 'You began, then stopped' },
  { id: 'seen', name: 'Already watched' },
]
/** A row longer than this can be opened whole. */
const FITS = { wide: 3, poster: 4 }
/** Card widths in a row: the next one shows at the edge on a phone, whole columns on desktop, as when opened. */
const WIDE = 'w-57 sm:w-78 lg:w-[calc((100%-3rem)/4)]'
const POSTER = 'w-28 sm:w-37 lg:w-[calc((100%-5rem)/6)] xl:w-[calc((100%-7rem)/8)]'

interface Props extends Picking {
  shows: Saved[]
  metas: ReadonlyMap<string, TmdbMeta>
  files: DownloadedTitle[]
  /** TMDB has not answered yet, so nothing says which are anime. */
  waiting: boolean
  /** The row opened whole. */
  see?: string
  onSee: (row: RowId) => void
  onBack: () => void
  onEdit: () => void
  onOpen: (show: Saved) => void
  onActions: (show: Saved, at: HTMLElement) => void
}

/** What to start, by the kind of evening it is for (docs/SPEC-library.md §4). */
export default function WatchlistTab({ shows, metas, files, waiting, see, onSee, onBack, onEdit, selecting, picked, onPick, onOpen, onActions }: Props) {
  if (waiting) return <Waiting />
  const rows = watchlistRows(shows, metas)
  const card = (s: Saved, i: number, row: (typeof ROWS)[number], className: string) => {
    const meta = metas.get(s.key)
    const title = s.entries.map(e => titleFor(files, e.series, e.season)).find(Boolean)
    return (
      <ShowCard
        key={s.key}
        shape={row.wide ? 'wide' : 'poster'}
        name={s.name}
        verb={s.state === 'started' ? 'Resume' : 'Watch'}
        picture={row.wide ? wide(meta, 'w780') || s.poster_url : posterOf(meta, s.poster_url)}
        file={row.wide ? title?.files[0]?.path : undefined}
        lang={s.lang}
        rating={meta?.rating}
        year={row.wide ? meta?.year : undefined}
        here={!!title}
        progress={s.state === 'new' ? undefined : s.progress}
        rank={row.id === 'next' ? i + 1 : undefined}
        selecting={selecting}
        picked={picked.has(s.key)}
        className={className}
        onPick={() => onPick(s.key)}
        onOpen={() => onOpen(s)}
        onActions={at => onActions(s, at)}
      />
    )
  }

  const whole = ROWS.find(r => r.id === see && rows[r.id].length > 0)
  if (whole) return (
    <section aria-label={whole.name} className="flex flex-col gap-4">
      <div className="flex min-h-11 items-center gap-2.5">
        <button type="button" onClick={onBack} aria-label="Back to the Watchlist" className="hit relative btn btn-ghost btn-square btn-sm -ml-1.5">
          <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M15 5l-7 7 7 7" /></svg>
        </button>
        <h2 className="text-lg font-semibold tracking-tight">{whole.name}</h2>
        <span className="text-sm text-base-content/60 tabular-nums">{rows[whole.id].length}</span>
      </div>
      <div className={`grid gap-x-3 gap-y-5 sm:gap-x-4 ${whole.wide ? 'grid-cols-2 lg:grid-cols-4' : 'grid-cols-3 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-6 xl:grid-cols-8'}`}>
        {rows[whole.id].map((s, i) => card(s, i, whole, ''))}
      </div>
    </section>
  )

  return (
    <div className="flex flex-col gap-7">
      {ROWS.filter(r => rows[r.id].length > 0).map(r => (
        <Shelf
          key={r.id}
          title={r.name}
          {...(r.id === 'next'
            ? { note: 'your order', action: { label: 'Edit', onClick: onEdit } }
            : { count: rows[r.id].length, onSeeAll: rows[r.id].length > (r.wide ? FITS.wide : FITS.poster) ? () => onSee(r.id) : undefined })}
        >
          {rows[r.id].map((s, i) => card(s, i, r, `shrink-0 snap-start ${r.wide ? WIDE : POSTER}`))}
        </Shelf>
      ))}
    </div>
  )
}

/** Grey cards where the rows will be. */
function Waiting() {
  const row = (many: number, className: string): ReactNode => (
    <div className="flex gap-3 overflow-hidden sm:gap-4">
      {Array.from({ length: many }, (_, i) => <div key={i} className={`shrink-0 rounded-box bg-base-300/60 ${className}`} />)}
    </div>
  )
  return (
    <div role="status" aria-label="Loading your watchlist" className="flex flex-col gap-10 pt-9 motion-safe:animate-pulse">
      {row(4, `aspect-video ${WIDE}`)}
      {row(9, `aspect-2/3 ${POSTER}`)}
      {row(9, `aspect-2/3 ${POSTER}`)}
    </div>
  )
}
