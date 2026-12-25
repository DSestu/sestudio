import { useState } from 'react'
import type { CatalogValues, FilterField } from '../../api'
import ResponsiveModal from '../ResponsiveModal'
import { useModalBack } from '../../useModalBack'
import { rangeOf, typedRange, valueOf } from './values'

/** How a non-default value reads on a pill, e.g. "Fantasy" or "2000–2010". */
function summaries(field: FilterField, value: string): { label: string; without: string }[] {
  if (field.type === 'multi') {
    const picked = value.split(',').filter(Boolean)
    return picked.map(v => ({
      label: field.options.find(o => o.value === v)?.label ?? v,
      without: picked.filter(p => p !== v).join(','),
    }))
  }
  if (field.type === 'range') {
    const [lo, hi] = rangeOf(field, value)
    const text = lo > field.min && hi < field.max ? `${lo}–${hi}` : lo > field.min ? `≥ ${lo}` : `≤ ${hi}`
    return [{ label: `${field.label} ${text}`, without: field.default }]
  }
  return []
}

function optionLabel(field: FilterField, value: string): string {
  return field.options.find(o => o.value === value)?.label ?? value
}

interface Props {
  fields: FilterField[]
  values: CatalogValues
  onChange: (field: FilterField, value: string) => void
  onClear: () => void
}

interface BarProps extends Props {
  /** The sheet is about to open, on a history entry of its own. */
  onOpenSheet: () => void
}

const chip = 'flex items-center gap-1.5 shrink-0 rounded-full border border-base-300 px-3 h-8 text-sm'

/**
 * The quick row under the search bar: the Filters button, every single-choice
 * field as a native select, and a removable pill per active multi/range value.
 * The rest of each field lives in the sheet. A phone's row is too narrow for
 * the selects, so there it keeps only the button and what is set, as pills.
 */
export default function CatalogFilters({ fields, values, onChange, onClear, onOpenSheet }: BarProps) {
  const [open, setOpen] = useState(false)
  const openSheet = () => { onOpenSheet(); setOpen(true) }
  const active = fields.filter(f => valueOf(f, values) !== f.default).length

  return (
    <>
      <div className="flex gap-2 overflow-x-auto no-scrollbar mx-[calc(-1*var(--gutter))] px-(--gutter) sm:mx-0 sm:px-0 sm:flex-wrap" role="group" aria-label="Filters">
        <button
          onClick={openSheet}
          className={`${chip} border-primary/50 bg-primary/15 text-primary font-semibold`}
        >
          <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8} aria-hidden="true">
            <path strokeLinecap="round" strokeLinejoin="round" d="M3 6h18M6 12h12M10 18h4" />
          </svg>
          Filters
          {active > 0 && <span className="badge badge-primary badge-sm">{active}</span>}
        </button>
        {/* A quick field shows as chips below instead, on screens with room. */}
        {fields.filter(f => f.type === 'select' && !f.quick).map(f => (
          <label key={f.key} className={`${chip} cursor-pointer max-md:hidden`}>
            <span className="text-base-content/50">{f.label}</span>
            <select
              value={valueOf(f, values)}
              onChange={e => onChange(f, e.target.value)}
              aria-label={f.label}
              className="bg-transparent outline-none cursor-pointer max-w-36"
            >
              {f.options.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
            </select>
          </label>
        ))}
        {fields.filter(f => f.type === 'select' && valueOf(f, values) !== f.default).map(f => (
          <button
            key={`${f.key}-set`}
            onClick={() => onChange(f, f.default)}
            aria-label={`Remove ${f.label}: ${optionLabel(f, valueOf(f, values))}`}
            className={`${chip} bg-base-300 border-transparent md:hidden`}
          >
            {optionLabel(f, valueOf(f, values))} <span aria-hidden="true">✕</span>
          </button>
        ))}
        {fields.filter(f => f.type !== 'select').flatMap(f => {
          const pills = summaries(f, valueOf(f, values))
          if (!pills.length || valueOf(f, values) === f.default) {
            if (f.quick) return []
            return [
              <button key={f.key} onClick={openSheet} className={`${chip} text-base-content/70 max-md:hidden`}>
                {f.label} <span aria-hidden="true">▾</span>
              </button>,
            ]
          }
          return pills.map(p => (
            <button
              key={`${f.key}-${p.label}`}
              onClick={() => onChange(f, p.without)}
              aria-label={`Remove ${p.label}`}
              className={`${chip} bg-base-300 border-transparent ${f.quick ? 'md:hidden' : ''}`}
            >
              {p.label} <span aria-hidden="true">✕</span>
            </button>
          ))
        })}
      </div>
      {fields.filter(f => f.quick).map(f => (
        <div key={f.key} className="hidden md:block" role="group" aria-label={f.label}>
          <FieldControl field={f} value={valueOf(f, values)} onChange={v => onChange(f, v)} compact />
        </div>
      ))}
      {open && (
        <FiltersSheet
          fields={fields}
          values={values}
          onChange={onChange}
          onClear={onClear}
          onClose={() => setOpen(false)}
        />
      )}
    </>
  )
}

function FiltersSheet({ fields, values, onChange, onClear, onClose }: Props & { onClose: () => void }) {
  useModalBack(true, onClose)
  return (
    <ResponsiveModal onClose={onClose} boxClassName="sm:max-w-xl flex flex-col gap-5">
      <h3 className="text-lg font-semibold">Filters</h3>
      {fields.map(f => (
        <fieldset key={f.key} className="flex flex-col gap-2">
          <legend className="text-xs font-semibold uppercase tracking-wide text-base-content/50 mb-2">
            {f.label}
          </legend>
          <FieldControl field={f} value={valueOf(f, values)} onChange={v => onChange(f, v)} />
        </fieldset>
      ))}
      <div className="grid grid-cols-3 gap-3 pt-1">
        <button onClick={onClear} className="btn btn-ghost border-base-300">Clear</button>
        <button onClick={onClose} className="btn btn-primary col-span-2">Done</button>
      </div>
    </ResponsiveModal>
  )
}

/** One end of a range. What is typed stays as typed until the field is left. */
function RangeBound({ label, bound, field, value, onChange }: {
  label: string
  bound: 0 | 1
  field: FilterField
  value: string
  onChange: (v: string) => void
}) {
  const [draft, setDraft] = useState<string | null>(null)
  const apply = (text: string, done: boolean) => {
    const next = typedRange(field, value, bound, text, done)
    if (next !== null && next !== value) onChange(next)
  }
  return (
    <label className="flex items-center gap-2 text-sm text-base-content/70">
      {label}
      <input
        type="number"
        min={field.min}
        max={field.max}
        step={field.step}
        value={draft ?? rangeOf(field, value)[bound]}
        onChange={e => { setDraft(e.target.value); apply(e.target.value, false) }}
        onBlur={() => { if (draft !== null) apply(draft, true); setDraft(null) }}
        onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur() }}
        className="input input-bordered input-sm w-24"
      />
    </label>
  )
}

function FieldControl({ field, value, onChange, compact = false }: {
  field: FilterField
  value: string
  onChange: (v: string) => void
  /** Smaller chips, for a row on the page rather than the sheet. */
  compact?: boolean
}) {
  const option = (active: boolean) =>
    `badge ${compact ? '' : 'badge-lg'} cursor-pointer transition-colors ${active ? 'badge-primary' : 'badge-ghost hover:badge-outline'}`

  if (field.type === 'range') {
    return (
      <div className="flex flex-wrap gap-4">
        <RangeBound label="From" bound={0} field={field} value={value} onChange={onChange} />
        <RangeBound label="To" bound={1} field={field} value={value} onChange={onChange} />
      </div>
    )
  }

  if (field.type === 'multi') {
    const picked = value.split(',').filter(Boolean)
    const full = field.max_selected > 0 && picked.length >= field.max_selected
    return (
      <div className="flex flex-wrap gap-1.5">
        {field.options.map(o => {
          const on = picked.includes(o.value)
          return (
            <button
              key={o.value}
              onClick={() => onChange(on ? picked.filter(p => p !== o.value).join(',') : [...picked, o.value].join(','))}
              aria-pressed={on}
              disabled={!on && full}
              className={`${option(on)} disabled:opacity-40 disabled:cursor-not-allowed`}
            >
              {o.label}
            </button>
          )
        })}
        {field.max_selected > 0 && (
          <p className="w-full text-xs text-base-content/40">Up to {field.max_selected} at once.</p>
        )}
      </div>
    )
  }

  // A short choice reads at a glance as chips; a long one (years) is a picker,
  // unless it is the one people reach for most.
  if (field.options.length <= 6 || field.quick) {
    return (
      <div className={`flex flex-wrap ${compact ? 'gap-1' : 'gap-1.5'}`} role="radiogroup" aria-label={field.label}>
        {field.options.map(o => (
          <button
            key={o.value}
            role="radio"
            aria-checked={o.value === value}
            onClick={() => onChange(o.value)}
            className={option(o.value === value)}
          >
            {o.label}
          </button>
        ))}
      </div>
    )
  }
  return (
    <select value={value} onChange={e => onChange(e.target.value)} aria-label={field.label} className="select select-bordered select-sm w-full sm:w-60">
      {field.options.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
    </select>
  )
}
