import type { RefObject } from 'react'
import { LANGUAGE, type Dub } from '../../../aiVoices'
import { SPEEDS, readyLine, spokenIn, tongues } from '../../../listen'
import { choose, usePlace, type Listening } from '../../../listenPlayer'
import { useMedia } from '../../../useMedia'
import { useModalBack } from '../../../useModalBack'
import Segments from '../../Segments'
import BottomSheet from '../../watch/BottomSheet'
import Popover from '../../watch/Popover'
import { Balance, Label } from '../../watch/SoundChoices'

/** How a folder is listened to: the languages, the balance and the speed. */
export default function VoicesPanel({ open, onClose, anchor, file }: {
  open: boolean
  onClose: () => void
  anchor: RefObject<HTMLElement | null>
  file: Listening
}) {
  const phone = !useMedia('(min-width: 768px)')
  useModalBack(open && phone, onClose)
  const title = file.state?.dub || file.state?.subtitles || file.state?.balance ? 'Voices' : 'Speed'
  const body = <Choices file={file} title={phone ? '' : title} />
  return phone
    ? <BottomSheet title={title} open={open} onClose={onClose}>{body}</BottomSheet>
    : <Popover open={open} onClose={onClose} anchor={anchor} label={title} id="listen-voices" className="w-92 px-4 pt-3.5 pb-4">{body}</Popover>
}

export function Choices({ file, title }: { file: Listening; title: string }) {
  const { choice, state, language } = file
  const at = usePlace()
  const { hear } = tongues(choice, language)
  const words = state?.dub || state?.subtitles
  const line = readyLine(choice, language, state, at)
  const dubs = (['fr', 'en'] as Dub[]).filter(d => d !== spokenIn(language))
  return (
    <div className="text-[13px]">
      {title && <h2 className="text-base font-semibold tracking-tight">{title}</h2>}
      {line && <p className="mt-0.5 tabular-nums text-base-content/75">{line}</p>}
      {state?.dub && <>
        <Label>You hear</Label>
        <Segments
          label="You hear"
          choices={[
            { id: 'src', text: 'Original', on: hear === 'src', pick: () => choose({ dub: '' }) },
            ...dubs.map(d => ({ id: d, text: `${LANGUAGE[d]} AI`, name: `${LANGUAGE[d]}, dubbed by AI`, on: hear === d, pick: () => choose({ dub: d }) })),
          ]}
        />
      </>}
      {words && <>
        <Label>You read</Label>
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
      {(state?.dub || words || state?.balance) && !file.screen && <Label>Speed</Label>}
      {/* A TV plays at its own. */}
      {!file.screen && <Segments label="Speed" className="bg-base-100 mt-2" choices={SPEEDS.map(s => ({ id: String(s), text: `${s}×`, on: choice.speed === s, pick: () => choose({ speed: s }) }))} />}
    </div>
  )
}
