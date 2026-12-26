import type { StorageInfo } from '../../api'
import { sinceLabel } from '../../storageChoice'

/** A share opened through a bridge that is away (SPEC-storage §10.5, M): what brings it back. */
export default function AwayBanner({ storage }: { storage?: StorageInfo }) {
  if (storage?.kind !== 'bridged' || storage.state !== 'offline') return null
  return (
    <div role="status" className="flex items-start gap-2.5 rounded-box border border-warning/40 bg-warning/10 px-3 py-2.5 text-sm">
      <svg className="w-4.5 h-4.5 mt-0.5 shrink-0 text-warning" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} strokeLinecap="round" aria-hidden="true">
        <path d="M2.5 9a14 14 0 0119 0M5.5 12.5a9.5 9.5 0 0113 0M8.6 15.9a5 5 0 016.8 0M12 19h.01" />
      </svg>
      <div>
        <p>
          <b>Away{storage.since ? ` since ${sinceLabel(storage.since)}` : ''}.</b>{' '}
          {storage.wifi
            ? <>It opens again when {storage.via_label} joins <b>{storage.wifi}</b>.</>
            : <>It opens again when {storage.via_label} is back on its network.</>}
        </p>
        <p className="text-xs text-base-content/60 mt-0.5">Its titles stay here, greyed, until then.</p>
      </div>
    </div>
  )
}
