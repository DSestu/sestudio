import { useCallback, useId, useRef, useState } from 'react'
import type { CatalogValues, FilterField } from '../../api'
import ResponsiveModal from '../ResponsiveModal'
import Popover from '../watch/Popover'
import { useModalBack } from '../../useModalBack'
import FieldControl, { Chip, Icon, Segmented } from './FieldControl'
import { isOn, plainFields, presetOn, quickOptions, setValues, shownValue, toggled, togglePreset, valueOf, withValue } from './values'

interface Props {
  fields: FilterField[]
  values: CatalogValues
  onChange: (next: CatalogValues) => void
  onClear: () => void
  /** The list as counted now ("561 films"), "" while it isn't known. */
  count: string
  /** A sheet is about to open, on a history entry of its own. */
  onOpenSheet: () => void
}

const DOWN = 'M6 9l6 6 6-6'
const CROSS = 'M18 6 6 18M6 6l12 12'
const STAR = 'M12 3.5l2.6 5.3 5.9.9-4.3 4.1 1 5.8L12 16.9l-5.2 2.7 1-5.8L3.5 9.7l5.9-.9z'

const plural = (label: string) => label.toLowerCase().replace(/s?$/, 's')

/**
 * A catalogue's filters, drawn from the fields it declares: each one opens its
 * own menu on desktop, its own sheet on a phone, and is removed from where it
 * shows. The phone also has one sheet with all of them.
 */
export default function CatalogFilters(props: Props) {
  return (
    <>
      <DesktopFilters {...props} />
      <PhoneFilters {...props} />
    </>
  )
}

function DesktopFilters({ fields, values, onChange }: Props) {
  const own = plainFields(fields).filter(f => !f.quick)
  const presets = fields.filter(f => f.type === 'preset')
  return (
    <div className="hidden md:flex flex-col gap-2.5" role="group" aria-label="Filters">
      <div className="flex flex-wrap items-center gap-2">
        {fields.filter(f => f.lead).map(f =>
          f.lead === 'switch'
            ? <Segmented key={f.key} field={f} value={valueOf(f, values)} onChange={v => onChange(withValue(values, f, v))} touch={false} />
            : <FilterMenu key={f.key} field={f} fields={fields} values={values} onChange={onChange} />,
        )}
        {own.map(f => <FilterMenu key={f.key} field={f} fields={fields} values={values} onChange={onChange} />)}
      </div>
      {fields.filter(f => f.quick).map((f, i) => {
        const value = valueOf(f, values)
        const shown = quickOptions(f, value)
        return (
          <div key={f.key} className="flex flex-wrap items-center gap-1.5" role="group" aria-label={f.label}>
            {i === 0 && presets.map(p => <PresetChip key={p.key} preset={p} fields={fields} values={values} onChange={onChange} touch={false} />)}
            {shown.map(o => (
              <Chip
                key={o.value}
                on={isOn(f, value, o.value)}
                touch={false}
                disabled={f.max_selected > 0 && !isOn(f, value, o.value) && value.split(',').filter(Boolean).length >= f.max_selected}
                onClick={() => onChange(withValue(values, f, toggled(f, value, o.value)))}
              >
                {o.label}
              </Chip>
            ))}
            {shown.length < f.options.length && (
              <FilterMenu field={f} fields={fields} values={values} onChange={onChange} name={`More ${plural(f.label)}`} />
            )}
          </div>
        )
      })}
    </div>
  )
}

function PresetChip({ preset, fields, values, onChange, touch }: {
  preset: FilterField
  fields: FilterField[]
  values: CatalogValues
  onChange: (next: CatalogValues) => void
  touch: boolean
}) {
  const on = presetOn(preset, fields, values)
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={() => onChange(togglePreset(preset, fields, values))}
      className={`inline-flex items-center gap-1.5 shrink-0 rounded-full border text-sm whitespace-nowrap transition-colors ${touch ? 'h-11 px-4' : 'h-8 px-3.5'} ${
        on ? 'bg-primary border-primary text-primary-content' : 'border-primary/50 bg-primary/15 text-primary hover:bg-primary/25'
      }`}
    >
      <Icon d={STAR} className="w-4 h-4" />
      {preset.label}
    </button>
  )
}

/** A filter as a button: its name, then its value and a ✕ once it is set. */
function FilterButton({ label, value, set, open, touch, onOpen, onRemove, removeLabel, buttonRef, controls }: {
  /** Dimmed before the value, as the whole label while there is none. */
  label: string
  value: string
  set: boolean
  open: boolean
  touch: boolean
  onOpen: () => void
  onRemove?: () => void
  removeLabel?: string
  buttonRef?: React.RefObject<HTMLButtonElement | null>
  controls?: string
}) {
  // On the buttons, not the frame: its border would eat into the 44px.
  const tall = touch ? 'h-11' : 'h-8.5'
  return (
    <span
      className={`inline-flex items-stretch shrink-0 rounded-full border text-sm whitespace-nowrap ${
        set ? 'border-primary/60 bg-primary/20' : 'border-base-300 hover:bg-base-200'
      } ${open ? 'ring-2 ring-primary' : ''}`}
    >
      <button
        ref={buttonRef}
        type="button"
        onClick={onOpen}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={open ? controls : undefined}
        className={`inline-flex items-center gap-1.5 ${tall} pl-4 ${set && onRemove ? 'pr-2' : 'pr-3.5'} rounded-full`}
      >
        {label && <span className={value ? 'text-base-content/70' : ''}>{label}</span>}
        {value && <span>{value}</span>}
        <Icon d={DOWN} />
      </button>
      {set && onRemove && (
        <button
          type="button"
          onClick={onRemove}
          aria-label={removeLabel}
          className={`grid place-items-center rounded-r-full border-l border-primary/40 hover:bg-primary/20 ${touch ? 'w-11' : 'w-8'}`}
        >
          <Icon d={CROSS} className="w-3 h-3" />
        </button>
      )}
    </span>
  )
}

function FilterMenu({ field, fields, values, onChange, name }: {
  field: FilterField
  fields: FilterField[]
  values: CatalogValues
  onChange: (next: CatalogValues) => void
  /** Instead of the field's name and value, for the rest of a quick field. */
  name?: string
}) {
  const [open, setOpen] = useState(false)
  const anchor = useRef<HTMLDivElement>(null)
  const button = useRef<HTMLButtonElement>(null)
  const id = useId()
  const close = useCallback(() => setOpen(false), [])
  const value = name ? '' : shownValue(field, values)
  const set = !name && !field.lead && value !== ''
  return (
    <div ref={anchor} className="inline-flex">
      <FilterButton
        label={name ?? field.label}
        value={value}
        set={set}
        open={open}
        touch={false}
        onOpen={() => setOpen(o => !o)}
        onRemove={() => { onChange(withValue(values, field, field.default)); setOpen(false); button.current?.focus() }}
        removeLabel={`Remove ${field.label}: ${value}`}
        buttonRef={button}
        controls={id}
      />
      <Popover
        open={open}
        onClose={close}
        anchor={anchor}
        own
        label={name ?? field.label}
        id={id}
        className={`p-3.5 ${field.type === 'select' && (field.lead || field.options.length > 6) ? 'w-64' : field.quick ? 'w-104' : 'w-80'}`}
      >
        <h3 className="mb-2.5 text-sm font-semibold">{name ?? field.label}</h3>
        <FieldControl
          field={field}
          fields={fields}
          values={values}
          onChange={onChange}
          touch={false}
          fold={field.type === 'select' && field.common.length > 0}
          onPicked={close}
        />
      </Popover>
    </div>
  )
}

function PhoneFilters({ fields, values, onChange, onClear, count, onOpenSheet }: Props) {
  // The sheet that is open: every filter, or one field's.
  const [sheet, setSheet] = useState<'all' | FilterField['key'] | null>(null)
  const open = (what: string) => { onOpenSheet(); setSheet(what) }
  const set = setValues(fields, values)
  const single = fields.find(f => f.key === sheet)
  const close = useCallback(() => setSheet(null), [])

  return (
    <div className="md:hidden flex flex-col gap-2.5" role="group" aria-label="Filters">
      <div className="flex items-center justify-between gap-2 overflow-x-auto no-scrollbar mx-[calc(-1*var(--gutter))] px-(--gutter) p-0.5">
        {fields.filter(f => f.lead).map(f =>
          f.lead === 'switch' ? (
            <Segmented key={f.key} field={f} value={valueOf(f, values)} onChange={v => onChange(withValue(values, f, v))} touch />
          ) : (
            <FilterButton key={f.key} label={f.label} value={shownValue(f, values)} set={false} open={sheet === f.key} touch onOpen={() => open(f.key)} />
          ),
        )}
      </div>
      <div className="flex items-center gap-2 overflow-x-auto no-scrollbar mx-[calc(-1*var(--gutter))] px-(--gutter) p-0.5">
        <button
          type="button"
          onClick={() => open('all')}
          aria-haspopup="dialog"
          aria-expanded={sheet === 'all'}
          className="inline-flex items-center gap-1.5 shrink-0 h-11 px-4 rounded-full border border-primary/50 bg-primary/15 text-primary text-sm"
        >
          <Icon d="M3 6h18M6 12h12M10 18h4" className="w-4 h-4" />
          Filters
          {set.length > 0 && <span className="badge badge-primary badge-sm tabular-nums">{set.length}</span>}
        </button>
        {fields.filter(f => f.type === 'preset').map(p => (
          <PresetChip key={p.key} preset={p} fields={fields} values={values} onChange={onChange} touch />
        ))}
        {set.map(s => (
          <FilterButton
            key={`${s.field.key}-${s.value}`}
            label=""
            value={s.label}
            set
            open={sheet === s.field.key}
            touch
            onOpen={() => open(s.field.key)}
            onRemove={() => onChange(withValue(values, s.field, s.without))}
            removeLabel={`Remove ${s.label}`}
          />
        ))}
        {fields.filter(f => f.quick).flatMap(f => {
          const value = valueOf(f, values)
          return quickOptions(f, value).filter(o => !isOn(f, value, o.value)).map(o => (
            <Chip key={`${f.key}-${o.value}`} on={false} touch onClick={() => onChange(withValue(values, f, toggled(f, value, o.value)))}>
              {o.label}
            </Chip>
          ))
        })}
      </div>
      {sheet !== null && (
        <FiltersSheet
          title={single ? single.label : 'Filters'}
          shown={single ? [single] : plainFields(fields)}
          alone={single !== undefined}
          fields={fields}
          values={values}
          onChange={onChange}
          count={count}
          onClose={close}
          onReset={single
            ? !single.lead && valueOf(single, values) !== single.default
              ? () => onChange(withValue(values, single, single.default))
              : undefined
            : set.length > 0 ? onClear : undefined}
        />
      )}
    </div>
  )
}

function FiltersSheet({ title, shown, alone, fields, values, onChange, count, onClose, onReset }: {
  title: string
  shown: FilterField[]
  /** One field's own sheet: its choices in full, under its name as the title. */
  alone: boolean
  fields: FilterField[]
  values: CatalogValues
  onChange: (next: CatalogValues) => void
  count: string
  onClose: () => void
  /** Clear all, or Remove for a single field; absent while there is nothing to. */
  onReset?: () => void
}) {
  useModalBack(true, onClose)
  return (
    <ResponsiveModal onClose={onClose} boxClassName="p-0 flex flex-col max-h-[85dvh] overflow-hidden sm:max-w-lg">
      <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-4 pt-3 pb-4">
        <span aria-hidden="true" className="block mx-auto mb-3 w-9 h-1 rounded-full bg-base-content/25" />
        <h2 className={alone ? 'mb-3 font-semibold tracking-tight' : 'sr-only'}>{title}</h2>
        <div className="flex flex-col gap-6">
          {shown.map(f => (
            <section key={f.key} aria-label={f.label}>
              {!alone && <h3 className="mb-2.5 text-sm font-semibold">{f.label}</h3>}
              <FieldControl field={f} fields={fields} values={values} onChange={onChange} touch fold={!alone} onPicked={f.lead ? onClose : undefined} />
            </section>
          ))}
        </div>
      </div>
      <div className="flex gap-3 border-t border-base-300 p-4">
        {onReset && (
          <button type="button" onClick={onReset} className="btn h-11 btn-ghost border-base-300">
            {alone ? 'Remove' : 'Clear all'}
          </button>
        )}
        <button type="button" onClick={onClose} className="btn h-11 btn-primary flex-1">
          {count ? `Show ${count}` : 'Done'}
        </button>
      </div>
    </ResponsiveModal>
  )
}
