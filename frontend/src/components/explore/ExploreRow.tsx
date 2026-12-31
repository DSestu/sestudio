import { useId, type ReactNode } from 'react'
import type { SeasonCard, VideoInfo } from '../../api'
import { IN_ROW, useVisible, type RowSpec } from '../../exploreRows'
import VideoGrid, { FOUR, GRID, STRIP_CARD } from '../VideoGrid'

// The rows Discover, a channel and a video are made of
// (docs/SPEC-youtube-explore.md §2.1).

export function RowHeading({ id, title, reason, onSeeAll }: { id: string; title: string; reason?: string; onSeeAll?: () => void }) {
  return (
    <div className="flex items-baseline gap-3 min-w-0">
      <h3 id={id} className="min-w-0 truncate text-lg font-semibold tracking-tight">{title}</h3>
      {reason && <span className="max-sm:hidden truncate text-xs text-base-content/50">{reason}</span>}
      {onSeeAll && (
        <button type="button" onClick={onSeeAll} aria-label={`See all: ${title}`} className="relative hit ml-auto shrink-0 text-sm text-base-content/60 hover:text-base-content">
          See all ›
        </button>
      )}
    </div>
  )
}

const Bones = ({ label }: { label: string }) => (
  <ul className={FOUR} aria-busy="true" aria-label={`Loading ${label}`}>
    {Array.from({ length: 4 }, (_, i) => (
      <li key={i} className={`${STRIP_CARD} lg:w-auto flex flex-col gap-2`}>
        <div className="aspect-video rounded-box bg-base-300 animate-pulse motion-reduce:animate-none" />
        <div className="h-4 w-4/5 rounded bg-base-300 animate-pulse motion-reduce:animate-none" />
        <div className="h-3 w-2/5 rounded bg-base-300 animate-pulse motion-reduce:animate-none" />
      </li>
    ))}
  </ul>
)

/** A row of videos. Nothing at all once it is known to be empty. */
export function ExploreRow({ row, onOpen }: { row: RowSpec; onOpen: (card: SeasonCard) => void }) {
  const id = useId()
  if (row.videos && !row.videos.length) return null
  return (
    <section aria-labelledby={id} className="flex flex-col gap-3">
      <RowHeading id={id} title={row.title} reason={row.reason} onSeeAll={row.videos ? row.onSeeAll : undefined} />
      {row.videos
        ? <VideoGrid videos={row.videos.slice(0, IN_ROW)} onOpen={onOpen} strip four actions hides faces={!row.oneChannel} follow={row.follow} isNew={row.isNew} />
        : <Bones label={row.title} />}
    </section>
  )
}

export interface TileSpec {
  id: string
  name: string
  thumbnail: string
  /** Under the name: how many videos, or "Suggested". */
  detail?: string
}

/** Games, playlists or topics: a picture, then the name below it. */
export function Tiles({ tiles, onPick, all = false, children }: {
  tiles: TileSpec[]
  onPick: (tile: TileSpec) => void
  /** Every tile in a grid, not a row of four. */
  all?: boolean
  /** One more, after them. */
  children?: ReactNode
}) {
  return (
    <ul className={all ? `${GRID} max-sm:grid-cols-2` : FOUR}>
      {tiles.map(t => (
        <li key={t.id} className={`min-w-0 ${all ? '' : `${STRIP_CARD} lg:w-auto`}`}>
          <button type="button" onClick={() => onPick(t)} className="group flex w-full flex-col gap-2 rounded-box text-left focus-visible:outline-2 focus-visible:outline-primary">
            <span className="relative block w-full aspect-video overflow-hidden rounded-box bg-base-300">
              {t.thumbnail && <img src={t.thumbnail} alt="" loading="lazy" className="h-full w-full object-cover transition-opacity group-hover:opacity-90" />}
            </span>
            <span className="block w-full min-w-0">
              <span className="block truncate text-sm font-medium">{t.name}</span>
              {t.detail && <span className="block text-xs text-base-content/50 tabular-nums">{t.detail}</span>}
            </span>
          </button>
        </li>
      ))}
      {children}
    </ul>
  )
}

/** A row of tiles, like ExploreRow. */
export function TileRow({ title, tiles, onPick, onSeeAll, children }: {
  title: string
  tiles: TileSpec[] | null
  onPick: (tile: TileSpec) => void
  onSeeAll?: () => void
  children?: ReactNode
}) {
  const id = useId()
  if (tiles && !tiles.length && !children) return null
  return (
    <section aria-labelledby={id} className="flex flex-col gap-3">
      <RowHeading id={id} title={title} onSeeAll={tiles && tiles.length > 4 ? onSeeAll : undefined} />
      {tiles ? <Tiles tiles={tiles.slice(0, IN_ROW)} onPick={onPick}>{children}</Tiles> : <Bones label={title} />}
    </section>
  )
}

/** One group in place of the rows, with the way back to them. */
export function OpenGroup({ title, onBack, aside, children }: { title: string; onBack: () => void; aside?: ReactNode; children: ReactNode }) {
  return (
    <section aria-label={title} className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
        <button type="button" onClick={onBack} aria-label={`Back from ${title}`} className="group flex min-w-0 items-center gap-1.5 -ml-1 h-9 pr-2 rounded-box focus-visible:outline-2 focus-visible:outline-primary">
          <svg className="w-5 h-5 shrink-0 text-base-content/60 group-hover:text-base-content" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M15 6l-6 6 6 6" /></svg>
          <h3 className="truncate text-lg font-semibold tracking-tight">{title}</h3>
        </button>
        {aside}
      </div>
      {children}
    </section>
  )
}

/** The videos of an opened group. */
export function GroupVideos({ videos, empty, onOpen, ...grid }: {
  videos: VideoInfo[] | null
  empty: string
  onOpen: (card: SeasonCard) => void
  oneChannel?: boolean
  follow?: boolean
  isNew?: (v: VideoInfo) => boolean
}) {
  const shown = useVisible(videos)
  if (!shown) return (
    <div className={GRID} aria-busy="true" aria-label="Loading videos">
      {Array.from({ length: 8 }, (_, i) => <div key={i} className="aspect-video rounded-box bg-base-300 animate-pulse motion-reduce:animate-none max-sm:w-40" />)}
    </div>
  )
  if (!shown.length) return <p className="text-sm text-base-content/60">{empty}</p>
  return <VideoGrid videos={shown} onOpen={onOpen} actions hides faces={!grid.oneChannel} follow={grid.follow} isNew={grid.isNew} />
}
