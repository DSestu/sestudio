import { useState } from 'react'
import type { CatalogValues, FilterField } from '../../api'
import { folded, isOn, openBound, rangeOf, toggled, typedRange, valueOf, withValue } from './values'

const chipShape = (touch: boolean) => (touch ? 'h-11 px-4' : 'h-8 px-3.5')

/** One choice, as a pill: filled while picked. *touch* is the phone's size. */
export function Chip({ on, touch, onClick, disabled, children }: {
  on: boolean
  touch: boolean
  onClick: () => void
  disabled?: boolean
  children: React.ReactNode
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={on}
      disabled={disabled}
      className={`inline-flex items-center gap-1.5 shrink-0 rounded-full text-sm whitespace-nowrap transition-colors disabled:opacity-40 disabled:cursor-not-allowed ${chipShape(touch)} ${
        on ? 'bg-primary text-primary-content' : 'bg-base-300/70 text-base-content/90 hover:bg-base-300'
      }`}
    >
      {children}
    </button>
  )
}

/** Every option side by side, one of them on. */
export function Segmented({ field, value, onChange, touch }: {
  field: FilterField
  value: string
  onChange: (v: string) => void
  touch: boolean
}) {
  return (
    <div role="group" aria-label={field.label} className="inline-flex shrink-0 rounded-full border border-base-300 bg-base-200 p-0.5">
      {field.options.map(o => {
        const on = o.value === value
        return (
          <button
            key={o.value}
            type="button"
            aria-pressed={on}
            onClick={() => onChange(o.value)}
            className={`rounded-full text-sm whitespace-nowrap transition-colors ${touch ? `h-11 ${field.options.length > 3 ? 'px-3' : 'px-4'}` : 'h-8 px-3.5'} ${
              on ? 'bg-primary text-primary-content' : 'text-base-content/80 hover:text-base-content'
            }`}
          >
            {o.label}
          </button>
        )
      })}
    </div>
  )
}

/** One end of a range, empty while open. What is typed stays as typed until the
 *  field is left. */
function RangeBound({ label, bound, field, value, onChange, touch }: {
  label: string
  bound: 0 | 1
  field: FilterField
  value: string
  onChange: (v: string) => void
  touch: boolean
}) {
  const [draft, setDraft] = useState<string | null>(null)
  const open = openBound(field, bound)
  const range = rangeOf(field, value)
  const apply = (text: string, done: boolean) => {
    // Emptied and left: open again.
    const next = done && text.trim() === ''
      ? (bound === 0 ? [open, range[1]] : [range[0], open]).join(',')
      : typedRange(field, value, bound, text, done)
    if (next !== null && next !== value) onChange(next)
  }
  return (
    <label className="flex items-center gap-2 text-sm text-base-content/70">
      {label}
      <input
        type="number"
        inputMode="numeric"
        min={field.min}
        max={field.max}
        step={field.step}
        placeholder={field.max > 999 ? 'year' : String(open)}
        value={draft ?? (range[bound] === open ? '' : range[bound])}
        onChange={e => { setDraft(e.target.value); apply(e.target.value, false) }}
        onBlur={() => { if (draft !== null) apply(draft, true); setDraft(null) }}
        onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur() }}
        className={`input input-bordered w-20 text-base-content ${touch ? 'h-11' : 'input-sm h-8'}`}
      />
    </label>
  )
}

interface Props {
  field: FilterField
  /** All of the catalogue's, for the ones drawn inside this field. */
  fields: FilterField[]
  values: CatalogValues
  onChange: (next: CatalogValues) => void
  /** Phone sizes: every target at least 44px. */
  touch: boolean
  /** Keep the long tail of the choices behind "more". */
  fold: boolean
  /** A single choice was just made: nothing left to do here. */
  onPicked?: () => void
}

/** A field's choices, without its name: chips, a list for the longer menus, or
 *  named periods over a From and a To. */
export default function FieldControl({ field, fields, values, onChange, touch, fold, onPicked }: Props) {
  const [unfolded, setUnfolded] = useState(false)
  const value = valueOf(field, values)
  const { shown, more } = fold && !unfolded ? folded(field, value) : { shown: field.options, more: 0 }
  const set = (v: string) => onChange(withValue(values, field, v))
  const pick = (option: string) => {
    set(field.type === 'select' ? option : toggled(field, value, option))
    if (field.type !== 'multi') onPicked?.()
  }
  const joins = fields.filter(f => f.modifies === field.key)
  const hint = field.hint && <p className="text-xs text-base-content/65">{field.hint}</p>

  if (field.type === 'select' && (field.lead === 'menu' || (!touch && !field.quick && field.options.length > 6))) {
    return (
      <div className="flex flex-col gap-2">
        <div role="group" aria-label={field.label} className="flex flex-col -mx-1.5">
          {shown.map(o => {
            const on = o.value === value
            return (
              <button
                key={o.value}
                type="button"
                aria-pressed={on}
                onClick={() => pick(o.value)}
                className={`flex items-center gap-3 rounded-lg px-2.5 text-sm text-left transition-colors ${touch ? 'h-12' : 'h-9'} ${on ? 'bg-primary/25' : 'hover:bg-base-300/70'}`}
              >
                <span className="flex-1">{o.label}</span>
                {o.hint && <span className="text-xs text-base-content/65">{o.hint}</span>}
                {on && <Icon d="M5 13l4 4L19 7" />}
              </button>
            )
          })}
          {more > 0 && (
            <button type="button" onClick={() => setUnfolded(true)} className={`rounded-lg px-2.5 text-sm text-left text-primary hover:bg-base-300/70 ${touch ? 'h-12' : 'h-9'}`}>
              {more} more
            </button>
          )}
        </div>
        {hint}
      </div>
    )
  }

  const full = field.max_selected > 0 && value.split(',').filter(Boolean).length >= field.max_selected
  // The recent periods, counted back from today, then the fixed ones.
  const groups = [shown.filter(o => o.value.startsWith('last:')), shown.filter(o => !o.value.startsWith('last:'))].filter(g => g.length)
  return (
    <div className="flex flex-col gap-3">
      {groups.map((group, i) => (
        <div key={group[0].value} role="group" aria-label={field.label} className={`flex flex-wrap ${touch ? 'gap-2' : 'gap-1.5'} ${i > 0 ? 'border-t border-base-300 pt-3' : ''}`}>
          {group.map(o => {
            const on = isOn(field, value, o.value)
            return <Chip key={o.value} on={on} touch={touch} disabled={!on && full} onClick={() => pick(o.value)}>{o.label}</Chip>
          })}
          {i === groups.length - 1 && more > 0 && (
            <button type="button" onClick={() => setUnfolded(true)} className={`rounded-full border border-base-300 text-sm text-base-content/90 ${chipShape(touch)}`}>
              {more} more
            </button>
          )}
        </div>
      ))}
      {field.type === 'range' && (
        <div className="flex flex-wrap gap-4">
          <RangeBound label="From" bound={0} field={field} value={value} onChange={set} touch={touch} />
          <RangeBound label="To" bound={1} field={field} value={value} onChange={set} touch={touch} />
        </div>
      )}
      {joins.map(j => (
        <div key={j.key}>
          <Segmented field={j} value={valueOf(j, values)} onChange={v => onChange(withValue(values, j, v))} touch={touch} />
        </div>
      ))}
      {field.max_selected > 0 && <p className="text-xs text-base-content/65">Up to {field.max_selected} at once.</p>}
      {hint}
    </div>
  )
}

export function Icon({ d, className = 'w-3.5 h-3.5' }: { d: string; className?: string }) {
  return (
    <svg className={`${className} shrink-0`} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden="true">
      <path strokeLinecap="round" strokeLinejoin="round" d={d} />
    </svg>
  )
}
