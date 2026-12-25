import type { CatalogCard, CatalogValues, FilterField, Shelf } from '../../api'

export interface Fetched {
  /** The values these cards belong to — stale results are never shown. */
  key: string
  cards: CatalogCard[]
  page: number
  hasMore: boolean
  note: string
  count: string
}

/** Where someone was in a catalogue when they opened a title. */
interface Place {
  values: CatalogValues
  schema: { key: string; fields: FilterField[] } | null
  shelves: { key: string; rows: Shelf[] } | null
  fetched: Fetched | null
  /** How far down the page, and how far along each row. */
  top: number
  rows: number[]
}

const KEPT = 10
const places = new Map<number, Place>()

const rowsIn = (panel: HTMLElement) => [...panel.querySelectorAll('.overflow-x-auto')]

/** Keep this place for the Back button: in memory, under an id only this
 *  history entry carries, so another visit starts at the top. */
export function keepPlace(panel: HTMLElement, place: Omit<Place, 'top' | 'rows'>) {
  // The clock, not a counter: after a reload the entry's old id finds nothing.
  const id = Date.now()
  places.set(id, { ...place, top: window.scrollY, rows: rowsIn(panel).map(r => r.scrollLeft) })
  if (places.size > KEPT) places.delete(places.keys().next().value!)
  history.replaceState({ ...history.state, discover: id }, '')
}

/** The place kept on the current history entry, if any. */
export function placeHere(): Place | undefined {
  return places.get(history.state?.discover)
}

export function goToPlace(panel: HTMLElement, place: Place) {
  rowsIn(panel).forEach((r, i) => { r.scrollLeft = place.rows[i] ?? 0 })
  window.scrollTo(0, place.top)
}
