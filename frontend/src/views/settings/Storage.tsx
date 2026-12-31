import { Component, createRef, useEffect, useRef, useState, type HTMLAttributes, type ReactNode } from 'react'
import TabPill from '../../components/TabPill'
import { SWIPE_PAGE, useSwipeTabs } from '../../components/useSwipeTabs'
import { EASE, reducedMotion } from '../../motion'
import { storagesApi, type StorageInfo } from '../../api'
import { OpenLock } from '../../components/private/LockButton'
import AddStorage, { type Kind } from '../../components/storage/AddStorage'
import { FileButton } from '../../components/storage/FreeboxAway'
import { StorageGlyph } from '../../components/downloaded/StorageSwitcher'
import { fmtSize, refreshDownloadedLibrary, useDownloadedLibrary } from '../../downloadedLibrary'
import { librariesApi, reloadLibraries, useLibraries, type LibraryStatus } from '../../musicLibraries'
import { readConf } from '../../freeboxAway'
import { currentParams, patchParams } from '../../nav'
import { lock, openPrivateSheet, refreshPrivate, setCastProtection, useCastProtected, usePrivateOpen, usePrivateSet } from '../../privateMode'
import { askProtectionOff } from '../../castLock'
import { Glyph } from '../../components/private/glyphs'
import { splitPrivate } from '../../privateLists'
import { LinkRow, SettingRow, SettingsGroup, ToggleRow } from './rows'
import { useSettingsSearch } from './settingsSearch'
import { NETWORK_KINDS, awayBecause, canBrowseOnly, canChangeFolder, canHold, holdsFiles, placeOf, refreshStorages, sinceLabel, titleCounts, useStorages, whereOf, type Place, type Side } from '../../storageChoice'

const KIND_LINE: Record<string, string> = {
  ytmusic_account: 'YouTube Music · likes',
}

/* Motion (mockups: .impeccable/mocks/storage-motion). The first paint never animates; what
   mounts after it (a card just added, a row whose text changed) arrives from opacity .4
   in 140 ms, and a card that stays slides to its new box. Nothing waits. */
let pageShown = false
const EXIT_MS = 110
const wait = (ms: number) => new Promise(r => setTimeout(r, reducedMotion() ? 0 : ms))

/** Arrives when mounted after the page was shown; key it by its text so a change remounts it. */
function Arrive({ as = 'div', className = '', ...rest }: { as?: 'div' | 'span' } & HTMLAttributes<HTMLElement>) {
  const [on] = useState(() => pageShown)
  const Tag = as as 'div'
  return <Tag className={`${on ? 'arrive ' : ''}${className}`} {...rest} />
}

/** FLIP for the cards (`data-flip`): measured just before React commits and just after, so a
 *  card that stays slides to its new place and height in 180 ms instead of jumping. */
class Flip extends Component<{ children: ReactNode }> {
  box = createRef<HTMLDivElement>()
  rects() {
    const m = new Map<string, DOMRect>()
    this.box.current?.querySelectorAll<HTMLElement>('[data-flip]').forEach(el => m.set(el.dataset.flip!, el.getBoundingClientRect()))
    return m
  }
  getSnapshotBeforeUpdate() { return this.rects() }
  componentDidUpdate(_: unknown, __: unknown, before: Map<string, DOMRect>) {
    if (reducedMotion()) return
    this.box.current?.querySelectorAll<HTMLElement>('[data-flip]').forEach(el => {
      const o = before.get(el.dataset.flip!)
      if (!o) return
      el.getAnimations().forEach(a => { if (a.id === 'flip') a.cancel() })
      const r = el.getBoundingClientRect()
      const dx = o.left - r.left, dy = o.top - r.top
      if (Math.abs(dx) + Math.abs(dy) + Math.abs(o.height - r.height) < 1) return
      el.animate(
        [{ translate: `${dx}px ${dy}px`, height: `${o.height}px`, overflow: 'hidden' }, { translate: '0 0', height: `${r.height}px`, overflow: 'hidden' }],
        { duration: 180, easing: EASE, id: 'flip' },
      )
    })
  }
  render() { return <div ref={this.box} className="flex flex-col gap-6">{this.props.children}</div> }
}

/** The analysed meter: follows each count update (420 ms linear), drops to 0 fast on a
 *  reanalyse, and lights its leading edge only while analysis runs. */
function AnalysisBar({ done, total, busy }: { done: number; total: number; busy: boolean }) {
  const [seen, setSeen] = useState(done)
  const [drop, setDrop] = useState(false)
  if (done !== seen) { setSeen(done); setDrop(done < seen) }
  return (
    <div className="relative flex-1 h-1.5 rounded bg-base-300 overflow-hidden" role="meter" aria-label="Tracks analysed" aria-valuemin={0} aria-valuemax={total} aria-valuenow={done}>
      <div className="st-bar absolute inset-0 bg-accent" data-drop={drop || undefined} data-busy={busy || undefined} style={{ transform: `scaleX(${Math.min(1, done / total)})` }} />
    </div>
  )
}

/** Two labels in one cell, crossfading in place (no reflow). */
function Swap({ on, a, b }: { on: boolean; a: ReactNode; b: ReactNode }) {
  return (
    <span className="st-stack">
      <span style={{ opacity: on ? 1 : 0 }} aria-hidden={!on}>{a}</span>
      <span style={{ opacity: on ? 0 : 1 }} aria-hidden={on}>{b}</span>
    </span>
  )
}

/** After any change: the switcher, the shelf and the music page all read storages. */
async function refreshAll() {
  await Promise.all([refreshStorages(), refreshDownloadedLibrary(), reloadLibraries().catch(() => {}), refreshPrivate()])
}

const PLACES: { id: Place; title: string; add: { kind: Kind; label: string } }[] = [
  { id: 'here', title: 'On this server', add: { kind: 'folder', label: 'Add a folder' } },
  { id: 'network', title: 'On your network', add: { kind: 'server', label: 'Add a server' } },
  { id: 'homes', title: 'In other homes', add: { kind: 'away', label: 'Add a Freebox' } },
  { id: 'devices', title: 'Other devices', add: { kind: 'remote_sestudio', label: 'Add a sestudio' } },
  { id: 'accounts', title: 'Accounts', add: { kind: 'ytmusic_account', label: 'Add an account' } },
]

const SIDES: { id: Side }[] = [{ id: 'video' }, { id: 'music' }]
const SIDE_KEY = 'sestudio.settings.storageSide'

/** The side opened: the link's `as`, else the one last picked here, else Video. */
function initialSide(): Side {
  const as = currentParams().get('as')
  if (as === 'music' || as === 'video') return as
  try { return localStorage.getItem(SIDE_KEY) === 'music' ? 'music' : 'video' } catch { return 'video' }
}

const plural = (n: number, one: string) => `${n.toLocaleString()} ${n === 1 ? one : `${one}s`}`

const SIDE_ICON: Record<Side, string> = {
  video: 'M5 5h14a2 2 0 012 2v8a2 2 0 01-2 2H5a2 2 0 01-2-2V7a2 2 0 012-2zM8 20h8',
  music: 'M9 18V6l11-2v12M6.5 15.5a2.5 2.5 0 100 5 2.5 2.5 0 000-5zM17.5 13.5a2.5 2.5 0 100 5 2.5 2.5 0 000-5z',
}

function SideIcon({ side, className }: { side: Side; className: string }) {
  return (
    <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={SIDE_ICON[side]} />
    </svg>
  )
}

function DiskCard({ s, side, titles, tracks, lib, onLookAround, onSide, opened = [], titleCounts: openedTitles }: {
  s: StorageInfo
  /** The side shown: a card keeps to that side's numbers and actions. */
  side: Side
  titles: number
  tracks?: number
  /** Its music library, for the analysis line. */
  lib?: LibraryStatus
  onLookAround: () => void
  /** Opens the other side, from the "Also in …" link. */
  onSide: (side: Side) => void
  /** For a bridge: the shares opened through it (SPEC-storage §10.5, K1). */
  opened?: StorageInfo[]
  titleCounts?: Map<string, number>
}) {
  const [renaming, setRenaming] = useState(false)
  const [name, setName] = useState(s.label)
  const [removing, setRemoving] = useState(false)
  const [making, setMaking] = useState(false)
  const [moving, setMoving] = useState(false)
  const unlocked = usePrivateOpen()
  const [leaving, setLeaving] = useState(false)
  const [error, setError] = useState('')
  const [arrive] = useState(() => pageShown)
  // Reanalyse started here: "Analysing…" until the server reports the run done.
  const [pending, setPending] = useState(false)
  const [ranHere, setRanHere] = useState(false)
  if (ranHere && !pending && !lib?.indexing) setRanHere(false)
  const analysing = pending || (ranHere && !!lib?.indexing)
  const menu = useRef<HTMLDetailsElement>(null)
  const folder = s.kind === 'folder'
  const away = s.state === 'offline'
  // A Freebox in another home: its first answer takes a few seconds, asked for until it comes.
  const connecting = away && !!s.vpn && s.why === 'starting'
  useEffect(() => {
    if (!connecting) return
    const id = window.setInterval(() => void refreshStorages(), 3000)
    return () => window.clearInterval(id)
  }, [connecting])
  const [changing, setConnecting] = useState(false)
  const [retrying, setRetrying] = useState(false)
  const video = side === 'video'
  const other: Side = video ? 'music' : 'video'
  const both = s.roles.includes(other)

  const act = (p: Promise<unknown>) =>
    p.then(refreshAll, e => setError((e as Error).message))
  /** Asks the box again now, with what is kept: the server trusts its last answer for a while. */
  const retry = () => {
    setRetrying(true)
    storagesApi.edit(s.id, { username: s.username ?? '' }).catch(() => {}).then(refreshStorages).finally(() => setRetrying(false))
  }
  const close = () => { if (menu.current) menu.current.open = false }
  const reanalyse = () => {
    setPending(true)
    setRanHere(true)
    librariesApi.reanalyse(s.id).then(refreshAll, e => setError((e as Error).message)).finally(() => setPending(false))
  }
  // The card lets go first (110 ms), then the list drops it and its neighbours slide into the gap.
  const remove = async () => {
    setLeaving(true)
    await wait(EXIT_MS)
    storagesApi.remove(s.id).then(refreshAll, e => { setLeaving(false); setError((e as Error).message) })
  }

  const used = s.usage ? s.usage.total - s.usage.free : 0
  const count = video
    ? (s.browse_only ? 'Not scanned' : holdsFiles(s) ? plural(titles, 'title') : '')
    : (tracks !== undefined ? plural(tracks, 'track') : '')
  const otherCount = video
    ? (tracks !== undefined ? plural(tracks, 'track') : '')
    : (s.browse_only ? 'Not scanned' : holdsFiles(s) ? plural(titles, 'title') : '')

  return (
    <div data-flip={s.id} className={`rounded-[14px] bg-base-200 p-4 flex flex-col gap-2.5 border-[1.5px] transition-[border-color] duration-160 ease-smooth ${video && s.download ? 'border-success/60' : 'border-transparent'} ${away ? 'opacity-80' : ''} ${arrive ? 'arrive' : ''} ${leaving ? 'st-out' : ''}`}>
      <div className="flex items-center gap-2.5 min-h-8">
        <StorageGlyph storage={s} className="w-5 h-5 text-base-content/70" />
        {renaming ? (
          <form className="flex-1 flex gap-1.5" onSubmit={e => { e.preventDefault(); setRenaming(false); void act(storagesApi.edit(s.id, { label: name })) }}>
            <input value={name} onChange={e => setName(e.target.value)} aria-label="Name" className="input input-sm flex-1 min-w-0" autoFocus />
            <button type="submit" className="btn btn-sm btn-primary">Save</button>
          </form>
        ) : (
          <span className="font-semibold flex-1 min-w-0 truncate">
            {s.label}
            {s.bridge && <span className="ml-2 align-middle text-[11px] font-medium rounded-full px-2 py-0.5 bg-base-300 text-base-content/80">Bridge</span>}
            {s.kind === 'upnp' && <span className="ml-2 align-middle text-[11px] font-medium rounded-full px-2 py-0.5 bg-base-300 text-base-content/80">Read only</span>}
            {s.browse_only && <span className="ml-2 align-middle text-[11px] font-medium rounded-full px-2 py-0.5 bg-base-300 text-base-content/80">Folders only</span>}
          </span>
        )}
        {away
          ? connecting
            ? <span className="text-xs text-base-content/60 whitespace-nowrap flex items-center gap-1.5"><span className="loading loading-spinner loading-xs" aria-hidden="true" />Connecting…</span>
            : s.why === 'login'
            ? <span className="text-xs rounded-full px-2 py-0.5 bg-error/15 text-error whitespace-nowrap">Login refused</span>
            : <span className="text-xs rounded-full px-2 py-0.5 bg-error/15 text-error whitespace-nowrap">Offline{s.since ? ` since ${sinceLabel(s.since)}` : ''}</span>
          : <span className="size-2 rounded-full bg-success shrink-0" aria-label="Online" />}
        <details ref={menu} className="dropdown dropdown-end">
          <summary className="btn btn-ghost btn-sm btn-square list-none" aria-label={`More for ${s.label}`}>⋯</summary>
          <ul className="menu dropdown-content z-20 mt-1 w-52 p-1 bg-base-300 rounded-box shadow-lg">
            <li><button type="button" onClick={() => { close(); setName(s.label); setRenaming(true) }}>Rename</button></li>
            {canChangeFolder(s) && (
              <li><button type="button" onClick={() => { close(); setMoving(true) }}>Change folder</button></li>
            )}
            {s.vpn && (
              <li><button type="button" onClick={() => { close(); setConnecting(true) }}>Change connection</button></li>
            )}
            {s.kind === 'remote_sestudio' && (
              <li><button type="button" onClick={() => { close(); void act(storagesApi.edit(s.id, { bridge: !s.bridge })) }}>
                {s.bridge ? 'Stop using as a bridge' : 'Use as a bridge'}
              </button></li>
            )}
            {canBrowseOnly(s) && (
              <li><button type="button" onClick={() => { close(); void act(storagesApi.edit(s.id, { browse_only: !s.browse_only })) }}>
                <span className="w-4 shrink-0" aria-hidden="true">{s.browse_only ? '✓' : ''}</span> Browse folders only
              </button></li>
            )}
            {/* A storage holds video, music, or both: a role is dropped only while the other stays. */}
            {both && (
              <li><button type="button" onClick={() => { close(); void act(storagesApi.edit(s.id, { roles: [other] })) }}>
                {video ? 'Stop holding video' : 'Stop holding music'}
              </button></li>
            )}
            {/* Private storages live in the encrypted store (SPEC-private-mode); only while unlocked. */}
            {unlocked && !s.private && s.id !== 'local' && !s.download && (
              <li><button type="button" onClick={() => { close(); setMaking(true) }}>Make private</button></li>
            )}
            {s.private && (
              <li><button type="button" onClick={() => { close(); void act(storagesApi.makePublic(s.id)) }}>Make public</button></li>
            )}
            {s.id !== 'local' && (
              <li><button type="button" className="text-error" onClick={() => { close(); setRemoving(true) }}>Remove</button></li>
            )}
          </ul>
        </details>
      </div>

      {video && s.bridge && !away && (
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex-1 min-w-48"><BridgeNetworkLine s={s} /></div>
          <button type="button" onClick={onLookAround} className="btn btn-sm btn-primary gap-1.5 max-sm:w-full">
            <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} strokeLinecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7" /><path d="M20 20l-4-4" /></svg>
            Look around
          </button>
        </div>
      )}
      <div className="font-mono text-xs text-base-content/55 break-all">{KIND_LINE[s.kind] ?? whereOf(s)}</div>
      {moving && <FolderForm s={s} onClose={() => setMoving(false)} />}
      {s.vpn && away && !connecting && !changing && (
        <>
          <p className="text-sm text-base-content/70">{awayBecause(s)}</p>
          <div className="flex flex-wrap gap-2">
            {s.why === 'login'
              ? <button type="button" onClick={() => setConnecting(true)} className="btn btn-sm btn-primary">Log in again</button>
              : (
                <>
                  <button type="button" disabled={retrying} onClick={retry} className="btn btn-sm btn-outline">{retrying ? 'Trying…' : 'Try again'}</button>
                  <button type="button" onClick={() => setConnecting(true)} className="btn btn-sm btn-ghost">Change connection</button>
                </>
              )}
          </div>
        </>
      )}
      {changing && <ConnectionForm s={s} onClose={() => setConnecting(false)} />}

      {folder && (
        <>
          <div className="h-2 rounded bg-base-300 overflow-hidden" role="meter" aria-label="Disk used" aria-valuemin={0} aria-valuemax={s.usage?.total ?? 1} aria-valuenow={used}>
            {s.usage && <div className="h-full bg-primary" style={{ width: `${(100 * used) / s.usage.total}%` }} />}
          </div>
          <Arrive key={`c:${count}`} className="flex justify-between gap-2 text-xs text-base-content/55 tabular-nums">
            <span>{count}</span>
            <span>{away ? 'away' : s.usage ? `${fmtSize(s.usage.free)} free of ${fmtSize(s.usage.total)}` : ''}</span>
          </Arrive>
        </>
      )}
      {!folder && (count || away) && (
        <Arrive key={`c:${count}`} className="flex justify-between gap-2 text-xs text-base-content/55 tabular-nums">
          <span>{count}</span>
          {away && <span>away</span>}
        </Arrive>
      )}

      {!video && lib && lib.indexed !== null && lib.count > 0 && (
        <Arrive key="analysed" className="flex items-center gap-2 text-xs text-base-content/55 tabular-nums">
          <Swap on={lib.indexing} a="Analysing" b="Analysed" />
          <AnalysisBar done={lib.indexed} total={lib.count} busy={lib.indexing} />
          <span>{lib.indexed.toLocaleString()} / {lib.count.toLocaleString()}</span>
        </Arrive>
      )}

      {/* A server takes downloads too: each is saved here first, then moved there. */}
      {video && (folder || NETWORK_KINDS.includes(s.kind)) && (
        <Arrive key="download">
          <label className={`flex items-center gap-2 text-sm cursor-pointer transition-colors duration-160 ${s.download ? 'text-success' : 'text-base-content/60'}`}>
            <input
              type="radio"
              name="download-target"
              className="peer sr-only"
              checked={s.download}
              onChange={() => void act(storagesApi.edit(s.id, { download: true }))}
            />
            <span className="size-5 rounded-full border-[1.5px] border-current grid place-items-center peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-primary" aria-hidden="true">
              <span className="st-dot size-2.5 rounded-full bg-current" data-on={s.download || undefined} />
            </span>
            <Swap on={s.download} a="New downloads go here" b="Send downloads here" />
          </label>
        </Arrive>
      )}

      {((!video && folder) || both) && (
        <Arrive key={`acts:${side}`} className="flex items-center gap-2 min-h-8">
          {!video && folder && (
            <button type="button" disabled={analysing} onClick={reanalyse} className="btn btn-sm btn-outline active:scale-96">{analysing ? 'Analysing…' : 'Reanalyse'}</button>
          )}
          {both && (
            <button type="button" onClick={() => onSide(other)} className="ml-auto flex items-center gap-1 text-xs text-primary min-h-8 hover:underline underline-offset-2">
              Also in {video ? 'Music' : 'Video'}{otherCount ? ` · ${otherCount}` : ''}
              <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M9 6l6 6-6 6" /></svg>
            </button>
          )}
        </Arrive>
      )}

      {video && s.bridge && opened.length > 0 && (
        <div className="flex flex-col gap-2">
          <p className="text-xs text-base-content/55">Opened through {s.label}</p>
          {opened.map(o => <OpenedRow key={o.id} o={o} titles={openedTitles?.get(o.id) ?? 0} bridge={s} onError={setError} />)}
          {opened.some(o => o.auto && o.wifi) && (
            <p className="text-xs text-base-content/50">
              Saved for {[...new Set(opened.filter(o => o.auto && o.wifi).map(o => o.wifi))].map((w, i) => <span key={w}>{i > 0 && ', '}<b className="text-base-content/70">{w}</b></span>)}: opens by itself when {s.label} joins it again.
            </p>
          )}
        </div>
      )}

      {/* The confirm folds open inside the card; -mt cancels the column gap while it's shut. */}
      <div className="st-fold -mt-2.5" data-open={removing || undefined} inert={!removing}>
        <div>
          <div className="mt-2.5 rounded-lg bg-base-300 p-3 flex flex-col gap-2">
            <p className="text-sm">Remove “{s.label}”? Its files are not touched; they just stop being listed.</p>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setRemoving(false)} className="btn btn-sm btn-ghost">Cancel</button>
              <button type="button" disabled={leaving} onClick={() => void remove()} className="btn btn-sm btn-error">Remove</button>
            </div>
          </div>
        </div>
      </div>
      <div className="st-fold -mt-2.5" data-open={making || undefined} inert={!making}>
        <div>
          <div className="mt-2.5 rounded-lg bg-base-300 p-3 flex flex-col gap-2">
            <p className="text-sm font-semibold">Make “{s.label}” private?</p>
            <p className="text-sm text-base-content/70">It disappears from every device that isn't unlocked. Its listing, password and download records move into the encrypted store. The files stay where they are. Backups of the config made before today still name it.</p>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setMaking(false)} className="btn btn-sm btn-ghost">Cancel</button>
              <button type="button" onClick={() => { setMaking(false); void act(storagesApi.makePrivate(s.id)) }} className="btn btn-sm btn-primary">Make private</button>
            </div>
          </div>
        </div>
      </div>
      {error && <p role="alert" className="text-xs text-error">{error}</p>}
    </div>
  )
}

/** Settings › Storage › Private mode (SPEC-private-mode §3.7): the same row locked or unset;
 *  unlocked, the private storages and what manages them. */
function PrivateMode({ cards, onAdd }: { cards: ReactNode; onAdd: () => void }) {
  const open = usePrivateOpen()
  const isSet = usePrivateSet()
  if (!open) {
    return (
      <section aria-label="Private mode" className="flex flex-col">
        <h3 className="text-xs font-semibold text-base-content/50 px-1.5 pb-1.5">More</h3>
        <button type="button" onClick={() => openPrivateSheet(isSet ? 'enter' : 'set')} className="rounded-[14px] bg-base-200 p-4 flex items-center gap-2.5 text-left min-h-12 hover:bg-base-300 transition-colors duration-160">
          <svg className="w-5 h-5 text-base-content/70 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <rect x="5" y="11" width="14" height="10" rx="2" /><path d="M8 11V8a4 4 0 0 1 8 0v3" />
          </svg>
          <span className="flex-1 min-w-0">
            <span className="block font-semibold">Private mode</span>
            <span className="block text-xs text-base-content/55">Passphrase</span>
          </span>
          <svg className="w-4 h-4 text-base-content/50 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M9 6l6 6-6 6" /></svg>
        </button>
      </section>
    )
  }
  return (
    <Arrive as="div" aria-label="Private mode" role="region" className="rounded-[14px] bg-base-200 p-4 flex flex-col gap-3">
      <div className="flex items-center gap-2.5">
        <span className="size-10 rounded-lg bg-base-300 grid place-items-center text-primary shrink-0"><OpenLock /></span>
        <span className="flex-1 min-w-0">
          <span className="block font-semibold">Private mode</span>
          <span className="block text-xs text-base-content/55">This device · locks after 30 min idle, 5 min in the background</span>
        </span>
        <button type="button" onClick={() => { void lock() }} className="btn btn-sm btn-ghost">Lock now</button>
      </div>
      {cards}
      <CastProtection />
      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={onAdd} className="btn btn-sm btn-ghost text-primary">+ Add private storage</button>
        <button type="button" onClick={() => openPrivateSheet('change')} className="btn btn-sm btn-ghost">Change passphrase</button>
      </div>
    </Arrive>
  )
}

/** Whether a private video asks for the passphrase before every cast (SPEC-private-cast).
 *  Turning it off asks for it too. Red: locked; amber: not. */
function CastProtection() {
  const on = useCastProtected()
  const [failed, setFailed] = useState(false)
  const line = `h-[3px] min-w-2.5 flex-1 rounded-full ${on ? 'bg-error' : 'bg-warning'}`
  const stop = 'flex items-center gap-1.5 whitespace-nowrap'
  return (
    <div className={`rounded-[14px] border-[1.5px] bg-base-300/60 p-4 flex flex-col gap-4 ${on ? 'border-error/80' : 'border-warning/80'}`}>
      <label className="flex items-center gap-3 cursor-pointer">
        <span className={`size-10.5 rounded-full grid place-items-center shrink-0 ${on ? 'bg-error text-error-content' : 'bg-warning text-warning-content'}`}>
          <Glyph d={on ? 'lock' : 'open'} className="size-5" />
        </span>
        <span className="flex-1 min-w-0">
          <span className="block font-semibold">Cast protection</span>
          <span className="block text-sm text-base-content/75">
            {on ? 'Private videos ask for your passphrase before every cast.' : 'Private videos go to a TV without asking.'}
          </span>
        </span>
        <input
          type="checkbox" role="switch" checked={on} aria-label="Cast protection"
          className={`toggle shrink-0 ${on ? 'toggle-error' : 'toggle-warning'}`}
          onChange={async () => {
            if (on) return askProtectionOff()
            setFailed(!await setCastProtection(true))
          }}
        />
      </label>
      <div aria-hidden="true" className="flex items-center gap-2 text-[13px] font-medium">
        {on ? <>
          <span className={`${stop} text-error`}><Glyph d="lock" className="size-4" />Locked</span><i className={line} />
          <span className={`${stop} text-success`}><Glyph d="key" className="size-4" />Allowed<span className="max-sm:hidden -ml-0.5">once</span></span><i className="h-[3px] min-w-2.5 flex-1 rounded-full bg-success" />
          <span className={`${stop} text-primary`}><Glyph d="tv" className="size-4" />On the TV</span>
        </> : <>
          <span className={`${stop} text-warning`}><Glyph d="open" className="size-4" />Not locked</span><i className={line} />
          <span className={`${stop} text-warning`}><Glyph d="tv" className="size-4" />On the TV</span>
        </>}
      </div>
      {failed && <p role="alert" className="text-xs text-error">Could not turn it on. Try again.</p>}
    </div>
  )
}

/** Which folder of a network share is listed. The server opens it before keeping it. */
function FolderForm({ s, onClose }: { s: StorageInfo; onClose: () => void }) {
  const [path, setPath] = useState((s.path ?? '').replace(/^\/+/, ''))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const save = () => {
    setBusy(true)
    setError('')
    storagesApi.edit(s.id, { path })
      .then(async () => { await refreshAll(); onClose() }, e => setError((e as Error).message))
      .finally(() => setBusy(false))
  }
  return (
    <form className="basis-full flex flex-col gap-1.5" onSubmit={e => { e.preventDefault(); save() }}>
      <label className="flex flex-col gap-1 text-xs text-base-content/70">
        Folder in {s.share || s.host}, empty for all of it
        <input value={path} onChange={e => setPath(e.target.value)} placeholder="Videos/Films" autoFocus autoCapitalize="off" autoCorrect="off" spellCheck={false} className="input input-sm w-full font-mono text-base-content" />
      </label>
      {error && <p role="alert" className="text-xs text-error break-words">{error}</p>}
      <div className="flex justify-end gap-2">
        <button type="button" onClick={onClose} className="btn btn-sm btn-ghost">Cancel</button>
        <button type="submit" disabled={busy} className="btn btn-sm btn-primary">{busy ? 'Opening…' : 'Save'}</button>
      </div>
    </form>
  )
}

/** A new file, a new login, or both, for a Freebox in another home. Tried by the server before it is kept. */
function ConnectionForm({ s, onClose }: { s: StorageInfo; onClose: () => void }) {
  const [file, setFile] = useState<{ name: string; conf: string }>()
  const [username, setUsername] = useState(s.username ?? '')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const save = () => {
    setBusy(true)
    setError('')
    storagesApi.edit(s.id, { username, ...(password && { password }), ...(file && { vpn_conf: file.conf }) })
      .then(async () => { await refreshAll(); onClose() }, e => setError((e as Error).message))
      .finally(() => setBusy(false))
  }
  return (
    <form className="flex flex-col gap-2.5" onSubmit={e => { e.preventDefault(); if (!busy) save() }}>
      <div className="flex gap-2">
        <label className="flex-1 min-w-0 flex flex-col gap-1 text-xs text-base-content/70">
          User
          <input value={username} onChange={e => setUsername(e.target.value)} autoComplete="off" autoCapitalize="off" spellCheck={false} autoFocus className="input input-sm w-full text-base-content" />
        </label>
        <label className="flex-1 min-w-0 flex flex-col gap-1 text-xs text-base-content/70">
          Password
          <input value={password} onChange={e => setPassword(e.target.value)} type="password" autoComplete="new-password" placeholder="Unchanged" className="input input-sm w-full text-base-content" />
        </label>
      </div>
      <div className="flex items-center gap-2 text-xs text-base-content/60">
        <span className="flex-1 min-w-0 truncate">{file ? file.name : 'Its VPN file: unchanged'}</span>
        <FileButton
          className="btn btn-sm btn-ghost text-primary"
          onFile={f => { if (f) readConf(f).then(got => { setFile(got); setError('') }, e => setError((e as Error).message)) }}
        >
          New file
        </FileButton>
      </div>
      {error && <p role="alert" className="text-xs text-error break-words">{error}</p>}
      <div className="flex justify-end gap-2">
        <button type="button" onClick={onClose} className="btn btn-sm btn-ghost">Cancel</button>
        <button type="submit" disabled={busy} className="btn btn-sm btn-primary">{busy ? 'Connecting…' : 'Save'}</button>
      </div>
    </form>
  )
}

/** A share opened through a bridge, inside the bridge's card (K1): Disconnect
 *  closes it and keeps its login; Open opens it again; Forget drops the login. */
function OpenedRow({ o, titles, bridge, onError }: { o: StorageInfo; titles: number; bridge: StorageInfo; onError: (e: string) => void }) {
  const [busy, setBusy] = useState(false)
  const [forgetting, setForgetting] = useState(false)
  const [moving, setMoving] = useState(false)
  const [leaving, setLeaving] = useState(false)
  const [arrive] = useState(() => pageShown)
  const act = (p: Promise<unknown>) => {
    setBusy(true)
    onError('')
    return p.then(refreshAll, e => onError((e as Error).message)).finally(() => setBusy(false))
  }
  const forget = async () => {
    setLeaving(true)
    await wait(EXIT_MS)
    void act(storagesApi.remove(o.id).catch(e => { setLeaving(false); throw e }))
  }
  const closed = o.state === 'closed'
  const away = o.state === 'offline'
  return (
    <div className={`rounded-[10px] border border-base-300 bg-base-100 px-3 py-2.5 flex flex-wrap items-center gap-x-3 gap-y-2 transition-opacity duration-160 ${closed ? 'opacity-75' : ''} ${arrive ? 'arrive' : ''} ${leaving ? 'st-out' : ''}`}>
      <StorageGlyph storage={o} className="w-5 h-5 text-base-content/60" />
      <div className="min-w-0 flex-1 basis-40">
        <p className="text-sm font-semibold truncate">{o.label}</p>
        <p className="font-mono text-xs text-base-content/55 break-all">
          {o.proto === 'upnp' ? `media server · ${o.host} · read only` : `${o.proto}://${o.host}${o.share ? `/${o.share}` : ''}${o.path && o.path !== '/' ? o.path : ''}`}
        </p>
        <p className={`text-xs ${away ? 'text-warning' : 'text-base-content/55'}`}>
          {closed
            ? 'Disconnected · its login is kept'
            : away
              ? `Away${o.since ? ` since ${sinceLabel(o.since)}` : ''}${o.wifi ? ` · join ${o.wifi} on ${bridge.label}` : ''}`
              : `${titles} ${titles === 1 ? 'title' : 'titles'}`}
        </p>
      </div>
      <div className="flex flex-wrap gap-1.5 max-sm:ml-8">
        {canChangeFolder(o) && !moving && (
          <button type="button" onClick={() => setMoving(true)} className="btn btn-sm btn-ghost">Folder</button>
        )}
        {closed
          ? <button type="button" disabled={busy} onClick={() => void act(storagesApi.edit(o.id, { connected: true }))} className="btn btn-sm btn-primary">{busy ? 'Opening…' : 'Open'}</button>
          : <button type="button" disabled={busy} onClick={() => void act(storagesApi.edit(o.id, { connected: false }))} className="btn btn-sm btn-outline gap-1.5">
              <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} strokeLinejoin="round" aria-hidden="true"><path d="M12 5l7 8H5zM5 18h14" /></svg>
              Disconnect
            </button>}
        {forgetting
          ? <button type="button" disabled={busy} onClick={() => void forget()} className="btn btn-sm btn-error">Forget it</button>
          : <button type="button" onClick={() => setForgetting(true)} className="btn btn-sm btn-ghost" title="Forget this share and its login">Forget</button>}
      </div>
      {moving && <FolderForm s={o} onClose={() => setMoving(false)} />}
    </div>
  )
}

/** Where a bridge is (SPEC-storage §10.5, K1): the Wi-Fi it is on, or why that is unknown. */
function BridgeNetworkLine({ s }: { s: StorageInfo }) {
  const wifi = s.network?.wifi
  return (
    <div className="flex items-center gap-1.5 text-xs text-success">
      <svg className="w-3.5 h-3.5 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} strokeLinecap="round" aria-hidden="true">
        <path d="M2.5 9a14 14 0 0119 0M5.5 12.5a9.5 9.5 0 0113 0M8.6 15.9a5 5 0 016.8 0M12 19h.01" />
      </svg>
      {wifi
        ? <span>Online · on <b className="font-semibold text-base-content">{wifi}</b></span>
        : s.network?.wifi_blocked
          ? <span className="text-warning">Online · allow “Wi-Fi name” on {s.label} to see its network</span>
          : <span>Online · not on Wi-Fi</span>}
    </div>
  )
}

/** A storage that could hold this side's files but doesn't yet: one tap adds the role. */
function CouldHoldRow({ s, side }: { s: StorageInfo; side: Side }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  // The row folds away at once (140 ms) while the card it becomes lands in the grid.
  const add = () => {
    setBusy(true)
    setError('')
    storagesApi.edit(s.id, { roles: (['video', 'music'] as const).filter(r => r === side || s.roles.includes(r)) })
      .then(refreshAll, e => setError((e as Error).message))
      .finally(() => setBusy(false)) // still listed after the refresh: show the row again
  }
  return (
    <li className={`st-fold border-base-300 not-first:border-t ${busy ? 'st-row-out' : ''}`} data-open>
      <div>
        <div className="mx-3 min-h-14 py-2 flex items-center gap-3">
          <StorageGlyph storage={s} className="w-5 h-5 text-base-content/60" />
          <div className="flex-1 min-w-0">
            <p className="text-[15px] font-medium truncate">{s.label}</p>
            <p className="text-xs text-base-content/50">{error ? <span className="text-error">{error}</span> : `${s.roles.includes('video') ? 'Video' : 'Music'} only`}</p>
          </div>
          <button type="button" disabled={busy} onClick={add} className="btn btn-sm btn-ghost text-primary">
            {side === 'video' ? 'Add video' : 'Add music'}
          </button>
        </div>
      </div>
    </li>
  )
}

/** Storage in a Settings search: the cards as rows that open the page, and the one switch it has.
 *  Private storages stay on the page. */
function StorageRows() {
  const { pub } = splitPrivate(useStorages())
  const unlocked = usePrivateOpen()
  const isSet = usePrivateSet()
  const castProtected = useCastProtected()
  return (
    <>
      <SettingsGroup>
        {pub.map(s => (
          <LinkRow
            key={s.id}
            href={`#/settings?s=storage&as=${s.roles.includes('video') ? 'video' : 'music'}`}
            label={s.label}
            help={s.state === 'offline' ? 'Offline' : whereOf(s)}
            keywords="folder drive disk nas share"
          />
        ))}
        <LinkRow href="#/settings?s=storage" label="Add storage" help="A folder, a network share, another sestudio or an account" keywords="drive disk nas freebox smb" />
      </SettingsGroup>
      <SettingsGroup>
        <SettingRow label="Private mode" help="Passphrase" keywords="lock hide password">
          <button type="button" onClick={() => openPrivateSheet(unlocked ? 'change' : isSet ? 'enter' : 'set')} className="btn btn-ghost btn-sm">
            {unlocked ? 'Change' : isSet ? 'Unlock' : 'Set up'}
          </button>
        </SettingRow>
        {unlocked && (
          <ToggleRow
            label="Cast protection"
            help={castProtected ? 'Private videos ask for your passphrase before every cast.' : 'Private videos go to a TV without asking.'}
            keywords="tv chromecast password lock"
            checked={castProtected}
            onChange={on => { if (on) void setCastProtection(true); else askProtectionOff() }}
          />
        )}
      </SettingsGroup>
    </>
  )
}

/**
 * Settings › Storage (SPEC-storage §8.2): every place files live, as disk
 * cards, seen from one side at a time (Video or Music) and sorted by where
 * they live. A storage that holds both is on both sides, each time with that
 * side's numbers and actions. The side is in the link (`as=music`) and kept.
 */
export default function Storage() {
  return useSettingsSearch() ? <StorageRows /> : <StoragePage />
}

function StoragePage() {
  const list = useStorages()
  const counts = titleCounts(useDownloadedLibrary())
  const libs = new Map(useLibraries().map(l => [l.id, l]))
  const [adding, setAdding] = useState<{ kind?: Kind; from?: string; holds?: Side; priv?: boolean } | null>(null)
  const [side, setSideState] = useState<Side>(initialSide)
  // After the first paint with data, what mounts arrives; that paint itself doesn't animate.
  const loaded = list.length > 0
  useEffect(() => { if (loaded) pageShown = true }, [loaded])
  useEffect(() => () => { pageShown = false }, [])

  function setSide(next: Side) {
    setSideState(next)
    patchParams({ as: next === 'music' ? 'music' : undefined })
    try { localStorage.setItem(SIDE_KEY, next) } catch { /* private mode: the side isn't kept */ }
  }

  // A share opened through a bridge sits inside the bridge's card (K1).
  const { pub, priv } = splitPrivate(list)
  const top = pub.filter(s => s.kind !== 'bridged')
  const on = (x: Side) => top.filter(s => s.roles.includes(x))
  // A page for each side, so the two can be dragged side by side.
  const page = (side: Side) => {
    const shown = on(side)
    const could = top.filter(s => !s.roles.includes(side) && canHold(s, side))
    return (
      <Flip>
        {shown.length === 0 && (
          <p className="text-sm text-base-content/60 px-1.5">No storage holds {side} yet.</p>
        )}

        {PLACES.map(place => {
          const here = shown.filter(s => placeOf(s) === place.id)
          if (!here.length) return null
          return (
            <section key={place.id} aria-label={place.title} className="flex flex-col">
              <div className="flex items-center gap-1 px-1.5 pb-1.5">
                <h3 className="flex-1 text-xs font-semibold text-base-content/50">{place.title}</h3>
                {place.id === 'network' && side === 'video' && (
                  <button type="button" onClick={() => setAdding({ kind: 'nearby' })} className="btn btn-ghost btn-xs text-primary font-medium">Look around</button>
                )}
                <button type="button" onClick={() => setAdding({ kind: place.add.kind, holds: side })} className="btn btn-ghost btn-xs text-primary font-medium gap-1">
                  <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.2} aria-hidden="true"><path strokeLinecap="round" d="M12 5v14M5 12h14" /></svg>
                  {place.add.label}
                </button>
              </div>
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
                {here.map(s => (
                  <DiskCard
                    key={`${s.id}:${s.label}`}
                    s={s}
                    side={side}
                    titles={counts.get(s.id) ?? 0}
                    tracks={libs.get(s.id)?.count}
                    lib={libs.get(s.id)}
                    onLookAround={() => setAdding({ kind: 'nearby', from: s.id })}
                    onSide={openSide}
                    opened={list.filter(o => o.kind === 'bridged' && o.via === s.id)}
                    titleCounts={counts}
                  />
                ))}
              </div>
              {place.id === 'devices' && (
                <p className="text-xs leading-relaxed text-base-content/50 px-2 pt-1.5">
                  Pair and trust them in <a href="#/settings?s=servers" className="link">Settings › Remote sestudio servers</a>.
                </p>
              )}
            </section>
          )
        })}

        {could.length > 0 && (
          <section aria-label={`Could hold ${side}`} className="flex flex-col">
            <h3 className="text-xs font-semibold text-base-content/50 px-1.5 pb-1.5">Could hold {side}</h3>
            <ul className="rounded-[14px] bg-base-200">
              {could.map(s => <CouldHoldRow key={`${s.id}:${side}`} s={s} side={side} />)}
            </ul>
          </section>
        )}

        <PrivateMode
          onAdd={() => setAdding({ kind: 'folder', holds: 'video', priv: true })}
          cards={priv.length > 0 && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
              {priv.map(s => (
                <DiskCard key={`${s.id}:${s.label}`} s={s} side="video" titles={counts.get(s.id) ?? 0} onLookAround={() => {}} onSide={openSide} />
              ))}
            </div>
          )}
        />

        <button
          onClick={() => setAdding({ holds: side })}
          className="self-start flex items-center gap-2 min-h-12 px-1.5 text-[15px] font-medium text-primary"
        >
          <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.2} aria-hidden="true"><path strokeLinecap="round" d="M12 5v14M5 12h14" /></svg>
          Add {side} storage
        </button>
      </Flip>
    )
  }
  const { pager, pick, pill } = useSwipeTabs({ tabs: SIDES, tab: side, onTab: setSide, page, keep: false, className: SWIPE_PAGE })
  function openSide(next: Side) { pick(next) }

  return (
    <>
      <div role="tablist" aria-label="Storage for" className="relative flex gap-1 p-1 rounded-xl bg-base-200">
        <TabPill ref={pill} at={side === 'music' ? 1 : 0} of={2} className="rounded-[9px] bg-base-300 [--pad:4px] [--gap:4px]" />
        {(['video', 'music'] as const).map(x => (
          <button
            key={x}
            type="button"
            role="tab"
            aria-selected={side === x}
            onClick={() => pick(x)}
            className={`relative flex-1 flex items-center justify-center gap-2 min-h-10 rounded-[9px] text-sm font-semibold transition-colors duration-160 ${
              side === x ? 'text-base-content' : 'text-base-content/60 hover:text-base-content'
            }`}
          >
            <SideIcon side={x} className={`size-[17px] transition-colors duration-160 ${side === x ? 'text-primary' : ''}`} />
            {x === 'video' ? 'Video' : 'Music'}
            <span className="text-xs font-medium text-base-content/45 tabular-nums">{on(x).length}</span>
          </button>
        ))}
      </div>
      {pager}
      {adding && <AddStorage initial={adding} priv={adding.priv} onClose={() => setAdding(null)} onAdded={() => void refreshAll()} />}
    </>
  )
}
