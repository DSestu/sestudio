import { useEffect, useRef, useState, type ReactNode } from 'react'
import { downloadedThumbUrl } from '../../api'
import { clock } from '../../browsePath'
import type { EpisodeLayout, EpisodeSource } from '../../episodeLayout'
import { useMedia } from '../../useMedia'
import { Poster } from '../MediaCard'
import Slides from '../media/files/Slides'
import { aiSaved } from './mist'
import { ShuffleIcon } from './PlaylistRail'

/** Whether an element has ever been in sight, and has stayed there while the list is still.
 *  `idle`: it cannot be seen, wherever it is. */
function useInSight(idle: boolean) {
  const box = useRef<HTMLDivElement>(null)
  const [seen, setSeen] = useState(false)
  const [settled, setSettled] = useState(false)
  useEffect(() => {
    if (idle) return
    let timer = 0
    const watch = new IntersectionObserver(([e]) => {
      clearTimeout(timer)
      if (!e.isIntersecting) { setSettled(false); return }
      setSeen(true)
      timer = window.setTimeout(() => setSettled(true), 150)
    })
    watch.observe(box.current!)
    return () => { clearTimeout(timer); watch.disconnect() }
  }, [idle])
  return { box, seen, settled }
}

interface Props {
  layout: Exclude<EpisodeLayout, 'list'>
  number: number
  title: string
  /** What a click does, or why it does nothing. */
  hint: string
  source: EpisodeSource
  /** The show's artwork, for an episode with no picture. */
  art: string
  online: boolean
  playable: boolean
  current?: boolean
  /** The one Shuffle plays next. */
  queued?: boolean
  /** Part watched, 0..1. */
  progress?: number
  /** Seconds. */
  length?: number
  /** The rate of the AI frames saved in its file, 0 for none. */
  ai: number
  /** The list is out of sight though in place: nothing moves. */
  idle: boolean
  chips?: ReactNode
  /** Its watched mark, or the button for it. */
  mark?: ReactNode
  onPlay: () => void
}

/** An episode with its picture, in one of the list's three picture layouts
 *  (docs/SPEC-episode-frames.md §2). */
export default function EpisodePicture({ layout, number, title, hint, source, art, online, playable, current, queued, progress, length, ai, idle, chips, mark, onPlay }: Props) {
  const { box, seen, settled } = useInSight(idle)
  const still = useMedia('(prefers-reduced-motion: reduce)')
  const rows = layout === 'rows'
  const cinema = layout === 'cinema'
  const file = source && 'path' in source ? source.path : undefined
  const url = file ? downloadedThumbUrl(file) : source && 'still' in source ? source.still : ''
  const moves = !!file && settled && !idle && !current && !still
  const mist = ai ? '' : undefined
  const ring = current || queued ? 'ring-2 ring-primary ring-offset-2 ring-offset-base-200' : ''
  const dim = playable ? '' : 'opacity-50'

  const label = `E${String(number).padStart(2, '0')}`
  const code = <span className={`shrink-0 font-mono text-xs ${current ? 'text-primary' : cinema ? 'text-white/85' : 'text-base-content/65'}`}>{label}</span>
  const time = !!length && <span className={`shrink-0 text-xs tabular-nums ${cinema ? 'text-white/85' : 'text-base-content/65'}`}>{clock(length)}</span>
  const versions = chips && <div className={rows ? 'relative z-2' : 'absolute right-1.5 top-1.5 z-2 rounded-full bg-black/65 p-0.5'}>{chips}</div>
  const watched = mark && <div className="relative z-2 shrink-0">{mark}</div>

  const picture = (
    <div ref={box} data-mist={rows ? undefined : mist} className={`relative aspect-video overflow-hidden bg-base-300 ${cinema ? 'rounded-xl' : 'rounded-lg'} ${rows ? '' : ring}`}>
      <div aria-hidden="true" className={`absolute inset-0 ${dim}`}>
        {/* Under the picture too: it shows while that one is made, and when there is none. */}
        {seen && art && <img src={art} alt="" className="absolute inset-0 h-full w-full object-cover object-[50%_25%] brightness-[.42] saturate-[.8]" onError={e => { e.currentTarget.hidden = true }} />}
        <span className={`absolute inset-0 grid place-items-center font-bold text-white/90 ${cinema ? 'pb-5 text-6xl' : 'text-3xl'}`}>{number}</span>
        {seen && url && <Poster key={url} url={url} className="absolute inset-0 h-full w-full" />}
        {moves && <Slides path={file} cropped={false} marks={!rows} />}
        {cinema && <span className="absolute inset-x-0 bottom-0 h-24 bg-linear-to-t from-black/80 to-transparent" />}
      </div>
      {!!progress && progress > 0 && progress < 1 && (
        <span className="absolute inset-x-0 bottom-0 h-0.75 bg-black/50">
          <span className="block h-full bg-primary" style={{ width: `${Math.round(progress * 100)}%` }} />
        </span>
      )}
      <span className={`absolute left-1.5 flex items-center gap-1 ${rows ? 'bottom-1.5' : 'top-1.5'}`}>
        {(current || queued) && (
          <span className="flex items-center gap-1 rounded-md bg-primary px-1.5 text-[11px] font-bold leading-[18px] text-primary-content">
            {current ? '▶ Playing' : <><ShuffleIcon />Next</>}
          </span>
        )}
        {online && layout !== 'grid' && <Globe />}
      </span>
      {online && layout === 'grid' && <span className="absolute bottom-1.5 left-1.5"><Globe /></span>}
      {cinema && (
        <div className="absolute inset-x-0 bottom-0 flex items-center gap-2 px-3 pb-4">
          {code}
          <span className={`min-w-0 flex-1 truncate text-[15px] font-semibold text-white ${dim}`}>{title}</span>
          {time}
          {watched}
        </div>
      )}
    </div>
  )

  return (
    <div
      data-mist={rows ? mist : undefined}
      className={`group relative isolate ${
        rows ? `flex gap-2.5 rounded-xl p-1.5 transition-colors ${current ? 'bg-primary/22' : 'hover:bg-base-300/60'} ${queued ? 'ring-2 ring-inset ring-primary/70' : ''}` : ''
      }`}
    >
      {/* Over all of it, so a click anywhere plays; the version and watched buttons sit above. */}
      <button
        type="button"
        disabled={!playable}
        onClick={onPlay}
        aria-current={current ? 'true' : undefined}
        aria-label={`${label} ${title}${online ? ', online' : ''}${ai ? `, ${aiSaved(ai)}` : ''}`}
        title={hint}
        className={`absolute inset-0 z-1 rounded-xl ${playable ? 'cursor-pointer' : 'cursor-default'}`}
      />
      {rows ? <div className="w-36 shrink-0">{picture}</div> : picture}
      {rows && (
        <div className="flex min-w-0 flex-1 flex-col">
          <div className="flex justify-between">{code}{time}</div>
          <span className={`line-clamp-2 text-sm leading-5 ${current ? 'text-primary' : ''} ${dim}`}>{title}</span>
          <div className="mt-auto flex h-5 items-center justify-between">{versions || <span />}{watched}</div>
        </div>
      )}
      {layout === 'grid' && (
        <div className="flex items-start gap-1 px-1 pt-1.5">
          <span className={`line-clamp-2 min-h-[34px] flex-1 text-[12.5px] leading-[17px] ${current ? 'text-primary' : ''} ${dim}`}>
            <span className="mr-1.5">{code}</span>{title}
          </span>
          <div className="-mt-1.75">{watched}</div>
        </div>
      )}
      {!rows && versions}
    </div>
  )
}

function Globe() {
  return (
    <span title="Online" className="grid size-[22px] place-items-center rounded-full bg-black/65 text-white">
      <svg className="size-[13px]" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" aria-hidden="true">
        <circle cx="12" cy="12" r="9" /><path d="M3 12h18M12 3c3 3 3 15 0 18M12 3c-3 3-3 15 0 18" />
      </svg>
    </span>
  )
}
