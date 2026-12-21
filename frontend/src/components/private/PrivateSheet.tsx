import { type FormEvent, useState } from 'react'
import ResponsiveModal from '../ResponsiveModal'
import { useModalBack } from '../../useModalBack'
import { closePrivateSheet, savePassphrase, tryUnlock, useSheetMode, type SheetMode } from '../../privateMode'

/** Mounted once (AppShell); opened with openPrivateSheet(mode). */
export default function PrivateSheet() {
  const mode = useSheetMode()
  return mode ? <Sheet mode={mode} /> : null
}

const COPY: Record<SheetMode, { title: string; note?: string; action: string }> = {
  enter: { title: 'Passphrase', action: 'Unlock' },
  set: {
    title: 'Set a passphrase',
    note: 'Type it in Search and press Enter to unlock. If you forget it, only sestudio private reset on the server sets a new one.',
    action: 'Save and unlock',
  },
  change: { title: 'Change passphrase', note: 'Other devices in private mode stay in until they lock.', action: 'Change' },
}

function Sheet({ mode }: { mode: SheetMode }) {
  useModalBack(true, closePrivateSheet)
  const [pass, setPass] = useState('')
  const [again, setAgain] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const { title, note, action } = COPY[mode]
  const enter = mode === 'enter'

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (busy || !pass) return
    setBusy(true)
    const err = enter ? ((await tryUnlock(pass)) ? null : "That's not it.") : await savePassphrase(pass, again)
    setBusy(false)
    if (err) setError(err)
    else closePrivateSheet()
  }

  const field = 'input input-bordered w-full h-11'
  return (
    <ResponsiveModal onClose={closePrivateSheet} boxClassName="max-w-sm">
      <form onSubmit={submit} className="flex flex-col gap-3">
        <h2 className="font-semibold tracking-tight text-lg">{title}</h2>
        {note && <p className="text-sm text-base-content/60">{note}</p>}
        <label className="flex flex-col gap-1 text-sm text-base-content/60">
          {!enter && 'New passphrase'}
          <input
            type="password" autoFocus value={pass} aria-label={enter ? 'Passphrase' : 'New passphrase'}
            autoComplete={enter ? 'off' : 'new-password'} className={field}
            onChange={e => { setPass(e.target.value); setError(null) }}
          />
        </label>
        {!enter && (
          <label className="flex flex-col gap-1 text-sm text-base-content/60">
            Again
            <input
              type="password" value={again} autoComplete="new-password" className={field}
              onChange={e => { setAgain(e.target.value); setError(null) }}
            />
          </label>
        )}
        {error && <p role="alert" className="text-error text-sm">{error}</p>}
        <div className="flex justify-end gap-2 mt-2">
          <button type="button" onClick={closePrivateSheet} className="btn btn-ghost min-h-10">Cancel</button>
          <button type="submit" disabled={busy || !pass} className="btn btn-primary min-h-10">{action}</button>
        </div>
      </form>
    </ResponsiveModal>
  )
}
