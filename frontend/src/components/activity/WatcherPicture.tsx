import { useState } from 'react'
import type { Watcher } from '../../api'
import { nameOf, platformOf } from '../../watcherKinds'
import SourceIcon from '../SourceIcon'

/** A channel's round picture, its first letter when there is none. */
export function Avatar({ src, name, className }: { src: string; name: string; className: string }) {
  const [broken, setBroken] = useState('')
  return src && src !== broken ? (
    <img src={src} alt="" loading="lazy" onError={() => setBroken(src)} className={`${className} shrink-0 rounded-full object-cover bg-base-300`} />
  ) : (
    <span aria-hidden="true" className={`${className} shrink-0 rounded-full bg-base-300 grid place-items-center text-[10px] font-semibold uppercase`}>
      {name.slice(0, 1)}
    </span>
  )
}

/** What a watcher watches: a channel's avatar with its platform, a title's
 *  poster, or a magnifier for searches and filters. */
export default function WatcherPicture({ watcher }: { watcher: Watcher }) {
  const source = String(watcher.config.source ?? '')
  const poster = String(watcher.config.poster_url ?? '')
  if (watcher.kind === 'channel') {
    return (
      <span className="relative shrink-0">
        <Avatar src={String(watcher.config.avatar ?? '')} name={nameOf(watcher)} className="size-8.5" />
        <span className="absolute -right-1 -bottom-1 rounded-full bg-base-100 p-0.5">
          <SourceIcon id={source} label={platformOf(watcher)} className="size-3.5 rounded-sm" />
        </span>
      </span>
    )
  }
  if (poster) return <img src={poster} alt="" loading="lazy" className="size-8.5 shrink-0 rounded-md object-cover bg-base-300" />
  return (
    <span className="size-8.5 shrink-0 rounded-md bg-base-300 grid place-items-center text-base-content/70">
      <svg className="size-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} strokeLinecap="round" aria-hidden="true">
        <path d="M11 4a7 7 0 100 14 7 7 0 000-14M20 20l-4-4" />
      </svg>
    </span>
  )
}
