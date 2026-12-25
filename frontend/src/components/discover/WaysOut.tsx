import { useEffect, useState } from 'react'
import { discoverCatalog, type CatalogValues, type FilterField } from '../../api'
import { waysOut, type WayOut } from './values'

const MAX_WAYS = 4

/**
 * Under an empty list: each single change that would bring titles back, with
 * how many, so nobody has to guess which filter emptied it. Asked for only
 * here, one request per set filter.
 */
export default function WaysOut({ catalogId, fields, values, count, onChange, onClear }: {
  catalogId: string
  fields: FilterField[]
  values: CatalogValues
  /** "0 films". */
  count: string
  onChange: (next: CatalogValues) => void
  onClear: () => void
}) {
  // What was asked is read once: the parent remounts this for another list.
  const [ways] = useState(() => waysOut(fields, values))
  const [found, setFound] = useState<(WayOut & { count: string })[] | null>(null)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    let cancelled = false
    void Promise.allSettled(ways.map(w => discoverCatalog(catalogId, w.values, 1))).then(answers => {
      if (cancelled) return
      setFailed(answers.some(a => a.status === 'rejected'))
      setFound(
        answers
          .flatMap((a, i) => (a.status === 'fulfilled' && a.value.total
            ? [{ ...ways[i], count: a.value.total_label ?? '', total: a.value.total }]
            : []))
          // Loosening the match comes first, then the most titles.
          .sort((a, b) => Number(b.verb === 'Match') - Number(a.verb === 'Match') || b.total - a.total)
          .slice(0, MAX_WAYS),
      )
    })
    return () => { cancelled = true }
  }, [catalogId, ways])

  return (
    <div className="flex flex-col items-center gap-3 py-10 text-center">
      <h2 className="text-lg font-semibold">{count.replace(/^0 /, 'No ')} match all of these</h2>
      {found === null ? (
        <p className="text-sm text-base-content/70">Looking for a filter to change…</p>
      ) : found.length > 0 ? (
        <>
          <p className="text-sm text-base-content/70">Change one thing to get results back:</p>
          <ul className="flex w-full max-w-sm flex-col gap-2">
            {found.map(w => (
              <li key={w.verb + w.label}>
                <button
                  type="button"
                  onClick={() => onChange(w.values)}
                  className="flex min-h-11 w-full items-center gap-3 rounded-box border border-base-300 bg-base-200 px-4 py-2 text-left text-sm transition-colors hover:bg-base-300"
                >
                  <span>{w.verb} <b className="font-semibold">{w.label}</b></span>
                  <span className="ml-auto shrink-0 text-base-content/70">{w.count}</span>
                </button>
              </li>
            ))}
          </ul>
        </>
      ) : !failed && ways.length > 0 && (
        <p className="text-sm text-base-content/70">Removing one filter is not enough.</p>
      )}
      <button type="button" onClick={onClear} className="btn btn-ghost btn-sm max-md:h-11">Clear all filters</button>
    </div>
  )
}
