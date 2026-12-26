import { useRef, useSyncExternalStore } from 'react'
import { downloadedFileUrl, downloadedThumbUrl } from '../../../api'
import { fmtSize } from '../../../downloadedLibrary'
import { FILE_SORTS, chooseSort, clockOf, downwards, type FileRow, type FileSort, type SortBy } from '../../../mediaFiles'
import { timeLeft } from '../../../mediaItems'
import { tickState } from '../../../transfers'
import { useRowsOnScreen } from '../../../useRowsOnScreen'
import { Poster } from '../../MediaCard'
import Check from '../../storage/Check'
import TransferMenu, { type FolderPlay } from '../../storage/TransferMenu'

const WIDE = '(min-width: 64rem)'
const useWide = () => useSyncExternalStore(
  cb => { const m = matchMedia(WIDE); m.addEventListener('change', cb); return () => m.removeEventListener('change', cb) },
  () => matchMedia(WIDE).matches,
)

const day = (mtime: number) => new Date(mtime * 1000).toLocaleDateString([], { day: '2-digit', month: 'short', year: 'numeric' })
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
  const wide = useWide()
  const height = wide ? 57 : 61
  const { list, from, to } = useRowsOnScreen(rows.length, height)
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
  // A finger held on a row starts selecting with it, and its click is then swallowed.
  const timer = useRef(0)
  const held = useRef(false)
  const press = () => {
    held.current = false
    if (selecting || !canPick) return
    timer.current = window.setTimeout(() => {
      held.current = true
      onSelecting()
      onPick(row, true)
    }, 450)
  }
  const release = () => clearTimeout(timer.current)
  const seen = isFolder
    ? row.done > 0 || row.item?.kind === 'show' ? `${row.done} of ${row.copies.length}` : ''
    : row.done ? 'Watched' : row.entry ? timeLeft(row.entry) : ''
  const facts = isFolder || row.version
    ? row.detail
    : [day(row.mtime), row.length && clockOf(row.length), row.done > 0 && 'Watched'].filter(Boolean).join(' · ')
  const size = isFolder && !canPick ? '' : fmtSize(row.size)
  const file = isFolder ? undefined : row.copies[0]?.file
  const sending = actions.canSend(row)
  const play = isFolder ? actions.playOf(row) : undefined
  const fix = actions.fixOf(row)
  const remove = actions.deleteOf(row)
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
        onClick={() => {
          if (held.current) { held.current = false; return }
          if (selecting && canPick) onPick(row, tick !== true)
          else actions.onOpen(row)
        }}
        onPointerDown={e => { if (e.pointerType === 'touch') press() }}
        onPointerUp={release}
        onPointerCancel={release}
        onPointerLeave={release}
        onContextMenu={e => { if (!wide) e.preventDefault() }}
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
      {!selecting && ((play || sending || file || fix || remove)
        ? (
          <TransferMenu
            name={row.name}
            play={play}
            onPick={sending ? mode => actions.onSend(mode, row) : undefined}
            saveUrl={file && downloadedFileUrl(file.path)}
            onFix={fix}
            onDelete={remove}
            className="justify-self-end [&>summary]:max-lg:size-11"
          />
        )
        : <span />)}
    </li>
  )
}

/** The poster, else a frame of the file, else a folder. */
function Picture({ row }: { row: FileRow }) {
  const file = row.folder === undefined ? row.copies[0]?.file : undefined
  const url = row.item?.poster || (file && downloadedThumbUrl(file.path))
  return (
    <span className="relative flex h-11 w-8 shrink-0 items-center justify-center overflow-hidden rounded bg-base-300">
      {url ? <Poster url={url} className="h-full w-full" /> : (
        <svg className="w-4 h-4 text-base-content/60" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8} strokeLinejoin="round" aria-hidden="true"><path d="M4 7v10a2 2 0 002 2h12a2 2 0 002-2V9a2 2 0 00-2-2h-6L10 5H6a2 2 0 00-2 2z" /></svg>
      )}
      {file && (
        <span aria-hidden="true" className="absolute inset-0 hidden items-center justify-center bg-base-100/70 text-primary [@media(hover:hover)]:group-hover:flex">
          <svg className="w-4 h-4" fill="currentColor" viewBox="0 0 24 24"><path d="M8 5v14l11-7z" /></svg>
        </span>
      )}
    </span>
  )
}
