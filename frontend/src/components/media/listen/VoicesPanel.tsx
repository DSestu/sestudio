import type { RefObject } from 'react'
import { LANGUAGE, type Dub } from '../../../aiVoices'
import { clock } from '../../../browsePath'
import { SPEEDS, readyLine, spokenIn, tongues, type AiSay } from '../../../listen'
import { choose, sayOf, stateAt, usePlace, type Listening } from '../../../listenPlayer'
import { speedText } from '../../../perfMatrix'
import { useGone } from '../../../useGone'
import { useMedia } from '../../../useMedia'
import { useModalBack } from '../../../useModalBack'
import AiBadge from '../../AiBadge'
import Segments from '../../Segments'
import BottomSheet from '../../watch/BottomSheet'
import { METRICS, Metric, REAL_TIME } from '../../watch/panelParts'
import Popover from '../../watch/Popover'
import { Balance, Label, Pair } from '../../watch/SoundChoices'
import { Headline } from './DubState'

/** How a folder is listened to: the languages, the balance and the speed. */
export default function VoicesPanel({ open, onClose, anchor, file }: {
  open: boolean
  onClose: () => void
  anchor: RefObject<HTMLElement | null>
  file: Listening
}) {
  const phone = !useMedia('(min-width: 768px)')
  useModalBack(open && phone, onClose)
  const { state } = file
  const title = state?.dub || state?.subtitles || state?.balance ? 'Voices' : 'Speed'
  const body = <Choices file={file} title={phone ? '' : title} quiet />
  return phone
    ? <BottomSheet title={title} open={open} onClose={onClose}>{body}</BottomSheet>
    : <Popover open={open} onClose={onClose} anchor={anchor} label={title} id="listen-voices" className="w-98 px-4 pt-3.5 pb-4">{body}</Popover>
}

/** The Sound face of the Playback panel, for a file with no picture. */
export function Choices({ file, title, quiet }: { file: Listening; title: string; quiet?: boolean }) {
  const { choice, state, language } = file
  const at = usePlace()
  const say = sayOf(file, at)
  const { hear } = tongues(choice, language)
  const words = state?.dub || state?.subtitles
  const dubs = (['fr', 'en'] as Dub[]).filter(d => d !== spokenIn(language))
  const gone = useGone(`${file.path} ${hear}`, say?.kind === 'wait' ? stateAt(file, at)?.starts ?? null : null)
  const fill = say?.tone === 'made' || say?.kind === 'next' ? 1 : gone
  return (
    <div className="text-[13px]">
      {say ? <Headline say={say} quiet={quiet} /> : <>
        {title && <h2 className="text-base font-semibold tracking-tight">{title}</h2>}
        <p className="mt-0.5 tabular-nums text-base-content/75 empty:hidden">{readyLine(choice, language, state, at)}</p>
      </>}
      {state?.dub && (
        <Pair
          name="Voices" own={[{ id: 'src', text: language ?? 'Original', name: 'The original', on: hear === 'src', pick: () => choose({ dub: '' }) }]}
          made="Dubbed by AI" fill={fill} waiting={hear !== 'src' && fill < 1}
          choices={dubs.map(d => ({ id: d, text: LANGUAGE[d], on: hear === d, pick: () => choose({ dub: d }) }))}
        />
      )}
      {words && <>
        <Label>You read<span className="ml-auto flex items-center gap-1.5"><AiBadge label="Written by AI" />Written by AI</span></Label>
        <Segments
          label="You read"
          choices={[
            { id: 'both', text: 'Both languages', on: choice.both, pick: () => choose({ both: true }) },
            { id: 'one', text: 'What you hear', on: !choice.both, pick: () => choose({ both: false }) },
          ]}
        />
      </>}
      {state?.balance && <Balance value={choice.balance} onChange={balance => choose({ balance })} />}
      {/* The title says it where it is the only choice. */}
      {(state?.dub || words || state?.balance) && !file.screen && <Label>Speed<kbd className="ml-auto font-sans text-xs max-md:hidden [@media(hover:none)]:hidden">&lt; and &gt; keys</kbd></Label>}
      {/* A TV plays at its own. */}
      {!file.screen && <Segments label="Speed" className="bg-base-100 mt-2" choices={SPEEDS.map(s => ({ id: String(s), text: `${s}×`, on: choice.speed === s, pick: () => choose({ speed: s }) }))} />}
      {say && <Cost file={file} say={say} dubbed={hear !== 'src'} />}
    </div>
  )
}

/** How fast they are made against how fast they are heard, and how far. */
function Cost({ file, say, dubbed }: { file: Listening; say: AiSay; dubbed: boolean }) {
  const { state, duration } = file
  const speed = state?.speed ?? null, heard = file.screen ? 1 : file.choice.speed
  const behind = say.kind === 'behind'
  const until = state?.until ?? 0
  return (
    <div className={`${METRICS} mt-3.5 grid-cols-2`}>
      <Metric
        name="AI voices" value={speed !== null ? `${speedText(speed)}×` : '–'} unit={speed !== null ? 'real time' : ''}
        bad={behind} share={(speed ?? 0) * REAL_TIME} mark={speed !== null ? REAL_TIME * heard : undefined}
        sub={behind ? `too slow${heard !== 1 ? ` at ${heard}×` : ''}` : say.kind === 'done' ? 'to the end' : say.kind === 'setup' ? 'installing'
          : say.tone === 'warn' ? 'not playing' : say.tone === 'ai' ? 'on their way' : speed !== null && speed >= heard ? 'faster than you listen' : 'playing'}
      />
      <Metric
        name={dubbed ? 'Dubbed so far' : 'Made so far'} value={until ? clock(until) : '–'}
        share={duration ? until / duration : 0} sub={duration ? `of ${clock(duration)}` : ''}
      />
    </div>
  )
}
