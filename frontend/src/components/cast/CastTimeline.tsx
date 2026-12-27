import { WINDOW } from '../../aiHill'
import type { AiPiece, VoicesState } from '../../api'
import type { BrowserPlayerControls } from '../../browserPlayerControls'
import AiHill from '../watch/AiHill'
import AiPhrases from '../watch/AiPhrases'

/** The TV's next 30 seconds, over the lower part of its picture (docs/SPEC-casting.md). */
export default function CastTimeline({ pieces, speed, controls, note, voices, asked, dim }: {
  pieces: AiPiece[]
  speed: number
  controls: Pick<BrowserPlayerControls, 'position' | 'bufferedAhead'>
  /** Said in the hill's place, where there is none. */
  note: string | null
  voices: VoicesState | null
  asked: { dub: boolean; subs: boolean }
  /** The TV does not answer: this is the last that was known. */
  dim: boolean
}) {
  const said = asked.dub || asked.subs
  return (
    <div className="absolute inset-x-0 bottom-0 bg-linear-to-b from-transparent via-[rgb(3_5_8/.8)] via-35% to-[rgb(3_5_8/.93)] pt-6 md:pt-8">
      <div className={`transition-opacity duration-180 motion-reduce:transition-none ${dim ? 'opacity-60' : ''}`}>
        <div className="relative">
          <AiHill pieces={pieces} speed={speed} controls={controls} bad={false} className="h-9 md:h-11.5" />
          {note && <p className="absolute inset-x-0 top-2 text-center text-xs text-base-content md:top-3">{note}</p>}
        </div>
        {said && (
          <div className={`relative ${asked.subs && asked.dub ? 'h-6.5 md:h-7' : 'h-5.5 md:h-6'}`}>
            {asked.dub && <AiPhrases lane="dub" state={voices} asked controls={controls} className="top-1.5 h-3 md:h-3.5" />}
            {asked.subs && <AiPhrases lane="sub" state={voices} asked controls={controls} className={`h-[3px] ${asked.dub ? 'top-5.5 md:top-6' : 'top-3'}`} />}
            <s aria-hidden="true" className="absolute inset-y-0 left-0 z-1 w-0.5 bg-base-content" />
          </div>
        )}
        <div aria-hidden="true" className="relative h-5 pt-0.5 text-xs text-base-content/85 tabular-nums">
          <span className="absolute left-1.5 text-base-content">Now</span>
          <span className="absolute left-1/3 -translate-x-1/2">10 s</span>
          <span className="absolute left-2/3 -translate-x-1/2">20 s</span>
          <span className="absolute right-1.5">{WINDOW} s</span>
        </div>
      </div>
    </div>
  )
}
