/** The spinner and word a row shows while its harmony and energy are being worked out. */
export function Analysing() {
  return (
    <span className="inline-flex items-center gap-1 text-xs text-base-content/65" title="Analysing its notes and energy. Harmony actions turn on when it's done.">
      <span className="loading loading-spinner loading-xs" aria-hidden="true" />
      Analysing…
    </span>
  )
}

/** A track's energy as a level, 0..100 on a fixed scale (SPEC-blend): a short amber bar and the number, no name.
 *  `bare` drops the number, for tight rows. Nothing while it has no reading. */
export function EnergyLevel({ value, bare }: { value?: number | null; bare?: boolean }) {
  if (value == null) return null
  const v = Math.max(0, Math.min(100, Math.round(value)))
  return (
    <span role="img" aria-label={`Energy ${v} of 100`} title={`Energy ${v} of 100`} className="inline-flex items-center gap-1 shrink-0 align-middle">
      <i className="relative block h-1.5 w-8 overflow-hidden rounded-full bg-white/10"><b className="absolute inset-y-0 left-0 rounded-full" style={{ width: `${v}%`, background: 'oklch(82% .11 75)' }} /></i>
      {!bare && <span className="text-xs tabular-nums text-base-content/65">{v}</span>}
    </span>
  )
}
