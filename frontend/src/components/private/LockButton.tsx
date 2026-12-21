import { GLASS_BUTTON } from '../../pageHeader'
import { lock, usePrivateOpen } from '../../privateMode'

/** The open-lock glyph, there only while the device is in private mode. One tap locks; no toast (F1). */
export default function LockButton() {
  if (!usePrivateOpen()) return null
  return (
    <button onClick={() => { void lock() }} aria-label="Lock" title="Lock" className={GLASS_BUTTON}>
      <svg className="w-[18px] h-[18px]" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <rect x="5" y="11" width="14" height="10" rx="2" />
        <path d="M8 11V8a4 4 0 0 1 7.6-1.7" />
      </svg>
    </button>
  )
}
