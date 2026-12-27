import { useEffect, useMemo, useState } from 'react'
import { postDownloads, ribbonsOf, type DownloadItem, type PreparePart } from '../../../api'
import { mediaKey, segments } from '../../../browsePath'
import { long, titleOf, type Choice } from '../../../listen'
import { count } from '../../../mediaItems'
import { useMadeAlready } from '../../../useDownloadChoices'
import { useModalBack } from '../../../useModalBack'
import PrepareChoices from '../../download/PrepareChoices'
import ResponsiveModal from '../../ResponsiveModal'
import Segments from '../../Segments'

/** What of an audio folder is to be made ahead: its files, or *paths* of them. */
export interface Preparing { storage: string; folder: string; paths?: string[]; private: boolean; choice: Choice }

/** The same choices as for videos, with the languages the folder is listened to in
 *  chosen (docs/SPEC-media-listen.md §10). The files go to the queue of downloads. */
export default function PrepareSheet({ of, wider, parts, onQueued, onClose }: {
  of: Preparing
  /** The whole folder may be picked in place of its paths. */
  wider?: boolean
  /** What this server can make. */
  parts: PreparePart[]
  onQueued: () => void
  onClose: () => void
}) {
  useModalBack(true, onClose)
  const { storage, folder, choice } = of
  const [all, setAll] = useState(false)
  const paths = all ? undefined : of.paths
  const [files, setFiles] = useState<{ path: string; duration: number }[] | null>(null)
  const [picked, setPicked] = useState<PreparePart[] | null>(null)
  const [state, setState] = useState<'' | 'sending' | 'failed'>('')
  useEffect(() => {
    let gone = false
    ribbonsOf(storage, folder).then(f => { if (!gone) setFiles(f) }, () => { if (!gone) setFiles([]) })
    return () => { gone = true }
  }, [storage, folder])

  const wanted = useMemo(() => (files ?? []).filter(f => !paths || paths.includes(f.path)), [files, paths])
  const items: DownloadItem[] = wanted.map(f => ({
    embed_url: '', provider: '', episode_name: titleOf(f.path), series_name: segments(folder).pop() ?? '', season: 0, lang: '', all_providers: {},
    original: mediaKey(storage, f.path), ...(of.private && { storage }),
  }))
  // The voices listened to, else the words read beside the original.
  const usual: PreparePart[] = [choice.dub || (`subs_${choice.other}` as const), ...(choice.balance ? ['apart' as const] : [])]
  const prepare = picked ?? (usual.some(p => parts.includes(p)) ? usual.filter(p => parts.includes(p)) : parts.slice(0, 1))
  const made = useMadeAlready(items, { prepare }, prepare.length > 0)
  // Two files of a folder cannot share a name but for what kind of file they are.
  const left = made ? items.filter(i => !made.has(i.episode_name)) : items
  const seconds = wanted.every(f => f.duration) ? wanted.reduce((n, f) => n + f.duration, 0) : 0

  async function send() {
    setState('sending')
    try {
      await postDownloads(left.map(i => ({ ...i, prepare })))
      onQueued()
      onClose()
    } catch {
      setState('failed')
    }
  }
  return (
    <ResponsiveModal onClose={onClose} boxClassName="max-w-md">
      <h2 className="text-lg font-semibold tracking-tight">{wanted.length === 1 ? `Prepare ${titleOf(wanted[0].path)}` : `Prepare ${wanted.length || ''} files`}</h2>
      <p className="mt-0.5 mb-4 text-sm text-base-content/75">
        {seconds ? `${long(seconds)} of sound. ` : ''}Read and made ahead, it plays at once and in full.
      </p>
      {wider && (
        <div className="mb-4">
          <Segments label="What to prepare" choices={[
            { id: 'file', text: 'This file', on: !all, pick: () => setAll(false) },
            { id: 'folder', text: 'The whole folder', on: all, pick: () => setAll(true) },
          ]} />
        </div>
      )}
      <PrepareChoices choices={{ items, parts, prepare, setPrepare: setPicked }} />
      {made && made.size > 0 && <p className="mt-2 text-[13px] text-base-content/75">{left.length ? `${count(items.length - left.length, 'file')} ready already.` : 'All of it is ready already.'}</p>}
      {state === 'failed' && <p role="alert" className="mt-2 text-sm text-error">It could not be queued. Try again.</p>}
      <div className="modal-action">
        <button type="button" className="btn btn-ghost max-sm:h-11" onClick={onClose}>Cancel</button>
        <button type="button" className="btn btn-primary max-sm:h-11" disabled={!prepare.length || !left.length || state === 'sending'} onClick={() => void send()}>
          {state === 'sending' ? 'Adding…' : `Prepare ${count(left.length, 'file')}`}
        </button>
      </div>
    </ResponsiveModal>
  )
}
