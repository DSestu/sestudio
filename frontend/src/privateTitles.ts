import { downloadedSnapshot, sanitizeName } from './downloadedLibrary'
import { FOLDER_SOURCE, parseFolderUrl } from './api'
import { parseHash, replaceParams } from './nav'
import { isPrivateUrl, onLock } from './privateMode'
import { watchSnapshot } from './watchState'

/**
 * Whether a title is known from private storages only. Its name is then asked of
 * nobody: not of TMDB, not of the sites (docs/SPEC-media.md §8).
 *
 * Read from what the server sent, not from the lock: the listing can land before
 * the page knows it is unlocked.
 */
export function isPrivateTitle(name: string): boolean {
  const onDisk = downloadedSnapshot().filter(
    t => t.kind !== 'audio' && (t.series === name || t.series === sanitizeName(name)),
  )
  if (onDisk.length) return onDisk.every(t => t.private)
  return Object.values(watchSnapshot()).some(e => e.private && e.series === name)
}

// The address of a private video names it: locking leaves that page for Media.
onLock(() => {
  const { view, params } = parseHash()
  if (view !== 'watch') return
  const named = params.get('src') === FOLDER_SOURCE
    ? isPrivateUrl(`?storage=${encodeURIComponent(parseFolderUrl(params.get('u') ?? '').storage)}`)
    : isPrivateTitle(params.get('t') ?? '')
  if (named) replaceParams('media')
})
