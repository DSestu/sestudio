import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react'
import { paint, toggleSeason, type Playing, type TrackEpisode, type TrackSeason } from '../../downloadPicks'

/** Longer seasons take their turn on a phone: one is open at a time. */
const FOLDS_OVER = 12
/** How far a finger goes sideways before it picks, so a tap or a scroll does not. */
const DRAG_PX = 8

/**
 * One track per season, its episodes numbered: a press picks one, a drag along
 * the track several, and those that follow each other join into one bar
 * (docs/SPEC-download-tracks.md).
 */
export default function EpisodeTracks({ seasons, picked, onPick, playing, wide, skip, progressOf, onRetry }: {
  seasons: TrackSeason[]
  picked: ReadonlySet<string>
  onPick: (picked: Set<string>) => void
  playing: Playing
  /** Desktop: the label beside its track, else above it. */
  wide: boolean
  /** Has nothing left to do, so a season's label leaves it out. */
  skip: (e: TrackEpisode) => boolean
  /** 0..1 while it downloads, else null. */
  progressOf: (e: TrackEpisode) => number | null
  onRetry: (season: number) => void
}) {
  const board = useRef<HTMLDivElement>(null)
  const longest = Math.max(0, ...seasons.map(s => s.episodes.length))
  const folds = !wide && seasons.length > 1 && longest > FOLDS_OVER
  const [open, setOpen] = useState(playing.season)
  const columns = !wide ? 8 : longest > 12 ? 12 : Math.max(8, longest)

  // Opens on the season being watched, however many come before it.
  useEffect(() => {
    const row = board.current?.querySelector<HTMLElement>('[data-here]')
    if (board.current && row) board.current.scrollTop = row.offsetTop - board.current.offsetTop
  }, [])

  const drag = useRef<{ season: number; from: number; on: boolean; base: ReadonlySet<string>; x: number; moved: boolean } | null>(null)
  const cellAt = (x: number, y: number) => {
    const el = document.elementFromPoint(x, y)?.closest<HTMLElement>('[data-at]')
    return el && board.current?.contains(el) ? el : null
  }
  const drawTo = (to: number) => {
    const d = drag.current!
    d.moved = true
    onPick(paint(d.base, seasons.find(s => s.season === d.season)!.episodes, d.from, to, d.on))
  }
  const onPointerDown = (e: PointerEvent) => {
    const cell = (e.target as Element).closest<HTMLElement>('[data-at]')
    drag.current = null
    if (!cell || e.button !== 0 || cell.getAttribute('aria-disabled') === 'true') return
    drag.current = {
      season: Number(cell.dataset.season), from: Number(cell.dataset.at),
      on: cell.getAttribute('aria-pressed') !== 'true', base: picked, x: e.clientX, moved: false,
    }
    // A finger may be about to scroll: it picks once it moves along, or lets go.
    if (e.pointerType === 'mouse') drawTo(drag.current.from)
  }
  const onPointerMove = (e: PointerEvent) => {
    const d = drag.current
    if (!d || (!d.moved && Math.abs(e.clientX - d.x) < DRAG_PX)) return
    if (e.pointerType === 'mouse' && !e.buttons) { drag.current = null; return }
    const cell = cellAt(e.clientX, e.clientY)
    if (cell && Number(cell.dataset.season) === d.season) drawTo(Number(cell.dataset.at))
  }
  const click = (e: TrackEpisode, detail: number) => {
    // Already picked by the press itself; a key or a screen reader has none.
    if (detail > 0 && drag.current?.moved) return
    const next = new Set(picked)
    if (!next.delete(e.key)) next.add(e.key)
    onPick(next)
  }
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const by = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: columns, ArrowUp: -columns }[e.key]
    if (!by) return
    e.preventDefault()
    const cells = [...e.currentTarget.querySelectorAll('button')]
    cells[cells.indexOf(document.activeElement as HTMLButtonElement) + by]?.focus()
  }

  const track = (s: TrackSeason) => {
    if (s.status !== 'ok') {
      return s.status === 'loading'
        ? <div aria-busy="true" className="h-11 rounded-xl bg-black/30 animate-pulse" />
        : (
          <p className="flex h-11 items-center gap-2 px-2 text-[13px] text-base-content/75">
            Couldn&apos;t load it. <button type="button" className="link link-primary" onClick={() => onRetry(s.season)}>Retry</button>
          </p>
        )
    }
    const here = s.season === playing.season
    const stop = Math.max(0, here ? s.episodes.findIndex(e => e.number === playing.number) : 0)
    return (
      <div
        role="group"
        aria-label={s.name}
        onKeyDown={onKeyDown}
        className="grid gap-y-[3px] rounded-xl bg-black/30 py-[3px] select-none touch-pan-y"
        style={{ gridTemplateColumns: `repeat(${columns},minmax(0,1fr))` }}
      >
        {s.episodes.map((e, i) => {
          const on = picked.has(e.key), now = here && e.number === playing.number, at = progressOf(e)
          const off = !e.item || at !== null
          const starts = !picked.has(s.episodes[i - 1]?.key) || i % columns === 0
          const ends = !picked.has(s.episodes[i + 1]?.key) || (i + 1) % columns === 0
          const state = [at !== null && `downloading, ${Math.round(at * 100)}%`, e.onDisk && 'on disk', now && 'playing now', !e.item && 'not available'].filter(Boolean).join(', ')
          return (
            <button
              key={e.key}
              type="button"
              data-at={i}
              data-season={s.season}
              tabIndex={i === stop ? 0 : -1}
              aria-pressed={on}
              aria-disabled={off || undefined}
              aria-label={`${s.name}, ${e.number}${state && `, ${state}`}`}
              title={`${e.title}${state && ` · ${state}`}`}
              onClick={ev => { if (!off) click(e, ev.detail) }}
              className={`group relative isolate h-9.5 max-lg:h-11 touch-pan-y rounded-[9px] text-sm tabular-nums outline-offset-[-2px] ${
                on ? 'font-semibold text-white' : at !== null ? 'text-primary' : !e.item ? 'text-base-content/30' : e.onDisk ? 'text-warning' : 'text-base-content/85'
              } ${off ? 'cursor-default' : 'cursor-pointer'}`}
            >
              <span
                aria-hidden="true"
                className={`absolute inset-y-0 -z-1 transition-colors duration-120 ${on
                  ? `bg-[oklch(56%_.125_232)] ${starts ? 'left-[3px] rounded-l-[9px]' : 'left-0'} ${ends ? 'right-[3px] rounded-r-[9px]' : '-right-px'}`
                  : `inset-x-[3px] rounded-[9px] ${off ? '' : 'group-hover:bg-white/8'}`}`}
              />
              {e.number}
              {at !== null ? (
                <span aria-hidden="true" className="absolute inset-x-1.5 bottom-[3px] h-[3px] overflow-hidden rounded-full bg-white/15">
                  <span className="block h-full origin-left bg-primary transition-transform duration-1000 ease-linear" style={{ transform: `scaleX(${at})` }} />
                </span>
              ) : (now || e.onDisk) && (
                <span aria-hidden="true" className={`absolute bottom-[3px] left-1/2 h-[3px] -translate-x-1/2 rounded-full ${now ? 'w-4.5 bg-white' : 'w-3.5 bg-warning'}`} />
              )}
            </button>
          )
        })}
      </div>
    )
  }

  const countOf = (s: TrackSeason) => {
    const n = s.episodes.filter(e => picked.has(e.key)).length, disk = s.episodes.filter(e => e.onDisk).length
    return n ? `${n} picked` : disk ? `${disk} on disk` : s.status === 'ok' ? `${s.episodes.length} in all` : ''
  }

  return (
    <div
      ref={board}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerCancel={() => { drag.current = null }}
      className="flex max-h-[42dvh] shrink-0 flex-col gap-2 overflow-x-hidden overflow-y-auto overscroll-contain [scrollbar-width:thin]"
    >
      {seasons.map(s => {
        const folded = folds && s.season !== open
        const any = s.episodes.some(e => picked.has(e.key))
        return (
          <div key={s.season} data-here={s.season === playing.season || undefined} className="grid gap-x-1.5 gap-y-1 lg:grid-cols-[2.75rem_minmax(0,1fr)]">
            <button
              type="button"
              disabled={s.status !== 'ok'}
              aria-expanded={folds ? !folded : undefined}
              onClick={() => (folded ? setOpen(s.season) : onPick(toggleSeason(picked, s, skip)))}
              title={folded ? `Open ${s.name}` : `Pick or clear ${s.name}`}
              aria-label={folded ? `Open ${s.name}` : `Pick or clear ${s.name}`}
              className={`flex items-center justify-between rounded-[10px] px-1.5 text-sm font-semibold transition-colors max-lg:min-h-9 lg:justify-center lg:hover:bg-white/6 ${any ? 'text-[oklch(86%_.1_230)]' : 'text-base-content/75'}`}
            >
              {wide ? s.short : <>{s.name}<span className="text-[13px] font-normal text-base-content/75">{countOf(s)}</span></>}
            </button>
            {!folded && track(s)}
          </div>
        )
      })}
    </div>
  )
}
