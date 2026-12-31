import { useEffect, useRef, useState, type ReactNode } from 'react'
import { FOLDER_SOURCE, browseFolder, downloadedThumbUrl, folderPageUrl, orderPlayed, type DownloadedFile, type FolderOrder, type StorageInfo } from '../../api'
import { browseFile, folderOf, joinPath, parentPath, segments, videosOf } from '../../browsePath'
import { folderSeason } from '../../folderOrder'
import { count, pickUp, timeLeft } from '../../mediaItems'
import { matchKey } from '../../topMatch'
import type { Folder } from '../../useFolder'
import type { WatchEntry } from '../../watchState'
import EmptyState from '../EmptyState'
import MediaCard from '../MediaCard'
import ContinueCard from './ContinueCard'
import FolderHeader from './FolderHeader'
import { WatchedMark } from './ItemCard'
import ListenFolder from './listen/ListenFolder'
import TransferMenu from '../storage/TransferMenu'
import Shelf from './Shelf'

type Progress = (file: DownloadedFile) => WatchEntry | undefined

export const FRAMES = 'grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-x-3 sm:gap-x-4 gap-y-5'

/** A file's name without its extension. */
const plain = (name: string) => name.replace(/\.\w{2,4}$/, '')

interface Props {
  storage: StorageInfo
  folder: Folder
  /** Only what is named so, in this folder. */
  find: string
  /** Only what is not watched. */
  fresh: boolean
  progressOf: Progress
  watched: Record<string, WatchEntry>
  onPlayFile: (file: DownloadedFile, order?: FolderOrder) => void
  onPlayFolder: (storage: string, path: string, shuffle: boolean) => void
  onListen: (storage: string, path: string, at?: number) => void
  onQueued: () => void
  /** Show this folder in the Files mode. */
  onManage: () => void
}

/**
 * One folder of a storage as cards: what is in it, never below it (docs/SPEC-media.md
 * §8). What is under way in the storage comes above its top folder.
 */
export default function FolderCards({ storage, folder, find, fresh, progressOf, watched, onPlayFile, onPlayFolder, onListen, onQueued, onManage }: Props) {
  const { path, open, away, shown } = folder
  const want = matchKey(find)
  const has = (name: string) => !want || matchKey(name).includes(want)
  const all = videosOf(shown?.files ?? []).map(f => browseFile(storage.id, f))
  const files = all.filter(f => has(f.title) && !(fresh && progressOf(f)?.watched))
  const folders = (shown?.folders ?? []).filter(has)

  // Audio alone is listened to (docs/SPEC-media-listen.md §4).
  if (path && shown?.files.length && !all.length) {
    return (
      <ListenFolder
        key={path} storage={storage.id} path={path} name={segments(path).pop()!} folders={shown.folders} isPrivate={!!storage.private} named={find}
        onBack={() => open(parentPath(path))} onFolder={name => open(joinPath(path, name))} onOpen={(file, at) => onListen(storage.id, file, at)}
        onManage={onManage} onQueued={onQueued}
        menu={extra => <TransferMenu name={segments(path).pop()!} extra={extra} className="[&>summary]:max-lg:size-11" />}
      />
    )
  }

  let body: ReactNode
  if (away || shown?.error === 'offline') {
    body = <EmptyState title={`${storage.label} is away`} message={`Nothing to show until ${storage.label} is back.`} />
  } else if (shown?.error) {
    body = <EmptyState title="Could not open this folder" message="The storage did not answer. Try again in a moment." action={{ label: 'Back to the top', onClick: () => open('') }} />
  } else if (!shown) {
    body = <p className="text-sm text-base-content/60 py-10 text-center" role="status">Opening…</p>
  } else if (!folders.length && !files.length) {
    body = <p className="text-sm text-base-content/60 py-10 text-center" role="status">{want ? `Nothing here is named “${find}”. Find looks in the open folder only.` : fresh && all.length ? 'Everything here is watched.' : 'No folders or videos here.'}</p>
  } else {
    body = (
      <>
        {folders.length > 0 && (
          <section aria-label="Folders">
            <h2 className="mb-2.5 text-lg font-semibold tracking-tight">Folders <span className="ml-1 text-sm font-normal text-base-content/60 tabular-nums">{folders.length}</span></h2>
            <div className={FRAMES}>
              {folders.map(name => (
                <FolderCard key={joinPath(path, name)} storage={storage.id} path={joinPath(path, name)} progressOf={progressOf} onOpen={() => open(joinPath(path, name))} />
              ))}
            </div>
          </section>
        )}
        {files.length > 0 && (
          <section aria-label="Videos">
            <h2 className="mb-2.5 text-lg font-semibold tracking-tight">Videos <span className="ml-1 text-sm font-normal text-base-content/60 tabular-nums">{files.length}</span></h2>
            <div className={FRAMES}>
              {files.map(file => {
                const seen = progressOf(file)
                const going = seen && !seen.watched && seen.duration > 0 ? seen : undefined
                return (
                  <MediaCard key={file.path} item={{
                    key: file.path,
                    title: plain(file.title),
                    subtitle: going ? timeLeft(going) : seen?.watched ? 'Watched' : undefined,
                    poster_url: downloadedThumbUrl(file.path),
                    wide: true,
                    badge: seen?.watched ? <WatchedMark /> : undefined,
                    progress: going && going.position / going.duration,
                    onClick: () => onPlayFile(file),
                  }} />
                )
              })}
            </div>
          </section>
        )}
      </>
    )
  }

  return (
    <div className="flex flex-col gap-6">
      {!path && !want && !away && <FolderContinue storage={storage} watched={watched} onPlayFile={onPlayFile} />}
      {path && (
        <FolderHeader storage={storage} folder={folder} actions={all.length > 0 && (
          <div className="flex gap-2 max-md:w-full max-md:[&>button]:flex-1 max-md:[&>button]:h-11">
            <button type="button" onClick={() => onPlayFolder(storage.id, path, false)} className="btn btn-primary btn-sm">Play {all.length}</button>
            <button type="button" onClick={() => onPlayFolder(storage.id, path, true)} className="btn btn-sm">Shuffle</button>
          </div>
        )} />
      )}
      {body}
    </div>
  )
}

/** One folder. It is listed once its card is on screen, to know what is in it and
 *  find the picture: the video to watch next there, else its first. */
function FolderCard({ storage, path, progressOf, onOpen }: { storage: string; path: string; progressOf: Progress; onOpen: () => void }) {
  const box = useRef<HTMLDivElement>(null)
  const [held, setHeld] = useState<{ folders: string[]; files: DownloadedFile[]; audio: number } | null>(null)
  useEffect(() => {
    if (!box.current) return
    let gone = false
    const seen = new IntersectionObserver(([e]) => {
      if (!e.isIntersecting) return
      seen.disconnect()
      browseFolder(storage, path).then(
        r => { if (!gone) setHeld({ folders: r.folders, files: videosOf(r.files).map(f => browseFile(storage, f)), audio: r.files.length - videosOf(r.files).length }) },
        () => {}, // it says so when it is opened
      )
    }, { rootMargin: '200px' })
    seen.observe(box.current)
    return () => { gone = true; seen.disconnect() }
  }, [storage, path])
  const file = held && (pickUp(held.files, progressOf) ?? held.files[0])
  return (
    <div ref={box}>
      <MediaCard item={{
        key: path,
        title: segments(path).pop() ?? path,
        subtitle: held ? [held.folders.length && count(held.folders.length, 'folder'), held.files.length && count(held.files.length, 'video'), held.audio && count(held.audio, 'audio file')].filter(Boolean).join(' · ') || 'Empty' : ' ',
        poster_url: file ? downloadedThumbUrl(file.path) : '',
        wide: true,
        badge: <FolderMark />,
        onClick: onOpen,
      }} />
    </div>
  )
}

export function FolderMark() {
  return (
    <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" role="img" aria-label="Folder"><path d="M4 7v10a2 2 0 002 2h12a2 2 0 002-2V9a2 2 0 00-2-2h-6L9 5H6a2 2 0 00-2 2z" /></svg>
  )
}

/** How many folders are looked into for what comes next. */
const LOOKED_INTO = 8

interface Going { key: string; file: DownloadedFile; name: string; detail: string; progress?: number; order?: FolderOrder }

/** What is under way in a storage that is never scanned, read from the progress kept
 *  for its files. A finished video's folder is listed once, to find the next. */
function FolderContinue({ storage, watched, onPlayFile }: Pick<Props, 'storage' | 'watched' | 'onPlayFile'>) {
  const prefix = `file|${storage.id}|`
  const latest = new Map<string, { path: string; entry: WatchEntry }>()
  for (const [key, entry] of Object.entries(watched)) {
    if (!key.startsWith(prefix)) continue
    const path = key.slice(prefix.length)
    const dir = folderOf(path)
    if (entry.updatedAt > (latest.get(dir)?.entry.updatedAt ?? entry.dismissedAt ?? 0)) latest.set(dir, { path, entry })
  }
  const recent = [...latest].sort((a, b) => b[1].entry.updatedAt - a[1].entry.updatedAt).slice(0, LOOKED_INTO)
  // In the order it was played in, so the next one is the one that was coming.
  const urlOf = (dir: string, e: WatchEntry) => (e.source === FOLDER_SOURCE ? e.page_url : folderPageUrl(storage.id, dir))
  const finished = recent.filter(([, l]) => l.entry.watched).map(([dir, l]) => urlOf(dir, l.entry)).join('\n')
  const [listed, setListed] = useState<Record<string, DownloadedFile[]>>({})
  useEffect(() => {
    let gone = false
    for (const url of finished ? finished.split('\n') : []) {
      folderSeason(url, '').then(
        s => { if (!gone) setListed(prev => ({ ...prev, [url]: s.episodes.map(e => browseFile(storage.id, { name: e.filename, path: e.path!, size: 0, mtime: 0 })) })) },
        () => {}, // the shelf does without it
      )
    }
    return () => { gone = true }
  }, [storage.id, finished])

  const going = recent.flatMap(([dir, { path, entry }]): Going[] => {
    if (!entry.watched) {
      const name = segments(path).pop() ?? path
      return [{
        key: dir, name: plain(name), detail: timeLeft(entry), progress: entry.duration ? entry.position / entry.duration : undefined,
        file: browseFile(storage.id, { name, path, size: 0, mtime: 0 }), order: orderPlayed(entry),
      }]
    }
    const files = listed[urlOf(dir, entry)] ?? []
    const next = pickUp(files, f => watched[prefix + f.rel])
    return next ? [{ key: dir, file: next, order: orderPlayed(entry), name: segments(dir).pop() ?? storage.label, detail: `Next: ${files.indexOf(next) + 1} of ${files.length}` }] : []
  })
  if (!going.length) return null
  return (
    <Shelf title="Continue">
      {going.map(g => <ContinueCard key={g.key} name={g.name} detail={g.detail} progress={g.progress} thumb={downloadedThumbUrl(g.file.path)} onPlay={() => onPlayFile(g.file, g.order)} />)}
    </Shelf>
  )
}
