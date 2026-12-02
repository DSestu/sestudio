import { useState } from 'react'
import ResponsiveModal from '../ResponsiveModal'
import { nameError } from '../../playlistName'

/** Asks for the name the Queue is saved under; a server refusal stays inline and the dialog open. */
export default function SaveQueueDialog({ initial, taken, onSave, onClose }: {
  initial: string
  taken: string[]
  onSave: (name: string) => Promise<unknown>
  onClose: () => void
}) {
  const [name, setName] = useState(initial)
  const [fail, setFail] = useState('')
  const [busy, setBusy] = useState(false)
  const err = nameError(name, taken)
  const submit = () => {
    if (err || busy) return
    setBusy(true)
    onSave(name.trim()).then(onClose, (e: Error) => { setFail(e.message); setBusy(false) })
  }
  return (
    <ResponsiveModal onClose={onClose} boxClassName="flex flex-col gap-3">
      <h2 className="text-base font-semibold">Save the Queue as a playlist</h2>
      <input
        className="input input-bordered w-full" aria-label="Playlist name" autoFocus value={name}
        onFocus={e => e.currentTarget.select()}
        onChange={e => { setName(e.target.value); setFail('') }}
        onKeyDown={e => { if (e.key === 'Enter') submit(); else if (e.key === 'Escape') onClose() }}
      />
      {(name !== initial || fail) && (err || fail) && <p className="-mt-2 text-xs text-error">{fail || err}</p>}
      <div className="flex justify-end gap-2">
        <button className="btn btn-ghost" onClick={onClose}>Cancel</button>
        <button className="btn btn-primary" disabled={!!err || busy} onClick={submit}>Save</button>
      </div>
    </ResponsiveModal>
  )
}
