import { WINDOW } from '../../aiHill'
import type { Verdict } from '../../perfMatrix'
import AiBadge from '../AiBadge'

/** Where real time falls on the AI speed's bar. */
export const REAL_TIME = 1 / 2.2
export const METRICS = 'mt-3.5 grid gap-x-4.5 gap-y-3 border-t border-base-content/12 pt-3'

export function Metric({ name, value, unit, sub, share, mark, bad, dim }: {
  name: string
  value: string
  unit?: string
  sub: string
  /** How full its bar is, 0..1. */
  share: number
  /** A line across the bar, 0..1. */
  mark?: number
  bad?: boolean
  /** Not what the choice pointed at would change. */
  dim?: boolean
}) {
  return (
    <div className={`min-w-0 whitespace-nowrap transition-opacity duration-120 ${dim ? 'opacity-40' : ''}`}>
      <p className={`text-xs ${bad ? 'text-warning' : 'text-base-content/75'}`}>{name}</p>
      <p className={`truncate text-[15px]/5.5 font-semibold tabular-nums ${bad ? 'text-warning' : ''}`}>
        {value}
        {unit && <span className="text-xs font-normal text-base-content/75"> {unit}</span>}
      </p>
      <div aria-hidden="true" className="relative my-1 h-1 rounded-full bg-base-content/14">
        <div className="absolute inset-0 overflow-hidden rounded-full">
          <i
            className={`absolute inset-0 origin-left transition-transform duration-180 ease-smooth motion-reduce:transition-none ${bad ? 'bg-warning' : 'bg-base-content/72'}`}
            style={{ transform: `scaleX(${Math.max(0, Math.min(1, share))})` }}
          />
        </div>
        {mark !== undefined && <s className="absolute -inset-y-[3px] w-0.5 rounded-sm bg-base-content" style={{ left: `${mark * 100}%` }} />}
      </div>
      <p className="h-4 truncate text-xs text-base-content/75 tabular-nums">{sub}</p>
    </div>
  )
}

/** Under what is drawn of the next 30 s. */
export const Axis = () => (
  <div aria-hidden="true" className="relative h-4.5 pt-0.5 text-xs text-base-content/75 tabular-nums">
    <span className="absolute left-0 text-base-content">Now</span>
    <span className="absolute left-1/3 -translate-x-1/2">10 s</span>
    <span className="absolute left-2/3 -translate-x-1/2">20 s</span>
    <span className="absolute right-0">{WINDOW} s</span>
  </div>
)

/** What a colour of the buffer stands for, and how far it goes. */
export const Key = ({ swatch, name, secs, loaded, made }: {
  swatch: string
  name: string
  secs?: number | null
  loaded?: boolean
  /** What the server has of it, after what is loaded. */
  made?: { secs?: number | null; how: string }
}) => (
  <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
    <i aria-hidden="true" className={`w-3.5 ${swatch}`} />
    {name}
    {(!made || loaded) && <Secs of={secs} />}
    {loaded && 'loaded,'}
    {made && <><Secs of={made.secs} />{made.how}</>}
  </span>
)
const Secs = ({ of }: { of?: number | null }) => <b className="font-semibold tabular-nums text-base-content">{of == null ? '–' : `${Math.round(of)} s`}</b>

/** `made`: what AI makes plays, where `ai` is on its way. */
export type Tone = Verdict['tone'] | 'made'
export function Mark({ tone, paused, label }: { tone: Tone; paused: boolean; label?: string }) {
  if (tone === 'ai' || tone === 'made') return <span className="mt-0.5 shrink-0"><AiBadge waiting={tone === 'ai'} label={label} /></span>
  const [colour, d] = tone === 'ok' ? ['text-success', 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18M8 12.300l2.800 2.800L16.200 9.500']
    : tone === 'warn' ? ['text-warning', 'M12 9v4M12 17h.01M10.300 3.900 1.800 18a2 2 0 0 0 1.700 3h17a2 2 0 0 0 1.700-3L13.700 3.900a2 2 0 0 0-3.400 0z']
      : ['text-base-content/75', paused ? 'M9 5v14M15 5v14' : 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18M12 8v4l2.500 1.500']
  return (
    <svg className={`mt-px size-4.5 shrink-0 ${colour}`} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={d} />
    </svg>
  )
}
