import type { ReactNode } from 'react'
import type { Verdict } from '../../perfMatrix'
import { Mark, type Tone } from './panelParts'

export interface Action {
  text: string
  onPick: () => void
  /** The button's colour: a warning's own unless said. */
  tint?: 'btn-primary' | 'btn-neutral'
}

/** The headline of a playback panel: one sentence with at most one button, or
 *  the ways out in place of its second line. *children* sit at its end. */
export default function VerdictHead({ verdict, paused, status, fix, clash, beside, children }: {
  verdict: Pick<Verdict, 'title' | 'line'> & { tone: Tone; kind: string }
  paused: boolean
  /** What screen readers are told. */
  status: string
  /** The button for the verdict's fix, when it has one. */
  fix: Action | null
  clash: Action[] | null
  /** The button beside both lines, where height is short. */
  beside?: boolean
  children?: ReactNode
}) {
  const button = fix && (
    <button
      type="button"
      onClick={fix.onPick}
      className={`btn btn-sm max-lg:h-11 shrink-0 text-[13px] ${fix.tint ?? 'btn-warning'}`}
    >
      {fix.text}
    </button>
  )
  const mark = <Mark tone={verdict.tone} paused={paused} label={(verdict.tone === 'made' && verdict.kind !== 'slow') || verdict.kind === 'voices-ai' ? verdict.title : undefined} />
  const told = <span role="status" className="sr-only">{status}</span>
  if (beside) {
    return (
      <div className="flex min-h-14 items-center gap-2.5 md:min-h-10">
        {mark}
        <p key={verdict.kind} className="min-w-0 flex-1 animate-verdict tabular-nums motion-reduce:animate-none">
          <b className="block text-sm/5 font-semibold">{verdict.title}</b>
          <span className="block leading-4.5 text-base-content/75">{verdict.line}</span>
        </p>
        {button}
        {told}
      </div>
    )
  }
  return (
    // The headline has a line to itself and the button's height is always kept, so no verdict moves what is below.
    <div className="flex items-start gap-2.5">
      {mark}
      {/* Fades when what it says changes, not with each second counted. */}
      <div key={verdict.kind} className="flex-1 min-w-0 animate-verdict motion-reduce:animate-none">
        <b className="block text-sm/5 font-semibold tabular-nums">{verdict.title}</b>
        <div className={`${children ? '-mr-8.5 max-lg:-mr-11.5' : ''} flex min-h-8 max-lg:min-h-11 gap-2.5`}>
          {clash ? clash.map((a, i) => (
            <button key={i} type="button" className={`btn btn-sm flex-1 px-1 max-lg:h-11 text-[13px] ${a.tint ?? ''}`} onClick={a.onPick}>{a.text}</button>
          )) : <span className="flex-1 min-w-0 text-base-content/75 tabular-nums">{verdict.line}</span>}
          {button}
        </div>
      </div>
      {told}
      {children}
    </div>
  )
}
