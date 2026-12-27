import { useRef, useState } from 'react'
import { LANGUAGE } from '../../../aiVoices'
import { clock } from '../../../browsePath'
import { levels, said, tongues, tonguesOf, lineAt, type AiSay, type Shown } from '../../../listen'
import { again, seek, step, toggle, usePlace, type Listening } from '../../../listenPlayer'
import DubState from './DubState'
import { Icon, IconButton, PlayButton } from './icons'
import Ribbon from './Ribbon'
import VoicesPanel from './VoicesPanel'

/** Everything reached for while listening. *say*: what its AI voices are at. */
export default function Dock({ file, bands, shown, say }: {
  file: Listening
  bands: number[][]
  shown: Shown
  say: AiSay | null
}) {
  const at = usePlace()
  const [open, setOpen] = useState(false)
  const button = useRef<HTMLButtonElement>(null)
  const words = shown === 'lines'
  const mute = shown === 'silent' || shown === 'off'
  const can = file.state?.dub || file.state?.subtitles || file.state?.balance
  const ribbon = (
    <Ribbon
      bands={bands} read={file.read} duration={file.duration} at={at} onSeek={seek} label="Place in the file"
      shape={mute && file.shape ? levels(file.shape) : undefined}
      preview={t => {
        const line = file.lines[lineAt(file.lines, t)]
        return line && t < line.b + 2 ? said(line, tonguesOf(file, line).hear) : words && file.read.some(([a, b]) => a <= t && t < b) ? <span className="text-base-content/70">Nobody speaks</span> : null
      }}
      className="h-11"
    />
  )
  const picked = pickedOf(file, say)
  return (
    <div className="glass absolute inset-x-3 bottom-[calc(0.75rem+env(safe-area-inset-bottom))] z-10 mx-auto max-w-[800px] rounded-3xl px-3.5 pb-3 pt-4 md:bottom-4.5 md:rounded-[22px] md:px-4 md:py-3">
      {say && <DubState file={file} say={say} />}
      <div className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-x-1 md:flex md:gap-4">
        <div className="col-start-2 row-start-2 flex items-center justify-self-center md:gap-1">
          <IconButton name="prev" label={words ? 'Previous line' : 'Back 15 s'} keys="↑" onClick={() => step(-1)} />
          <PlayButton playing={file.playing} onClick={toggle} className="size-15 md:size-13" />
          <IconButton name="next" label={words ? 'Next line' : 'Forward 15 s'} keys="↓" onClick={() => step(1)} />
        </div>
        <IconButton name="again" label={words ? 'Say it again' : 'Again, from 15 s before'} keys="R" onClick={again} className="col-start-3 row-start-2 justify-self-end" />
        <div className="col-span-3 row-start-1 mb-2.5 flex min-w-0 flex-wrap items-center justify-between gap-y-1.5 text-[12.5px] tabular-nums md:mb-0 md:flex-1 md:flex-nowrap md:gap-3">
          <span className="min-w-9">{clock(at)}</span>
          <div className="order-first basis-full md:order-none md:min-w-0 md:flex-1 md:basis-0">{ribbon}</div>
          <span className="min-w-9 text-right text-base-content/75">{file.duration ? clock(file.duration) : ''}</span>
        </div>
        {(can || !file.screen) && <button
          ref={button} type="button" aria-expanded={open} aria-haspopup="dialog" onClick={() => setOpen(o => !o)}
          className={`col-start-1 row-start-2 flex h-11 items-center gap-2 justify-self-start rounded-xl px-2.5 md:px-3.5 text-left text-[13px] whitespace-nowrap ${
            picked.ai ? 'bg-linear-to-br from-[#6d32d1] to-[#b82163] text-white hover:brightness-110' : 'bg-white/8 hover:bg-white/14'} ${open ? 'inset-ring-1 inset-ring-base-content/60' : ''}`}
        >
          {can ? <Icon name="voices" className="size-5 max-md:hidden" /> : null}
          <span className="sr-only">{can ? 'Voices: ' : 'Speed: '}</span>
          {can ? (
            <span className="tabular-nums">
              <b className="block text-[13px]/4 font-semibold">{picked.name}</b>
              {picked.why && <small className="block text-[11.5px]/3.5 opacity-90">{picked.why}{picked.speed && <span className={picked.short ? 'max-md:hidden' : ''}>, {picked.speed}</span>}</small>}
            </span>
          ) : `${file.choice.speed}×`}
        </button>}
        {/* The keys change it with nothing else said. */}
        <span role="status" className="sr-only">{file.choice.speed}×</span>
        <VoicesPanel open={open} onClose={() => setOpen(false)} anchor={button} file={file} />
      </div>
    </div>
  )
}

/** What the Voices button says: what is heard, and under it why. */
function pickedOf({ choice, language, screen }: Listening, say: AiSay | null): { name: string; why: string; speed: string; short: boolean; ai: boolean } {
  const { hear } = tongues(choice, language)
  // Without *say* none is asked for that this server has.
  const dub = say && hear !== 'src' ? LANGUAGE[hear] : null
  const speed = choice.speed !== 1 && !screen ? `${choice.speed}×` : ''
  if (!dub) return { name: 'Original', why: speed, speed: '', short: false, ai: false }
  const { kind, tone, title } = say!
  if (tone === 'warn') return { name: 'Original', why: kind === 'behind' ? `${dub} late` : 'AI stopped', speed, short: true, ai: false }
  const why = tone === 'made' ? 'by AI' : kind === 'wait' ? `in ${/\d+/.exec(title)![0]} s` : kind === 'next' ? 'next line' : 'soon'
  return { name: dub, why, speed, short: tone === 'ai', ai: tone === 'made' }
}
