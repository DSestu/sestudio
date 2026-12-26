import { downloadedSnapshot, sanitizeName } from './downloadedLibrary'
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
