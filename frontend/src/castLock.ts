import { useSyncExternalStore } from 'react'
import { allowCast, castProtected, isPrivateUrl } from './privateMode'

// Cast protection (docs/SPEC-private-cast.md): a private video goes to a TV only
// with a pass, asked here before anything about TVs opens. The dialog is mounted
// once (AppShell); whoever wants to cast waits for its answer.

export interface CastAsk {
  /** The video, by the URL it would be sent from. */
  url: string
  /** What it is called ("Sintel S01E02"). */
  name: string
  /** The TV it goes to, when that is already known (the next episode). */
  tv?: string
}

export type CastLockDialog =
  | { at: 'cast'; ask: CastAsk; answer: (pt: string | null) => void }
  | { at: 'off' }

let dialog: CastLockDialog | null = null
const listeners = new Set<() => void>()
function show(next: CastLockDialog | null) { dialog = next; listeners.forEach(l => l()) }

export const useCastLockDialog = () => useSyncExternalStore(
  cb => { listeners.add(cb); return () => { listeners.delete(cb) } },
  () => dialog,
)

/** The pass one cast of *ask* needs: '' for a video that is not private, null
 *  when it was not given. Asks to confirm, then for the passphrase, every time. */
export function askCast(ask: CastAsk): Promise<string | null> {
  if (!isPrivateUrl(ask.url)) return Promise.resolve('')
  if (!castProtected()) return allowCast(ask.url)
  closeCastLock()
  return new Promise(resolve => show({ at: 'cast', ask, answer: resolve }))
}

export function askProtectionOff() { closeCastLock(); show({ at: 'off' }) }

/** Close it, answering with *pt*: null, not allowed, unless given. */
export function closeCastLock(pt: string | null = null) {
  const was = dialog
  show(null)
  if (was?.at === 'cast') was.answer(pt)
}
