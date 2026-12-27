import { useEffect, useMemo, type CSSProperties } from 'react'
import { useBarsHidden } from '../../../barsHidden'
import { bandsOf, coloursOf, lineAt, said, tonguesOf } from '../../../listen'
import { close, toggle, usePlace, type Listening } from '../../../listenPlayer'
import { phoneStripRef, useMusicBarShown, usePhoneStrip } from '../../../phoneStrip'
import { useCastSession } from '../../../playbackSession'
import { useMedia } from '../../../useMedia'
import { colourOf } from './draw'
import { PlayButton } from './icons'
import Ribbon from './Ribbon'

/** What is listened to, once its page is left: in the place of the mini player,
 *  with the words being said where a video has its picture. */
export default function ListenBar({ file, onOpen }: { file: Listening; onOpen: () => void }) {
  const at = usePlace()
  const away = useBarsHidden()
  const casting = !!useCastSession()
  const music = useMusicBarShown()
  const desktop = useMedia('(min-width: 768px)')
  // As for the mini player, a phone shows the cast alone.
  const shown = desktop || !casting
  usePhoneStrip(shown && !desktop)
  const joined = shown && music
  useEffect(() => {
    if (!joined) return
    document.documentElement.style.setProperty('--bar-top-r', '0px')
    return () => { document.documentElement.style.removeProperty('--bar-top-r') }
  }, [joined])
  const bands = useMemo(() => bandsOf(file.lines, file.duration), [file.lines, file.duration])
  const colours = useMemo(() => coloursOf(file.lines), [file.lines])
  if (!shown) return null

  const line = file.lines[lineAt(file.lines, at)]
  const body = <>
    <button type="button" onClick={onOpen} className="flex min-w-0 flex-1 items-center gap-3 text-left">
      <span className="w-20 shrink-0 md:w-40"><Ribbon bands={bands} read={file.read} duration={file.duration} at={at} label="" className="h-9" /></span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-medium">{file.title}</span>
        <span className="block truncate text-xs text-[color-mix(in_srgb,var(--c)_34%,#fff)] opacity-85" style={{ '--c': line ? colourOf(colours.get(line.who) ?? 0) : '#fff' } as CSSProperties}>
          {said(line, line ? tonguesOf(file, line).hear : 'src') || file.folder.split('/').pop()}
        </span>
      </span>
    </button>
    <PlayButton playing={file.playing} onClick={toggle} className="relative size-9 hit" />
    <button type="button" onClick={close} aria-label="Stop" title="Stop" className="btn btn-ghost btn-sm btn-square relative shrink-0 text-error hit">
      <svg className="h-4 w-4" fill="currentColor" viewBox="0 0 24 24" aria-hidden="true"><rect x="6" y="6" width="12" height="12" rx="1.5" /></svg>
    </button>
  </>
  const seam = joined ? { boxShadow: 'inset 0 0 0 1px rgb(255 255 255 / 0.08)' } : undefined
  if (desktop) {
    return (
      <div
        className={`fixed z-40 -translate-x-1/2 glass p-3 flex items-center gap-3 ${joined
          ? 'left-1/2 w-[min(36rem,calc(100vw-9rem))] rounded-t-2xl'
          : `left-[calc(6.75rem+(100vw-6.75rem)/2)] w-[min(40rem,calc(100vw-9rem))] rounded-2xl ${casting ? 'bottom-24' : 'bottom-4'}`}`}
        style={joined ? { ...seam, bottom: casting ? '9.5rem' : '5rem' } : undefined}
      >
        {body}
      </div>
    )
  }
  return (
    <div ref={phoneStripRef} className={`fixed inset-x-3 z-[39] ${joined ? 'bottom-[calc(var(--dock-top)+4rem)]' : 'bottom-(--dock-top)'} transition-transform duration-300 ease-out motion-reduce:transition-none ${
      away ? 'translate-y-[4.125rem]' : 'translate-y-[calc(-1*var(--discover-lift,0px))]'
    }`}>
      <div style={seam} className={`relative glass transition-[border-radius] duration-300 ${away && !joined ? 'rounded-2xl' : 'rounded-t-2xl'} flex items-center gap-3 px-3 py-2.5 animate-dock-rise motion-reduce:animate-none`}>
        {body}
      </div>
    </div>
  )
}
