import type { SourceReport } from '../../api'

/**
 * How many sources have answered and which are still awaited. Laid over the gap
 * above the results (its parent must be positioned), so it comes and goes
 * without moving them.
 */
export default function SearchProgress({ sources, className = '' }: { sources: SourceReport[]; className?: string }) {
  const waiting = sources.filter(s => s.status === 'pending')
  if (!waiting.length) return null
  const answered = sources.length - waiting.length
  const text = `${answered} of ${sources.length} sources answered${
    waiting.length <= 2 ? ` · waiting for ${waiting.map(s => s.name).join(' and ')}` : ''}`
  return (
    <div
      role="progressbar"
      aria-label="Searching"
      aria-valuemin={0}
      aria-valuemax={sources.length}
      aria-valuenow={answered}
      aria-valuetext={text}
      className={`absolute inset-x-0 ${className}`}
    >
      <div className="h-0.5 bg-base-300">
        <div
          className="h-full bg-primary origin-left transition-transform duration-[180ms] ease-smooth motion-reduce:transition-none"
          style={{ transform: `scaleX(${answered / sources.length})` }}
        />
      </div>
      <p className="truncate text-xs leading-[18px] text-base-content/70">{text}</p>
    </div>
  )
}
