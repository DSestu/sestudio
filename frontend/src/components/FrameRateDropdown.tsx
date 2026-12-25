import { useEffect, useRef } from 'react'
import { fpsLabel, GLOW_EASE, isDrawn, LIVE_GLOW } from '../frameRates'
import AiBadge from './AiBadge'

/** The frame rate picker folded into one button, for a phone's width: the
 *  rate playing, opening onto the others. A native select cannot hold the AI
 *  mark, so this is a menu. */
/** "Live" beside a rate whose AI frames are on screen. */
function LiveTag() {
  return <span className="text-[10px] font-semibold uppercase tracking-wide opacity-80">live</span>
}

export default function FrameRateDropdown({ label, source, rates, value, onChange, waiting, live, disabled, inline, note }: {
  /** What it picks, for screen readers: the button itself shows only a rate. */
  label: string
  /** The source's own frame rate, 0 while unknown. */
  source: number
  /** Rates on offer besides it. */
  rates: number[]
  /** The rate picked, 0 for the source's own. */
  value: number
  onChange: (fps: number) => void
  /** The rate picked is drawn by AI, and those frames are not on screen yet. */
  waiting?: boolean
  /** The rate picked is drawn by AI, and those frames are on screen. */
  live?: boolean
  disabled?: boolean
  /** Opens in place, pushing what follows down, rather than over it: inside
   *  a panel that clips what overflows it. */
  inline?: boolean
  /** Said under the rates: why there are no more. */
  note?: string | null
}) {
  const menu = useRef<HTMLDetailsElement>(null)
  // Closes on a click outside it: the click, not the press, or folding the menu
  // in place would move what is being pressed from under the pointer.
  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      if (menu.current && !menu.current.contains(e.target as Node)) menu.current.open = false
    }
    document.addEventListener('click', onClick, true)
    return () => document.removeEventListener('click', onClick, true)
  }, [])
  const own = source ? fpsLabel(source) : 'Source'
  const name = (fps: number) => (fps ? String(fps) : own)
  return (
    <details
      ref={menu}
      className={inline ? '' : 'dropdown'}
      onKeyDown={e => {
        if (e.key !== 'Escape' || !menu.current?.open) return
        // Only the menu: the sheet around it closes on the next Esc.
        e.stopPropagation()
        menu.current.open = false
        menu.current.querySelector('summary')?.focus()
      }}
    >
      <summary
        onClick={e => { if (disabled) e.preventDefault() }}
        aria-disabled={disabled}
        className={`btn btn-sm btn-outline gap-1.5 ${GLOW_EASE} ${live ? LIVE_GLOW : ''} ${disabled ? 'btn-disabled' : ''}`}
        aria-label={`${label}: ${value ? `${value} fps` : own}${live ? ', AI frames playing' : ''}`}
      >
        {value ? `${value} fps` : own}
        {live && <LiveTag />}
        {isDrawn(value, source) && <AiBadge waiting={waiting} />}
        <svg className="w-3 h-3 opacity-60" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5} aria-hidden="true">
          <path strokeLinecap="round" strokeLinejoin="round" d="M19 9l-7 7-7-7" />
        </svg>
      </summary>
      <ul className={`menu bg-base-200 rounded-box mt-1 p-1 ${note ? 'w-48' : 'w-32'} ${inline ? '' : 'dropdown-content z-20 shadow-lg'}`}>
        {[0, ...rates].map(fps => (
          <li key={fps}>
            <button
              type="button"
              className={`justify-between ${value === fps ? 'menu-active' : ''}`}
              aria-pressed={value === fps}
              onClick={() => {
                onChange(fps)
                if (menu.current) menu.current.open = false
              }}
            >
              {name(fps)}
              {isDrawn(fps, source) && <AiBadge />}
            </button>
          </li>
        ))}
        {note && <li className="px-3 py-1.5 text-xs text-base-content/60 text-wrap">{note}</li>}
      </ul>
    </details>
  )
}
