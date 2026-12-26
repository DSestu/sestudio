import { whereOf } from '../../storageChoice'
import type { DownloadChoices } from '../../useDownloadChoices'
import { StorageGlyph } from '../downloaded/StorageSwitcher'
import { UnlockedLabel } from '../private/LockButton'

/** Private mode only: a private storage takes the download instead of the usual one. */
export default function SaveTo({ choices: { dest, target, priv, saveTo, setSaveTo } }: { choices: DownloadChoices }) {
  if (dest !== 'server' || !priv.length) return null
  return (
    <div role="radiogroup" aria-label="Save to" className="flex flex-col gap-1.5">
      <span className="text-xs text-base-content/75">Save to</span>
      {[...(target ? [target] : []), ...priv].map((s, i) => {
        const id = s.private ? s.id : ''
        return (
          <div key={s.id} className="contents">
            {i === (target ? 1 : 0) && <UnlockedLabel />}
            <button
              type="button"
              role="radio"
              aria-checked={id === saveTo}
              onClick={() => setSaveTo(id)}
              className={`flex items-center gap-2.5 text-left rounded-box border px-3 py-2 max-lg:min-h-11 transition-colors ${
                id === saveTo ? 'border-primary bg-primary/10' : 'border-base-content/15 hover:border-primary/50'
              }`}
            >
              <StorageGlyph storage={s} className="w-4 h-4" />
              <span className="min-w-0 flex-1 text-sm truncate">{s.label}<span className="font-mono text-xs text-base-content/60"> · {whereOf(s)}</span></span>
            </button>
          </div>
        )
      })}
    </div>
  )
}
