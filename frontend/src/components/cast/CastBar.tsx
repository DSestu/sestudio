import type { ReactNode, RefObject } from 'react'
import type { CastPlayback } from '../../useCastPlayback'
import { Icon, PlayPause, Ten } from './CastRemote'
import { HERE, time } from './time'

const BUTTON = 'relative hit grid size-9 shrink-0 place-items-center rounded-lg transition-colors duration-120 hover:bg-base-content/10'

/** The cast at rest: what plays, on which TV, and the few controls worth a
 *  press without opening the panel. */
export default function CastBar({ play, title, picture, trouble, box, away, hidden, onOpen, onSeekBy, onHere, onNext }: {
  play: CastPlayback
  title: string
  picture: ReactNode
  /** Said in place of where it plays. */
  trouble: string | null
  box: RefObject<HTMLDivElement | null>
  /** The phone's dock is out of the way. */
  away: boolean
  /** The panel is in its place. */
  hidden: boolean
  onOpen: () => void
  onSeekBy: (by: number) => void
  /** Play it on this device; null where it cannot. */
  onHere: { text: string; go: () => void } | null
  onNext?: () => void
}) {
  const { device, duration, position } = play
  const where = device ? `On ${device}` : 'On your TV'
  const left = duration > 0 ? `, ${time(Math.max(0, duration - position))} left` : ''
  return (
    <div
      ref={box} inert={hidden}
      className={`relative mx-auto flex w-full max-w-200 items-center gap-3 overflow-hidden rounded-t-2xl px-3 glass max-md:h-16 max-md:animate-dock-rise motion-reduce:animate-none md:h-18.5 md:rounded-b-2xl md:px-4 ${
        away ? 'max-md:rounded-b-2xl' : ''} ${hidden ? 'invisible' : ''}`}
    >
      {/* Over the whole bar, under its other buttons. */}
      <button
        type="button" onClick={onOpen} aria-label={`${title}. ${trouble ?? where + left}. Open the remote`}
        className="flex h-full min-w-0 flex-1 cursor-pointer items-center gap-3 rounded-lg text-left -outline-offset-2 before:absolute before:inset-0 before:transition-colors before:duration-120 hover:before:bg-base-content/4"
      >
        {picture}
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-semibold">{title}</span>
          <span role={trouble ? 'status' : undefined} className={`block truncate text-[13px]/4.5 tabular-nums ${trouble ? 'text-warning' : 'text-base-content/75'}`}>
            {trouble ?? <>{where}<span className="max-md:hidden">{left}</span></>}
          </span>
        </span>
      </button>
      {play.canSeek && <button type="button" onClick={() => onSeekBy(-10)} aria-label="Back 10 seconds" className={`${BUTTON} max-md:hidden`}><Ten back className="size-7" /></button>}
      <PlayPause paused={play.paused} onClick={() => void play.playPause()} className="relative hit size-9 max-md:hover:bg-base-content/10 md:size-11 md:bg-base-content md:text-base-100 md:hover:bg-white" icon="size-6" />
      {play.canSeek && <button type="button" onClick={() => onSeekBy(10)} aria-label="Forward 10 seconds" className={`${BUTTON} max-md:hidden`}><Ten className="size-7" /></button>}
      {onNext && <button type="button" onClick={onNext} aria-label="Next" title="Next" className={BUTTON}><Icon filled d="M16 6h2v12h-2zM4 6v12l10.5-6z" /></button>}
      {onHere && (
        <button type="button" onClick={onHere.go} className="btn btn-neutral relative h-10 min-h-10 shrink-0 gap-2 px-3.5 text-[13px] max-md:hidden">
          <Icon d={HERE} />{onHere.text}
        </button>
      )}
      <button type="button" onClick={onOpen} aria-label="Open the remote" aria-expanded={hidden} className={BUTTON}><Icon d="M6 15l6-6 6 6" /></button>
      <span aria-hidden="true" className="absolute inset-x-0 bottom-0 h-[3px] bg-base-content/16">
        <i className="absolute inset-0 origin-left bg-primary transition-transform duration-500 ease-linear motion-reduce:transition-none" style={{ transform: `scaleX(${duration > 0 ? Math.min(1, position / duration) : 0})` }} />
      </span>
    </div>
  )
}
