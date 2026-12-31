import { useRef, useState } from 'react'
import type { Saved } from '../../libraryShows'
import { useHoldDrag } from '../../useHoldDrag'
import { useModalBack } from '../../useModalBack'
import { Poster } from '../MediaCard'
import ResponsiveModal from '../ResponsiveModal'
import { sheetIcon } from './sheetIcons'

const arrow = (d: string) => <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={d} /></svg>

/** At an end it only looks off: a disabled button would drop the keyboard's place. */
const step = 'btn btn-ghost btn-square h-11 w-9 aria-disabled:opacity-25 aria-disabled:cursor-default'

/** Puts shows in the user's order: a row is dragged, or moved by its arrows. Closing keeps the order. */
export default function OrderSheet({ title, shows, takeOut, onClose }: {
  title: string
  shows: Saved[]
  /** What taking one out is called; without it, none can be. */
  takeOut?: string
  /** The order to keep, or null when nothing moved. */
  onClose: (order: Saved[] | null) => void
}) {
  const [order, setOrder] = useState(shows)
  const done = () => onClose(order === shows ? null : order)
  useModalBack(true, done)
  const pane = useRef<HTMLDivElement>(null)
  const move = (key: string, to: number) => {
    const from = order.findIndex(s => s.key === key)
    if (from < 0 || to < 0 || to === from || to >= order.length) return
    const next = order.filter(s => s.key !== key)
    next.splice(to, 0, order[from])
    setOrder(next)
  }
  // The place a row is dropped at counts the rows above it, itself included.
  const { box, drag, rowProps } = useHoldDrag((key, at) => move(key, at > order.findIndex(s => s.key === key) ? at - 1 : at), pane)
  return (
    <ResponsiveModal onClose={done} boxClassName="flex flex-col p-0 max-h-[85dvh]">
      <h3 className="px-5 pt-5 text-lg font-semibold">{title}</h3>
      <p className="px-5 pb-3 text-sm text-base-content/70">Hold a title and drag it, or use the arrows.</p>
      <div ref={pane} tabIndex={-1} className="min-h-0 flex-1 outline-none overflow-y-auto overscroll-contain px-3">
        <div ref={box}>
          {order.map((s, i) => (
            <div
              key={s.key}
              data-set-item
              {...rowProps(s.key)}
              style={drag?.id === s.key ? { transform: `translateY(${drag.dy}px)`, zIndex: 10, position: 'relative' } : undefined}
              className={`flex min-h-16 cursor-grab touch-pan-y select-none items-center gap-3 rounded-box px-2 ${drag?.id === s.key ? 'bg-base-300 shadow-lg' : ''}`}
            >
              <span className="w-5 shrink-0 text-right text-sm text-base-content/70 tabular-nums">{i + 1}</span>
              <Poster url={s.poster_url} className="h-14 w-9.5 shrink-0 rounded-sm bg-base-300" />
              <span className="line-clamp-2 min-w-0 flex-1 text-sm font-medium">{s.name}</span>
              <button type="button" aria-disabled={!i} onClick={() => move(s.key, i - 1)} aria-label={`Move ${s.name} up`} className={step}>{arrow('M12 19V5M6 11l6-6 6 6')}</button>
              <button type="button" aria-disabled={i === order.length - 1} onClick={() => move(s.key, i + 1)} aria-label={`Move ${s.name} down`} className={step}>{arrow('M12 5v14M6 13l6 6 6-6')}</button>
              {takeOut && <button type="button" onClick={() => { setOrder(order.filter(o => o !== s)); pane.current?.focus() }} aria-label={`${takeOut}: ${s.name}`} title={takeOut} className="btn btn-ghost btn-square h-11 w-9">{sheetIcon.remove}</button>}
            </div>
          ))}
        </div>
      </div>
      <div className="p-4 pb-[calc(1rem+env(safe-area-inset-bottom))]"><button type="button" onClick={done} className="btn btn-primary h-11 w-full">Done</button></div>
    </ResponsiveModal>
  )
}
