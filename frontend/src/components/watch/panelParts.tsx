import type { ReactNode } from 'react'

/** The name over a row of the Playback panel's choices. */
export const Label = ({ children }: { children: ReactNode }) => (
  <p className="mt-3.5 mb-1.5 flex h-4.5 items-center gap-1.5 whitespace-nowrap text-base-content/75">{children}</p>
)

/** One of the buffer's lanes, a tab: a press opens its choices under them. */
export function Lane({ id, name, value, on, onOpen, children }: {
  id: string
  name: string
  /** What is picked. */
  value: string
  on: boolean
  onOpen: () => void
  children: ReactNode
}) {
  return (
    <div role="presentation" className="relative grid h-12.5 max-lg:h-13 grid-cols-[104px_minmax(0,1fr)] px-3.5 max-lg:px-4">
      <button
        type="button" role="tab" id={`playback-tab-${id}`} aria-controls={`playback-lane-${id}`} aria-selected={on} aria-label={`${name}: ${value}`}
        tabIndex={on ? 0 : -1} onClick={onOpen}
        className={`absolute inset-y-0 inset-x-1.5 rounded-[10px] transition-colors duration-120 ${on ? 'bg-base-content/8' : 'hover:bg-base-content/4'}`}
      />
      <span aria-hidden="true" className="pointer-events-none relative self-center min-w-0 pr-2 text-xs/4 text-base-content/75 tabular-nums">
        <b className={`block text-[13px]/4.5 font-semibold ${on ? 'text-base-content' : ''}`}>{name}</b>
        <span className="block truncate">{value}</span>
      </span>
      <div className="pointer-events-none relative min-w-0">
        {children}
        <s aria-hidden="true" className="absolute inset-y-0 left-0 z-1 w-0.5 bg-base-content" />
      </div>
    </div>
  )
}

/** The lane of something nobody listened to: AI makes none of it. */
export const EmptyLane = () => <i aria-hidden="true" className="absolute inset-x-0 top-1/2 h-px bg-base-content/14" />
