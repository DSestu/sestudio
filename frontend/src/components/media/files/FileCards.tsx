import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type RefObject } from 'react'
import { downloadedThumbUrl } from '../../../api'
import { AI_ICON, TransferIcon } from '../../storage/TransferMenu'
import { fmtSize } from '../../../downloadedLibrary'
import { covered } from '../../../covered'
import { asPosters, clockOf, dayOf, type FileRow, type FileSort } from '../../../mediaFiles'
import { tickState } from '../../../transfers'
import { useMedia } from '../../../useMedia'
import { useRowPress } from '../../../useRowPress'
import { useRowsOnScreen } from '../../../useRowsOnScreen'
import { Poster } from '../../MediaCard'
import Check from '../../storage/Check'
import { WatchedMark } from '../ItemCard'
import { FolderBack, RowMenu, type RowActions } from './FileList'
import Slides from './Slides'

/** Each shape: how many stand across a phone, the least width elsewhere, how tall
 *  its picture is for its width, and the room around its words. */
const SHAPES = {
  tile: { phone: 2, min: 235, tall: 1 / 2, words: 38 },
  poster: { phone: 3, min: 150, tall: 3 / 2, words: 26 },
  frame: { phone: 2, min: 210, tall: 9 / 16, words: 26 },
}
type Shape = keyof typeof SHAPES
const LINE = 18
/** A name past this much of its line goes on two. */
let pen: CanvasRenderingContext2D | null | undefined
const widthOf = (name: string): number => {
  if (pen === undefined) {
    pen = document.createElement('canvas').getContext('2d')
    if (pen) pen.font = `500 14px ${getComputedStyle(document.body).fontFamily}`
  }
  return pen?.measureText(name).width ?? name.length * 8
}
const lengthOf = (seconds: number) => (seconds < 3570 ? `${Math.max(1, Math.round(seconds / 60))} min` : clockOf(seconds))
/** The width of the ⋯ menu when it is at its widest. */
const MENU = 232

interface Props {
  label: string
  /** Folders first, as sortRows leaves them. */
  rows: FileRow[]
  sort: FileSort
  picked: Set<string>
  onPick: (row: FileRow, on: boolean) => void
  /** A phone's select mode; with a mouse the boxes come on hover. */
  selecting: boolean
  onSelecting: () => void
  actions: RowActions
}

/** Files mode as pictures (docs/SPEC-media.md §7, Cards): folders as tiles, then files
 *  as posters or frames, with only the ones on screen in the page. */
export default function FileCards({ label, rows, ...rest }: Props) {
  const box = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(0)
  useLayoutEffect(() => {
    const read = () => setWidth(box.current?.clientWidth ?? 0)
    read()
    const watch = new ResizeObserver(read)
    watch.observe(box.current!)
    return () => watch.disconnect()
  }, [])
  const at = rows.findIndex(r => r.folder === undefined)
  const folders = at < 0 ? rows : rows.slice(0, at)
  const files = at < 0 ? [] : rows.slice(at)
  return (
    <div ref={box}>
      {folders.length > 0 && <Grid {...rest} label={files.length ? `Folders in ${label}` : label} rows={folders} shape="tile" width={width} above={0} bars={!files.length} />}
      {files.length > 0 && <Grid {...rest} label={label} rows={files} shape={asPosters(files) ? 'poster' : 'frame'} width={width} above={folders.length} />}
    </div>
  )
}

/** The rows on screen half a second after scrolling stopped, first and last, and how
 *  many stops there were; no row before the first. */
function useRowsAtRest(list: RefObject<HTMLElement | null>, rowAt: (y: number) => number, on: boolean) {
  const [rest, setRest] = useState({ first: 0, last: -1, stops: 0 })
  const at = useRef(rowAt)
  useEffect(() => { at.current = rowAt })
  useEffect(() => {
    if (!on) return
    let timer = 0
    const wait = () => {
      clearTimeout(timer)
      timer = window.setTimeout(() => {
        const top = list.current?.getBoundingClientRect().top
        if (top !== undefined && !covered()) setRest(r => ({ first: at.current(-top), last: at.current(innerHeight - top), stops: r.stops + 1 }))
      }, 500)
    }
    addEventListener('scroll', wait, { passive: true })
    // Also says when it starts, and when a line above that comes or goes moves the cards.
    const page = new ResizeObserver(wait)
    page.observe(document.body)
    return () => { removeEventListener('scroll', wait); page.disconnect(); clearTimeout(timer) }
  }, [list, on])
  return rest
}

function Grid({ label, rows, shape, width, above, bars = false, sort, picked, onPick, selecting, onSelecting, actions }: Props & {
  shape: Shape
  width: number
  above: number
  /** The size bars, when there is nothing but folders to compare. */
  bars?: boolean
}) {
  const wide = useMedia('(min-width: 64rem)')
  const { phone, min, tall, words } = SHAPES[shape]
  const small = width < 600
  const gap = small ? 10 : 16
  const across = small ? phone : Math.max(1, Math.floor((width + gap) / (min + gap)))
  const w = (width - gap * (across - 1)) / across
  // A second line of name only in the rows across that need one.
  const room = w - (shape === 'tile' ? 50 : shape === 'frame' ? 30 : 2)
  const dated = sort.by === 'added' || sort.by === 'watched'
  const base = Math.round(w * tall + LINE + (dated ? 16 : 0) + words) + (bars ? 12 : 0)
  const tops = [0]
  for (let i = 0; i < rows.length; i += across) {
    const two = width > 0 && rows.slice(i, i + across).some(r => widthOf(r.name) > room)
    tops.push(tops.at(-1)! + base + (two ? LINE : 0) + gap + 6)
  }
  const rowAt = (y: number) => tops.findLastIndex(t => t <= y)
  const { list, from, to } = useRowsOnScreen(tops.length - 1, rowAt, 2, above)
  const still = useMedia('(prefers-reduced-motion: reduce)')
  const { first, last, stops } = useRowsAtRest(list, rowAt, shape !== 'tile' && !still && !selecting)
  const most = Math.max(1, ...rows.map(r => r.size))
  return (
    <ul ref={list} aria-label={label} className="relative" style={{ height: tops.at(-1) }}>
      {width > 0 && rows.slice(from * across, to * across).map((row, i) => {
        const place = from * across + i
        const left = (place % across) * (w + gap)
        const line = Math.floor(place / across)
        const height = tops[line + 1] - tops[line] - gap - 6
        return (
          <Card
            key={row.key}
            row={row}
            shape={shape}
            plays={still || selecting ? undefined : line >= first && line <= last ? stops : 0}
            place={place}
            of={rows.length}
            // Its menu opens leftwards: pushed back where that would leave the screen.
            style={{ left, top: tops[line], width: w, height, '--push': `${-Math.max(0, MENU - left - w)}px` } as CSSProperties}
            lines={height > base ? 2 : 1}
            date={sort.by === 'added' ? row.mtime : dated ? (row.watchedAt ?? 0) / 1000 : undefined}
            share={bars ? row.size / most : undefined}
            tick={row.copies.length > 0 && tickState(row.copies.map(c => c.file), picked)}
            wide={wide}
            boxes={selecting || picked.size > 0}
            selecting={selecting}
            onSelecting={onSelecting}
            onPick={onPick}
            actions={actions}
          />
        )
      })}
    </ul>
  )
}

function Card({ row, shape, plays, place, of, style, lines, date, share, tick, wide, boxes, selecting, onSelecting, onPick, actions }: {
  row: FileRow
  shape: Shape
  /** Which stop of the scrolling its frames go by on their own for, 0 for none;
   *  undefined where they never do. */
  plays?: number
  place: number
  of: number
  style: CSSProperties
  lines: number
  /** The day the cards are sorted by, 0 when there is none; undefined when they are not. */
  date?: number
  share?: number
  tick: boolean | 'part'
  wide: boolean
  /** The boxes stay in sight: something is being picked. */
  boxes: boolean
  selecting: boolean
  onSelecting: () => void
  onPick: (row: FileRow, on: boolean) => void
  actions: RowActions
}) {
  const isFolder = row.folder !== undefined
  // A folder nobody has read inside of cannot be taken as a whole.
  const canPick = row.copies.length > 0
  const press = useRowPress({ canPick, selecting, tick, wide, onSelecting, onPick: on => onPick(row, on), onOpen: () => actions.onOpen(row) })
  const [hovered, setHovered] = useState(false)
  // Gone through already, or left by the mouse: it rests until the next stop.
  const [rested, setRested] = useState(0)
  const rest = () => setRested(plays ?? 0)
  const playing = plays !== undefined && (hovered || (plays > 0 && plays !== rested))
  const size = canPick ? fmtSize(row.size) : ''
  const entry = row.entry && !row.entry.watched && row.entry.duration > 0 ? row.entry : undefined
  const tile = shape === 'tile'
  const poster = shape === 'poster'
  const sound = !isFolder && row.copies[0]?.file.kind === 'audio'
  const cover = poster ? row.item?.poster : ''
  const ring = tick ? 'ring-2 ring-primary' : ''
  return (
    <li
      onPointerEnter={e => { if (e.pointerType === 'mouse') setHovered(true) }}
      onPointerLeave={() => { if (hovered) { setHovered(false); rest() } }}
      aria-posinset={place + 1}
      aria-setsize={of}
      style={style}
      className={`group absolute has-[details[open]]:z-10 text-sm ${tile ? `rounded-box ${ring}` : ''}`}
    >
      <button type="button" {...press} aria-label={isFolder ? `Open ${row.name}` : `Play ${row.name}`} title={row.name} className="flex h-full w-full flex-col text-left">
        {tile && <FolderBack />}
        <span
          className={`group/picture relative flex shrink-0 ${tile ? 'mx-2 mt-[19px]' : `w-full overflow-hidden bg-base-300 rounded-box ${ring} ${poster ? 'aspect-[2/3]' : 'aspect-video'}`}`}
          style={tile ? { height: (style.width as number) * SHAPES.tile.tall - 19 } : undefined}
        >
          {tile ? <Pictures row={row} /> : sound ? <TransferIcon d={AI_ICON} className="m-auto size-10 text-base-content/40" /> : <Poster url={cover || downloadedThumbUrl(row.copies[0].file.path)} className="h-full w-full" />}
          {!isFolder && !sound && !cover && playing && <Slides path={row.copies[0].file.path} once={!hovered} onOver={rest} cropped={poster} />}
          {!isFolder && (
            <>
              {row.done > 0 && <span className="absolute right-1.5 top-1.5 rounded-full bg-black/70 p-1 text-primary"><WatchedMark /></span>}
              {row.length && <span className={`absolute right-1.5 rounded bg-black/70 px-1.5 py-0.5 text-xs leading-none text-white tabular-nums group-has-data-playing/picture:hidden ${entry ? 'bottom-3' : 'bottom-1.5'}`}>{lengthOf(row.length)}</span>}
              {entry && (
                <span aria-hidden="true" className="absolute inset-x-0 bottom-0 h-1 bg-black/60">
                  <span className="block h-full bg-primary" style={{ width: `${Math.min(100, (entry.position / entry.duration) * 100)}%` }} />
                </span>
              )}
              {!selecting && (
                <span aria-hidden="true" className="absolute inset-0 m-auto hidden size-11 items-center justify-center rounded-full bg-primary text-primary-content [@media(hover:hover)]:group-hover:flex group-has-[button:focus-visible]:flex group-has-data-playing/picture:hidden!">
                  <svg className="w-5 h-5" fill="currentColor" viewBox="0 0 24 24"><path d="M8 5v14l11-7z" /></svg>
                </span>
              )}
            </>
          )}
        </span>
        <span className={`flex w-full min-h-0 flex-1 flex-col ${tile ? 'relative rounded-box border-t border-primary/40 bg-folder-front px-2.5 pb-2.5 pt-2 shadow-[0_-5px_10px_#0005]' : 'pt-2'}`}>
          <span className={`font-medium leading-[18px] ${lines > 1 ? 'line-clamp-2' : 'line-clamp-1'} ${poster ? '' : 'pr-7'} break-words`}>{row.name}</span>
          <span className={`flex gap-2 text-xs leading-4 text-base-content/60 tabular-nums ${tile ? 'mt-0.5 justify-between' : ''}`}>
            {isFolder && <span className="truncate">{row.detail}</span>}
            <span className={isFolder ? 'shrink-0 text-base-content' : ''}>{size}</span>
          </span>
          {date !== undefined && <span className="truncate text-xs leading-4 text-base-content/60 tabular-nums">{date ? dayOf(date) : 'Not watched'}</span>}
          {share !== undefined && canPick && (
            <span aria-hidden="true" className="mt-auto block h-1 w-full rounded-full bg-base-content/10">
              <span className="block h-full rounded-full bg-[hsl(205_35%_52%)]" style={{ width: `${share * 100}%` }} />
            </span>
          )}
        </span>
      </button>
      {(wide || selecting) && canPick && (
        <label className={`absolute left-1.5 top-1.5 flex size-8 items-center justify-center rounded-full bg-black/60 ${selecting ? 'hit' : ''} ${boxes || tick ? '' : '[@media(hover:hover)]:opacity-0 group-hover:opacity-100 focus-within:opacity-100'} [&>input:not(:checked)]:border-white`}>
          <Check state={tick} label={`Select ${row.name}`} onChange={on => onPick(row, on)} />
        </label>
      )}
      {!selecting && (
        <div className={`absolute ${tile ? 'right-1' : 'right-0'} ${poster ? 'bottom-0' : ''}`} style={poster ? undefined : { top: `calc(${(style.width as number) * SHAPES[shape].tall}px + 5px)` }}>
          <RowMenu row={row} actions={actions} className="[&>summary]:hit [&>summary]:relative [&>ul]:mr-(--push)" />
        </div>
      )}
    </li>
  )
}

/** What stands in a folder: posters a third wide, frames in what is left. */
function Pictures({ row }: { row: FileRow }) {
  const sheet = 'h-full overflow-hidden rounded-t-md bg-base-300 ring-1 ring-black/50 not-first:-ml-1.5'
  return row.pictures?.map(p => ('poster' in p
    ? <span key={p.poster} className={`${sheet} w-1/3 shrink-0`}><Poster url={p.poster} className="h-full w-full" /></span>
    : <span key={p.path} className={`${sheet} min-w-0 flex-1`}><Poster url={downloadedThumbUrl(p.path)} className="h-full w-full" /></span>))
}
