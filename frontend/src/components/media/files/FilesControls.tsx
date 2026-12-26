import { useEffect, useState } from 'react'
import { FILE_SORTS, chooseSort, downwards, type FileSort } from '../../../mediaFiles'
import { fmtSize } from '../../../downloadedLibrary'
import { setSelectionActive } from '../../../selectionMode'
import { useModalBack } from '../../../useModalBack'
import ResponsiveModal from '../../ResponsiveModal'
import { COPY_ICON, DELETE_ICON, MOVE_ICON, TransferIcon } from '../../storage/TransferMenu'
import { Arrow } from './FileList'

/** One of the lists Files can show. */
export interface FilesView {
  id: string
  label: string
  /** An SVG path. */
  icon: string
  /** How much is in it: a number, or a size. */
  note?: string
}

const Icon = ({ d, className = 'w-4.5 h-4.5' }: { d: string; className?: string }) => (
  <svg className={`${className} shrink-0`} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={d} /></svg>
)
const CHEVRON = 'M19 9l-7 7-7-7'
const LIST = 'M4 6h16M4 12h16M4 18h16'
const CARDS = 'M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z'
const GLASS = 'M11 4.5a6.5 6.5 0 100 13 6.5 6.5 0 000-13zM16 16l4.5 4.5'

/** The views, down the side of a wide screen. */
export function ViewList({ views, view, onView }: { views: FilesView[]; view: string; onView: (id: string) => void }) {
  return (
    <nav aria-label="Files views" className="flex flex-col gap-0.5">
      {views.map(v => (
        <button
          key={v.id}
          type="button"
          aria-current={v.id === view ? 'page' : undefined}
          onClick={() => onView(v.id)}
          className={`flex h-10 items-center gap-3 rounded-box px-3.5 text-sm ${v.id === view ? 'bg-base-300 text-base-content' : 'text-base-content/70 hover:bg-base-200 hover:text-base-content'}`}
        >
          <span className={v.id === view ? 'text-primary' : ''}><Icon d={v.icon} /></span>
          {v.label}
          {v.note && <span className="ml-auto whitespace-nowrap text-xs tabular-nums">{v.note}</span>}
        </button>
      ))}
    </nav>
  )
}

/** How much of the disk is video, what else is on it, and what is left. */
export function Space({ video, usage }: { video: number; usage?: { total: number; free: number } }) {
  const used = usage ? usage.total - usage.free : 0
  const share = (n: number) => `${usage ? Math.min(100, (n / usage.total) * 100) : 0}%`
  return (
    <div className="px-1 xl:px-3.5">
      <p className="flex justify-between gap-3 text-xs text-base-content/60 tabular-nums">
        <span>{video > 0 && <><b className="text-base-content">{fmtSize(video)}</b> of video</>}</span>
        {usage && <span>{fmtSize(usage.free)} free</span>}
      </p>
      {usage && (
        <div aria-hidden="true" className="mt-2 flex h-2 overflow-hidden rounded-full bg-base-content/10">
          <span className="bg-primary" style={{ width: share(video) }} />
          <span className="bg-base-content/35" style={{ width: share(Math.max(0, used - video)) }} />
        </div>
      )}
    </div>
  )
}

/** Find, the order, and on a phone the view and Select. */
export function FilesBar({ views, view, onView, viewsOnly = false, sort, onSort, cards, onCards, inFolder, where, find, onFind, selecting, onSelecting, canSelect }: {
  views: FilesView[]
  view: string
  onView: (id: string) => void
  /** The list shown has no files to sort or find. */
  viewsOnly?: boolean
  sort: FileSort
  onSort: (next: FileSort) => void
  /** Shown as cards rather than as a list; undefined where a list is all there is. */
  cards?: boolean
  onCards: (on: boolean) => void
  /** Inside a folder the sheet is about the order alone. */
  inFolder: boolean
  where: string
  find: string
  onFind: (next: string) => void
  selecting: boolean
  onSelecting: (on: boolean) => void
  canSelect: boolean
}) {
  const [sheet, setSheet] = useState(false)
  const [finding, setFinding] = useState(find !== '')
  useModalBack(sheet, () => setSheet(false))
  const now = FILE_SORTS.find(s => s.by === sort.by)!
  const way = (s: typeof now) => (s.by === sort.by && sort.flip ? s.flipped : s.first)
  const shown = views.find(v => v.id === view)!

  const field = (className: string, autoFocus = false) => (
    <label className={`relative ${className}`}>
      <span className="sr-only">Find in {where}</span>
      <span className="pointer-events-none absolute left-3 top-1/2 z-10 -translate-y-1/2 text-base-content/60"><Icon d={GLASS} /></span>
      <input type="search" autoFocus={autoFocus} value={find} onChange={e => onFind(e.target.value)} placeholder={`Find in ${where}`}
        className="input input-bordered w-full pl-10 h-11 sm:h-10 text-base sm:text-sm" />
    </label>
  )
  const sorts = (
    <div role="radiogroup" aria-label="Sort by" className="flex flex-col gap-2">
      {FILE_SORTS.map(s => (
        <button
          key={s.by}
          type="button"
          role="radio"
          aria-checked={s.by === sort.by}
          onClick={() => onSort(chooseSort(sort, s.by))}
          className={`flex min-h-12 items-center gap-3 rounded-box border px-3 py-2 text-left ${s.by === sort.by ? 'border-primary bg-primary/12' : 'border-base-content/15 hover:border-primary/60'}`}
        >
          <span aria-hidden="true" className={`size-4.5 shrink-0 rounded-full border-2 ${s.by === sort.by ? 'border-[5px] border-primary bg-base-100' : 'border-base-content/40'}`} />
          <span className="min-w-0 flex-1">
            <span className="block text-sm">{s.label}</span>
            <span className="block text-xs text-base-content/60">{way(s)}</span>
          </span>
          {s.by === sort.by && <span className="text-primary"><Arrow down={downwards(sort)} /></span>}
        </button>
      ))}
      <p className="text-xs text-base-content/60">Choose the same one again to reverse it. Every folder uses the same order.</p>
    </div>
  )

  const button = (text: string, order = '') => (
    <button type="button" aria-haspopup="dialog" onClick={() => setSheet(true)} className="xl:hidden btn h-11 min-w-0 flex-1 sm:flex-none justify-start gap-2 font-normal">
      {!inFolder && <Icon d={shown.icon} />}
      <span className="truncate">{text}{order && <span className="max-sm:hidden">, {order}</span>}</span>
      {inFolder && <Arrow down={downwards(sort)} />}
      <Icon d={CHEVRON} className="ml-auto w-3 h-3 opacity-60" />
    </button>
  )
  const dialog = sheet && (
    <ResponsiveModal onClose={() => setSheet(false)} boxClassName="max-w-md">
      {!inFolder && (
        <>
          <h3 className="text-lg font-semibold">Show</h3>
          <div className={`mt-3 ${viewsOnly ? '' : 'mb-6'}`}>
            <ViewList views={views} view={view} onView={id => {
              // Closing the sheet goes back one step first; the view is a step on from there.
              window.addEventListener('popstate', () => onView(id), { once: true })
              setSheet(false)
            }} />
          </div>
        </>
      )}
      {!viewsOnly && (
        <>
          <h3 className="mb-3 text-lg font-semibold">Sort by</h3>
          {sorts}
          <div className="modal-action"><button type="button" onClick={() => setSheet(false)} className="btn btn-primary h-11 flex-1">Done</button></div>
        </>
      )}
    </ResponsiveModal>
  )
  if (viewsOnly) return <>{button(shown.label)}{dialog}</>

  return (
    <>
      <div className={`flex items-center gap-2 max-sm:w-full ${finding ? 'max-sm:hidden' : ''}`}>
        {/* Below xl: the view and the order are one button. */}
        {inFolder ? button(now.label) : button(shown.label, way(now) === `${shown.label} first` ? '' : way(now).split(',')[0].toLowerCase())}
        <details className="max-xl:hidden dropdown dropdown-end" onKeyDown={e => { if (e.key === 'Escape') e.currentTarget.open = false }}
          onBlur={e => { if (e.relatedTarget && !e.currentTarget.contains(e.relatedTarget as Node)) e.currentTarget.open = false }}>
          <summary aria-label={`Sorted by ${now.label}, ${way(now)}`} className="btn h-10 list-none gap-2 font-normal">{now.label}<Arrow down={downwards(sort)} /></summary>
          <div className="dropdown-content z-30 mt-2 w-72 rounded-box border border-base-300 bg-base-200 p-3 shadow-xl">{sorts}</div>
        </details>
        {cards !== undefined && (
          <>
            <div role="group" aria-label="Show as" className="join max-sm:hidden">
              {([['List', LIST, false], ['Cards', CARDS, true]] as const).map(([name, d, on]) => (
                <button key={name} type="button" aria-label={name} title={name} aria-pressed={cards === on} onClick={() => onCards(on)}
                  className={`btn btn-square join-item size-11 xl:size-10 ${cards === on ? 'btn-active text-primary' : ''}`}><Icon d={d} /></button>
              ))}
            </div>
            {!selecting && <button type="button" aria-label={cards ? 'Show as a list' : 'Show as cards'} onClick={() => onCards(!cards)} className="sm:hidden btn btn-square size-11"><Icon d={cards ? LIST : CARDS} /></button>}
          </>
        )}
        <button type="button" aria-label={`Find in ${where}`} onClick={() => setFinding(true)} className="sm:hidden btn btn-square size-11"><Icon d={GLASS} /></button>
        {field('max-sm:hidden w-56 lg:w-64')}
        {canSelect && <button type="button" aria-pressed={selecting} onClick={() => onSelecting(!selecting)} className="lg:hidden btn h-11 font-normal">{selecting ? 'Done' : 'Select'}</button>}
      </div>
      {finding && (
        <div className="sm:hidden flex w-full items-center gap-2">
          {field('min-w-0 flex-1', find === '')}
          <button type="button" onClick={() => { onFind(''); setFinding(false) }} className="btn btn-ghost h-11">Cancel</button>
        </div>
      )}
      {dialog}
    </>
  )
}

/** What is ticked and what to do with it. Takes the tab bar's place on a phone. */
export function PickedBar({ files, size, canSend, onSend, onDelete, onClear }: {
  files: number
  size: number
  canSend: boolean
  onSend: (mode: 'copy' | 'move') => void
  /** Undefined where nothing picked can be deleted. */
  onDelete?: () => void
  onClear: () => void
}) {
  useEffect(() => {
    setSelectionActive(true)
    return () => setSelectionActive(false)
  }, [])
  const button = 'btn btn-ghost max-lg:h-12 max-lg:flex-1 max-lg:flex-col max-lg:gap-0.5 max-lg:px-1 max-lg:text-xs gap-1.5 font-normal flex-nowrap'
  return (
    <div
      role="toolbar"
      aria-label="With what is selected"
      className="fixed z-40 inset-x-0 bottom-0 border-t border-base-300 bg-base-200/95 backdrop-blur px-3 pt-2 pb-[calc(0.5rem+env(safe-area-inset-bottom))] lg:inset-x-auto lg:left-1/2 lg:-translate-x-1/2 lg:bottom-5 lg:rounded-box lg:border lg:border-base-content/20 lg:bg-base-300 lg:px-4 lg:py-2 lg:shadow-xl"
    >
      <div className="flex flex-wrap items-center gap-x-1 lg:flex-nowrap">
        <p aria-live="polite" className="text-sm max-lg:basis-[calc(100%-3rem)] lg:mr-6 whitespace-nowrap tabular-nums">
          <b>{files} {files === 1 ? 'file' : 'files'}</b> <span className="ml-1.5 text-base-content/60">{fmtSize(size)}</span>
        </p>
        <button type="button" onClick={onClear} aria-label="Clear the selection" className="lg:order-last btn btn-ghost btn-square btn-sm max-lg:size-11"><Icon d="M6 6l12 12M18 6L6 18" /></button>
        {canSend && <button type="button" disabled={!files} onClick={() => onSend('copy')} className={button}><TransferIcon d={COPY_ICON} /> Copy to…</button>}
        {canSend && <button type="button" disabled={!files} onClick={() => onSend('move')} className={button}><TransferIcon d={MOVE_ICON} /> Move to…</button>}
        {onDelete && <button type="button" disabled={!files} onClick={onDelete} className={`${button} text-error`}><TransferIcon d={DELETE_ICON} /> Delete…</button>}
      </div>
    </div>
  )
}
