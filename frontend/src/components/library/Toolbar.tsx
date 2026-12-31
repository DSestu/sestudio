import { useState, type ReactNode } from 'react'
import { isFiltered, NO_FILTERS, toggled, type Filters } from '../../libraryFilters'
import type { Kind } from '../../libraryShows'
import type { Layout } from '../../libraryLayout'
import { SORTS_FOR, type SortKey } from '../../sortItems'
import { useModalBack } from '../../useModalBack'
import { chip } from '../chip'
import { ChipGroup, DropChip, FilterButton, FindField } from '../FilterBits'
import LayoutToggle from '../LayoutToggle'
import ResponsiveModal from '../ResponsiveModal'
import SortSelect from '../SortSelect'

const LANGS = ['vf', 'vostfr', 'vo'].map(value => ({ value, label: value.toUpperCase() }))
const KINDS: { value: Kind; label: string }[] = [{ value: 'series', label: 'Series' }, { value: 'films', label: 'Films' }, { value: 'videos', label: 'Videos' }]
const LAYOUTS: { value: Layout; label: string }[] = [{ value: 'detail', label: 'Rows' }, { value: 'grid', label: 'Cards' }]
/** The genres shown before *More*. */
const COMMON = 11

interface Props {
  where: string
  filters: Filters
  onFilters: (next: Partial<Filters>) => void
  /** The genres of each show on the tab. */
  genres: string[][]
  /** How many titles are left. */
  shown: number
  onSelect: () => void
  selecting: boolean
  /** Watching's own: how many of each kind there are, and how they are laid out. */
  kinds?: Record<Kind, number>
  layout?: Layout
  onLayout?: (next: Layout) => void
}

/** Finds and narrows a tab of the Library: in a row on desktop, behind Filter on a phone. */
export default function Toolbar({ where, filters: f, onFilters, genres, shown, onSelect, selecting, kinds, layout, onLayout }: Props) {
  const [open, setOpen] = useState(false)
  const [all, setAll] = useState(false)
  useModalBack(open, () => setOpen(false))
  const on = f.langs.size + f.genres.size
  const clear = () => onFilters({ langs: new Set(), genres: new Set() })

  const count = new Map<string, number>()
  genres.flat().forEach(g => count.set(g, (count.get(g) ?? 0) + 1))
  const byCount = [...count.keys()].sort((a, b) => count.get(b)! - count.get(a)!)
  const listed = (all ? byCount : byCount.filter((g, i) => i < COMMON || f.genres.has(g))).sort()
  const byLang = <ChipGroup label="Language" options={LANGS} picked={f.langs} onPick={l => onFilters({ langs: toggled(f.langs, l) })} />
  const byGenre = (
    <ChipGroup label="Genre, any of these" options={listed.map(g => ({ value: g, label: g }))} picked={f.genres} onPick={g => onFilters({ genres: toggled(f.genres, g) })}>
      {byCount.length > listed.length && <button type="button" onClick={() => setAll(true)} className={chip(false)}>More…</button>}
    </ChipGroup>
  )
  const pick = (kind: Filters['kind']) => () => onFilters({ kind: f.kind === kind ? 'all' : kind })
  const pills = kinds && (
    <div role="group" aria-label="Kind" className="flex gap-2 max-sm:mx-[calc(-1*var(--gutter))] max-sm:overflow-x-auto max-sm:px-(--gutter) no-scrollbar">
      <button type="button" aria-pressed={f.kind === 'all'} onClick={() => onFilters({ kind: 'all' })} className={chip(f.kind === 'all')}>All</button>
      {KINDS.filter(k => kinds[k.value] > 0 || f.kind === k.value).map(k => (
        <button key={k.value} type="button" aria-pressed={f.kind === k.value} onClick={pick(k.value)} className={chip(f.kind === k.value)}>
          {k.label} <span className="ml-0.5 text-xs text-base-content/70 tabular-nums">{kinds[k.value]}</span>
        </button>
      ))}
    </div>
  )

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center gap-2 sm:flex-wrap">
        <FindField where={where} value={f.find} onChange={find => onFilters({ find })} />
        <FilterButton on={on} onClick={() => setOpen(true)} />
        <div className="max-sm:hidden">{pills}</div>
        <DropChip label={f.langs.size ? LANGS.filter(l => f.langs.has(l.value)).map(l => l.label).join(', ') : 'Language'} on={f.langs.size > 0} className="w-max">{byLang}</DropChip>
        {byCount.length > 0 && <DropChip label={f.genres.size ? [...f.genres].join(', ') : 'Genre'} on={f.genres.size > 0}>{byGenre}</DropChip>}
        {on > 0 && <button type="button" onClick={clear} className="max-sm:hidden text-sm text-primary hover:underline underline-offset-4">Clear</button>}
        <div className="ml-auto flex items-center gap-2 max-sm:hidden">
          {layout && <SortSelect options={SORTS_FOR.watching} value={f.sort} onChange={sort => onFilters({ sort })} />}
          {layout && onLayout && <LayoutToggle compact layout={layout} onChange={onLayout} />}
          <button type="button" onClick={onSelect} disabled={selecting} className={`${chip(false)} disabled:opacity-50`}>Select</button>
        </div>
      </div>
      {pills && <div className="sm:hidden">{pills}</div>}
      {open && (
        <ResponsiveModal onClose={() => setOpen(false)} boxClassName="flex flex-col max-h-[88dvh] p-0">
          <h3 className="sr-only">Filter {where}</h3>
          <div className="flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto px-5 pt-5">
            <Part name="Language">{byLang}</Part>
            {byCount.length > 0 && <Part name="Genre, any of these">{byGenre}</Part>}
            {layout && onLayout && (
              <>
                <Part name="Sort by"><ChipGroup<SortKey> label="Sort by" options={SORTS_FOR.watching} picked={new Set([f.sort])} onPick={sort => onFilters({ sort })} /></Part>
                <Part name="Show as"><ChipGroup<Layout> label="Show as" options={LAYOUTS} picked={new Set([layout])} onPick={onLayout} /></Part>
              </>
            )}
          </div>
          <div className="flex gap-3 p-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))]">
            <button type="button" onClick={() => onFilters({ ...NO_FILTERS, find: f.find, kind: f.kind, older: f.older })} disabled={!isFiltered({ ...f, find: '', kind: 'all' }) && f.sort === NO_FILTERS.sort} className="btn h-12 px-7">Clear</button>
            <button type="button" onClick={() => setOpen(false)} className="btn btn-primary h-12 flex-1">Show {shown} {shown === 1 ? 'title' : 'titles'}</button>
          </div>
        </ResponsiveModal>
      )}
    </div>
  )
}

const Part = ({ name, children }: { name: string; children: ReactNode }) => (
  <section>
    <p className="mb-2.5 text-[13px] font-medium text-base-content/70" aria-hidden="true">{name}</p>
    {children}
  </section>
)
