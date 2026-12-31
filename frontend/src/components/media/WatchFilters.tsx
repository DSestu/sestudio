import { useState } from 'react'
import ResponsiveModal from '../ResponsiveModal'
import { useModalBack } from '../../useModalBack'
import { chip } from '../chip'
import { ChipGroup, DropChip, FilterButton, FindField } from '../FilterBits'

interface Props {
  /** What is looked into: "Find in This PC". */
  where: string
  find: string
  onFind: (next: string) => void
  fresh: boolean
  onFresh: (next: boolean) => void
  /** The genres there are; none for a private library, which nobody was asked about. */
  genres: string[]
  picked: Set<string>
  onGenres: (next: Set<string>) => void
}

/** Find, *Not watched yet* and Genre: in a row on desktop, the last two behind Filter on a phone. */
export default function WatchFilters({ where, find, onFind, fresh, onFresh, genres, picked, onGenres }: Props) {
  const [open, setOpen] = useState(false)
  useModalBack(open, () => setOpen(false))
  const on = picked.size + +fresh
  const clear = () => { onFresh(false); onGenres(new Set()) }
  const byGenre = (
    <ChipGroup label="Genre" options={genres.map(g => ({ value: g, label: g }))} picked={picked} onPick={g => {
      const next = new Set(picked)
      if (!next.delete(g)) next.add(g)
      onGenres(next)
    }} />
  )
  return (
    <div className="flex items-center gap-2 sm:gap-3">
      <FindField where={where} value={find} onChange={onFind} />
      <FilterButton on={on} onClick={() => setOpen(true)} />
      <button type="button" aria-pressed={fresh} onClick={() => onFresh(!fresh)} className={`max-sm:hidden ${chip(fresh)}`}>Not watched yet</button>
      {genres.length > 0 && <DropChip label={picked.size ? [...picked].join(', ') : 'Genre'} on={picked.size > 0}>{byGenre}</DropChip>}
      {on > 0 && <button type="button" onClick={clear} className="max-sm:hidden text-sm text-primary hover:underline underline-offset-4">Clear</button>}
      {open && (
        <ResponsiveModal onClose={() => setOpen(false)}>
          <h3 className="text-lg font-semibold">Filter</h3>
          <div className="mt-4 flex flex-col gap-4">
            <label className="flex min-h-11 items-center justify-between gap-3">
              Not watched yet
              <input type="checkbox" className="toggle toggle-primary" checked={fresh} onChange={e => onFresh(e.target.checked)} />
            </label>
            {genres.length > 0 && byGenre}
          </div>
          <div className="modal-action">
            {on > 0 && <button type="button" onClick={clear} className="btn btn-ghost h-11">Clear</button>}
            <button type="button" onClick={() => setOpen(false)} className="btn btn-primary h-11 flex-1">Done</button>
          </div>
        </ResponsiveModal>
      )}
    </div>
  )
}
