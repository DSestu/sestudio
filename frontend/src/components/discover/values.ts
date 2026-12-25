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
