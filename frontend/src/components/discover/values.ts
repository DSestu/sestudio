import type { CatalogValues, FilterField } from '../../api'

export function rangeOf(field: FilterField, value: string): [number, number] {
  const [lo, hi] = value.split(',').map(Number)
  return [Number.isFinite(lo) ? lo : field.min, Number.isFinite(hi) ? hi : field.max]
}

/**
 * The range once `text` is typed into one bound (0 = From, 1 = To), or null
 * while it can't be applied. Mid-typing, "19" is on its way to "1995" and the
 * "1" of "10" would drag the other bound down, so only a number that fits as it
 * stands counts. Once `done`, it is clamped and pushes the other bound along.
 */
export function typedRange(field: FilterField, value: string, bound: 0 | 1, text: string, done: boolean): string | null {
  const n = Math.round(Number(text))
  if (text.trim() === '' || !Number.isFinite(n)) return null
  const next = rangeOf(field, value)
  next[bound] = done ? Math.max(field.min, Math.min(field.max, n)) : n
  if (done) next[1 - bound] = bound === 0 ? Math.max(next[0], next[1]) : Math.min(next[0], next[1])
  else if (n < field.min || n > field.max || next[0] > next[1]) return null
  return next.join(',')
}

/** A field's current value: the URL's when set, else the catalogue's default. */
export function valueOf(field: FilterField, values: CatalogValues): string {
  return values[field.key] ?? field.default
}

/** The values with one field changed; a default value is dropped, so the URL
 *  only ever carries what the user actually chose. */
export function withValue(values: CatalogValues, field: FilterField, value: string): CatalogValues {
  const next = { ...values }
  if (value === field.default) delete next[field.key]
  else next[field.key] = value
  return next
}

/** The bounds one end of a range is left at when it is open. */
export function openBound(field: FilterField, bound: 0 | 1): number {
  return bound === 0 ? field.min : field.max
}

const picked = (value: string) => value.split(',').filter(Boolean)

/** How one value of a field reads: its option's name, or the range typed. */
export function labelOf(field: FilterField, value: string): string {
  const named = field.options.find(o => o.value === value)?.label
  if (named !== undefined || field.type !== 'range') return named ?? value
  const [lo, hi] = rangeOf(field, value)
  if (lo > field.min && hi < field.max) return lo === hi ? String(lo) : `${lo}–${hi}`
  return lo > field.min ? `≥ ${lo}` : `≤ ${hi}`
}

/** One set filter, as its own pill: a multi has one per value. */
export interface SetValue {
  field: FilterField
  value: string
  /** Reads on its own: "1990s", "Thriller", "Score 7+". */
  label: string
  /** The field's value once this one is removed. */
  without: string
}

/** The fields drawn as filters of their own, unlike the first row's, the
 *  presets and the ones drawn inside another. */
export function plainFields(fields: FilterField[]): FilterField[] {
  return fields.filter(f => !f.lead && !f.modifies && f.type !== 'preset')
}

/** What is set, in the order the catalogue lists its fields. */
export function setValues(fields: FilterField[], values: CatalogValues): SetValue[] {
  return plainFields(fields).flatMap(field => {
    const value = valueOf(field, values)
    if (value === field.default) return []
    if (field.type === 'multi') {
      return picked(value).map(v => ({
        field, value: v, label: labelOf(field, v), without: picked(value).filter(p => p !== v).join(','),
      }))
    }
    const label = labelOf(field, value)
    // "Airing" and "1990s" say what they are; "7+" needs its field.
    const alone = /^\d{4}|[a-z]{2}/i.test(label)
    return [{ field, value, label: alone ? label : `${field.label} ${label}`, without: field.default }]
  })
}

/** A field's value once *option* is tapped: a multi adds or drops it, a single
 *  choice takes it, or goes back to its default when it was already picked. */
export function toggled(field: FilterField, value: string, option: string): string {
  if (field.type !== 'multi') return value === option ? field.default : option
  const on = picked(value)
  return (on.includes(option) ? on.filter(v => v !== option) : [...on, option]).join(',')
}

/** Whether *option* is picked, in a multi or a single choice. */
export function isOn(field: FilterField, value: string, option: string): boolean {
  return field.type === 'multi' ? picked(value).includes(option) : value === option
}

/** A preset is on while every filter it sets is exactly that. */
export function presetOn(preset: FilterField, fields: FilterField[], values: CatalogValues): boolean {
  return Object.entries(preset.sets).every(([k, v]) => {
    const f = fields.find(x => x.key === k)
    return f !== undefined && valueOf(f, values) === v
  })
}

/** The values once a preset is tapped: it sets its filters, or removes them. */
export function togglePreset(preset: FilterField, fields: FilterField[], values: CatalogValues): CatalogValues {
  const on = presetOn(preset, fields, values)
  return fields.reduce(
    (next, f) => (f.key in preset.sets ? withValue(next, f, on ? f.default : preset.sets[f.key]) : next),
    values,
  )
}

/** The options to show first and how many wait behind "more". One that is
 *  picked always shows. */
export function folded(field: FilterField, value: string): { shown: FilterField['options']; more: number } {
  const first = field.common.length ? field.common : field.options.length > 12 ? field.options.slice(0, 8).map(o => o.value) : []
  if (!first.length) return { shown: field.options, more: 0 }
  const shown = field.options.filter(o => first.includes(o.value) || isOn(field, value, o.value))
  return { shown, more: field.options.length - shown.length }
}

/** A quick field's chips on the row: what is picked, then the common ones, up
 *  to seven in all (or every picked one). */
export function quickOptions(field: FilterField, value: string): FilterField['options'] {
  const choices = field.options.filter(o => o.value !== field.default || field.type === 'multi')
  const on = choices.filter(o => isOn(field, value, o.value))
  const rest = (field.common.length ? field.common.flatMap(v => choices.find(o => o.value === v) ?? []) : choices)
    .filter(o => !on.includes(o))
  return [...on, ...rest.slice(0, Math.max(0, 7 - on.length))]
}

/** The values the catalogue still offers: a genre of the other kind, a filter
 *  left over from another catalogue or from an old link is dropped. */
export function offered(fields: FilterField[], values: CatalogValues): CatalogValues {
  const next: CatalogValues = {}
  for (const f of fields) {
    const v = values[f.key]
    if (v === undefined || f.type === 'preset') continue
    const has = (x: string) => f.options.some(o => o.value === x)
    if (f.type === 'multi') {
      const kept = picked(v).filter(has).join(',')
      if (kept) next[f.key] = kept
    } else if (f.type === 'range' || has(v)) next[f.key] = v
  }
  return next
}

/** What a field's button says after its name, "" while nothing is set. */
export function shownValue(field: FilterField, values: CatalogValues): string {
  const value = valueOf(field, values)
  return value === field.default && field.lead !== 'menu' ? '' : labelOf(field, value)
}

/** The values that leave the shelves in view: the ones that have their own. */
export function landingValues(fields: FilterField[], values: CatalogValues): CatalogValues {
  return Object.fromEntries(Object.entries(values).filter(([k]) => fields.some(f => f.shelves && f.key === k)))
}

/** The select saying how a multi's picked values combine, and its two ways as
 *  they read: "any genre", "all genres". */
export function matchOf(fields: FilterField[]): { field: FilterField; ways: { value: string; label: string }[] } | null {
  const field = fields.find(f => f.modifies)
  const multi = fields.find(f => f.key === field?.modifies)
  if (!field || !multi) return null
  const plural = multi.label.toLowerCase()
  return {
    field,
    ways: field.options.map(o => ({ value: o.value, label: o.value === 'any' ? `any ${plural.replace(/s$/, '')}` : `${o.value} ${plural}` })),
  }
}

/** One change that may bring titles back to an empty list. */
export interface WayOut {
  /** What to do, then to what: "Remove" "1980s". */
  verb: string
  label: string
  values: CatalogValues
}

/** The ways out of an empty list to try: a match on any first, then each set
 *  filter less. */
export function waysOut(fields: FilterField[], values: CatalogValues): WayOut[] {
  const match = matchOf(fields)
  const loosen = match && valueOf(match.field, values) !== match.field.default
    ? [{
        verb: 'Match',
        label: `${match.ways.find(w => w.value === match.field.default)?.label}, not all`,
        values: withValue(values, match.field, match.field.default),
      }]
    : []
  return [
    ...loosen,
    ...setValues(fields, values).map(s => ({ verb: 'Remove', label: s.label, values: withValue(values, s.field, s.without) })),
  ]
}
