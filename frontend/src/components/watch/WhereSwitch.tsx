import { useLayoutEffect, useRef, type ReactNode } from 'react'
import { animate } from '../../motion'
import AiBadge from '../AiBadge'
import Roll from './Roll'

const DiskIcon = () => (
  <svg className="row-span-2 w-[18px] h-[18px]" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M4 15v3a2 2 0 002 2h12a2 2 0 002-2v-3M12 4v11M7 10l5 5 5-5" />
  </svg>
)
const GlobeIcon = () => (
  <svg className="row-span-2 w-[18px] h-[18px]" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M12 3a9 9 0 100 18 9 9 0 000-18zM3 12h18M12 3c3 3 3 15 0 18M12 3c-3 3-3 15 0 18" />
  </svg>
)

interface Side {
  title: string
  /** AI frames are saved in it. */
  ai?: boolean
  /** The subtitle, named by `k` so a change of text animates. */
  sub: ReactNode
  k: string
  /** Shown in red: what was playing here failed. */
  err?: boolean
}

/**
 * Where the video comes from: the copy on disk or a stream. One highlight
 * glides between the two segments (left and width, 180ms); under reduced
 * motion it fades in place. The Online segment also opens the sources.
 */
export default function WhereSwitch({ onDisk, disk, online, diskDisabled, versionsExpanded, expanded, onPickDisk, onPickOnline }: {
  onDisk: boolean
  disk: Side
  online: Side
  diskDisabled: boolean
  /** Whether the versions on disk are shown; undefined with only one. */
  versionsExpanded?: boolean
  expanded: boolean
  onPickDisk: () => void
  onPickOnline: () => void
}) {
  const box = useRef<HTMLDivElement>(null)
  const ind = useRef<HTMLSpanElement>(null)
  const last = useRef<{ left: number; width: number } | null>(null)

  useLayoutEffect(() => {
    const place = (glide: boolean) => {
      const seg = box.current?.querySelector<HTMLElement>('[aria-pressed="true"]')
      const el = ind.current
      if (!seg || !el) return
      const next = { left: seg.offsetLeft, width: seg.offsetWidth }
      el.style.left = `${next.left}px`
      el.style.width = `${next.width}px`
      const prev = last.current
      last.current = next
      if (!glide || !prev || (prev.left === next.left && prev.width === next.width)) return
      if (!animate(el, [{ left: `${prev.left}px`, width: `${prev.width}px` }, { left: `${next.left}px`, width: `${next.width}px` }], 180)) {
        animate(el, [{ opacity: 0.3 }, { opacity: 1 }], 160)
      }
    }
    place(true)
    const ro = new ResizeObserver(() => place(false))
    if (box.current) ro.observe(box.current)
    return () => ro.disconnect()
  }, [onDisk])

  const seg = 'relative z-[1] grid grid-cols-[18px_minmax(0,1fr)] gap-x-[9px] items-center min-w-0 flex-1 lg:flex-initial lg:min-w-[150px] lg:max-w-[16rem] py-[7px] pl-[11px] pr-[14px] rounded-[11px] text-left transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-primary disabled:cursor-default'
  const side = (s: Side, on: boolean) => (
    <>
      <b className="flex items-center gap-1.5 min-w-0 text-sm font-semibold leading-tight"><span className="truncate">{s.title}</span>{s.ai && <AiBadge />}</b>
      <Roll k={s.k} mode={s.err ? 'roll' : 'fade'} className={`text-xs leading-tight ${s.err ? 'text-error' : on ? 'text-base-content/75' : 'text-inherit'}`}>
        {s.sub}
      </Roll>
    </>
  )
  return (
    <div ref={box} role="group" aria-label="Where to watch from" className="relative flex lg:inline-flex gap-[3px] p-[3px] rounded-[14px] bg-base-200 ring-1 ring-inset ring-base-300">
      <span
        ref={ind}
        aria-hidden="true"
        className={`absolute top-[3px] bottom-[3px] rounded-[11px] bg-base-300 ring-[1.5px] ring-inset pointer-events-none transition-[box-shadow] duration-150 ${
          !onDisk && online.err ? 'ring-error/70' : 'ring-primary/60'
        }`}
      />
      <button
        type="button"
        aria-pressed={onDisk}
        aria-expanded={versionsExpanded}
        aria-controls={versionsExpanded === undefined ? undefined : 'watch-versions'}
        aria-haspopup={versionsExpanded === undefined ? undefined : 'dialog'}
        disabled={diskDisabled}
        onClick={onPickDisk}
        title={diskDisabled ? 'This episode is not downloaded' : onDisk && versionsExpanded !== undefined ? 'Choose the version' : 'Play the copy on disk'}
        className={`${seg} ${onDisk ? 'text-base-content [&>svg]:text-primary' : 'text-base-content/80 enabled:hover:text-base-content disabled:text-base-content/62 [&>svg]:text-base-content/62 disabled:[&>svg]:text-base-content/35'}`}
      >
        <DiskIcon />
        {side(disk, onDisk)}
      </button>
      <button
        type="button"
        aria-pressed={!onDisk}
        aria-expanded={expanded}
        aria-controls="watch-sources"
        aria-haspopup="dialog"
        onClick={onPickOnline}
        title={onDisk ? 'Stream it instead' : 'Change site or host'}
        className={`${seg} lg:max-w-[20rem] ${!onDisk ? 'text-base-content [&>svg]:text-primary' : 'text-base-content/80 hover:text-base-content [&>svg]:text-base-content/62'}`}
      >
        <GlobeIcon />
        {side(online, !onDisk)}
      </button>
    </div>
  )
}
