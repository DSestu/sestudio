import { type FormEvent, useState } from 'react'
import ResponsiveModal from '../ResponsiveModal'
import { useModalBack } from '../../useModalBack'
import { closeCastLock, useCastLockDialog, type CastLockDialog } from '../../castLock'
import { allowCast, setCastProtection } from '../../privateMode'
import { Glyph } from './glyphs'

/** Mounted once (AppShell); opened with askCast() or askProtectionOff(). */
export default function CastLock() {
  const dialog = useCastLockDialog()
  return dialog && <Dialog key={dialog.at === 'cast' ? dialog.ask.url : 'off'} dialog={dialog} />
}

const close = () => closeCastLock()

/** Red: locked. Amber: protection being turned off. */
function Dialog({ dialog }: { dialog: CastLockDialog }) {
  useModalBack(true, close)
  const off = dialog.at === 'off'
  const ask = off ? null : dialog.ask
  const [confirmed, setConfirmed] = useState(false)
  const [pass, setPass] = useState('')
  const [wrong, setWrong] = useState(false)
  const [busy, setBusy] = useState(false)
  const typing = off || confirmed

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (!typing) return setConfirmed(true)
    if (busy || !pass) return
    setBusy(true)
    const pt = ask ? await allowCast(ask.url, pass) : (await setCastProtection(false, pass)) ? '' : null
    setBusy(false)
    if (pt === null) setWrong(true)
    else closeCastLock(pt)
  }

  const disc = off ? 'bg-warning text-warning-content' : 'bg-error text-error-content'
  return (
    <ResponsiveModal onClose={close} boxClassName="max-w-md p-0">
      {/* The video on the TV it would go to, without its colours until it is allowed. */}
      <div aria-hidden="true" className="grid justify-items-center bg-base-300 px-6 pt-7">
        <div className={`relative w-full max-w-76 aspect-[16/8.6] overflow-hidden isolate bg-clip-padding rounded-[10px] border-[5px] border-black/70 ${off ? 'bg-warning/80' : 'bg-error/80'}`}>
          {/* A frame of it: a private video has no poster of its own. */}
          {ask && <img src={ask.url.replace(/^\/api\/downloaded\/\w+\?/, '/api/downloaded/thumb?v=2&')} alt="" onError={e => { e.currentTarget.hidden = true }} className="size-full object-cover mix-blend-luminosity" />}
          <span className={`absolute inset-0 m-auto size-15 rounded-full grid place-items-center shadow-lg ${disc}`}>
            <Glyph d={off ? 'open' : 'lock'} className="size-7" />
          </span>
        </div>
        <div className="h-4 w-23 bg-black/70 [clip-path:polygon(28%_0,72%_0,78%_65%,100%_100%,0_100%,22%_65%)]" />
      </div>
      <form onSubmit={submit} className="p-6 pt-5">
        <h2 className="text-xl font-semibold tracking-tight text-balance">
          {off ? 'Turn off cast protection?' : confirmed ? 'Enter your passphrase' : 'Cast this private video?'}
        </h2>
        <p className="mt-1.5 text-sm leading-relaxed text-base-content/75">
          {off ? 'Private videos will play on a TV without asking, from any device in private mode.'
            : confirmed ? <>It unlocks one cast of {ask!.name}. The next cast asks again.</>
              : <><b className="font-semibold text-base-content">{ask!.name}</b>{ask!.tv && ` on ${ask!.tv}`}. Anyone near the TV will see it.</>}
        </p>
        {typing && (
          <label className="relative mt-4 block">
            <Glyph d="key" className={`absolute left-3.5 top-1/2 z-10 size-5 -translate-y-1/2 ${wrong ? 'text-error' : 'text-base-content/70'}`} />
            <input
              type="password" autoFocus autoComplete="off" aria-label="Passphrase" placeholder="Passphrase"
              value={pass} aria-invalid={wrong}
              onChange={e => { setPass(e.target.value); setWrong(false) }}
              className={`input input-bordered h-13 w-full pl-11 text-base ${wrong ? 'input-error' : ''}`}
            />
          </label>
        )}
        {wrong && <p role="alert" className="mt-2 text-sm font-medium text-error">That's not it.</p>}
        <div className="mt-5 flex gap-2.5">
          <button type="button" onClick={close} className="btn flex-1 min-h-11">{off ? 'Keep it on' : 'Cancel'}</button>
          <button type="submit" disabled={busy || (typing && !pass)} className={`btn flex-1 min-h-11 ${off ? 'btn-warning' : 'btn-error'}`}>
            {off ? 'Turn off' : confirmed ? 'Unlock' : 'Yes, cast it'}
          </button>
        </div>
      </form>
    </ResponsiveModal>
  )
}
