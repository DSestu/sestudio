import { useMemo, useState } from 'react'
import { deleteDownloadedFiles, downloadedThumbUrl, type DownloadedFile } from '../../api'
import { fmtSize, refreshDownloadedLibrary, useDownloadedLibrary } from '../../downloadedLibrary'
import { whatGoes } from '../../mediaFiles'
import { count, itemsOf } from '../../mediaItems'
import { refreshStorages, useStorages } from '../../storageChoice'
import { relOf } from '../../transfers'
import { useModalBack } from '../../useModalBack'
import { useWatchState } from '../../watchState'
import { Poster } from '../MediaCard'
import ResponsiveModal from '../ResponsiveModal'

/** Files asked for in one call: enough to be quick, few enough to say how far it is. */
const AT_ONCE = 50
/** Lines shown; the rest is counted. */
const LINES = 100

/**
 * The one summary before files are deleted (docs/SPEC-media.md §7): how many, the
 * space it frees, and what of it was not watched yet. What could not be deleted
 * stays listed, with Retry.
 */
export default function DeleteFiles({ files, onClose, onDeleted }: {
  files: DownloadedFile[]
  onClose: () => void
  /** Some were deleted, and the listing says so. */
  onDeleted: () => void
}) {
  const library = useDownloadedLibrary()
  const watched = useWatchState()
  const storages = useStorages()
  // As they were when it was asked: what goes from the listing meanwhile stays named here.
  const [lines] = useState(() => whatGoes(files, itemsOf(library), watched))
  const [done, setDone] = useState<number>()
  const [failed, setFailed] = useState<{ file: DownloadedFile; error: string }[]>([])
  const busy = done !== undefined
  const close = () => { if (!busy) onClose() }
  useModalBack(true, close)

  const where = useMemo(() => {
    const ids = [...new Set(files.map(f => f.storage ?? 'local'))]
    return ids.map(id => storages.find(s => s.id === id)?.label ?? id).join(' and ')
  }, [files, storages])
  const size = files.reduce((n, f) => n + f.size, 0)

  const run = async (asked: DownloadedFile[]) => {
    if (busy) return
    const left: typeof failed = []
    for (let i = 0; i < asked.length; i += AT_ONCE) {
      setDone(i)
      const part = asked.slice(i, i + AT_ONCE)
      try {
        const answers = await deleteDownloadedFiles(part.map(f => ({ storage: f.storage ?? 'local', path: relOf(f) })))
        answers.forEach((a, k) => { if (a.error) left.push({ file: part[k], error: a.error }) })
      } catch (e) {
        left.push(...part.map(file => ({ file, error: (e as Error).message })))
      }
    }
    await Promise.all([refreshDownloadedLibrary(), refreshStorages()])
    setDone(undefined)
    setFailed(left)
    if (left.length < asked.length) onDeleted()
    if (!left.length) onClose()
  }

  const n = failed.length || files.length
  return (
    <ResponsiveModal onClose={close} boxClassName="max-w-lg flex flex-col max-h-[min(88dvh,44rem)]">
      <h3 className="text-lg font-semibold">
        {failed.length ? `${count(n, 'file')} could not be deleted` : `Delete ${count(n, 'file')}?`}
      </h3>
      <p className="mt-1.5 text-sm text-base-content/70">
        {failed.length
          ? files.length > failed.length ? `${count(files.length - failed.length, 'file')} deleted.` : 'Nothing was deleted.'
          : `This frees ${fmtSize(size)} on ${where}. The files cannot be brought back.`}
      </p>
      <ul className="mt-4 min-h-0 overflow-y-auto border-t border-base-content/10">
        {failed.length
          ? failed.slice(0, LINES).map(({ file, error }) => (
            <li key={file.path} className="border-b border-base-content/10 py-2">
              <p className="truncate text-sm">{relOf(file).split('/').pop()}</p>
              <p className="text-xs text-error">{error}</p>
            </li>
          ))
          : lines.slice(0, LINES).map(line => (
            <li key={line.key} className="flex items-center gap-3 border-b border-base-content/10 py-2">
              <span className="h-11 w-8 shrink-0 overflow-hidden rounded bg-base-300">
                <Poster url={line.poster || downloadedThumbUrl(line.first.path)} className="h-full w-full" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-medium">{line.name}</span>
                <span className="block break-words text-xs text-base-content/60">{line.says}</span>
                {line.warns && <span className="block text-xs text-warning">{line.warns}</span>}
              </span>
              <span className="shrink-0 text-sm tabular-nums">{fmtSize(line.size)}</span>
            </li>
          ))}
        {(failed.length || lines.length) > LINES && (
          <li className="py-2 text-sm text-base-content/60">and {(failed.length || lines.length) - LINES} more</li>
        )}
      </ul>
      <div className="modal-action">
        {/* Not `disabled` while it runs: that would drop the focus out of the dialog. */}
        <button type="button" aria-disabled={busy} onClick={close} className="btn h-11 sm:h-10 max-sm:flex-1">{failed.length ? 'Close' : 'Cancel'}</button>
        <button
          type="button"
          aria-disabled={busy}
          onClick={() => void run(failed.length ? failed.map(f => f.file) : files)}
          className="btn btn-error h-11 sm:h-10 max-sm:flex-[2]"
        >
          {busy ? <span role="status">{files.length > AT_ONCE ? `Deleting, ${done} of ${files.length}` : 'Deleting'}</span>
            : failed.length ? 'Retry' : `Delete ${count(n, 'file')}`}
        </button>
      </div>
    </ResponsiveModal>
  )
}
