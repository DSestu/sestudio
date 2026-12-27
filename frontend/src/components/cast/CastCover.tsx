import { useAnalysis } from '../../musicQueue'
import { DEFAULT_HUE } from '../music/format'

/** What stands for a sound where a video has its picture. */
export default function CastCover({ track, className }: { track?: string; className: string }) {
  const hue = useAnalysis(track)?.hue ?? DEFAULT_HUE
  return (
    <span aria-hidden="true" className={`grid shrink-0 place-items-center ${className}`} style={{ background: `oklch(24% .05 ${hue})`, color: `oklch(76% .14 ${hue})` }}>
      <svg className="size-1/2" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
        <path d="M9 18V5l12-2v13M9 18a3 3 0 11-6 0 3 3 0 016 0zm12-2a3 3 0 11-6 0 3 3 0 016 0z" />
      </svg>
    </span>
  )
}
