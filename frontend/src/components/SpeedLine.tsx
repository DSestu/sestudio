import { useId, useState } from 'react'
import { SPEEDS } from '../frameRates'
import Segments from './Segments'
import Roll from './watch/Roll'

/** How fast a video plays, or is saved at: one quiet line that unfolds its
 *  choices (docs/SPEC-slow-motion.md). */
export default function SpeedLine({ speed, onSpeed, className }: {
  speed: number
  onSpeed: (speed: number) => void
  /** The choices' background, as `Segments`. */
  className?: string
}) {
  const [open, setOpen] = useState(false)
  const id = useId()
  return (
    <div className="mt-1.5">
      <button
        type="button" aria-expanded={open} aria-controls={id} onClick={() => setOpen(!open)}
        className="flex h-9 w-full items-center justify-between rounded-lg text-[13px] text-base-content/75 transition-colors duration-180 hover:text-base-content max-lg:h-11"
      >
        Speed
        <span className={`flex items-center gap-1.5 tabular-nums ${speed === 1 ? '' : 'font-semibold text-primary'}`}>
          <Roll k={String(speed)} mode="roll">{speed}×</Roll>
          <svg
            className={`size-3.5 opacity-75 transition-[rotate] duration-160 ease-smooth motion-reduce:transition-none ${open ? '-rotate-90' : 'rotate-90'}`}
            fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"
          >
            <path d="m9 6 6 6-6 6" />
          </svg>
        </span>
      </button>
      <div id={id} className="st-fold" data-open={open || undefined} inert={!open}>
        <div>
          <div className="pb-2.5">
            <Segments
              label="Speed" className={className}
              choices={SPEEDS.map(s => ({ id: String(s), text: `${s}×`, on: s === speed, pick: () => onSpeed(s) }))}
            />
          </div>
        </div>
      </div>
    </div>
  )
}
