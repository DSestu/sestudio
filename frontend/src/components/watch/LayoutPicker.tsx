import { useCallback, useEffect, useRef, useState, type KeyboardEvent } from 'react'
import { EPISODE_LAYOUTS, setEpisodeLayout, useEpisodeLayout, type EpisodeLayout } from '../../episodeLayout'
import { useDialog } from './useDialog'

const NAMES: Record<EpisodeLayout, string> = { list: 'List', rows: 'Rows', cinema: 'Cinema', grid: 'Grid' }
const ICONS: Record<EpisodeLayout, string> = {
  list: 'M4 6h16M4 12h16M4 18h16',
  rows: 'M3 4h8v6H3zM3 14h8v6H3zM15 6h6M15 9h3M15 16h6M15 19h3',
  cinema: 'M3 4h18v11H3zM3 20h18',
  grid: 'M3 4h8v6.5H3zM13 4h8v6.5h-8zM3 13.5h8V20H3zM13 13.5h8V20h-8z',
}
const STEPS: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -2, ArrowDown: 2 }

/** The button that chooses how the episode list looks, and its four tiles
 *  (docs/SPEC-episode-frames.md §3). Must sit in a positioned box: the tiles open
 *  under the button, along that box's right edge. */
export default function LayoutPicker({ pictures }: {
  /** Up to four pictures of the show, for the tiles. */
  pictures: string[]
}) {
  const layout = useEpisodeLayout()
  const [open, setOpen] = useState(false)
  const close = useCallback(() => setOpen(false), [])
  const button = useRef<HTMLButtonElement>(null)
  const box = useRef<HTMLDivElement>(null)
  const mounted = useDialog(open, close, box, 0)

  useEffect(() => {
    if (!open) return
    const onDown = (e: PointerEvent) => {
      if (![box, button].some(r => r.current?.contains(e.target as Node))) close()
    }
    window.addEventListener('pointerdown', onDown)
    return () => window.removeEventListener('pointerdown', onDown)
  }, [open, close])

  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'Escape') {
      // Only the tiles: the list opened over the player closes on Esc too.
      e.stopPropagation()
      close()
    }
    const step = STEPS[e.key]
    if (!step) return
    e.preventDefault()
    e.stopPropagation()
    const tiles = [...box.current!.querySelectorAll('button')]
    const at = tiles.indexOf(document.activeElement as HTMLButtonElement)
    tiles[at < 0 ? 0 : Math.max(0, Math.min(tiles.length - 1, at + step))].focus()
  }

  return (
    <>
      <button
        ref={button}
        type="button"
        onClick={() => setOpen(!open)}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={`Episode layout: ${NAMES[layout]}`}
        title="Episode layout"
        className={`flex h-8 w-11.5 max-lg:h-11 max-lg:w-13.5 items-center justify-center gap-1 rounded-[10px] transition-colors ${
          layout === 'list' ? 'bg-white/6 text-base-content/85' : 'bg-primary/22 text-primary'
        } ${open ? 'ring-2 ring-primary/70' : ''}`}
      >
        <Icon d={ICONS[layout]} className="size-[17px]" />
        <svg className={`size-2.5 opacity-75 ${open ? 'rotate-180' : ''}`} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={3.2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 9l7 7 7-7" /></svg>
      </button>
      {mounted && (
        <div
          ref={box}
          role="dialog"
          aria-label="Episode layout"
          tabIndex={-1}
          onKeyDown={onKey}
          className="absolute right-0 top-full z-10 mt-1.5 grid w-64 cursor-default grid-cols-2 gap-1 rounded-[14px] border border-white/9 bg-[hsl(205_45%_12%)] p-1.5 shadow-[0_14px_40px_#000a] outline-none"
        >
          {EPISODE_LAYOUTS.map(l => (
            <button
              key={l}
              type="button"
              aria-pressed={l === layout}
              onClick={() => { setEpisodeLayout(l); close() }}
              className={`rounded-[10px] p-1.5 text-center text-xs font-semibold hover:bg-white/7 ${l === layout ? 'text-primary' : ''}`}
            >
              <span aria-hidden="true" className={`mb-1.5 block h-18 overflow-hidden rounded-[7px] bg-base-100 p-1.5 ${l === layout ? 'ring-2 ring-primary' : ''}`}>
                <Sketch layout={l} pictures={pictures} />
              </span>
              {NAMES[l]}
            </button>
          ))}
        </div>
      )}
    </>
  )
}

/** A small drawing of a layout. */
function Sketch({ layout, pictures }: { layout: EpisodeLayout; pictures: string[] }) {
  const line = 'block h-0.75 rounded-full bg-base-content/35'
  const picture = (i: number, className: string) => (
    <span key={i} className={`block overflow-hidden rounded-[3px] bg-base-300 ${className}`}>
      {pictures[i] && <img src={pictures[i]} alt="" className="h-full w-full object-cover" onError={e => { e.currentTarget.hidden = true }} />}
    </span>
  )
  if (layout === 'list') return <span className="flex h-full flex-col justify-around">{[0, 1, 2, 3, 4].map(i => <span key={i} className={line} />)}</span>
  if (layout === 'cinema') return <span className="grid gap-1">{[0, 1].map(i => picture(i, 'aspect-video'))}</span>
  if (layout === 'grid') return <span className="grid grid-cols-2 gap-1">{[0, 1, 2, 3].map(i => picture(i, 'h-7'))}</span>
  return (
    <span className="grid gap-1">
      {[0, 1, 2].map(i => (
        <span key={i} className="flex items-center gap-1.5">
          {picture(i, 'h-[17px] w-8 shrink-0')}
          <span className="grid flex-1 gap-1"><span className={line} /><span className={`${line} w-3/5`} /></span>
        </span>
      ))}
    </span>
  )
}

function Icon({ d, className }: { d: string; className: string }) {
  return (
    <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={d} /></svg>
  )
}
