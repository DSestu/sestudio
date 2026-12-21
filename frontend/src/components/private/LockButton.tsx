import { GLASS_BUTTON } from '../../pageHeader'
import { lock, usePrivateOpen } from '../../privateMode'

/** The open-lock glyph: the lock button, and the "Unlocked" group labels. */
export function OpenLock({ className = 'w-[18px] h-[18px]' }: { className?: string }) {
  return (
    <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="5" y="11" width="14" height="10" rx="2" />
      <path d="M8 11V8a4 4 0 0 1 7.6-1.7" />
    </svg>
  )
}

/** The small group label above private storages (M2). */
export function UnlockedLabel() {
  return (
    <span className="flex items-center gap-1.5 px-3 pt-1 pb-0.5 text-xs font-semibold text-base-content/50">
      <OpenLock className="w-3.5 h-3.5" />Unlocked
    </span>
  )
}

/** The open-lock glyph, there only while the device is in private mode. One tap locks; no toast (F1). */
export default function LockButton() {
  if (!usePrivateOpen()) return null
  return (
    <button onClick={() => { void lock() }} aria-label="Lock" title="Lock" className={GLASS_BUTTON}>
      <OpenLock />
    </button>
  )
}
