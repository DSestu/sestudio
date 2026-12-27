import type { AiSay } from '../../../listen'
import { SOUND, choose, retryVoices, type Listening } from '../../../listenPlayer'
import AiPhrases from '../../watch/AiPhrases'
import { Axis } from '../../watch/panelParts'
import VerdictHead from '../../watch/VerdictHead'

/** What the voices AI makes are at, with at most one button. *quiet*: said to
 *  screen readers elsewhere on the page already. */
export function Headline({ say, quiet }: { say: AiSay; quiet?: boolean }) {
  return (
    <VerdictHead
      verdict={say} paused={false} clash={null} beside
      status={quiet ? '' : say.kind === 'wait' || say.kind === 'coming' ? 'AI voices on their way' : say.title}
      fix={say.fix === 'slower' ? { text: 'Use 1×', onPick: () => choose({ speed: 1 }) } : say.fix ? { text: 'Try again', onPick: retryVoices } : null}
    />
  )
}

/** On the dock (docs/SPEC-listen-ai-state.md): that, and who says each line of
 *  the next 30 s. As tall whatever it says, so the buttons stay put. */
export default function DubState({ file, say }: { file: Listening; say: AiSay }) {
  return (
    <div className="mb-2.5 border-b border-base-content/12 pb-1.5 text-[13px] md:mb-3 md:flex md:items-center md:gap-5 md:pb-2.5">
      <div className="md:w-88 md:shrink-0"><Headline say={say} /></div>
      <div className="mt-1 md:mt-0 md:min-w-0 md:flex-1">
        <div className="relative h-5">
          <AiPhrases lane="dub" state={file.state} asked controls={SOUND} className="top-1 h-3" />
          <s aria-hidden="true" className="absolute inset-y-0 left-0 z-1 w-0.5 bg-base-content" />
        </div>
        <Axis />
      </div>
    </div>
  )
}
