import { useState } from 'react'
import ResponsiveModal from '../ResponsiveModal'
import { useModalBack } from '../../useModalBack'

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

const chip = (on: boolean) => `rounded-full border px-3.5 h-9 max-sm:h-11 text-sm transition-colors ${on ? 'border-primary bg-primary/16' : 'border-base-content/20 hover:border-primary/70'}`

function Genres({ genres, picked, onGenres }: Pick<Props, 'genres' | 'picked' | 'onGenres'>) {
  const toggle = (g: string) => {
    const next = new Set(picked)
    if (!next.delete(g)) next.add(g)
    onGenres(next)
  }
  return (
    <div role="group" aria-label="Genre" className="flex flex-wrap gap-2">
      {genres.map(g => <button key={g} type="button" aria-pressed={picked.has(g)} onClick={() => toggle(g)} className={chip(picked.has(g))}>{g}</button>)}
    </div>
  )
}

/** Find, *Not watched yet* and Genre: in a row on desktop, the last two behind Filter on a phone. */
export default function WatchFilters({ where, find, onFind, fresh, onFresh, genres, picked, onGenres }: Props) {
  const [open, setOpen] = useState(false)
  useModalBack(open, () => setOpen(false))
  const on = picked.size + +fresh
  const clear = () => { onFresh(false); onGenres(new Set()) }
  return (
    <div className="flex items-center gap-2 sm:gap-3">
      <label className="relative min-w-0 flex-1 sm:max-w-80">
        <span className="sr-only">Find in {where}</span>
        <svg className="pointer-events-none absolute left-3 top-1/2 z-10 w-4.5 h-4.5 -translate-y-1/2 text-base-content/60" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} strokeLinecap="round" aria-hidden="true"><circle cx="11" cy="11" r="6.5" /><path d="M16 16l4.5 4.5" /></svg>
        <input
          type="search"
          value={find}
          onChange={e => onFind(e.target.value)}
          placeholder={`Find in ${where}`}
          className="input input-bordered w-full pl-10 h-11 sm:h-10 text-base sm:text-sm"
        />
      </label>
      <button type="button" aria-haspopup="dialog" onClick={() => setOpen(true)} className={`sm:hidden btn h-11 gap-1.5 ${on ? 'text-primary' : ''}`}>
        <svg className="w-4.5 h-4.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} strokeLinecap="round" aria-hidden="true"><path d="M4 7h16M7 12h10M10 17h4" /></svg>
        Filter{on > 0 && ` · ${on}`}
      </button>
      <button type="button" aria-pressed={fresh} onClick={() => onFresh(!fresh)} className={`max-sm:hidden ${chip(fresh)}`}>Not watched yet</button>
      {genres.length > 0 && (
        <details className="max-sm:hidden dropdown" onKeyDown={e => { if (e.key === 'Escape') e.currentTarget.open = false }}
          onBlur={e => { if (e.relatedTarget && !e.currentTarget.contains(e.relatedTarget as Node)) e.currentTarget.open = false }}>
          <summary className={`list-none flex items-center gap-1.5 cursor-pointer ${chip(picked.size > 0)}`}>
            {picked.size ? [...picked].join(', ') : 'Genre'}
            <svg className="w-3 h-3 opacity-60" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5} aria-hidden="true"><path strokeLinecap="round" strokeLinejoin="round" d="M19 9l-7 7-7-7" /></svg>
          </summary>
          <div className="dropdown-content z-30 mt-2 w-[26rem] max-w-[80vw] rounded-box border border-base-300 bg-base-200 p-4 shadow-xl">
            <Genres genres={genres} picked={picked} onGenres={onGenres} />
          </div>
        </details>
      )}
      {on > 0 && <button type="button" onClick={clear} className="max-sm:hidden text-sm text-primary hover:underline underline-offset-4">Clear</button>}
      {open && (
        <ResponsiveModal onClose={() => setOpen(false)}>
          <h3 className="text-lg font-semibold">Filter</h3>
          <div className="mt-4 flex flex-col gap-4">
            <label className="flex min-h-11 items-center justify-between gap-3">
              Not watched yet
              <input type="checkbox" className="toggle toggle-primary" checked={fresh} onChange={e => onFresh(e.target.checked)} />
            </label>
            {genres.length > 0 && <Genres genres={genres} picked={picked} onGenres={onGenres} />}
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
