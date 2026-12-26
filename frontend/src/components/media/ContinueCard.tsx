import type { ReactNode } from 'react'
import { Poster } from '../MediaCard'

/** A frame of what is under way, and Play over it: one tap goes on. */
export default function ContinueCard({ name, detail, thumb, picture, progress, onPlay }: {
  name: string
  detail: string
  thumb?: string
  /** Drawn in place of the frame. */
  picture?: ReactNode
  /** 0..1, when it was started. */
  progress?: number
  onPlay: () => void
}) {
  return (
    <button
      type="button"
      onClick={onPlay}
      aria-label={`Play ${name}, ${detail}`}
      className="group/card relative w-[18rem] sm:w-[17rem] shrink-0 snap-start aspect-video overflow-hidden rounded-box bg-base-300 ring-1 ring-base-300 hover:ring-primary/70 transition text-left"
    >
      {picture ?? <Poster url={thumb ?? ''} className="absolute inset-0 h-full w-full" />}
      <span className="absolute inset-0 bg-linear-to-t from-base-100/95 via-base-100/45 to-transparent" aria-hidden="true" />
      <span className="absolute inset-x-0 bottom-0 flex items-center gap-3 p-3.5">
        <span className="btn btn-circle btn-primary pointer-events-none shrink-0" aria-hidden="true">
          <svg className="w-5 h-5" fill="currentColor" viewBox="0 0 24 24"><path d="M8 5v14l11-7z" /></svg>
        </span>
        <span className="min-w-0">
          <span className="block truncate font-medium">{name}</span>
          <span className={`text-xs text-base-content/75 ${picture ? 'line-clamp-2' : 'block truncate'}`}>{detail}</span>
        </span>
      </span>
      {progress !== undefined && (
        <span className="absolute inset-x-0 bottom-0 h-1 bg-base-100/60" aria-hidden="true">
          <span className="block h-full bg-primary" style={{ width: `${Math.round(Math.min(1, progress) * 100)}%` }} />
        </span>
      )}
    </button>
  )
}
