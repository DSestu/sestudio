import { slowedNote, workTime } from '../../improve'
import { choicesOf } from '../../playbackChoices'
import type { DownloadChoices } from '../../useDownloadChoices'
import AiBadge from '../AiBadge'
import Segments from '../Segments'
import SpeedLine from '../SpeedLine'

/** What an improved file changes, and how long making it takes.
 *  *what*: all there is to improve, as "8 episodes". */
export default function ImproveChoices({ choices, what, className = '' }: {
  choices: DownloadChoices
  what: string
  /** How its two rows of choices are laid out. */
  className?: string
}) {
  const { items, dest, improve, setPicked, options, lists, work, seconds, changes, quality } = choices
  if (!improve) return null
  const { fps, height, speed = 1 } = improve
  const pick = (change: Partial<typeof improve>) => setPicked({ fps, height, speed, ...change })
  const own = lists.fps && Math.max(1, Math.round(lists.fps))
  const slowed = slowedNote(speed, seconds, items.length > 1)
  const several = items.length > 1
  return (
    <div>
      <div className={`grid gap-x-5 gap-y-3 ${className}`}>
        <div className={`grid gap-x-2 gap-y-1.5 text-xs text-base-content/75 ${lists.rates.length ? 'grid-cols-[minmax(0,1.6fr)_minmax(0,6fr)]' : ''}`}>
          <span className="flex h-4 items-center whitespace-nowrap">Frame rate</span>
          {lists.rates.length > 0 && <span className="flex h-4 items-center gap-1.5"><AiBadge /> Smoother, drawn by AI</span>}
          <Segments
            label="Frame rate"
            className="bg-black/30"
            choices={[{
              id: 'own', text: own ? String(own) : 'Own', rolls: own > 0, name: own ? `${own} fps, its own` : 'Its own',
              on: !fps, pick: () => pick({ fps: 0 }),
            }]}
          />
          {lists.rates.length > 0 && (
            <Segments
              label="Frame rate, drawn by AI"
              className="bg-black/30"
              choices={lists.rates.map(r => ({ id: String(r), text: String(r), name: `${r} fps`, on: r === fps, pick: () => pick({ fps: r }) }))}
            />
          )}
        </div>
        {lists.heights.length > 0 && (
          <div className="grid content-start gap-y-1.5 text-xs text-base-content/75">
            <span className="flex h-4 items-center">Resolution</span>
            <Segments
              label="Resolution"
              className="bg-black/30"
              choices={[
                ...[...lists.heights].reverse().map(h => ({ id: String(h), text: `${h}p`, on: h === height, pick: () => pick({ height: h }) })),
                { id: 'source', text: 'Source', name: lists.best ? `Source, ${lists.best}p` : undefined, on: !height, pick: () => pick({ height: 0 }) },
              ]}
            />
          </div>
        )}
      </div>
      <SpeedLine speed={speed} onSpeed={s => pick({ speed: s })} className="bg-black/30" />
      <p className="mt-0.5 text-[13px] text-base-content/85" aria-live="polite">
        {!changes ? 'Pick a frame rate, a resolution or a speed: this is the original.' : (
          <>
            {work ? `${work < 30 ? 'Under a minute' : `About ${workTime(work)}`}${several ? ` for ${what}, one at a time` : ''}.` : 'Time shown once it starts.'}
            {' '}{slowed || 'It pauses while someone is watching.'}
            {dest === 'server' && ` Your original${several ? 's are' : ' is'} kept.`}
          </>
        )}
      </p>
      {!lists.rates.length && options && <p className="mt-1 text-xs text-base-content/75">{choicesOf(options, quality, 0).noAi}</p>}
    </div>
  )
}
