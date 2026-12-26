import { useRef } from 'react'

export const COPY_ICON = 'M8 8h12v12H8zM16 8V6a2 2 0 00-2-2H6a2 2 0 00-2 2v8a2 2 0 002 2h2'
export const MOVE_ICON = 'M3 12h14M12 6l6 6-6 6M21 4v16'
export const SAVE_ICON = 'M12 4v11m0 0l-4.5-4.5M12 15l4.5-4.5M5 20h14'
export const DELETE_ICON = 'M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3'
export const PLAY_ICON = 'M7 5v14l12-7z'
export const SHUFFLE_ICON = 'M16 3h5v5M4 20 21 3M21 16v5h-5M15 15l6 6M4 4l5 5'

/** A folder's own videos, played as one season (docs/SPEC-browse-only.md, P1 + P2). */
export interface FolderPlay {
  count: number
  onPlay: () => void
  onShuffle: () => void
}

/** Play and Shuffle as hover icons on a folder row (P1); the ⋯ leads with the same two (P2). */
export function FolderPlayButtons({ name, play, className = '' }: { name: string; play: FolderPlay; className?: string }) {
  const go = (fn: () => void) => (e: { preventDefault: () => void; stopPropagation: () => void }) => {
    // The row is a <summary>: a click must not also fold or unfold the folder.
    e.preventDefault()
    e.stopPropagation()
    fn()
  }
  return (
    <span className={`flex items-center shrink-0 ${className}`}>
      <button type="button" onClick={go(play.onPlay)} aria-label={`Play ${name} as one season`} title="Play as one season" className="btn btn-ghost btn-square btn-xs text-primary">
        <TransferIcon d={PLAY_ICON} />
      </button>
      <button type="button" onClick={go(play.onShuffle)} aria-label={`Shuffle ${name}`} title="Shuffle" className="btn btn-ghost btn-square btn-xs text-base-content/60">
        <TransferIcon d={SHUFFLE_ICON} />
      </button>
    </span>
  )
}

export function TransferIcon({ d, className = 'w-4 h-4' }: { d: string; className?: string }) {
  return (
    <svg className={`${className} shrink-0`} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={d} />
    </svg>
  )
}

/** The ⋯ on a file or folder: Copy to… and Move to… (SPEC-storage §9, X2). */
export default function TransferMenu({ name, onPick, play, saveUrl, onDelete, className = '' }: {
  /** Named in the button's label, for screen readers. */
  name: string
  /** Absent on a folder that can only be played: the menu then holds just Play and Shuffle. */
  onPick?: (mode: 'copy' | 'move') => void
  /** A folder with videos of its own: the menu leads with Play as one season and Shuffle. */
  play?: FolderPlay
  /** A file, as this browser can save it. */
  saveUrl?: string
  /** Asks before anything is deleted. */
  onDelete?: () => void
  className?: string
}) {
  const menu = useRef<HTMLDetailsElement>(null)
  const close = () => { if (menu.current) menu.current.open = false }
  const pick = (mode: 'copy' | 'move') => { close(); onPick?.(mode) }
  return (
    // Its clicks stay here: the row or card under it would otherwise play or open.
    <details ref={menu} className={`dropdown dropdown-end ${className}`} onClick={e => e.stopPropagation()}>
      <summary
        className="btn btn-ghost btn-square btn-xs list-none text-base-content/50"
        aria-label={`More for ${name}`}
        title={play ? 'Play, copy or move' : saveUrl ? 'Copy, move, save or delete' : 'Copy or move'}
      >
        <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={3} strokeLinecap="round" aria-hidden="true">
          <path d="M5 12h.01M12 12h.01M19 12h.01" />
        </svg>
      </summary>
      <ul className={`menu dropdown-content z-30 mt-1 p-1 ${play || saveUrl || onDelete ? 'w-56' : 'w-40'} bg-base-200 rounded-box shadow-xl border border-base-300`}>
        {play && (
          <>
            <li><button type="button" onClick={() => { close(); play.onPlay() }} className="text-primary"><TransferIcon d={PLAY_ICON} /> Play as one season<span className="ml-auto text-xs tabular-nums text-base-content/50">{play.count}</span></button></li>
            <li><button type="button" onClick={() => { close(); play.onShuffle() }}><TransferIcon d={SHUFFLE_ICON} /> Shuffle</button></li>
          </>
        )}
        {onPick && (
          <>
            <li><button type="button" onClick={() => pick('copy')}><TransferIcon d={COPY_ICON} /> Copy to…</button></li>
            <li><button type="button" onClick={() => pick('move')}><TransferIcon d={MOVE_ICON} /> Move to…</button></li>
          </>
        )}
        {saveUrl && <li><a href={saveUrl} download onClick={close}><TransferIcon d={SAVE_ICON} /> Save on this device</a></li>}
        {onDelete && <li><button type="button" onClick={() => { close(); onDelete() }} className="text-error"><TransferIcon d={DELETE_ICON} /> Delete…</button></li>}
      </ul>
    </details>
  )
}
