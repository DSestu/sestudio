import { useEffect, useRef, useState } from 'react'
import { storagesApi } from '../../api'
import type { useFreeboxAway } from '../../freeboxAway'
import { VPN_TROUBLE } from '../../storageChoice'

export function FileButton({ onFile, children, className }: { onFile: (f: File | undefined) => void; children: string; className: string }) {
  const input = useRef<HTMLInputElement>(null)
  return (
    <>
      {/* No `accept`: Android knows no type for .conf and would grey the file out. */}
      <input ref={input} type="file" hidden onChange={e => { onFile(e.target.files?.[0]); e.target.value = '' }} />
      <button type="button" className={className} onClick={() => input.current?.click()}>{children}</button>
    </>
  )
}
const BoxIcon = () => (
  <svg className="w-5 h-5 shrink-0 text-base-content/70" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M4.5 4h15A1.5 1.5 0 0121 5.5v4a1.5 1.5 0 01-1.5 1.5h-15A1.5 1.5 0 013 9.5v-4A1.5 1.5 0 014.5 4zM4.5 13h15a1.5 1.5 0 011.5 1.500v4a1.5 1.5 0 01-1.5 1.500h-15A1.5 1.5 0 013 18.500v-4A1.5 1.5 0 014.5 13zM7 7.500h.01M7 16.500h.01" />
  </svg>
)

const field = 'input input-bordered w-full'

export default function FreeboxAway({ away }: { away: ReturnType<typeof useFreeboxAway> }) {
  const { step, busy, error, file, found } = away
  const [over, setOver] = useState(false)
  const [available, setAvailable] = useState(true)
  useEffect(() => {
    storagesApi.vpnAvailable().then(r => setAvailable(r.available), () => {})
  }, [])

  if (!available) {
    return <p className="text-sm text-base-content/60">A Freebox in another home can't be opened from this computer yet: its VPN program has no version for it.</p>
  }
  if (step === 'file') {
    return (
      <>
        <p className="text-sm text-base-content/60">Opens a Freebox in another home, through its own VPN. Nothing to install there.</p>
        <div
          onDragOver={e => { e.preventDefault(); setOver(true) }}
          onDragLeave={() => setOver(false)}
          onDrop={e => { e.preventDefault(); setOver(false); void away.take(e.dataTransfer.files[0]) }}
          className={`flex flex-col items-center gap-2.5 sm:rounded-box sm:border-[1.5px] sm:border-dashed sm:px-4 sm:py-6 transition-colors duration-160 ${over ? 'border-primary bg-primary/10' : 'border-base-content/20'}`}
        >
          <span className="hidden sm:block text-sm">Drop the Freebox's .conf file here</span>
          <FileButton onFile={f => void away.take(f)} className="btn btn-primary max-sm:w-full">Choose the file</FileButton>
        </div>
        {error && <p role="alert" className="text-sm text-error">{error}</p>}
        <div className="rounded-box bg-base-200 px-3.5 py-3 text-sm">
          <p className="font-medium">Where to get it, in that Freebox's settings</p>
          <ol className="list-decimal pl-5 mt-2 flex flex-col gap-1.5 text-base-content/75 marker:text-base-content/50">
            <li><b className="font-medium text-base-content">Partage Windows</b>: turn sharing on, with a login.</li>
            <li><b className="font-medium text-base-content">Mode avancé › Serveur VPN › WireGuard</b>: tick Activer.</li>
            <li><b className="font-medium text-base-content">Utilisateurs</b>: add one of type WireGuard, for this sestudio only.</li>
            <li>Back in <b className="font-medium text-base-content">WireGuard</b>: save that user's file.</li>
          </ol>
        </div>
      </>
    )
  }
  const reached = step === 'login' || step === 'shares'
  return (
    <>
      <div className="flex items-center gap-3 rounded-box bg-base-200 px-3 py-2.5 text-sm">
        <BoxIcon />
        <span className="min-w-0 flex-1" aria-live="polite">
          <span className="block font-medium truncate">{reached ? found?.model : file?.name}</span>
          <span className={`block text-xs ${reached ? 'text-success' : 'text-base-content/60'}`}>
            {reached ? 'Connected through its VPN' : step === 'connecting' ? 'Connecting to this Freebox…' : 'The file is fine'}
          </span>
        </span>
        {busy && <span className="loading loading-spinner loading-sm text-primary" aria-hidden="true" />}
        {step !== 'connecting' && <FileButton onFile={f => void away.take(f)} className="btn btn-ghost btn-sm text-primary font-medium">Change file</FileButton>}
      </div>
      {step === 'login' && (
        <>
          <div className="flex gap-2">
            <label className="block flex-1 min-w-0">
              <span className="text-sm text-base-content/60">User</span>
              <input value={away.username} onChange={e => away.setUsername(e.target.value)} autoComplete="off" autoCapitalize="off" spellCheck={false} className={field} autoFocus />
            </label>
            <label className="block flex-1 min-w-0">
              <span className="text-sm text-base-content/60">Password</span>
              <input value={away.password} onChange={e => away.setPassword(e.target.value)} type="password" autoComplete="new-password" className={field} />
            </label>
          </div>
          {error && <p role="alert" className="text-sm text-error">{error}</p>}
          <p className="text-xs text-base-content/50">The login set in Partage Windows, not the Freebox's own password. Kept on this server, never shown again.</p>
        </>
      )}
      {step === 'shares' && (found?.shares.length ? (
        <fieldset className="flex flex-col gap-2">
          <legend className="text-sm text-base-content/60 mb-1">Share</legend>
          {found.shares.map(s => (
            <label key={s.name} className={`flex items-center gap-3 min-h-12 rounded-box border px-3.5 cursor-pointer transition-colors duration-160 ${away.share === s.name ? 'border-primary' : 'border-base-300'}`}>
              <input type="radio" name="away-share" className="radio radio-primary radio-sm" checked={away.share === s.name} onChange={() => away.setShare(s.name)} />
              <span className="flex-1 min-w-0 truncate text-sm">{s.name}</span>
              <span className="text-xs text-base-content/55">{s.write ? 'Read and write' : 'Read only'}</span>
            </label>
          ))}
        </fieldset>
      ) : <p role="alert" className="text-sm text-error">This Freebox shares no disk. Turn it on in its Partage Windows.</p>)}
      {step === 'trouble' && found && (
        <>
          <div role="alert" className="rounded-box bg-error/12 px-3.5 py-3 text-sm">
            <p className="font-medium text-error">{VPN_TROUBLE[found.state] ?? VPN_TROUBLE.silent}</p>
            {found.state === 'silent' && (
              <ul className="list-disc pl-5 mt-2 flex flex-col gap-1.5 text-base-content/80">
                <li>Is its VPN server still on, and this user still listed?</li>
                <li>Is that home's internet working?</li>
                <li>Never worked? Its VPN port may be outside the range of a shared address. In État de la Freebox, compare the two.</li>
              </ul>
            )}
          </div>
          {found.state === 'silent' && (
            <label className="block">
              <span className="text-sm text-base-content/60">Its address in that home</span>
              <input value={away.address} onChange={e => away.setAddress(e.target.value)} inputMode="decimal" className={`${field} font-mono`} spellCheck={false} />
            </label>
          )}
        </>
      )}
    </>
  )
}
