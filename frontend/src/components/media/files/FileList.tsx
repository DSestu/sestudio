import { useCallback } from 'react'
import { downloadedFileUrl, downloadedThumbUrl } from '../../../api'
import { fmtSize } from '../../../downloadedLibrary'
import { FILE_SORTS, chooseSort, clockOf, dayOf as day, downwards, type FileRow, type FileSort, type SortBy } from '../../../mediaFiles'
import { timeLeft } from '../../../mediaItems'
import { tickState } from '../../../transfers'
import { useRowPress } from '../../../useRowPress'
import { useRowsOnScreen } from '../../../useRowsOnScreen'
import { useMedia } from '../../../useMedia'
import { Poster } from '../../MediaCard'
import Check from '../../storage/Check'
import TransferMenu, { AI_ICON, TransferIcon, type FolderPlay } from '../../storage/TransferMenu'

/** The columns past the name: for files, and for a list of folders only. */
const COLS = { files: 'lg:grid-cols-[1.25rem_minmax(0,1fr)_6.5rem_3.5rem_6rem_5rem_2.25rem]', folders: 'lg:grid-cols-[1.25rem_minmax(0,1fr)_7rem_6rem_8rem_5rem_2.25rem]' }

export interface RowActions {
  onOpen: (row: FileRow) => void
  onSend: (mode: 'copy' | 'move', row: FileRow) => void
  /** Whether anything in a row can go to another storage. */
  canSend: (row: FileRow) => boolean
  playOf: (row: FileRow) => FolderPlay | undefined
  /** Undefined where titles are not read from the names. */
  fixOf: (row: FileRow) => (() => void) | undefined
  /** Undefined where nothing of the row can be deleted. */
  deleteOf: (row: FileRow) => (() => void) | undefined
}

/**
 * The list of Files mode (docs/SPEC-media.md §7): one line per file or folder, with
 * only the ones on screen in the page. A column's name sorts by it.
 */
export default function FileList({ label, rows, sort, onSort, picked, onPick, selecting, onSelecting, actions }: {
  label: string
  rows: FileRow[]
  sort: FileSort
  onSort: (next: FileSort) => void
  /** Files, by their key. */
  picked: Set<string>
  onPick: (row: FileRow, on: boolean) => void
  /** A phone's select mode; with a mouse the boxes are always there. */
  selecting: boolean
  onSelecting: () => void
  actions: RowActions
}) {
  const wide = useMedia('(min-width: 64rem)')
  const height = wide ? 57 : 61
  const { list, from, to } = useRowsOnScreen(rows.length, useCallback(y => y / height, [height]))
  const onlyFolders = rows.every(r => r.folder !== undefined)
  const cols = onlyFolders ? COLS.folders : COLS.files
  const most = Math.max(1, ...rows.map(r => r.size))

  const head = (by: SortBy, text = FILE_SORTS.find(s => s.by === by)!.label, className = '') => (
    <button
      type="button"
      aria-pressed={sort.by === by}
      onClick={() => onSort(chooseSort(sort, by))}
      className={`flex items-center gap-1.5 h-9 hover:text-base-content ${sort.by === by ? 'text-base-content' : ''} ${className}`}
    >
      {text}{sort.by === by && <Arrow down={downwards(sort)} />}
    </button>
  )

  return (
    <div>
      <div role="group" aria-label="Sort by" className={`max-lg:hidden grid items-center gap-x-4 px-3 text-xs text-base-content/60 ${cols}`}>
        <span />
        {head('name')}
        {onlyFolders ? <span>Holds</span> : head('added')}
        {onlyFolders ? head('watched', 'Watched') : head('length')}
        {onlyFolders ? <span /> : head('watched', 'Watched')}
        {head('size', 'Size', 'justify-end')}
        <span />
      </div>
      <ul ref={list} aria-label={label} className="relative border-t border-base-content/10" style={{ height: rows.length * height }}>
        {rows.slice(from, to).map((row, i) => (
          <Row
            key={row.key}
            row={row}
            place={from + i}
            of={rows.length}
            top={(from + i) * height}
            height={height}
            cols={cols}
            onlyFolders={onlyFolders}
            share={row.size / most}
            tick={row.copies.length > 0 && tickState(row.copies.map(c => c.file), picked)}
            wide={wide}
            selecting={selecting}
            onSelecting={onSelecting}
            onPick={onPick}
            actions={actions}
          />
        ))}
      </ul>
    </div>
  )
}

export function Arrow({ down }: { down: boolean }) {
  return (
    <svg className={`w-3 h-3 shrink-0 ${down ? '' : 'rotate-180'}`} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round" role="img" aria-label={down ? 'greatest first' : 'least first'}><path d="M12 4v16M6 14l6 6 6-6" /></svg>
  )
}

function Row({ row, place, of, top, height, cols, onlyFolders, share, tick, wide, selecting, onSelecting, onPick, actions }: {
  row: FileRow
  place: number
  of: number
  top: number
  height: number
  cols: string
  onlyFolders: boolean
  share: number
  tick: boolean | 'part'
  wide: boolean
  selecting: boolean
  onSelecting: () => void
  onPick: (row: FileRow, on: boolean) => void
  actions: RowActions
}) {
  const isFolder = row.folder !== undefined
  // A folder nobody has read inside of cannot be taken as a whole.
  const canPick = row.copies.length > 0
  const press = useRowPress({ canPick, selecting, tick, wide, onSelecting, onPick: on => onPick(row, on), onOpen: () => actions.onOpen(row) })
  const seen = isFolder
    ? row.done > 0 || row.item?.kind === 'show' ? `${row.done} of ${row.copies.length}` : ''
    : row.done ? 'Watched' : row.entry ? timeLeft(row.entry) : ''
  const facts = isFolder || row.version
    ? row.detail
    : [day(row.mtime), row.length && clockOf(row.length), row.done > 0 && 'Watched'].filter(Boolean).join(' · ')
  const size = isFolder && !canPick ? '' : fmtSize(row.size)
  const thing = (
    <>
      <Picture row={row} />
      <span className="min-w-0">
        <span className="block truncate text-sm font-medium">{row.name}</span>
        <span className="block truncate text-xs text-base-content/60 max-lg:hidden">{isFolder && onlyFolders ? '' : row.detail}</span>
        <span className="block truncate text-xs text-base-content/60 lg:hidden tabular-nums">{facts}</span>
      </span>
    </>
  )
  return (
    <li
      aria-posinset={place + 1}
      aria-setsize={of}
      style={{ top, height }}
      className={`group absolute inset-x-0 has-[details[open]]:z-10 grid items-center gap-x-3 lg:gap-x-4 lg:px-3 border-b border-base-content/10 text-sm ${tick ? 'bg-primary/12' : '[@media(hover:hover)]:hover:bg-base-200'} ${selecting ? 'max-lg:grid-cols-[1.25rem_minmax(0,1fr)_auto]' : 'max-lg:grid-cols-[minmax(0,1fr)_auto_2.75rem]'} ${cols}`}
    >
      {(wide || selecting) && (canPick
        ? <label className="hit relative flex"><Check state={tick} label={`Select ${row.name}`} onChange={on => onPick(row, on)} /></label>
        : <span />)}
      <button
        type="button"
        {...press}
        aria-label={isFolder ? `Open ${row.name}` : `Play ${row.name}`}
        title={row.name}
        className="flex h-full min-w-0 items-center gap-3 text-left"
      >
        {thing}
      </button>
      {onlyFolders ? (
        <>
          <span className="max-lg:hidden truncate text-base-content/60">{canPick ? row.detail : ''}</span>
          <span className="max-lg:hidden truncate text-base-content/60 tabular-nums">{canPick && (seen || '—')}</span>
          <span className="max-lg:hidden h-1 rounded-full bg-base-content/10" aria-hidden="true">
            <span className="block h-full rounded-full bg-[hsl(205_35%_52%)]" style={{ width: `${share * 100}%` }} />
          </span>
        </>
      ) : (
        <>
          <span className="max-lg:hidden truncate tabular-nums">{row.mtime ? day(row.mtime) : ''}</span>
          <span className="max-lg:hidden text-base-content/60 tabular-nums">{row.length ? clockOf(row.length) : canPick && '—'}</span>
          <span className="max-lg:hidden truncate text-base-content/60 tabular-nums">{canPick && (seen || '—')}</span>
        </>
      )}
      <span className="text-right tabular-nums max-lg:text-xs">
        {size}
        {onlyFolders && size && (
          <span className="lg:hidden block mt-1.5 h-1 w-16 rounded-full bg-base-content/10" aria-hidden="true">
            <span className="block h-full rounded-full bg-[hsl(205_35%_52%)]" style={{ width: `${share * 100}%` }} />
          </span>
        )}
      </span>
      {!selecting && <RowMenu row={row} actions={actions} className="justify-self-end [&>summary]:max-lg:size-11" />}
    </li>
  )
}

/** The ⋯ of a row, or an empty place when there is nothing to do with it. */
export function RowMenu({ row, actions, className }: { row: FileRow; actions: RowActions; className: string }) {
  const isFolder = row.folder !== undefined
  const file = isFolder ? undefined : row.copies[0]?.file
  const sending = actions.canSend(row)
  const play = isFolder ? actions.playOf(row) : undefined
  const fix = actions.fixOf(row)
  const remove = actions.deleteOf(row)
  if (!(play || sending || file || fix || remove)) return <span />
  return (
    <TransferMenu
      name={row.name}
      play={play}
      onPick={sending ? mode => actions.onSend(mode, row) : undefined}
      saveUrl={file && downloadedFileUrl(file.path)}
      onFix={fix}
      onDelete={remove}
      className={className}
    />
  )
}

/** The back of a folder and its tab, filling its parent: what tells a folder from a
 *  video, in the list and in the cards. */
export function FolderBack({ small }: { small?: boolean }) {
  return (
    <>
      <span aria-hidden="true" className={`absolute left-0 top-0 w-[42%] bg-folder ${small ? 'h-3 rounded-t-[3px] [clip-path:polygon(0_0,calc(100%-4px)_0,100%_4px,100%_100%,0_100%)]' : 'h-6 rounded-t-lg [clip-path:polygon(0_0,calc(100%-12px)_0,100%_11px,100%_100%,0_100%)]'}`} />
      <span aria-hidden="true" className={`absolute inset-x-0 bottom-0 bg-folder ${small ? 'top-1 rounded' : 'top-[11px] rounded-box'} rounded-tl-none`} />
    </>
  )
}

/** A folder with its poster standing in it; for a file its poster, else a frame of it. */
function Picture({ row }: { row: FileRow }) {
  if (row.folder !== undefined) {
    return (
      <span className="relative -mx-0.5 h-10 w-9 shrink-0">
        <span className="absolute inset-x-0 bottom-0 top-1.5 brightness-125"><FolderBack small /></span>
        {row.item?.poster && <span className="absolute right-1 top-0 h-8 w-5 overflow-hidden rounded-xs ring-1 ring-black/50"><Poster url={row.item.poster} className="h-full w-full" /></span>}
        <span aria-hidden="true" className="absolute inset-x-0 bottom-0 h-5 rounded border-t border-primary/60 bg-folder brightness-125" />
      </span>
    )
  }
  const file = row.copies[0]?.file
  const sound = file?.kind === 'audio'
  const url = row.item?.poster || (file && !sound && downloadedThumbUrl(file.path))
  return (
    <span className="relative flex h-11 w-8 shrink-0 items-center justify-center overflow-hidden rounded bg-base-300">
      {url ? <Poster url={url} className="h-full w-full" /> : sound && <TransferIcon d={AI_ICON} className="size-4.5 text-base-content/60" />}
      {file && (
        <span aria-hidden="true" className="absolute inset-0 hidden items-center justify-center bg-base-100/70 text-primary [@media(hover:hover)]:group-hover:flex">
          <svg className="w-4 h-4" fill="currentColor" viewBox="0 0 24 24"><path d="M8 5v14l11-7z" /></svg>
        </span>
      )}
    </span>
  )
}
