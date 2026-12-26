import { useEffect, useState } from 'react'
import { BrowseOfflineError, browseFolder, type StorageInfo } from './api'
import type { BrowseFile } from './browsePath'

type Listing = { key: string; folders: string[]; files: BrowseFile[]; error?: 'offline' | 'failed' }

const pathIn = (state: unknown, id: string): string => {
  const at = (state as { __browse?: { id: string; path: string } } | null)?.__browse
  return at?.id === id ? at.path : ''
}

/**
 * One folder of a storage, listed when it is opened (docs/SPEC-browse-only.md).
 *
 * Back (the button, or the phone's) goes up one folder. The folder lives in history
 * state only, never in storage or the URL, so a private storage leaves no trace on
 * this device. *top* false leaves the storage's own top unlisted.
 */
export function useFolder(storage: StorageInfo | undefined, { reloadKey = 0, top = true } = {}) {
  const id = storage?.id ?? ''
  const [at, setAt] = useState(() => ({ id, path: pathIn(window.history.state, id) }))
  const path = at.id === id ? at.path : ''
  const [listing, setListing] = useState<Listing | null>(null)
  const away = storage?.state === 'offline'
  const key = `${id}|${path}|${reloadKey}`
  const listed = Boolean(id) && !away && (top || Boolean(path))

  useEffect(() => {
    if (!listed) return
    let stale = false
    browseFolder(id, path).then(
      r => { if (!stale) setListing({ key, ...r }) },
      e => { if (!stale) setListing({ key, folders: [], files: [], error: e instanceof BrowseOfflineError ? 'offline' : 'failed' }) },
    )
    return () => { stale = true }
  }, [id, path, key, listed])

  // Each folder opened pushes one entry holding its path; a modal's own entry is not ours to read.
  useEffect(() => {
    const onPop = (e: PopStateEvent) => {
      if ((e.state as { __modal?: boolean } | null)?.__modal) return
      setAt({ id, path: pathIn(e.state, id) })
    }
    window.addEventListener('popstate', onPop)
    return () => window.removeEventListener('popstate', onPop)
  }, [id])

  const open = (next: string) => {
    window.history.pushState({ __browse: { id, path: next }, __media: {} }, '')
    setAt({ id, path: next })
  }

  return { path, open, away, shown: listing?.key === key ? listing : null }
}

export type Folder = ReturnType<typeof useFolder>
