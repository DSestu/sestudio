import type { ReactNode } from 'react'
import { chip } from './chip'

// The parts of a page's filter bar, shared by Media and the Library.

/** Looks a name up in *where*. */
export function FindField({ where, value, onChange }: { where: string; value: string; onChange: (next: string) => void }) {
  return (
    <label className="relative min-w-0 flex-1 sm:max-w-80">
      <span className="sr-only">Find in {where}</span>
      <svg className="pointer-events-none absolute left-3 top-1/2 z-10 w-4.5 h-4.5 -translate-y-1/2 text-base-content/60" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} strokeLinecap="round" aria-hidden="true"><circle cx="11" cy="11" r="6.5" /><path d="M16 16l4.5 4.5" /></svg>
      <input
        type="search"
        value={value}
        onChange={e => onChange(e.target.value)}
        placeholder={`Find in ${where}`}
        className="input input-bordered w-full pl-10 h-11 sm:h-10 text-base sm:text-sm"
      />
    </label>
  )
}

/** Opens the filters' sheet on a phone, and says how many are on. */
export function FilterButton({ on, onClick }: { on: number; onClick: () => void }) {
  return (
    <button type="button" aria-haspopup="dialog" onClick={onClick} className={`sm:hidden btn h-11 gap-1.5 ${on ? 'text-primary' : ''}`}>
      <svg className="w-4.5 h-4.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} strokeLinecap="round" aria-hidden="true"><path d="M4 7h16M7 12h10M10 17h4" /></svg>
      Filter{on > 0 && ` · ${on}`}
    </button>
  )
}

export function ChipGroup<T extends string>({ label, options, picked, onPick, children }: {
  label: string
  options: { value: T; label: ReactNode }[]
  picked: ReadonlySet<T>
  onPick: (value: T) => void
  children?: ReactNode
}) {
  return (
    <div role="group" aria-label={label} className="flex flex-wrap gap-2">
      {options.map(o => <button key={o.value} type="button" aria-pressed={picked.has(o.value)} onClick={() => onPick(o.value)} className={chip(picked.has(o.value))}>{o.label}</button>)}
      {children}
    </div>
  )
}

/** A pill that unfolds its choices under it (desktop). */
export function DropChip({ label, on, className = 'w-[26rem]', children }: { label: string; on: boolean; className?: string; children: ReactNode }) {
  return (
    <details className="max-sm:hidden dropdown" onKeyDown={e => { if (e.key === 'Escape') e.currentTarget.open = false }}
      onBlur={e => { if (e.relatedTarget && !e.currentTarget.contains(e.relatedTarget as Node)) e.currentTarget.open = false }}>
      <summary className={`list-none flex items-center gap-1.5 cursor-pointer ${chip(on)}`}>
        <span className="max-w-48 truncate">{label}</span>
        <svg className="w-3 h-3 opacity-60" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5} aria-hidden="true"><path strokeLinecap="round" strokeLinejoin="round" d="M19 9l-7 7-7-7" /></svg>
      </summary>
      <div className={`dropdown-content z-30 mt-2 max-w-[80vw] rounded-box border border-base-300 bg-base-200 p-4 shadow-xl ${className}`}>
        {children}
      </div>
    </details>
  )
}
