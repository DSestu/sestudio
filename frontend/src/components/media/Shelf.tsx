import { useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { isReturning } from '../../usePlace'

const arrow = 'btn btn-circle btn-sm absolute top-(--arrow-top,35%) z-20 hidden opacity-0 [@media(hover:hover)]:flex group-hover/shelf:opacity-100 focus-visible:opacity-100 transition-opacity bg-base-100/85 backdrop-blur-sm'

/** How far each shelf was scrolled, for coming back from the player. */
const left = new Map<string, number>()

/** A row of cards that scrolls sideways, under its name and how many it holds. */
export default function Shelf({ title, count, note, onSeeAll, action, children }: {
  title: string
  count?: number
  /** Said beside the name, in place of a count. */
  note?: string
  onSeeAll?: () => void
  /** What the row's own button does, in place of See all. */
  action?: { label: string; onClick: () => void }
  children: ReactNode
}) {
  const row = useRef<HTMLDivElement>(null)
  const page = (dir: -1 | 1) => row.current?.scrollBy({ left: dir * row.current.clientWidth * 0.8, behavior: 'smooth' })
  // An arrow only where there is more to see, looked at when the mouse arrives.
  const [more, setMore] = useState({ left: false, right: false })
  const look = () => {
    const el = row.current
    if (!el) return
    left.set(title, el.scrollLeft)
    const back = el.scrollLeft > 4, on = el.scrollLeft + el.clientWidth < el.scrollWidth - 4
    setMore(m => (m.left === back && m.right === on ? m : { left: back, right: on }))
  }
  useLayoutEffect(() => {
    if (row.current && isReturning()) row.current.scrollLeft = left.get(title) ?? 0
  }, [title])
  return (
    <section aria-label={title} onPointerEnter={look} className="group/shelf relative">
      <div className="mb-2.5 flex items-baseline gap-2.5">
        <h2 className="text-lg font-semibold tracking-tight">{title}</h2>
        {count !== undefined && <span className="text-sm text-base-content/60 tabular-nums">{count}</span>}
        {note && <span className="text-sm text-base-content/60">{note}</span>}
        {action && (
          <button type="button" onClick={action.onClick} aria-label={`${action.label} ${title}`} className="hit relative ml-auto text-sm text-primary hover:underline underline-offset-4">{action.label}</button>
        )}
        {onSeeAll && (
          <button type="button" onClick={onSeeAll} aria-label={`See all ${title.toLowerCase()}`} className="hit relative ml-auto text-sm text-primary hover:underline underline-offset-4">
            See all
          </button>
        )}
      </div>
      {/* Posters and 16:9 frames stand on the same line, their captions with them. */}
      <div ref={row} onScroll={look} className="flex items-end gap-3 sm:gap-4 overflow-x-auto no-scrollbar snap-x scroll-px-(--gutter) mx-[calc(-1*var(--gutter))] px-(--gutter) pt-0.5 pb-1">
        {children}
      </div>
      {/* For a mouse; touch and the keyboard scroll the row themselves. */}
      {more.left && <button type="button" tabIndex={-1} aria-hidden="true" onClick={() => page(-1)} className={`${arrow} left-1`}>‹</button>}
      {more.right && <button type="button" tabIndex={-1} aria-hidden="true" onClick={() => page(1)} className={`${arrow} right-1`}>›</button>}
    </section>
  )
}
