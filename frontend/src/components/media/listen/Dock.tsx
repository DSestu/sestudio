import { useRef, useState } from 'react'
import { LANGUAGE } from '../../../aiVoices'
import { clock } from '../../../browsePath'
import { levels, said, tongues, lineAt, type Shown } from '../../../listen'
import { again, seek, step, toggle, usePlace, type Listening } from '../../../listenPlayer'
import { Icon, IconButton, PlayButton } from './icons'
import Ribbon from './Ribbon'
import VoicesPanel from './VoicesPanel'

/** Everything reached for while listening. */
export default function Dock({ file, bands, shown }: { file: Listening; bands: number[][]; shown: Shown }) {
  const at = usePlace()
  const [open, setOpen] = useState(false)
  const button = useRef<HTMLButtonElement>(null)
  const { hear } = tongues(file.choice, file.language)
  const words = shown === 'lines'
  const mute = shown === 'silent' || shown === 'off'
  const can = file.state?.dub || file.state?.subtitles || file.state?.balance
  const ribbon = (
    <Ribbon
      bands={bands} read={file.read} duration={file.duration} at={at} onSeek={seek} label="Place in the file"
      shape={mute && file.shape ? levels(file.shape) : undefined}
      preview={t => {
        const line = file.lines[lineAt(file.lines, t)]
        return line && t < line.b + 2 ? said(line, hear) : words && file.read.some(([a, b]) => a <= t && t < b) ? <span className="text-base-content/70">Nobody speaks</span> : null
      }}
      className="h-11"
    />
  )
  return (
    <div className="glass absolute inset-x-3 bottom-[calc(0.75rem+env(safe-area-inset-bottom))] z-10 mx-auto grid max-w-[760px] grid-cols-[auto_1fr_auto] items-center gap-x-1 rounded-3xl px-3.5 pb-3 pt-4 md:bottom-4.5 md:flex md:gap-4 md:rounded-[22px] md:px-4 md:py-3">
      <div className="col-start-2 row-start-2 flex items-center justify-self-center md:gap-1">
        <IconButton name="prev" label={words ? 'Previous line' : 'Back 15 s'} onClick={() => step(-1)} />
        <PlayButton playing={file.playing} onClick={toggle} className="size-15 md:size-13" />
        <IconButton name="next" label={words ? 'Next line' : 'Forward 15 s'} onClick={() => step(1)} />
      </div>
      <IconButton name="again" label={words ? 'Say it again' : 'Again, from 15 s before'} onClick={again} className="col-start-3 row-start-2 justify-self-end" />
      <div className="col-span-3 row-start-1 mb-2.5 flex min-w-0 flex-wrap items-center justify-between gap-y-1.5 text-[12.5px] tabular-nums md:mb-0 md:flex-1 md:flex-nowrap md:gap-3">
        <span className="min-w-9">{clock(at)}</span>
        <div className="order-first basis-full md:order-none md:min-w-0 md:flex-1 md:basis-0">{ribbon}</div>
        <span className="min-w-9 text-right text-base-content/75">{file.duration ? clock(file.duration) : ''}</span>
      </div>
      {(can || !file.screen) && <button
        ref={button} type="button" aria-expanded={open} aria-haspopup="dialog" onClick={() => setOpen(o => !o)}
        className={`col-start-1 row-start-2 flex h-11 items-center gap-2 justify-self-start rounded-xl px-3 md:px-3.5 text-[13px] whitespace-nowrap hover:bg-white/14 ${open ? 'bg-primary/25' : 'bg-white/8'}`}
      >
        {can ? <Icon name="voices" className="size-5 max-md:hidden" /> : null}
        <span className="sr-only">{can ? 'Voices: ' : 'Speed: '}</span>
        {!can ? `${file.choice.speed}×` : hear === 'src' ? 'Original' : <>{LANGUAGE[hear]}<span className="rounded border px-1 text-[10px]/3.5 font-semibold opacity-80">AI</span></>}
      </button>}
      <VoicesPanel open={open} onClose={() => setOpen(false)} anchor={button} file={file} />
    </div>
  )
}
