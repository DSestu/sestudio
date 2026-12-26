import { useEffect, useState, type CSSProperties, type ReactNode } from 'react'
import { findSaid, type FoundSaid } from '../../../api'
import { clock } from '../../../browsePath'
import { markIn, said, titleOf, VOICES, type Tongue } from '../../../listen'
import { count } from '../../../mediaItems'
import { colourOf } from './draw'

/** Where something is said in a folder (docs/SPEC-media-listen.md §9). */
export default function Found({ storage, folder, q, hear, onGo, prepare }: {
  storage: string
  folder: string
  q: string
  /** The language to show a line in, when it was found in both. */
  hear: Tongue
  onGo: (path: string, at: number) => void
  /** Offered under what was found while files are left to read. */
  prepare: ReactNode
}) {
  const [found, setFound] = useState<{ q: string; result: FoundSaid | null } | null>(null)
  const want = q.trim()
  useEffect(() => {
    let gone = false
    const timer = window.setTimeout(() => {
      findSaid(storage, folder, want).then(
        result => { if (!gone) setFound({ q: want, result }) },
        () => { if (!gone) setFound({ q: want, result: null }) },
      )
    }, 200)
    return () => { gone = true; window.clearTimeout(timer) }
  }, [storage, folder, want])

  const r = found?.result
  return (
    <section aria-label="What is said" aria-busy={found?.q !== want}>
      <p role="status" className="px-3.5 pb-1.5 text-[13px] text-base-content/75">
        {!found ? 'Looking…' : !r ? 'Could not look now. Try again in a moment.'
          : !r.read ? 'No file is read here yet.'
            : `${r.places ? count(r.places, 'place') : `“${found.q}” is not said`} in the ${count(r.read, 'file')} read${r.places > r.hits.length ? `. The first ${r.hits.length} are shown` : ''}`}
      </p>
      <ul className="divide-y divide-base-content/8">
        {r?.hits.map((hit, i) => {
          const shown = markIn(said(hit, hear), found!.q) ?? (['src', 'fr', 'en'] as const).map(t => markIn(hit[t] ?? '', found!.q)).find(Boolean) ?? [said(hit, hear), '', '']
          return (
            <li key={i}>
              <button type="button" onClick={() => onGo(hit.path, hit.a)} className="block w-full rounded-xl px-3.5 py-3 text-left hover:bg-base-200">
                <span className="flex gap-2.5 text-[12.5px] text-base-content/75">
                  <span className="shrink-0 font-medium text-[color-mix(in_srgb,var(--c)_62%,#fff)]" style={{ '--c': colourOf(hit.voice) } as CSSProperties}>
                    {hit.voice < VOICES ? `Voice ${hit.voice + 1}` : 'Another voice'}
                  </span>
                  <span className="min-w-0 truncate">{titleOf(hit.path)}</span>
                  <span className="ml-auto shrink-0 tabular-nums">{clock(hit.a)}</span>
                </span>
                <span className="mt-0.5 block text-[17px]/[1.42]">
                  {shown[0]}<mark className="bg-transparent font-semibold text-white shadow-[inset_0_-2px_var(--color-primary)]">{shown[1]}</mark>{shown[2]}
                </span>
              </button>
            </li>
          )
        })}
      </ul>
      {r && r.read < r.files && <div className="px-3.5 pt-4">{prepare}</div>}
    </section>
  )
}
