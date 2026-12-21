import { useEffect, useState, type ReactNode } from 'react'
import { BrowseOfflineError, browseFolder, downloadedFileUrl, type DownloadedFile, type StorageInfo } from '../../api'
import { browseFile, clock, crumbsOf, joinPath, parentPath, type BrowseFile } from '../../browsePath'
import { fmtSize } from '../../downloadedLibrary'
import { parentOf, relOf, type OnTransfer } from '../../transfers'
import TransferMenu from '../storage/TransferMenu'
import EmptyState from '../EmptyState'

type Listing = { key: string; folders: string[]; files: BrowseFile[]; error?: 'offline' | 'failed' }

interface Props {
  storage: StorageInfo
  /** A file was tapped. */
  onPlay?: (file: DownloadedFile) => void
  /** Omitted where deleting is not allowed: the button is then absent. */
  onDelete?: (file: DownloadedFile) => void
  onTransfer?: OnTransfer
  /** Whether the storage's files can go to another storage. */
  canSend?: boolean
  /** Bumped by the parent after a delete or a transfer, to list the folder again. */
  reloadKey?: number
  /** Where a file stopped, if watch progress knows it: `at` of `of` seconds. */
  progressOf?: (file: DownloadedFile) => { at: number; of: number } | undefined
  /** Header actions for the folder being shown (Play and Shuffle land here). */
  actions?: (folder: { path: string; files: DownloadedFile[] }) => ReactNode
}

const folderIcon = 'M4 7v10a2 2 0 002 2h12a2 2 0 002-2V9a2 2 0 00-2-2h-6L9 5H6a2 2 0 00-2 2z'
const fileIcon = 'M15 10l4.553-2.276A1 1 0 0121 8.618v6.764a1 1 0 01-1.447.894L15 14M5 18h8a2 2 0 002-2V8a2 2 0 00-2-2H5a2 2 0 00-2 2v8a2 2 0 002 2z'

const Glyph = ({ d, className = 'text-base-content/40' }: { d: string; className?: string }) => (
  <svg className={`w-4 h-4 shrink-0 ${className}`} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8} aria-hidden="true">
    <path strokeLinecap="round" strokeLinejoin="round" d={d} />
  </svg>
)

const when = (mtime: number) =>
  new Date(mtime * 1000).toLocaleDateString([], { day: 'numeric', month: 'short', year: 'numeric' })

/**
 * A browse-only storage, one folder at a time (docs/SPEC-browse-only.md): the
 * folder is fetched when it is opened and nothing below it is read. No TMDB, no
 * titles, no sort. Back (the button, or the phone's) goes up one folder; the
 * folder lives in history state only, never in storage, so a private storage
 * leaves no trace on this device.
 */
export default function FolderBrowse({ storage, onPlay, onDelete, onTransfer, canSend = true, reloadKey = 0, progressOf, actions }: Props) {
  const [path, setPath] = useState('')
  const [listing, setListing] = useState<Listing | null>(null)
  const away = storage.state === 'offline'
  const key = `${storage.id}|${path}|${reloadKey}`

  useEffect(() => {
    if (away) return
    let stale = false
    browseFolder(storage.id, path).then(
      r => { if (!stale) setListing({ key, ...r }) },
      e => { if (!stale) setListing({ key, folders: [], files: [], error: e instanceof BrowseOfflineError ? 'offline' : 'failed' }) },
    )
    return () => { stale = true }
  }, [storage.id, path, reloadKey, away, key])

  // Phone back (and the browser's) goes up one folder. Each folder opened pushes
  // one entry holding its path; a modal's own entry is not ours to read.
  useEffect(() => {
    const onPop = (e: PopStateEvent) => {
      const state = e.state as { __browse?: { id: string; path: string }; __modal?: boolean } | null
      if (state?.__modal) return
      setPath(state?.__browse?.id === storage.id ? state.__browse.path : '')
    }
    window.addEventListener('popstate', onPop)
    return () => window.removeEventListener('popstate', onPop)
  }, [storage.id])

  const open = (next: string) => {
    window.history.pushState({ __browse: { id: storage.id, path: next } }, '')
    setPath(next)
  }

  const shown = listing?.key === key ? listing : null
  const files = (shown?.files ?? []).map(f => browseFile(storage.id, f))
  const crumbs = crumbsOf(path)
  const here = crumbs[crumbs.length - 1]?.name ?? storage.label

  const header = (
    <div className="flex flex-wrap items-center gap-2 min-h-9">
      {path && (
        <button type="button" onClick={() => open(parentPath(path))} className="btn btn-ghost btn-square btn-sm shrink-0" aria-label={`Back to ${parentPath(path).split('/').pop() || storage.label}`}>
          <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M15 5l-7 7 7 7" />
          </svg>
        </button>
      )}
      {/* Phone: the folder's name, with back beside it. */}
      <h2 className="md:hidden font-semibold truncate min-w-0">{here}</h2>
      {/* Desktop: the whole way down, each step a way back up. */}
      <nav aria-label="Folder" className="hidden md:flex items-center gap-1 text-sm min-w-0 flex-wrap">
        <button type="button" onClick={() => path && open('')} className={`truncate ${path ? 'link link-hover text-base-content/70' : 'font-semibold'}`}>
          {storage.label}
        </button>
        {crumbs.map((c, i) => (
          <span key={c.path} className="flex items-center gap-1 min-w-0">
            <span className="text-base-content/30" aria-hidden="true">›</span>
            {i === crumbs.length - 1
              ? <span className="font-semibold truncate" aria-current="page">{c.name}</span>
              : <button type="button" onClick={() => open(c.path)} className="link link-hover text-base-content/70 truncate">{c.name}</button>}
          </span>
        ))}
      </nav>
      {/* Phone: the actions get their own row, full width. */}
      <div className="ml-auto flex items-center gap-2 shrink-0 max-md:ml-0 max-md:basis-full empty:hidden">{actions?.({ path, files })}</div>
    </div>
  )

  let body: ReactNode
  if (away || shown?.error === 'offline') {
    body = <EmptyState title={`${storage.label} is away`} message={`${storage.label} is away. Nothing to show until it's back.`} />
  } else if (shown?.error) {
    body = <EmptyState title="Could not open this folder" message="The storage did not answer. Try again in a moment." action={{ label: 'Back to the top', onClick: () => open('') }} />
  } else if (!shown) {
    body = <p className="text-sm text-base-content/50 px-2 py-6 text-center" role="status">Opening…</p>
  } else if (!shown.folders.length && !files.length) {
    body = <p className="text-sm text-base-content/50 px-2 py-6 text-center">No folders or videos here.</p>
  } else {
    body = (
      <ul className="flex flex-col gap-0.5">
        {shown.folders.map(name => (
          <li key={`d:${name}`}>
            <button type="button" onClick={() => open(joinPath(path, name))} className="w-full flex items-center gap-2 px-2 py-2 rounded-box text-left hover:bg-base-300/60">
              <Glyph d={folderIcon} />
              <span className="text-sm truncate font-medium">{name}</span>
              <svg className="w-3.5 h-3.5 ml-auto shrink-0 text-base-content/40" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5} aria-hidden="true">
                <path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" />
              </svg>
            </button>
          </li>
        ))}
        {files.map(file => {
          const seen = progressOf?.(file)
          return (
            <li key={`f:${file.path}`} className="group/file relative flex items-center gap-2 px-2 py-2 rounded-box hover:bg-base-300/60">
              <Glyph d={fileIcon} className="text-base-content/30" />
              <button type="button" onClick={() => onPlay?.(file)} className="min-w-0 flex-1 text-left" title={file.title}>
                <span className="block text-sm break-words">{file.title}</span>
                <span className="flex items-center gap-2 text-xs text-base-content/45 tabular-nums">
                  {fmtSize(file.size)} · {when(file.mtime)}
                  {seen && <span className="badge badge-sm badge-primary badge-soft">Resume {clock(seen.at)}</span>}
                </span>
              </button>
              <a
                href={downloadedFileUrl(file.path)}
                download={file.title}
                aria-label={`Download ${file.title} to this device`}
                title="Download to this device"
                className="btn btn-ghost btn-square btn-xs shrink-0 text-base-content/50 hover:text-base-content [@media(hover:hover)]:opacity-0 group-hover/file:opacity-100 focus:opacity-100 transition-opacity"
              >
                <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden="true">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M12 4v11m0 0l-4-4m4 4l4-4M5 20h14" />
                </svg>
              </a>
              {onTransfer && canSend && (
                <TransferMenu
                  name={file.title}
                  onPick={mode => onTransfer({ mode, name: file.title, entries: [{ file, base: parentOf(relOf(file)) }] })}
                  className="[@media(hover:hover)]:opacity-0 group-hover/file:opacity-100 focus-within:opacity-100 [&[open]]:opacity-100"
                />
              )}
              {onDelete && (
                <button
                  type="button"
                  onClick={() => onDelete(file)}
                  aria-label={`Delete ${file.title} from disk`}
                  title="Delete from disk"
                  className="btn btn-ghost btn-square btn-xs shrink-0 text-base-content/30 hover:text-error opacity-100 [@media(hover:hover)]:opacity-0 group-hover/file:opacity-100 focus:opacity-100 transition-opacity"
                >
                  <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6M9 7V4a1 1 0 011-1h4a1 1 0 011 1v3" />
                  </svg>
                </button>
              )}
              {seen && seen.of > 0 && (
                <span className="absolute left-2 right-2 bottom-0 h-0.5 rounded bg-base-300" aria-hidden="true">
                  <span className="block h-full rounded bg-primary" style={{ width: `${Math.min(100, (100 * seen.at) / seen.of)}%` }} />
                </span>
              )}
            </li>
          )
        })}
      </ul>
    )
  }

  return (
    <div className="flex flex-col gap-2">
      {header}
      <div className="rounded-box border border-base-300 p-2">{body}</div>
    </div>
  )
}
