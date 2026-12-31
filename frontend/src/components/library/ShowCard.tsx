import type { ReactNode } from 'react'
import { useInSight } from '../../useInSight'
import { useMedia } from '../../useMedia'
import { useRowPress } from '../../useRowPress'
import { VersionChip } from '../home/PosterStrip'
import Slides from '../media/files/Slides'
import { Poster } from '../MediaCard'
import RatingBadge from '../RatingBadge'

/** How a page's cards answer: the same on the three tabs (docs/SPEC-library.md §2). */
export interface Picking {
  selecting: boolean
  picked: ReadonlySet<string>
  onPick: (key: string) => void
}

interface Props {
  /** lead: the big one to go on with. row: a picture and its text beside it. poster and
   *  wide: a picture over its text. bare: a poster alone. */
  shape: 'lead' | 'row' | 'wide' | 'poster' | 'bare'
  name: string
  /** What a press does: "Resume". */
  verb: string
  picture: string
  /** Drawn in place of the picture. */
  art?: ReactNode
  /** The video on this PC a press plays: its frames go by over the picture. */
  file?: string
  lang?: string
  detail?: string
  rating?: number
  year?: number
  /** A copy of it is on this PC. */
  here?: boolean
  progress?: number
  /** Its place in Next, from 1. */
  rank?: number
  selecting: boolean
  picked: boolean
  /** The panel it opens is there. */
  expanded?: boolean
  className?: string
  onPick: () => void
  onOpen: () => void
  /** Opens its actions by *at*. */
  onActions: (at: HTMLElement) => void
}

const playIcon = <svg className="w-5 h-5" fill="currentColor" viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5v14l11-7z" /></svg>
const FRAME = { lead: 'aspect-video h-full w-full', row: 'aspect-video w-27 sm:w-40 shrink-0', wide: 'aspect-video', poster: 'aspect-2/3', bare: 'aspect-2/3 h-full w-full' }

/** A show in the Library: a press opens it, or ticks it while selecting; ⋮ and a held finger open its actions. */
export default function ShowCard({ shape, name, verb, picture, art, file, lang, detail, rating, year, here, progress, rank, selecting, picked, expanded, className = '', onPick, onOpen, onActions }: Props) {
  const still = useMedia('(prefers-reduced-motion: reduce)')
  const plays = !!file && !still && !selecting
  const { box, settled } = useInSight(!plays)
  const mouse = useMedia('(hover: hover)')
  const press = useRowPress({
    canPick: true, selecting, tick: picked, wide: mouse,
    onSelecting: () => box.current && onActions(box.current),
    onPick: () => { if (selecting) onPick() },
    onOpen,
  })
  const row = shape === 'row', lead = shape === 'lead' && !selecting, bare = shape === 'bare'
  // Beside what is left to watch there is no room for it: it goes on the picture.
  const rated = !!rating && !!detail
  const about = [detail, lang?.toUpperCase(), rating ? `rated ${rating.toFixed(1)}` : '', year, here && 'on this PC'].filter(Boolean).join(', ')

  const facts = (
    <span className="mt-1 flex min-h-4.5 items-center gap-1.5 text-xs text-base-content/70 tabular-nums">
      {rating && !rated ? <span className="shrink-0">★ {rating.toFixed(1)}</span> : null}
      {year ? <span className="shrink-0">{year}</span> : null}
      <VersionChip lang={lang} />
      {here && (
        <svg className="w-3.5 h-3.5 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 5h16v11H4zM9 20h6M12 16v4" /></svg>
      )}
      {detail && <span className="truncate">{detail}</span>}
    </span>
  )

  return (
    <div ref={box} className={`group/card relative min-w-0 ${row ? 'flex items-center gap-1' : ''} ${className}`}>
      <button
        type="button"
        {...press}
        aria-label={selecting ? `Select ${name}` : `${verb} ${name}${about && `, ${about}`}`}
        aria-pressed={selecting ? picked : undefined}
        aria-expanded={expanded}
        className={`block w-full min-w-0 select-none text-left [-webkit-touch-callout:none] rounded-box outline-offset-3 ${row ? 'flex items-center gap-3' : ''} ${lead || bare ? 'h-full' : ''}`}
      >
        <span className={`relative block overflow-hidden rounded-box bg-base-300 ring-1 transition-shadow ${FRAME[shape]} ${picked || expanded ? 'ring-2 ring-primary' : 'ring-base-content/8 group-hover/card:ring-primary/60'}`}>
          {/* Under the picture: what is seen while it loads, or when there is none. */}
          <svg className="absolute left-1/2 top-1/2 w-8 h-8 -translate-x-1/2 -translate-y-1/2 text-base-content/25" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5} strokeLinejoin="round" aria-hidden="true"><path d="M4 5h16v14H4zM8 5v14M16 5v14M4 12h16M4 8.5h4M4 15.5h4M16 8.5h4M16 15.5h4" /></svg>
          {art ?? (picture && <Poster url={picture} className="absolute inset-0 h-full w-full" />)}
          {plays && settled && <Slides path={file} cropped={shape === 'poster'} marks={shape === 'wide' || shape === 'poster'} />}
          {lead && <span className="absolute inset-0 bg-linear-to-t from-base-100/95 via-base-100/40 to-transparent" aria-hidden="true" />}
          {!selecting && !lead && !row && !bare && (
            <span className="btn btn-circle btn-primary pointer-events-none absolute left-1/2 top-1/2 hidden -translate-x-1/2 -translate-y-1/2 opacity-0 transition-opacity [@media(hover:hover)]:inline-flex group-hover/card:opacity-100 group-has-data-playing/card:hidden!" aria-hidden="true">{playIcon}</span>
          )}
          {rank !== undefined && !selecting && (
            <span className={`absolute left-2 top-2 grid h-7 min-w-7 place-items-center rounded-field px-1.5 text-sm font-semibold tabular-nums ${rank === 1 ? 'bg-primary text-primary-content' : 'bg-base-100/80'}`} aria-hidden="true">{rank}</span>
          )}
          {/* The ⋮ comes in its place on a card with the mouse on it. */}
          {rated && <RatingBadge rating={rating} className={`absolute right-1.5 top-1.5 ${row ? 'h-4 px-1.5 text-[11px]' : 'transition-opacity [@media(hover:hover)]:group-hover/card:opacity-0 group-has-[[aria-haspopup]:focus-visible]/card:opacity-0'}`} />}
          {selecting && (
            <span className={`absolute left-2 top-2 grid h-6 w-6 place-items-center rounded-md border-2 ${picked ? 'border-primary bg-primary text-primary-content' : 'border-white bg-base-100/45'}`} aria-hidden="true">
              {picked && <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={3}><path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" /></svg>}
            </span>
          )}
          {lead && (
            <span className="absolute inset-x-0 bottom-0 flex items-end justify-between gap-3 p-3.5 pb-4 lg:p-6">
              <span className="min-w-0">
                <span className="line-clamp-2 text-xl font-semibold tracking-tight lg:text-3xl">{name}</span>
                <span className="mt-1 flex items-center gap-1.5 text-[13px] text-base-content/80 lg:text-sm"><VersionChip lang={lang} /><span className="truncate">{detail}</span></span>
              </span>
              <span className="btn btn-primary pointer-events-none h-11 shrink-0 gap-1.5" aria-hidden="true">{playIcon}{verb}</span>
            </span>
          )}
          {!!progress && (
            <span className={`absolute inset-x-0 bottom-0 bg-base-100/60 ${lead ? 'h-1.5' : 'h-1'}`} aria-hidden="true">
              <span className="block h-full bg-primary" style={{ width: `${Math.max(2, Math.round(Math.min(1, progress) * 100))}%` }} />
            </span>
          )}
        </span>
        {!lead && !bare && (
          <span className={`block min-w-0 ${row ? 'flex-1' : 'mt-2'}`}>
            <span className={`text-sm font-medium leading-snug ${row ? 'line-clamp-2' : 'block truncate'}`}>{name}</span>
            {facts}
          </span>
        )}
      </button>
      {!selecting && (
        <button
          type="button"
          onClick={e => onActions(e.currentTarget)}
          aria-label={`More for ${name}`}
          aria-haspopup="dialog"
          className={row
            ? 'btn btn-ghost btn-square h-11 w-9 shrink-0 text-base-content/70'
            : 'btn btn-square btn-sm absolute right-2 top-2 hidden border-0 bg-base-100/80 opacity-0 transition-opacity [@media(hover:hover)]:inline-flex group-hover/card:opacity-100 focus-visible:opacity-100'}
        >
          <svg className="w-5 h-5" fill="currentColor" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="5" r="1.8" /><circle cx="12" cy="12" r="1.8" /><circle cx="12" cy="19" r="1.8" /></svg>
        </button>
      )}
    </div>
  )
}
