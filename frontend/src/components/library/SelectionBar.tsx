import { sheetIcon } from './sheetIcons'

/**
 * What can be done with the titles ticked. On a phone it takes the dock's place, which
 * AppShell hides meanwhile; on a wider screen it sits at the foot of the page's column.
 */
export default function SelectionBar({ count, all, onAll, onWatched, onRemove, onCancel }: {
  count: number
  /** How many there are to tick. */
  all: number
  onAll: () => void
  /** Left out where it means nothing. */
  onWatched?: () => void
  onRemove: () => void
  onCancel: () => void
}) {
  const act = 'btn h-12 flex-1 flex-nowrap gap-2 whitespace-nowrap px-2 sm:h-10 sm:flex-none sm:px-4'
  return (
    <div
      role="toolbar"
      aria-label="Selection"
      className="fixed inset-x-3 bottom-[calc(0.75rem+env(safe-area-inset-bottom))] z-40 grid gap-3 rounded-box border border-base-content/12 bg-base-200/95 p-3 shadow-[0_12px_32px_-8px_rgba(0,0,0,.6)] backdrop-blur sm:flex sm:items-center md:sticky md:inset-x-auto md:bottom-3"
    >
      <div className="flex items-center gap-3 pl-1">
        <span aria-live="polite" className="whitespace-nowrap text-sm font-semibold tabular-nums">{count} selected</span>
        <button type="button" onClick={onAll} className="hit relative whitespace-nowrap text-sm text-primary underline-offset-4 hover:underline tabular-nums">
          {count === all ? 'Select none' : `Select all ${all}`}
        </button>
        <button type="button" onClick={onCancel} aria-label="Stop selecting" className="btn btn-ghost btn-square btn-sm hit ml-auto sm:hidden">{sheetIcon.remove}</button>
      </div>
      <div className="flex gap-2 sm:ml-auto">
        {onWatched && <button type="button" onClick={onWatched} disabled={!count} className={act}>{sheetIcon.watched}Mark watched</button>}
        <button type="button" onClick={onRemove} disabled={!count} className={act}>{sheetIcon.bin}Remove</button>
        <button type="button" onClick={onCancel} className="btn btn-ghost h-10 max-sm:hidden">Cancel</button>
      </div>
    </div>
  )
}
