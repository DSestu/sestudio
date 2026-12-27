import { useState, type CSSProperties, type KeyboardEvent, type ReactNode, type Ref } from 'react'
import { useSwipeTabs } from '../useSwipeTabs'

export interface Face {
  id: string
  name: string
  /** What is picked on it, under its name. */
  picked: string
  content: ReactNode
}

/** Two tabs and their pages, which slide under a tap or a finger; the first is shown on
 *  opening. *column*: the last part of a column of a set height, in which only their
 *  content scrolls. */
export default function Faces({ faces, idPrefix, column }: { faces: readonly [Face, Face]; idPrefix: string; column?: boolean }) {
  const [face, setFace] = useState(faces[0].id)
  const { pager, pick, pill } = useSwipeTabs({
    tabs: faces, tab: face, onTab: setFace, idPrefix,
    page: id => faces.find(f => f.id === id)!.content,
    // Side by side in one place, as tall as the taller, so the panel keeps its height.
    even: !column,
    // Margins stay inside, or a page lands higher than it slid in.
    className: column ? 'flow-root' : '',
  })
  const turn = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return
    e.preventDefault()
    const next = faces[face === faces[0].id ? 1 : 0].id
    pick(next)
    document.getElementById(`${idPrefix}-tab-${next}`)?.focus()
  }
  const at = faces.findIndex(f => f.id === face)
  return (
    // --bleed: how far past the content the pages slide out, here to the panel's own edge.
    <div className={`contents ${column ? '[--bleed:--spacing(4)] md:[--bleed:--spacing(3)] low:[--bleed:0px]' : '[--bleed:--spacing(3.5)] max-lg:[--bleed:--spacing(4)]'}`}>
      <div
        role="tablist" aria-label="Picture and sound" onKeyDown={turn}
        className={`relative grid border-b border-base-content/12 ${column ? 'shrink-0 grid-cols-2 md:grid-cols-[2fr_3fr]' : 'grid-cols-2 -mx-(--bleed) mt-2.5 px-(--bleed)'}`}
      >
        {faces.map(f => (
          <button
            key={f.id} type="button" role="tab" id={`${idPrefix}-tab-${f.id}`} aria-controls={`${idPrefix}-face-${f.id}`} aria-selected={face === f.id}
            tabIndex={face === f.id ? 0 : -1} onClick={() => pick(f.id)}
            className="-mx-2 min-w-0 min-h-11 rounded-t-md px-2 pt-1.5 pb-2 text-left"
          >
            <b className={`block text-sm/5 font-semibold ${face === f.id ? '' : 'text-base-content/75'}`}>{f.name}</b>
            <span className="block truncate text-xs/4 text-base-content/75 tabular-nums">{f.picked}</span>
          </button>
        ))}
        <i
          ref={pill as Ref<HTMLElement>} aria-hidden="true"
          className={`tab-line -bottom-px h-0.5 rounded-full bg-primary ${column ? 'md:[--first:0.4]' : '[--pad:var(--bleed)]'}`}
          style={{ '--pill-l': at, '--pill-r': at + 1 } as CSSProperties}
        />
      </div>
      {column
        ? <div className="-mx-(--bleed) min-h-0 flex-1 overflow-x-hidden overflow-y-auto overscroll-contain px-(--bleed) pb-3 low:max-md:flex-none low:max-md:overflow-visible">{pager}</div>
        : pager}
    </div>
  )
}
