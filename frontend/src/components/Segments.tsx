import type { KeyboardEvent } from 'react'
import Roll from './watch/Roll'

/** Choices beyond this many go on two rows. */
const ONE_ROW = 7

export interface Choice {
  id: string
  text: string
  /** *text* is a number that changes where it stands. */
  rolls?: boolean
  /** A second, smaller line under *text*. */
  sub?: string
  /** Said instead of *text*, where that alone is not clear. */
  name?: string
  on: boolean
  /** Not to be had at the quality picked. */
  off?: boolean
  /** Why it would not play well. */
  trouble?: string | null
  /** Asked for, and not yet what plays. */
  busy?: boolean
  /** What it would change, to show its cost. */
  peek?: { height?: number; rate?: number }
  pick: () => void
}

/** One group of choices: Tab reaches it, the arrows move inside it. They only
 *  move, as each pick has the server start over. *fill*: how far the chosen AI
 *  rate is from showing, 1 once it does; omitted outside AI's. */
export default function Segments({ label, choices, onPeek, fill, className = 'bg-base-100' }: {
  label: string
  choices: Choice[]
  onPeek?: (peek: { height?: number; rate?: number } | null) => void
  fill?: number
  /** Its background, to stand out where it sits. */
  className?: string
}) {
  const rows = choices.length > ONE_ROW ? 2 : 1
  const columns = Math.ceil(choices.length / rows)
  const at = choices.findIndex(c => c.on)
  const move = (e: KeyboardEvent<HTMLDivElement>) => {
    const by = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key]
    if (!by) return
    e.preventDefault()
    const all = [...e.currentTarget.querySelectorAll('button')]
    const from = all.indexOf(document.activeElement as HTMLButtonElement)
    all[(from + by + all.length) % all.length].focus()
  }
  return (
    <div
      role="radiogroup"
      aria-label={label}
      onKeyDown={move}
      onPointerLeave={() => onPeek?.(null)}
      onBlur={() => onPeek?.(null)}
      className={`relative grid rounded-lg p-[3px] ${className}`}
      style={{ gridTemplateColumns: `repeat(${columns},minmax(0,1fr))` }}
    >
      {at >= 0 && (
        <span
          aria-hidden="true"
          className={`absolute left-[3px] top-[3px] overflow-hidden rounded-md transition-[translate] duration-180 ease-smooth motion-reduce:transition-none ${fill === undefined ? 'bg-primary' : 'bg-[#3b2a63]'}`}
          style={{
            width: `calc((100% - 6px) / ${columns})`, height: `calc((100% - 6px) / ${rows})`,
            translate: `${(at % columns) * 100}% ${Math.floor(at / columns) * 100}%`,
          }}
        >
          {fill !== undefined && (
            <i
              className="absolute inset-0 origin-left bg-linear-to-br from-[#7c3aed] to-[#db2777] transition-transform duration-1000 ease-linear motion-reduce:transition-none"
              style={{ transform: `scaleX(${fill})` }}
            />
          )}
        </span>
      )}
      {choices.map((c, i) => (
        <button
          key={c.id}
          type="button"
          role="radio"
          aria-checked={c.on}
          aria-disabled={c.off || undefined}
          aria-label={c.busy || c.trouble ? [c.name ?? c.text, c.busy && 'changing', c.trouble].filter(Boolean).join(', ') : c.name}
          title={c.trouble ? c.trouble[0].toUpperCase() + c.trouble.slice(1) : undefined}
          tabIndex={i === Math.max(0, at) ? 0 : -1}
          onClick={() => { if (!c.off && !c.on) c.pick() }}
          onPointerEnter={e => { if (e.pointerType === 'mouse') onPeek?.(c.off ? null : c.peek ?? null) }}
          onFocus={e => { if (e.currentTarget.matches(':focus-visible')) onPeek?.(c.off ? null : c.peek ?? null) }}
          className={`relative h-8.5 max-lg:h-11 rounded-md text-[13px] tabular-nums transition-colors duration-180 ${
            c.busy ? 'text-base-content inset-ring-1 inset-ring-base-content/50' : c.on ? `font-semibold ${fill === undefined ? 'text-primary-content' : 'text-white'}`
              : c.off ? 'cursor-default text-base-content/60' : 'text-base-content/75 hover:text-base-content'
          }`}
        >
          {c.sub ? <span className="block leading-[1.1] max-lg:text-xs">{c.text}<span className="block text-[11px] font-normal">{c.sub}</span></span> : c.rolls ? <Roll k={c.text} mode="roll">{c.text}</Roll> : c.text}
          {c.busy && <span aria-hidden="true" className="loading loading-spinner absolute left-1 top-1 size-2.5" />}
          {c.trouble && (
            <svg className={`absolute right-0.5 top-0.5 size-2 ${c.on ? '' : 'text-warning'}`} viewBox="0 0 12 12" fill="currentColor" aria-hidden="true">
              <path d="M6 1l5.500 10H.5z" />
            </svg>
          )}
        </button>
      ))}
    </div>
  )
}
