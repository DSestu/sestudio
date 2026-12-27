import { useState, type KeyboardEvent, type ReactNode } from 'react'

export interface Face {
  id: string
  name: string
  /** What is picked on it, under its name. */
  picked: string
  content: ReactNode
}

/** Two tabs and their panels; the first is shown on opening. *column*: the last
 *  part of a column of a set height, in which only their content scrolls. */
export default function Faces({ faces, idPrefix, column }: { faces: readonly [Face, Face]; idPrefix: string; column?: boolean }) {
  const [face, setFace] = useState(faces[0].id)
  const turn = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return
    e.preventDefault()
    const next = faces[face === faces[0].id ? 1 : 0].id
    setFace(next)
    document.getElementById(`${idPrefix}-tab-${next}`)?.focus()
  }
  return (
    <>
      <div
        role="tablist" aria-label="Picture and sound" onKeyDown={turn}
        className={`relative grid border-b border-base-content/12 ${column ? 'shrink-0 grid-cols-2 md:grid-cols-[2fr_3fr]' : 'grid-cols-2 -mx-3.5 max-lg:-mx-4 mt-2.5 px-3.5 max-lg:px-4'}`}
      >
        {faces.map(f => (
          <button
            key={f.id} type="button" role="tab" id={`${idPrefix}-tab-${f.id}`} aria-controls={`${idPrefix}-face-${f.id}`} aria-selected={face === f.id}
            tabIndex={face === f.id ? 0 : -1} onClick={() => setFace(f.id)}
            className="-mx-2 min-w-0 min-h-11 rounded-t-md px-2 pt-1.5 pb-2 text-left"
          >
            <b className={`block text-sm/5 font-semibold ${face === f.id ? '' : 'text-base-content/75'}`}>{f.name}</b>
            <span className="block truncate text-xs/4 text-base-content/75 tabular-nums">{f.picked}</span>
          </button>
        ))}
        <i
          aria-hidden="true"
          className={`absolute -bottom-px h-0.5 ${column ? `left-0 w-1/2 ${face === faces[1].id ? 'md:w-3/5 md:translate-x-2/3' : 'md:w-2/5'}` : 'left-3.5 max-lg:left-4 w-[calc(50%-0.875rem)] max-lg:w-[calc(50%-1rem)]'} rounded-full bg-primary transition-transform duration-180 ease-smooth motion-reduce:transition-none ${face === faces[1].id ? 'translate-x-full' : ''}`}
        />
      </div>
      {/* Both in one place, as tall as the taller, so the panel keeps its height. */}
      <div className={column ? 'min-h-0 flex-1 overflow-x-hidden overflow-y-auto overscroll-contain pb-3 low:max-md:flex-none low:max-md:overflow-visible' : 'grid'}>
        {faces.map(f => (
          <div key={f.id} role="tabpanel" id={`${idPrefix}-face-${f.id}`} aria-labelledby={`${idPrefix}-tab-${f.id}`} className={column ? (face === f.id ? '' : 'hidden') : `[grid-area:1/1] min-w-0 ${face === f.id ? '' : 'invisible'}`}>
            {f.content}
          </div>
        ))}
      </div>
    </>
  )
}
