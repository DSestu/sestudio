import { useEffect, useRef, useState } from 'react'
import { storagesApi, type FolderCheck, type NearbyRow, type NewStorage } from '../../api'
import { useStorages } from '../../storageChoice'
import FreeboxAway from './FreeboxAway'
import Nearby from './Nearby'
import { fmtSize } from '../../downloadedLibrary'
import { useFreeboxAway } from '../../freeboxAway'
import FolderPicker from '../music/crates/FolderPicker'
import { Segmented } from '../PageHeader'
import ResponsiveModal from '../ResponsiveModal'
import { FORM_PAGE, useSwipeTabs } from '../useSwipeTabs'

const KINDS = [
  { id: 'folder', label: 'Folder' },
  { id: 'server', label: 'Server' },
  { id: 'away', label: 'Freebox away' },
  { id: 'remote_sestudio', label: 'Another sestudio' },
  { id: 'ytmusic_account', label: 'YouTube Music' },
  { id: 'nearby', label: 'Nearby' },
] as const

/** Read in the app, over their own protocol (SPEC-storage §9). */
const PROTOCOLS = [
  { id: 'smb', label: 'SMB', port: 445, hint: 'Windows shares, most NAS' },
  { id: 'sftp', label: 'SFTP', port: 22, hint: 'Over SSH' },
  { id: 'ftp', label: 'FTP', port: 21, hint: 'Seedboxes, old NAS' },
] as const
type Protocol = (typeof PROTOCOLS)[number]['id']
export type Kind = (typeof KINDS)[number]['id']

const HOLDS = [
  { id: 'video', label: 'Video', roles: ['video'] },
  { id: 'music', label: 'Music', roles: ['music'] },
  { id: 'both', label: 'Both', roles: ['video', 'music'] },
] as const

const RCLONE_MOUNT = 'https://rclone.org/commands/rclone_mount/'

/**
 * "Add a storage" (SPEC-storage §8.2): a folder this server can open (a disk, a
 * network share, an rclone mount of an FTP server), checked as it is typed; or
 * one of the music-only sources, another sestudio or a YouTube Music account.
 * What a folder holds is asked, with no default (Q2).
 */
export default function AddStorage({ onClose, onAdded, initial, priv }: {
  onClose: () => void
  onAdded: () => void
  /** Where it opens: a phone card's Look around opens Nearby from that phone. */
  initial?: { kind?: Kind; from?: string; holds?: 'video' | 'music' }
  /** Kept in the private store (video only, never the download target): folders and servers. */
  priv?: boolean
}) {
  const [kind, setKind] = useState<Kind>(initial?.kind ?? 'folder')
  const [from, setFrom] = useState(initial?.from ?? '')
  /** Set when Nearby found it through a bridge: it is opened by that bridge (SPEC-storage §10). */
  const [through, setThrough] = useState('')
  const [auto, setAuto] = useState(true)
  /** A media server found by Nearby: opened read only, with no login (SPEC-storage §11, M5). */
  const [media, setMedia] = useState<NearbyRow | null>(null)
  const bridges = useStorages().filter(s => s.bridge)
  const [path, setPath] = useState('')
  const [browsing, setBrowsing] = useState(false)
  const [label, setLabel] = useState('')
  const [holds, setHolds] = useState<(typeof HOLDS)[number]['id'] | ''>(initial?.holds ?? '')
  const [download, setDownload] = useState(false)
  // Private storages start folder by folder: nothing of them is listed or matched (docs/SPEC-browse-only.md).
  const [browseOnly, setBrowseOnly] = useState(!!priv)
  const [url, setUrl] = useState('')
  const [bridge, setBridge] = useState(false)
  const [token, setToken] = useState('')
  const [cookies, setCookies] = useState('')
  const [protocol, setProtocol] = useState<Protocol>('smb')
  const [host, setHost] = useState('')
  const [port, setPort] = useState('')
  const [share, setShare] = useState('')
  const [remotePath, setRemotePath] = useState('')
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [domain, setDomain] = useState('')
  const [tls, setTls] = useState(false)
  const [tested, setTested] = useState<{ key: string; ok?: number; error?: string; busy?: boolean }>()
  const [check, setCheck] = useState<{ path: string; ok?: FolderCheck; error?: string }>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const away = useFreeboxAway(model => setLabel(l => l || model))

  // Checked as it is typed: found, how many folders, how much room.
  useEffect(() => {
    const p = path.trim()
    if (kind !== 'folder' || !p) return
    let live = true
    const id = window.setTimeout(() => {
      storagesApi.check(p).then(
        ok => {
          if (!live) return
          setCheck({ path: p, ok })
          setLabel(l => l || ok.name)
        },
        e => { if (live) setCheck({ path: p, error: (e as Error).message }) },
      )
    }, 400)
    return () => { live = false; window.clearTimeout(id) }
  }, [kind, path])
  const checked = check && check.path === path.trim() ? check : undefined

  /** Open from Nearby: the Server tab, filled in with what was found. */
  function openFound(row: NearbyRow, via: string) {
    setMedia(row.kind === 'media' && row.location ? row : null)
    if (row.kind === 'media') {
      setThrough(via)
      setKind('server')
      setLabel(row.name)
      return
    }
    setThrough(via)
    setKind('server')
    setProtocol(row.kind)
    setHost(row.host)
    setPort(row.port && row.port !== PROTOCOLS.find(p => p.id === row.kind)?.port ? String(row.port) : '')
    setLabel(row.name !== row.host ? row.name : '')
    // What the check found: the share, and the login that got in (guest, anonymous, or typed).
    if (row.share !== undefined) setShare(row.share)
    if (row.username !== undefined) setUsername(row.username)
    if (row.password !== undefined) setPassword(row.password)
  }

  // Only a folder or a server read here can be opened folder by folder.
  const browsable = !media && !through && (kind === 'folder' || kind === 'server' || (kind === 'away' && away.step === 'shares'))
  const roles = HOLDS.find(h => h.id === holds)?.roles
  const server: NewStorage = {
    kind: protocol, roles: [...(roles ?? ['video'])], label, host: host.trim(),
    port: port.trim() ? Number(port) : null, share, path: remotePath, username, password,
    domain, tls: protocol === 'ftp' && tls,
  }
  // A test answers for the fields it was run with; changing one asks for a new one.
  const serverKey = JSON.stringify({ ...server, label: '', roles: [] })
  const testedNow = tested?.key === serverKey ? tested : undefined
  function test() {
    setTested({ key: serverKey, busy: true })
    storagesApi.test(server).then(
      r => setTested({ key: serverKey, ok: r.folders }),
      e => setTested({ key: serverKey, error: (e as Error).message }),
    )
  }
  const ready = kind === 'away'
    ? away.step === 'shares' ? !!away.share && !!roles : away.step === 'login' ? !!away.username.trim() : away.step === 'trouble'
    : media
    ? kind === 'server'
    : kind === 'folder'
    ? !!checked?.ok && !!roles
    : kind === 'server' ? !!host.trim() && (protocol !== 'smb' || !!share.trim()) && (!!roles || !!through)
      : kind === 'remote_sestudio' ? !!url.trim() && !!token.trim() : true

  async function submit() {
    if (kind === 'away' && away.step !== 'shares') return away.next()
    setBusy(true)
    setError('')
    try {
      if (kind === 'ytmusic_account' && cookies.trim()) {
        await fetch('/api/settings', {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ ytmusic_cookies: cookies }),
        })
      }
      const body: NewStorage = kind === 'away'
        ? {
            kind: 'smb', roles: [...(roles ?? [])], label, vpn_conf: away.file?.conf, host: away.address,
            share: away.share, username: away.username.trim(), password: away.password,
          }
        : kind === 'server' && media
        ? through
          ? { kind: 'bridged', proto: 'upnp', url: media.location, via: through, label, roles: ['video'], auto }
          : { kind: 'upnp', url: media.location, label, roles: ['video'] }
        : kind === 'folder'
        ? { kind, path: path.trim(), label, roles: [...(roles ?? [])], download }
        : kind === 'server' && through
          // Opened by the bridge; the login is kept here (SPEC-storage §10, Q7).
          ? { ...server, kind: 'bridged', proto: protocol, via: through, roles: ['video'], auto }
          : kind === 'server' ? server
          : kind === 'remote_sestudio'
            ? { kind, url, token, label, roles: bridge ? ['video'] : ['music'], bridge }
            : { kind: 'ytmusic_account', roles: ['music'] }
      const sent: NewStorage = browsable ? { ...body, browse_only: browseOnly } : body
      await (priv ? storagesApi.addPrivate({ ...sent, roles: ['video'], download: false } as NewStorage) : storagesApi.add(sent))
      onAdded()
      onClose()
    } catch (e) {
      setError((e as Error).message)
      setBusy(false)
    }
  }

  const field = 'input input-bordered w-full'
  const kinds = KINDS.filter(k => !priv || k.id === 'folder' || k.id === 'server' || k.id === 'away')
  const turn = (id: Kind) => { setKind(id); setThrough(''); setMedia(null) }
  // The Server page's link to the next tab: `pick` exists once the pages are made.
  const pickAway = useRef<() => void>(null)
  const { pager, pick, pill } = useSwipeTabs<Kind>({
    tabs: kinds, tab: kind, keep: false, className: FORM_PAGE,
    onTab: turn,
    page: id => (
      <div className="flex flex-col gap-3">
        {id === 'folder' && (
          <>
            <p className="text-sm text-base-content/60">
              Any folder this server can open: a disk, a network share, an rclone mount.
            </p>
            <label className="block">
              <span className="text-sm text-base-content/60">Folder</span>
              <div className="flex gap-2">
                <input
                  id="storage-path"
                  value={path}
                  onChange={e => setPath(e.target.value)}
                  className={`${field} font-mono`}
                  placeholder="\\nas\films"
                  spellCheck={false}
                  autoFocus
                />
                <button type="button" onClick={() => setBrowsing(b => !b)} className="btn">Browse</button>
              </div>
              {checked?.ok && (
                <span className="text-xs text-success">
                  Found · {checked.ok.folders} {checked.ok.folders === 1 ? 'folder' : 'folders'} · {fmtSize(checked.ok.free)} free
                </span>
              )}
              {checked?.error && <span role="alert" className="text-xs text-error">{checked.error}</span>}
            </label>
            {browsing && (
              <div className="rounded-lg bg-base-200 p-3">
                <FolderPicker onPick={(p, name) => { setPath(p); setLabel(name); setBrowsing(false) }} />
              </div>
            )}
            <label className="block">
              <span className="text-sm text-base-content/60">Name</span>
              <input id="storage-label" value={label} onChange={e => setLabel(e.target.value)} className={field} placeholder="NAS films" />
            </label>
            <fieldset>
              <legend className="text-sm text-base-content/60 mb-1">What does it hold?</legend>
              <div className="join w-full">
                {HOLDS.map(h => (
                  <button
                    key={h.id}
                    type="button"
                    aria-pressed={holds === h.id}
                    onClick={() => setHolds(h.id)}
                    className={`btn join-item flex-1 ${holds === h.id ? 'btn-primary' : ''}`}
                  >
                    {h.label}
                  </button>
                ))}
              </div>
            </fieldset>
            {!priv && <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" className="checkbox checkbox-sm" checked={download} onChange={e => setDownload(e.target.checked)} />
              Send new downloads here
            </label>}
            <p className="text-xs text-base-content/50">
              A server can also be added directly, under Server; or mounted as a folder
              with <a href={RCLONE_MOUNT} target="_blank" rel="noreferrer" className="link">rclone mount</a> and added here.
            </p>
          </>
        )}
        {id === 'server' && media && (
          <>
            <div className="flex items-start gap-2.5 rounded-box bg-base-200 px-3 py-2.5 text-sm">
              <svg className="w-4 h-4 mt-0.5 shrink-0 text-primary" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3 5h18v12H3zM10 9l4 2-4 2zM8 21h8" /></svg>
              <span className="min-w-0">
                <span className="block font-medium">{media.name} · media server</span>
                <span className="block text-xs text-base-content/60">
                  Read only: its films play and can be copied, never changed.
                  {through ? ` Opened through ${bridges.find(b => b.id === through)?.label ?? 'the bridge'}.` : ''}
                </span>
              </span>
              <button type="button" onClick={() => { setMedia(null); setThrough(''); setKind('nearby') }} className="ml-auto link link-primary text-xs no-underline shrink-0">Back</button>
            </div>
            <label className="block">
              <span className="text-sm text-base-content/60">Name</span>
              <input value={label} onChange={e => setLabel(e.target.value)} className={field} placeholder="Freebox · Mum's" autoFocus />
            </label>
          </>
        )}
        {id === 'server' && through && !media && (() => {
          const bridge = bridges.find(b => b.id === through)
          const wifi = bridge?.network?.wifi
          return (
            <>
              <div className="flex items-start gap-2.5 rounded-box bg-base-200 px-3 py-2.5 text-sm">
                <svg className="w-4 h-4 mt-0.5 shrink-0 text-primary" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M7 3.5A1.5 1.5 0 018.5 2h7A1.5 1.5 0 0117 3.5v17a1.5 1.5 0 01-1.5 1.5h-7A1.5 1.5 0 017 20.5zM11 18.5h2" /></svg>
                <span className="min-w-0">
                  <span className="block font-mono text-xs break-all">{protocol}://{host}{protocol === 'smb' && share ? `/${share}` : ''}</span>
                  <span className="block text-xs text-base-content/60">Opened through {bridge?.label ?? 'the bridge'}{wifi ? ` on ${wifi}` : ''}</span>
                </span>
                <button type="button" onClick={() => { setThrough(''); setKind('nearby') }} className="ml-auto link link-primary text-xs no-underline shrink-0">Back</button>
              </div>
              <label className="block">
                <span className="text-sm text-base-content/60">Name</span>
                <input value={label} onChange={e => setLabel(e.target.value)} className={field} placeholder="Freebox · Mum's" autoFocus />
              </label>
              {protocol === 'smb' && (
                <label className="block">
                  <span className="text-sm text-base-content/60">Share</span>
                  <input value={share} onChange={e => setShare(e.target.value)} className={`${field} font-mono`} placeholder="Disque dur" spellCheck={false} />
                </label>
              )}
              <div className="flex gap-2">
                <label className="block flex-1 min-w-0">
                  <span className="text-sm text-base-content/60">User</span>
                  <input value={username} onChange={e => setUsername(e.target.value)} autoComplete="off" spellCheck={false} className={field} />
                </label>
                <label className="block flex-1 min-w-0">
                  <span className="text-sm text-base-content/60">Password</span>
                  <input value={password} onChange={e => setPassword(e.target.value)} type="password" autoComplete="new-password" className={field} />
                </label>
              </div>
              <p className="text-xs text-base-content/50">Saved on this server, never shown again. Leave both empty for a guest share.</p>
              <fieldset>
                <legend className="text-sm text-base-content/60 mb-1">It holds</legend>
                <div className="join w-full">
                  <button type="button" aria-pressed="true" className="btn join-item flex-1 btn-primary">Video</button>
                  <button type="button" disabled title="Music through a bridge is not supported yet" className="btn join-item flex-1">Music</button>
                </div>
              </fieldset>
              {wifi && (
                <label className="flex items-start gap-3 rounded-box border border-base-300 px-3 py-2.5 cursor-pointer">
                  <span className="min-w-0 flex-1 text-sm">
                    Open by itself on <b>{wifi}</b>
                    <span className="block text-xs text-base-content/55">Next time {bridge?.label} joins this Wi-Fi, it opens with this login.</span>
                  </span>
                  <input type="checkbox" className="toggle toggle-primary toggle-sm mt-0.5" checked={auto} onChange={e => setAuto(e.target.checked)} />
                </label>
              )}
            </>
          )
        })()}
        {id === 'server' && !through && !media && (
          <>
            <div className="join w-full" role="group" aria-label="Protocol">
              {PROTOCOLS.map(p => (
                <button key={p.id} type="button" aria-pressed={protocol === p.id} onClick={() => setProtocol(p.id)} className={`btn join-item flex-1 ${protocol === p.id ? 'btn-primary' : ''}`}>{p.label}</button>
              ))}
            </div>
            <p className="text-xs text-base-content/50">{PROTOCOLS.find(p => p.id === protocol)!.hint}. Read by this server directly: nothing to mount.</p>
            <details className="text-xs text-base-content/50">
              <summary className="cursor-pointer list-none text-primary">On another home's network, without a phone there?</summary>
              <p className="mt-1">
                A Freebox opens through its own VPN: <button type="button" className="link link-primary" onClick={() => pickAway.current?.()}>open a Freebox away</button>.
                For anything else, reach their network first with a Tailscale subnet router on a device left on at their
                place, then type the address here. With your phone there, use Nearby and look from the phone instead.
              </p>
            </details>
            <div className="flex gap-2">
              <label className="block flex-1 min-w-0">
                <span className="text-sm text-base-content/60">Server</span>
                <input value={host} onChange={e => setHost(e.target.value)} className={`${field} font-mono`} placeholder="nas.local or 192.168.1.20" spellCheck={false} autoFocus />
              </label>
              <label className="block w-24">
                <span className="text-sm text-base-content/60">Port</span>
                <input value={port} onChange={e => setPort(e.target.value.replace(/\D/g, ''))} inputMode="numeric" className={`${field} font-mono`} placeholder={String(PROTOCOLS.find(p => p.id === protocol)!.port)} />
              </label>
            </div>
            {protocol === 'smb' && (
              <label className="block">
                <span className="text-sm text-base-content/60">Share</span>
                <input value={share} onChange={e => setShare(e.target.value)} className={`${field} font-mono`} placeholder="films" spellCheck={false} />
              </label>
            )}
            <label className="block">
              <span className="text-sm text-base-content/60">Folder on it (optional)</span>
              <input value={remotePath} onChange={e => setRemotePath(e.target.value)} className={`${field} font-mono`} placeholder="/video" spellCheck={false} />
            </label>
            <div className="flex gap-2">
              <label className="block flex-1 min-w-0">
                <span className="text-sm text-base-content/60">User</span>
                <input value={username} onChange={e => setUsername(e.target.value)} autoComplete="off" spellCheck={false} className={field} placeholder={protocol === 'ftp' ? 'anonymous' : ''} />
              </label>
              <label className="block flex-1 min-w-0">
                <span className="text-sm text-base-content/60">Password</span>
                <input value={password} onChange={e => setPassword(e.target.value)} type="password" autoComplete="new-password" className={field} />
              </label>
            </div>
            {protocol === 'smb' && (
              <label className="block">
                <span className="text-sm text-base-content/60">Domain (optional)</span>
                <input value={domain} onChange={e => setDomain(e.target.value)} className={field} spellCheck={false} />
              </label>
            )}
            {protocol === 'ftp' && (
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" className="checkbox checkbox-sm" checked={tls} onChange={e => setTls(e.target.checked)} />
                Encrypted (FTPS)
              </label>
            )}
            <div className="flex items-center gap-3">
              <button type="button" onClick={test} disabled={!host.trim() || testedNow?.busy} className="btn btn-sm">Test</button>
              {testedNow?.busy && <span className="text-xs text-base-content/60">Connecting…</span>}
              {testedNow?.ok !== undefined && <span className="text-xs text-success">Connected · {testedNow.ok} {testedNow.ok === 1 ? 'folder' : 'folders'}</span>}
              {testedNow?.error && <span role="alert" className="text-xs text-error">{testedNow.error}</span>}
            </div>
            <p className="text-xs text-base-content/50">The password is kept on this server only, apart from its settings.</p>
            <label className="block">
              <span className="text-sm text-base-content/60">Name</span>
              <input value={label} onChange={e => setLabel(e.target.value)} className={field} placeholder="Seedbox" />
            </label>
            <fieldset>
              <legend className="text-sm text-base-content/60 mb-1">What does it hold?</legend>
              <div className="join w-full">
                {HOLDS.map(h => (
                  <button key={h.id} type="button" aria-pressed={holds === h.id} onClick={() => setHolds(h.id)} className={`btn join-item flex-1 ${holds === h.id ? 'btn-primary' : ''}`}>{h.label}</button>
                ))}
              </div>
            </fieldset>
          </>
        )}
        {id === 'away' && (
          <>
            <FreeboxAway away={away} />
            {away.step === 'shares' && !!away.found?.shares.length && (
              <>
                <label className="block">
                  <span className="text-sm text-base-content/60">Name</span>
                  <input value={label} onChange={e => setLabel(e.target.value)} className={field} placeholder="Mum's Freebox" />
                </label>
                <fieldset>
                  <legend className="text-sm text-base-content/60 mb-1">What does it hold?</legend>
                  <div className="join w-full">
                    {HOLDS.map(h => (
                      <button key={h.id} type="button" aria-pressed={holds === h.id} onClick={() => setHolds(h.id)} className={`btn join-item flex-1 ${holds === h.id ? 'btn-primary' : ''}`}>{h.label}</button>
                    ))}
                  </div>
                </fieldset>
              </>
            )}
          </>
        )}
        {id === 'remote_sestudio' && (
          <>
            <p className="text-sm text-base-content/60">Its music, and its films once Video is turned on on its card.</p>
            <label className="block">
              <span className="text-sm text-base-content/60">Server address</span>
              <input value={url} onChange={e => setUrl(e.target.value)} className={`${field} font-mono`} placeholder="https://192.168.1.20:8443" autoFocus />
            </label>
            <label className="block">
              <span className="text-sm text-base-content/60">Token</span>
              <input value={token} onChange={e => setToken(e.target.value)} type="password" autoComplete="off" spellCheck={false} className={`${field} font-mono`} placeholder="sst_…" />
              <span className="text-xs text-base-content/50">Made on that server, in Settings › Music under “Share music with another sestudio”.</span>
            </label>
            <label className="block">
              <span className="text-sm text-base-content/60">Name</span>
              <input value={label} onChange={e => setLabel(e.target.value)} className={field} />
            </label>
            <label className="flex items-start gap-2.5 cursor-pointer">
              <input type="checkbox" checked={bridge} onChange={e => setBridge(e.target.checked)} className="checkbox checkbox-sm checkbox-primary mt-0.5" />
              <span className="text-sm">
                It's my phone or laptop, used as a bridge
                <span className="block text-xs text-base-content/50">On another home's Wi-Fi, it finds and opens the shares there for this server.</span>
              </span>
            </label>
          </>
        )}
        {id === 'nearby' && (
          <Nearby
            from={from}
            onFrom={setFrom}
            bridges={bridges}
            onOpen={(row, via) => { setError(''); openFound(row, via) }}
          />
        )}
        {id === 'ytmusic_account' && (
          <label className="block">
            <span className="text-sm text-base-content/60">Cookies file of a signed-in YouTube session (optional here)</span>
            <input value={cookies} onChange={e => setCookies(e.target.value)} className={`${field} font-mono`} placeholder="C:\path\to\cookies.txt" />
            <span className="text-xs text-base-content/50">Lists your liked songs. Without the file, it waits for a sign-in; it can be set later in Settings › Music.</span>
          </label>
        )}
      </div>
    ),
  })

  useEffect(() => { pickAway.current = () => pick('away') })
  const awayAction = { login: 'Log in', trouble: 'Try again', shares: 'Add storage' }[away.step as string]
  const noSubmit = kind === 'nearby' || (kind === 'away' && !awayAction)

  return (
    <ResponsiveModal onClose={onClose} boxClassName="sm:max-w-xl">
      <h3 className="font-semibold text-lg">{priv ? 'Add a private storage' : 'Add a storage'}</h3>
      {/* The row scrolls on a phone: the open tab stays in sight. */}
      <div ref={el => { el?.querySelector('[aria-selected=true]')?.scrollIntoView({ inline: 'center', block: 'nearest' }) }} className="my-3 overflow-x-auto rounded-xl no-scrollbar">
        <div className="w-max min-w-full"><Segmented tabs={kinds} tab={kind} onTab={id => { if (id === kind) turn(id); else pick(id) }} pillRef={pill} /></div>
      </div>
      {/* Nearby has no submit: Enter in one of its fields must not add anything. */}
      <form onSubmit={e => { e.preventDefault(); if (!noSubmit && ready && !busy) void submit() }} className="flex flex-col gap-3">
        {pager}
        {browsable && (
          <div>
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" className="checkbox checkbox-sm" checked={browseOnly} onChange={e => setBrowseOnly(e.target.checked)} />
              Browse folders only
            </label>
            <p className="text-xs text-base-content/50 mt-1 ml-7">Never scanned or matched on TMDB. Opened one folder at a time.</p>
          </div>
        )}
        {error && <p role="alert" className="text-sm text-error">{error}</p>}
        <div className="flex justify-end gap-2 pt-1">
          <button type="button" onClick={onClose} className="btn btn-ghost">Cancel</button>
          {!noSubmit && <button type="submit" disabled={!ready || busy || (kind === 'away' && away.busy)} className="btn btn-primary">{kind === 'away' ? awayAction : busy && through ? 'Opening…' : through ? 'Open' : 'Add storage'}</button>}
        </div>
      </form>
    </ResponsiveModal>
  )
}
