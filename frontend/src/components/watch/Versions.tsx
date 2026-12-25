import type { DownloadedFile } from '../../api'
import { downloadedFileUrl } from '../../api'
import { fmtSize, versionName } from '../../downloadedLibrary'
import { useMediaOptions } from '../../useMediaOptions'
import AiBadge from '../AiBadge'

/** One file of the episode: what it is, then its frame rate and size. */
function Row({ file, on, playing, onPick }: { file: DownloadedFile; on: boolean; playing: boolean; onPick: () => void }) {
  // The rate of a file nothing was drawn in is only in the file itself.
  const fps = useMediaOptions(downloadedFileUrl(file.path), !file.ai_fps)?.fps
  const about = file.ai_fps ? 'AI frames saved in the file' : fps ? `${Math.round(fps)} fps` : null
  return (
    <label className={`flex items-center gap-3 min-h-11 px-3 py-[11px] rounded-[11px] cursor-pointer has-focus-visible:outline-2 has-focus-visible:outline-primary ${
      on ? 'bg-primary/13 ring-[1.5px] ring-inset ring-primary/60' : 'hover:bg-base-content/5'
    }`}>
      <input type="radio" name="disk-version" className="radio radio-primary radio-sm shrink-0 outline-none!" checked={on} onChange={onPick} />
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-1.5 text-sm font-semibold leading-tight">{versionName(file) || 'Original'}{Boolean(file.ai_fps) && <AiBadge />}</span>
        <span className="block mt-1 text-xs leading-tight text-base-content/75">{[about, fmtSize(file.size)].filter(Boolean).join(' · ')}</span>
      </span>
      {on && playing && <span className="text-xs text-base-content/75">Playing</span>}
    </label>
  )
}

/** The versions of an episode on disk: the original, and what was made from it
 *  (docs/SPEC-improved-downloads.md, D6.4). */
export default function Versions({ files, current, playing, onPick }: {
  files: DownloadedFile[]
  current: string | undefined
  playing: boolean
  onPick: (file: DownloadedFile) => void
}) {
  return (
    <fieldset className="px-3 pt-3.5 pb-3 min-w-0">
      <legend className="float-left px-1 pb-2.5 text-sm font-semibold">On disk</legend>
      <div className="clear-both grid gap-1">
        {files.map(f => <Row key={f.path} file={f} on={f.path === current} playing={playing} onPick={() => onPick(f)} />)}
      </div>
    </fieldset>
  )
}
