import { useSyncExternalStore } from 'react'
import { onOpen, privateOpenNow } from './privateMode'
import { getStorages, type DownloadedTitle, type NearbyRow, type StorageInfo } from './api'

// Storages (SPEC-storage §8.1): the places files live, and which one the Media
// page is on. The list is held once for the app; the choice is per device, like
// the layout, and starts on the storage that takes downloads.

export const ALL_STORAGES = 'all'
const CHOICE_KEY = 'sestudio.mediaStorage.v1'

let storages: StorageInfo[] = []
let loaded = false
let inflight: Promise<void> | null = null
let again: Promise<void> | null = null
let choice: string | null = readChoice()
const listeners = new Set<() => void>()
const notify = () => listeners.forEach(l => l())

function readChoice(): string | null {
  try { return localStorage.getItem(CHOICE_KEY) } catch { return null }
}

export function refreshStorages(): Promise<void> {
  // Asked while one runs: that one may predate the change being refreshed for, so run once more after it.
  if (inflight) return (again ??= inflight.then(() => { again = null; return refreshStorages() }))
  inflight = getStorages()
    .then(next => { storages = next; loaded = true; notify() })
    .catch(() => { /* keep what was listed */ })
    .finally(() => { inflight = null })
  return inflight
}

const onFocus = () => { void refreshStorages() }
onOpen(() => { void refreshStorages() })

function subscribe(cb: () => void): () => void {
  listeners.add(cb)
  if (listeners.size === 1) window.addEventListener('focus', onFocus)
  if (!loaded) void refreshStorages()
  return () => {
    listeners.delete(cb)
    if (listeners.size === 0) window.removeEventListener('focus', onFocus)
  }
}

/** Every storage, `local` first. */
export function useStorages(): StorageInfo[] {
  return useSyncExternalStore(subscribe, () => storages)
}

/** FTP, SFTP and SMB servers, read in the app (SPEC-storage §9). */
export const NETWORK_KINDS = ['ftp', 'sftp', 'smb']

/** The folders and servers that hold video: what the Media page can be on. */
export function videoStorages(list: StorageInfo[]): StorageInfo[] {
  // Another sestudio holds video too, once its Video is turned on (SPEC-storage §9, X3).
  // A share opened through a bridge, once disconnected, is not listed (SPEC-storage §10, B14).
  return list.filter(s => (s.kind === 'folder' || s.kind === 'remote_sestudio' || s.kind === 'bridged' || s.kind === 'upnp' || NETWORK_KINDS.includes(s.kind))
    && s.roles.includes('video') && s.state !== 'closed')
}

/** Where a storage is, as shown under its name: a path, or `sftp://host/path`.
 *  A bridge with shares of its own names them: their films are listed under it. */
export function whereOf(s: Pick<StorageInfo, 'kind' | 'path' | 'url' | 'network'> & { host?: string; share?: string; proto?: string; via_label?: string; vpn?: StorageInfo['vpn'] }): string {
  const proto = s.kind === 'bridged' ? s.proto ?? 'smb' : s.kind
  if (proto === 'upnp') {
    const at = `media server · ${s.host ?? ''}`
    return s.kind === 'bridged' && s.via_label ? `via ${s.via_label} · ${at}` : at
  }
  if (s.vpn) return `${s.vpn.model} · ${s.share ?? ''}${s.path && s.path !== '/' ? s.path : ''} · by VPN`
  if (NETWORK_KINDS.includes(proto)) {
    const share = s.share ? `/${s.share}` : ''
    const at = `${proto}://${s.host ?? ''}${share}${s.path && s.path !== '/' ? s.path : ''}`
    return s.kind === 'bridged' && s.via_label ? `via ${s.via_label} · ${at}` : at
  }
  if (s.network?.shares?.length) return `with ${s.network.shares.join(', ')}`
  return s.path ?? s.url ?? ''
}

/** Whether the folder it is listed from can be changed: a network share's, opened here or through a bridge. */
export function canChangeFolder(s: Pick<StorageInfo, 'kind'> & { proto?: string }): boolean {
  return NETWORK_KINDS.includes(s.kind === 'bridged' ? s.proto ?? 'smb' : s.kind)
}

/** What the Media page shows: one storage's id, or `all`. A choice whose
 *  storage is gone falls back to the download target. */
export function effectiveChoice(list: StorageInfo[], picked: string | null): string {
  // Not read yet (once read, `local` is always in it): the likely answer, since a
  // page that changes storage when the list lands loses the folder open on it.
  if (!list.length) return picked ?? 'local'
  const video = videoStorages(list)
  if (picked === ALL_STORAGES) return ALL_STORAGES
  if (picked && video.some(s => s.id === picked)) return picked
  return video.find(s => s.download)?.id ?? video[0]?.id ?? ALL_STORAGES
}

export function useStorageChoice(): string {
  const list = useStorages()
  const picked = useSyncExternalStore(subscribe, () => choice)
  return effectiveChoice(list, picked)
}

export function setStorageChoice(id: string): void {
  choice = id
  if (!privateOpenNow()) try { localStorage.setItem(CHOICE_KEY, id) } catch { /* per-device nicety only */ }
  notify()
}

/**
 * The listing narrowed to one storage: titles with no file there drop out, and
 * the rest keep only their files there, with size and languages to match.
 */
export function onStorage(titles: DownloadedTitle[], id: string): DownloadedTitle[] {
  if (id === ALL_STORAGES) return titles
  const out: DownloadedTitle[] = []
  for (const t of titles) {
    const files = t.files.filter(f => (f.storage ?? 'local') === id)
    if (!files.length) continue
    if (files.length === t.files.length) { out.push(t); continue }
    out.push({
      ...t,
      files,
      storages: [id],
      size: files.reduce((n, f) => n + f.size, 0),
      mtime: Math.max(...files.map(f => f.mtime)),
      langs: [...new Set(files.map(f => f.lang).filter(Boolean))].sort(),
    })
  }
  return out
}

/** How many titles each storage holds, for the switcher. */
export function titleCounts(titles: DownloadedTitle[]): Map<string, number> {
  const counts = new Map<string, number>()
  for (const t of titles) {
    for (const id of t.storages ?? ['local']) counts.set(id, (counts.get(id) ?? 0) + 1)
  }
  return counts
}

/** "21:04", or "12 Nov, 21:04" when it was not today: when a storage went away. */
export function sinceLabel(since: number | null | undefined, now = new Date()): string {
  if (!since) return ''
  const at = new Date(since * 1000)
  const time = at.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
  return at.toDateString() === now.toDateString()
    ? time
    : `${at.toLocaleDateString([], { day: 'numeric', month: 'short' })}, ${time}`
}

/** The storages that are away, by id. */
export function offlineIds(list: StorageInfo[]): Set<string> {
  return new Set(list.filter(s => s.state === 'offline').map(s => s.id))
}

/** Which icon a storage gets: this machine, a network share, or another folder. */
export function storageIcon(s: Pick<StorageInfo, 'id' | 'path'> & { kind?: string; bridge?: boolean }): 'pc' | 'share' | 'folder' | 'phone' {
  if (s.id === 'local') return 'pc'
  if (s.bridge) return 'phone'
  if (s.kind && (NETWORK_KINDS.includes(s.kind) || s.kind === 'remote_sestudio' || s.kind === 'bridged' || s.kind === 'upnp')) return 'share'
  return /^(\\\\|\/\/)/.test(s.path ?? '') ? 'share' : 'folder'
}

/** `smb://nas/films`, `ftp://seedbox`, or a bare address (taken as SMB). */
export function parseAddress(text: string): NearbyRow | null {
  const t = text.trim()
  if (!t) return null
  const m = /^(smb|ftp|sftp):\/\/([^/:\s]+)(?::(\d+))?/i.exec(t)
  if (m) return { name: m[2], kind: m[1].toLowerCase() as NearbyRow['kind'], host: m[2], port: m[3] ? Number(m[3]) : null }
  const bare = t.replace(/^\\\\/, '').split(/[\\/]/)[0]
  return /^[\w.-]+$/.test(bare) ? { name: bare, kind: 'smb', host: bare, port: null } : null
}

/** The two sides of Settings › Storage. */
export type Side = 'video' | 'music'

/** A folder or a server read in the app: both hold video (SPEC-storage §9). */
export const holdsFiles = (s: StorageInfo) =>
  s.kind === 'folder' || NETWORK_KINDS.includes(s.kind) || s.kind === 'remote_sestudio' || s.kind === 'upnp'

/** Folders and FTP, SFTP and SMB servers can be opened folder by folder, never scanned (docs/SPEC-browse-only.md). */
export const canBrowseOnly = (s: Pick<StorageInfo, 'kind'>) => s.kind === 'folder' || NETWORK_KINDS.includes(s.kind)

/** Whether a storage can be given this role: a media server holds video only, an account music only. */
export function canHold(s: StorageInfo, side: Side): boolean {
  return side === 'video' ? holdsFiles(s) : s.kind !== 'upnp'
}

/** Where a storage lives, which picks its section on the page. */
export type Place = 'here' | 'network' | 'homes' | 'devices' | 'accounts'
export function placeOf(s: StorageInfo): Place {
  if (s.kind === 'folder') return 'here'
  if (s.kind === 'remote_sestudio') return 'devices'
  if (s.kind === 'ytmusic_account') return 'accounts'
  return s.vpn ? 'homes' : 'network'
}

/** Why a Freebox in another home can't be read, by what the server found. */
export const VPN_TROUBLE: Record<string, string> = {
  silent: "This Freebox doesn't answer",
  program: "The VPN program could not be started. It is downloaded the first time: is this server online?",
  sharing: 'The Freebox answers, but its Windows sharing is off.',
}

/** The same on its card, once it has worked. */
export function awayBecause(s: Pick<StorageInfo, 'why' | 'share'>): string {
  if (s.why === 'silent') return "No answer through its VPN. That home's internet may be down."
  if (s.why === 'login') return 'The Freebox answers, but its sharing login has changed.'
  if (s.why === 'share') return `The Freebox answers, but “${s.share ?? ''}” isn't there. Is its disk plugged in?`
  return VPN_TROUBLE[s.why ?? ''] ?? ''
}
