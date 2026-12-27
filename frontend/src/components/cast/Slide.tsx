import type { KeyboardEvent } from 'react'

/** A slider drawn thin, as easy to catch as a full one. */
export default function Slide({ label, says, value, max, disabled, tint = 'bg-primary', className = '', onMove, onLetGo, onKey }: {
  label: string
  /** *value* in words. */
  says: string
  value: number
  max: number
  disabled?: boolean
  tint?: string
  className?: string
  onMove: (value: number) => void
  onLetGo?: () => void
  onKey: (e: KeyboardEvent<HTMLInputElement>) => void
}) {
  const at = max > 0 ? Math.max(0, Math.min(1, value / max)) : 0
  return (
    <div className={`relative h-8 max-lg:h-11 ${disabled ? 'opacity-50' : ''} ${className}`}>
      <span aria-hidden="true" className="absolute inset-x-0 top-1/2 h-1 -translate-y-1/2 overflow-hidden rounded-full bg-base-content/20">
        <i className={`absolute inset-0 origin-left ${tint}`} style={{ transform: `scaleX(${at})` }} />
      </span>
      <input
        type="range" min={0} max={max || 1} step="any" value={Math.min(value, max || 1)} disabled={disabled}
        aria-label={label} aria-valuetext={says}
        onChange={e => onMove(Number(e.target.value))} onPointerUp={onLetGo} onPointerCancel={onLetGo} onKeyDown={onKey}
        className="peer absolute inset-0 m-0 size-full cursor-pointer touch-none opacity-0 disabled:cursor-default"
      />
      {/* As far from each end as a native thumb, so it stays under the finger. */}
      <u aria-hidden="true" className="pointer-events-none absolute top-1/2 size-4 -translate-1/2 rounded-full bg-base-content outline-offset-2 peer-focus-visible:outline-2 peer-focus-visible:outline-primary" style={{ left: `calc(8px + ${at} * (100% - 16px))` }} />
    </div>
  )
}
