import { useState, type ReactNode } from 'react'
import { balanceText, readAsk, tracksOf, type PanelVoices } from '../../aiVoices'
import AiBadge from '../AiBadge'
import Segments, { type Choice } from '../Segments'

/** The name over a row of the Playback panel's choices. */
export const Label = ({ children }: { children: ReactNode }) => (
  <p className="mt-3.5 mb-1.5 flex h-4.5 items-center gap-1.5 whitespace-nowrap text-base-content/75">{children}</p>
)

/** Longest name, in letters, two of which fit side by side, and in a narrow panel. */
const SHORT = 9, SHORTER = 6

/** The video's own choices, beside AI's: one tap each while they are few and
 *  short, else a list. */
export function Own({ label, choices, narrow }: { label: string; choices: Choice[]; narrow?: boolean }) {
  if (choices.length <= 2 && choices.every(c => c.text.length <= (narrow ? SHORTER : SHORT))) return <Segments label={label} choices={choices} />
  const busy = choices.find(c => c.busy)
  const at = busy ? -1 : choices.findIndex(c => c.on)
  return (
    <select
      aria-label={label}
      className={`select w-full h-10 min-h-10 max-lg:h-12.5 rounded-lg border-0 ${narrow ? 'pl-2.5 pr-6 bg-position-[calc(100%-14px)_50%,calc(100%-10px)_50%]' : 'pl-3'} text-[13px] ${at < 0 ? 'bg-base-100 text-base-content/75' : 'bg-primary text-primary-content font-semibold'}`}
      value={at}
      onChange={e => choices[Number(e.target.value)].pick()}
    >
      {at < 0 && <option value={-1} disabled hidden>{busy ? `Changing to ${busy.text}…` : 'In this video'}</option>}
      {choices.map((c, i) => <option key={c.id} value={i} className="bg-base-200 text-base-content font-normal">{c.text}</option>)}
    </select>
  )
}

/** One subject's choices: the video's own, and those AI makes. */
export function Pair({ name, own, made, choices, fill, waiting, narrow }: {
  name: string
  own: Choice[]
  made: string
  choices: Choice[]
  fill: number
  waiting: boolean
  narrow?: boolean
}) {
  return (
    <div className={choices.length ? 'grid gap-2 grid-cols-[minmax(0,3fr)_minmax(0,5fr)]' : undefined}>
      <div>
        <Label>{name}</Label>
        <Own label={name} choices={own} narrow={narrow} />
      </div>
      {choices.length > 0 && (
        <div>
          <Label><AiBadge waiting={waiting} label={made} />{made}</Label>
          <Segments label={`${name}, ${made.toLowerCase().replace('ai', 'AI')}`} choices={choices} fill={fill} />
        </div>
      )}
    </div>
  )
}

/** What is heard and read: the video's own, or what AI makes of it. *fill*: how
 *  far that is from being there, 1 once it is. */
export default function SoundChoices({ voices, can, fill, narrow }: {
  voices: PanelVoices
  can: { dub: boolean; subtitles: boolean; balance: boolean }
  fill: number
  narrow?: boolean
}) {
  const { state, captions, onAsk, onCaption, coming } = voices
  const dub = coming?.ask?.dub, sub = coming?.ask?.subs
  const ask = readAsk(voices.ask)
  const subs = can.subtitles ? ask.subs : ''
  const own = !subs && captions.some(c => c.on)
  const back = (index: number | null) => { if (subs) onAsk({ subs: '' }); onCaption(index) }
  return (
    <>
      <Pair
        narrow={narrow} name="Voices" own={tracksOf(voices, can.dub && ask.dub !== '')} made="Dubbed by AI" fill={fill} waiting={ask.dub !== '' && fill < 1}
        choices={can.dub ? [
          { id: 'fr', text: 'French', on: ask.dub === 'fr', busy: dub === 'fr', pick: () => onAsk({ dub: 'fr' }) },
          { id: 'en', text: 'English', on: ask.dub === 'en', busy: dub === 'en', pick: () => onAsk({ dub: 'en' }) },
        ] : []}
      />
      {(can.subtitles || captions.length > 0) && (
        <Pair
          narrow={narrow} name="Subtitles" made="Written by AI" fill={fill} waiting={subs !== '' && fill < 1}
          own={[
            { id: 'off', text: 'Off', on: !subs && !own, busy: coming?.caption === null || (sub === '' && coming?.caption === undefined), pick: () => back(null) },
            ...captions.map((c, i) => ({ id: String(i), text: c.label, on: !subs && c.on, busy: coming?.caption === i, pick: () => back(i) })),
          ]}
          choices={can.subtitles ? [
            { id: 'src', text: state?.language ?? 'As spoken', on: subs === 'src', busy: sub === 'src', pick: () => onAsk({ subs: 'src' }) },
            { id: 'fr', text: 'French', on: subs === 'fr', busy: sub === 'fr', pick: () => onAsk({ subs: 'fr' }) },
            { id: 'en', text: 'English', on: subs === 'en', busy: sub === 'en', pick: () => onAsk({ subs: 'en' }) },
          ] : []}
        />
      )}
      {can.balance && <Balance value={ask.balance} onChange={balance => onAsk({ balance })} />}
    </>
  )
}

/** The background against the voices, filled from the middle, the original mix.
 *  Moved by hand, sent once let go: each change makes the sound again. */
export function Balance({ value: sent, onChange }: { value: number; onChange: (balance: number) => void }) {
  const [held, setHeld] = useState<number | null>(null)
  const value = held ?? sent
  const send = () => {
    if (held !== null && held !== sent) onChange(held)
    setHeld(null)
  }
  const at = 50 + value / 2
  return (
    <>
      <Label>
        Balance
        <span className="ml-auto min-w-0 truncate tabular-nums text-base-content">{balanceText(value)}</span>
        {value !== 0 && (
          <button type="button" className="relative text-primary before:absolute before:-inset-x-2 before:-inset-y-2 max-lg:before:-inset-y-3.5" onClick={() => { setHeld(null); onChange(0) }}>Reset</button>
        )}
      </Label>
      <div className="relative flex h-10 max-lg:h-12.5 items-center justify-between rounded-lg bg-base-100 px-3 text-base-content/75 has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-primary">
        <Icon d="M9 18V6l11-2v12M9 18a2.500 2.500 0 1 1-5 0 2.500 2.500 0 0 1 5 0M20 16a2.500 2.500 0 1 1-5 0 2.500 2.500 0 0 1 5 0" opacity={1 - Math.max(0, value) / 130} />
        <span aria-hidden="true" className="absolute inset-x-11 h-1 rounded-full bg-base-content/14">
          <i className="absolute inset-y-0 rounded-full bg-linear-to-r from-[#7c3aed] to-[#db2777]" style={{ left: `${Math.min(50, at)}%`, width: `${Math.abs(value) / 2}%` }} />
          <s className="absolute -inset-y-1 left-1/2 -ml-px w-0.5 rounded-sm bg-base-content/40" />
          <u className="absolute top-1/2 -ml-1 -mt-2.75 h-5.5 w-2 rounded-sm bg-base-content" style={{ left: `${at}%` }} />
        </span>
        <Icon d="M12.500 8a3.500 3.500 0 1 1-7 0 3.500 3.500 0 0 1 7 0M2.500 20c.6-3.600 3.200-5.500 6.500-5.500s5.900 1.900 6.500 5.500M17 6.500a5 5 0 0 1 0 5M20 4.500a9 9 0 0 1 0 9" opacity={1 - Math.max(0, -value) / 130} />
        <input
          type="range" min={-100} max={100} step={10}
          className="absolute inset-y-0 inset-x-10 m-0 h-full cursor-ew-resize opacity-0"
          aria-label="Balance between the background and the voices"
          aria-valuetext={balanceText(value)}
          value={value}
          onChange={e => setHeld(Number(e.target.value))}
          onPointerUp={send}
          onKeyUp={send}
          onBlur={send}
        />
      </div>
    </>
  )
}

const Icon = ({ d, opacity }: { d: string; opacity: number }) => (
  <svg className="size-4.5" style={{ opacity }} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d={d} />
  </svg>
)
