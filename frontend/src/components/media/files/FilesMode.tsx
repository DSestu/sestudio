import { useMemo, useState, type ReactNode } from 'react'
import type { DownloadedFile, DownloadedTitle, FolderOrder, StorageInfo } from '../../../api'
import { browseFile, joinPath } from '../../../browsePath'
import { fmtSize, useDownloadedLibrary, useDownloadedLoaded } from '../../../downloadedLibrary'
import { buildFolders, folderAt } from '../../../downloadedFolders'
import {
  NO_TITLE, copiesIn, extraRows, flatRows, rowsFound, rowsIn, sortRows, unknownRows, type FileRow, type FileSort, type Reading,
} from '../../../mediaFiles'
import { count, fileProgressIn, itemsOf, type Copy } from '../../../mediaItems'
import { privateOpenNow } from '../../../privateMode'
import { ALL_STORAGES, offlineIds, onStorage, setStorageChoice, useStorageChoice, useStorages, videoStorages } from '../../../storageChoice'
import { canSendFrom, deletable, folderEntries, parentOf, pickedEntries, relOf, titleEntries, type TransferEntry, type TransferRequest } from '../../../transfers'
import type { DownloadJobsApi } from '../../../useDownloadJobs'
import { useFolder } from '../../../useFolder'
import { useLengths } from '../../../useLengths'
import { useKeptTop, usePlace } from '../../../usePlace'
import { useWatchState } from '../../../watchState'
import EmptyState from '../../EmptyState'
import TransferMenu, { type FolderPlay, type MenuExtra } from '../../storage/TransferMenu'
import TransferPicker from '../../storage/TransferPicker'
import AwayBanner from '../AwayBanner'
import ListenFolder from '../listen/ListenFolder'
import DeleteFiles from '../DeleteFiles'
import FixTitle from '../FixTitle'
import Downloads from './Downloads'
import FileCards from './FileCards'
import FileList from './FileList'
import { FilesBar, PickedBar, Space, ViewList, type FilesView } from './FilesControls'

const VIEWS: FilesView[] = [
  { id: 'folders', label: 'Folders', icon: 'M4 7v10a2 2 0 002 2h12a2 2 0 002-2V9a2 2 0 00-2-2h-6L10 5H6a2 2 0 00-2 2z' },
  { id: 'largest', label: 'Largest', icon: 'M6 20V10M12 20V4M18 20v-7' },
  { id: 'extra', label: 'Extra versions', icon: 'M8 8h12v12H8zM16 8V6a2 2 0 00-2-2H6a2 2 0 00-2 2v8a2 2 0 002 2h2' },
  { id: 'watched', label: 'Watched', icon: 'M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12zM12 9.5a2.5 2.5 0 100 5 2.5 2.5 0 000-5z' },
  { id: 'unknown', label: 'Not identified', icon: 'M12 3a9 9 0 100 18 9 9 0 000-18zM9.5 9.5a2.5 2.5 0 114 2c-1 .7-1.5 1.2-1.5 2.200M12 17h.01' },
  { id: 'downloads', label: 'Downloads', icon: 'M12 4v11m0 0l-4.5-4.500M12 15l4.5-4.500M5 20h14' },
]

const CARDS_KEY = 'sestudio.fileCards.v1'
const SORT_KEY = 'sestudio.fileSort.v1'
const LARGEST: FileSort = { by: 'size', flip: false }
/** The order picked for every folder; none until one is. */
let chosen: FileSort | undefined = (() => {
  try { return JSON.parse(localStorage.getItem(SORT_KEY) ?? 'null') ?? undefined } catch { return undefined }
})()
/** What was typed in each place, for coming back. In memory only: it can name a private file. */
const typed = new Map<string, string>()

const EMPTY: Record<string, [string, string]> = {
  folders: ['Nothing here yet', 'The files you download or keep on this storage are listed here.'],
  largest: ['Nothing here yet', 'The files you download or keep on this storage are listed here, the largest first.'],
  extra: ['Nothing is here twice', 'An episode or a film you keep in several files is listed here, once how long they run is known.'],
  watched: ['Nothing watched yet', 'What you finish is listed here, so you can make room.'],
  unknown: ['Everything has a name', 'Files nobody could name are listed here.'],
}

/** A file on its own, as it is copied or moved. */
const alone = (file: DownloadedFile): TransferEntry => ({ file, base: parentOf(relOf(file)) })

/** A folder, or a storage, nobody has read inside of. */
const closed = (key: string, name: string, folder: string, detail: string): FileRow =>
  ({ key, name, folder, detail, copies: [], size: 0, mtime: 0, done: 0 })

/** The room on the disks some storages are on, each disk once. */
function usageOf(list: StorageInfo[]): { total: number; free: number } | undefined {
  const disks = new Map(list.flatMap(s => (s.usage && s.state !== 'offline' ? [[`${s.usage.total}|${s.usage.free}`, s.usage] as const] : [])))
  if (!disks.size) return undefined
  return [...disks.values()].reduce((sum, u) => ({ total: sum.total + u.total, free: sum.free + u.free }))
}

interface Props {
  downloads: DownloadJobsApi
  /** The page was opened for the downloads. */
  forDownloads: boolean
  /** The setting that allows deleting files is on. */
  canDelete: boolean
  onSearch: () => void
  onPlay: (title: DownloadedTitle, file: DownloadedFile) => void
  /** Play a file in its folder, as one season. */
  onPlayFile: (file: DownloadedFile, order?: FolderOrder) => void
  onPlayFolder: (storage: string, path: string, shuffle: boolean, order?: FolderOrder) => void
  /** Open an audio file, to listen to it. */
  onListen: (storage: string, path: string, at?: number) => void
  /** Files were sent to the queue from here. */
  onQueued: () => void
}

/** Media's Files mode (docs/SPEC-media.md §7): what is on the disk, and what to do with it. */
export default function FilesMode({ downloads, forDownloads, canDelete, onSearch, onPlay, onPlayFile, onPlayFolder, onListen, onQueued }: Props) {
  const everything = useDownloadedLibrary()
  const loaded = useDownloadedLoaded()
  const watched = useWatchState()
  const storages = useStorages()
  const choice = useStorageChoice()
  const video = videoStorages(storages)
  const here = video.find(s => s.id === choice)
  // Until the storages are read, the files say whether there are several.
  const everywhere = choice === ALL_STORAGES
    && (storages.length ? video.length > 1 : new Set(everything.flatMap(t => t.storages)).size > 1)
  const unscanned = Boolean(here?.browse_only)
  const away = offlineIds(storages)

  const { place, open, close } = usePlace()
  const views = VIEWS
    .filter(v => v.id === 'folders' || v.id === 'downloads' || !(unscanned || (v.id === 'unknown' && here?.private)))
  const view = views.find(v => v.id === place.see)?.id ?? (forDownloads ? 'downloads' : 'folders')
  const go = (see: string, path = '') => {
    open({ see, at: { choice, path } })
    // The link that opened the downloads has done its work.
    window.history.replaceState(window.history.state, '', window.location.hash.replace('tab=queue', 'tab=files'))
    window.scrollTo({ top: 0 })
  }

  // A storage never scanned is listed one folder at a time; the others are known whole.
  const [reloadKey, reload] = useState(0)
  const folder = useFolder(unscanned ? here : undefined, { reloadKey })
  const listed = useMemo(() => onStorage(everything, choice), [everything, choice])
  const items = useMemo(() => itemsOf(listed), [listed])
  const itemOf = useMemo(() => new Map(items.flatMap(i => i.files.map(f => [f.path, i] as const))), [items])
  const root = useMemo(
    () => buildFolders(listed, '', everywhere ? id => storages.find(s => s.id === id)?.label ?? id : undefined),
    [listed, everywhere, storages])
  const at = unscanned ? folder.path : place.at?.choice === choice && view === 'folders' ? place.at.path : ''
  const node = unscanned ? null : at ? folderAt(root, at.split('/')) : root
  /** Which storage a place is on, and where in it. */
  const inside = (path: string): [string, string] => {
    if (!everywhere) return [here?.id ?? 'local', path]
    const [id, ...rest] = path.split('/')
    return [id, rest.join('/')]
  }

  const where = `${choice}|${view}|${at}`
  useKeptTop(`files|${where}|${place.manage ?? ''}`, unscanned ? folder.shown !== null : listed.length > 0)
  const [, retype] = useState(0)
  const find = typed.get(where) ?? ''
  const onFind = (next: string) => { typed.set(where, next); retype(n => n + 1) }

  const [folderSort, setFolderSort] = useState(chosen)
  const [largestSort, setLargestSort] = useState(LARGEST)
  /** The order a folder has until one is picked: the top of a storage shows what takes the room. */
  const usualAt = (path: string): FolderOrder => ({ by: path || unscanned ? 'name' : 'size', flip: false })
  const usual: FileSort = view === 'watched' ? { by: 'watched', flip: false } : view === 'folders' ? usualAt(at) : { by: 'name', flip: false }
  const sort = view === 'largest' ? largestSort : folderSort ?? usual
  const onSort = (next: FileSort) => {
    if (view === 'largest') { setLargestSort(next); return }
    chosen = next
    setFolderSort(next)
    if (!privateOpenNow()) try { localStorage.setItem(SORT_KEY, JSON.stringify(next)) } catch { /* only a nicety */ }
  }

  const [asCards, setAsCards] = useState(() => { try { return localStorage.getItem(CARDS_KEY) === '1' } catch { return false } })
  const onCards = (on: boolean) => {
    setAsCards(on)
    try { localStorage.setItem(CARDS_KEY, on ? '1' : '0') } catch { /* only a nicety */ }
  }
  // Versions are for comparing, line by line.
  const cards = view === 'extra' ? undefined : asCards

  const flat: Copy[] = node ? copiesIn(node) : []

  // The lengths nobody read yet: of the open folder, or of everything once they are the order.
  const unread = (): { storage: string; path: string }[] => {
    if (view === 'downloads') return []
    if (unscanned) return here && !folder.away && folder.shown?.files.length ? [{ storage: here.id, path: at }] : []
    if (!node || (!at && sort.by !== 'length' && view !== 'extra')) return []
    const missing = new Set<string>()
    // For the extra versions, only what is there more than once has to be told apart.
    const asked = view === 'extra' ? items.flatMap(i => i.episodes.flatMap(e => (e.copies.length > 1 ? e.copies : []))) : flat
    for (const { file } of asked) {
      const id = file.storage ?? 'local'
      if (file.duration === undefined && !away.has(id)) missing.add(id)
    }
    return [...missing].sort().map(id => ({ storage: id, path: at ? inside(at)[1] : '' }))
  }
  const lengths = useLengths(unread())
  const waiting = lengths.reading && (sort.by === 'length' || view === 'extra')
  const reading: Reading = {
    itemOf,
    watched,
    // Sorted by length, the list waits for all of them rather than move at each one.
    secondsOf: f => f.duration ?? (waiting ? undefined : lengths.secondsOf(f.path)),
  }

  const browsed: Copy[] = unscanned ? (folder.shown?.files ?? []).map(f => ({ title: NO_TITLE, file: browseFile(here!.id, f) })) : []
  const rows = ((): FileRow[] => {
    if (view === 'downloads') return []
    if (unscanned) {
      const names = folder.shown?.folders ?? []
      const all = [...names.map(name => closed(`folder|${name}`, name, joinPath(at, name), 'Folder')), ...flatRows(browsed, reading)]
      const want = find.trim().toLowerCase()
      return want ? all.filter(r => `${r.name}\n${r.detail}`.toLowerCase().includes(want)) : all
    }
    if (!node) return []
    if (view === 'folders') {
      if (find.trim()) return rowsFound(node, reading, find)
      if (!everywhere || at) return rowsIn(node, reading)
      // Every storage's folders together, each saying where it is.
      return [
        ...[...root.folders.values()].flatMap(s => rowsIn(s, reading).map(r => ({ ...r, detail: `${r.detail} · ${s.name}` }))),
        ...video.filter(s => s.browse_only).map(s => closed(`storage|${s.id}`, s.label, '', s.state === 'offline' ? 'Offline' : 'Opened folder by folder')),
      ]
    }
    const all = view === 'extra' ? extraRows(items, reading, sort, id => storages.find(s => s.id === id)?.label ?? id).rows : view === 'unknown'
      ? unknownRows(items, reading, f => joinPath(everywhere ? f.storage ?? 'local' : '', parentOf(relOf(f))))
      : flatRows(view === 'watched' ? flat.filter(c => fileProgressIn(c, watched)?.watched) : flat, reading)
    const want = find.trim() && new Set(rowsFound(root, reading, find).flatMap(r => r.copies.map(c => c.file.path)))
    return want ? all.filter(r => r.copies.some(c => want.has(c.file.path))) : all
  })()
  // The versions of one thing stay together, in the order of the things.
  const sorted = view === 'extra' ? rows : sortRows(rows, sort)

  const [selection, setSelection] = useState<{ choice: string; files: Map<string, DownloadedFile>; on: boolean }>({ choice, files: new Map(), on: false })
  const mine = selection.choice === choice ? selection : { choice, files: new Map<string, DownloadedFile>(), on: false }
  const picked = new Set(mine.files.keys())
  const clear = () => setSelection({ choice, files: new Map(), on: false })
  const pick = (row: FileRow, on: boolean) => setSelection(prev => {
    const files = new Map(prev.choice === choice ? prev.files : [])
    for (const { file } of row.copies) if (on) files.set(file.path, file); else files.delete(file.path)
    // Unticking the last file is done selecting.
    return { choice, files, on: prev.on && files.size > 0 }
  })
  const [sending, setSending] = useState<TransferRequest | null>(null)
  const [deleting, setDeleting] = useState<DownloadedFile[] | null>(null)
  const [fixing, setFixing] = useState<{ files: DownloadedFile[]; folder?: string } | null>(null)
  const canGo = (files: DownloadedFile[]) => canDelete && files.length > 0 && files.every(f => deletable(storages.find(s => s.id === (f.storage ?? 'local'))))
  const sendable = (f: DownloadedFile) => canSendFrom(storages, f.storage ?? 'local')
  // Only what is still there: a file moved or deleted meanwhile is no longer picked.
  const inHand: { names: string[]; entries: TransferEntry[] } = !picked.size ? { names: [], entries: [] } : unscanned
    ? { names: [...mine.files.values()].map(f => f.title), entries: [...mine.files.values()].map(alone) }
    : pickedEntries(root, picked, everywhere, () => true)

  /** The order a folder plays in: the one it is listed in, but by name when that is by last watched. */
  const orderAt = (path: string): FolderOrder => {
    const { by, flip } = folderSort ?? usualAt(path)
    return by === 'watched' ? { by: 'name', flip: false } : { by, flip }
  }
  const play = (copy: Copy) => {
    // Under way as an episode, it goes on there; else its folder is the season.
    const entry = fileProgressIn(copy, watched)
    if (entry && !entry.watched && !entry.file_key) onPlay(copy.title, copy.file)
    else onPlayFile(copy.file, orderAt(joinPath(everywhere ? copy.file.storage ?? 'local' : '', parentOf(relOf(copy.file)))))
  }
  const playOf = (path: string): FolderPlay | undefined => {
    const n = unscanned ? (path === at ? browsed.length : 0) : folderAt(root, path ? path.split('/') : [])?.files.length ?? 0
    const [id, rel] = inside(path)
    return n ? { count: n, onPlay: () => onPlayFolder(id, rel, false, orderAt(path)), onShuffle: () => onPlayFolder(id, rel, true, orderAt(path)) } : undefined
  }
  const entriesOf = (row: FileRow): TransferEntry[] => {
    const files = row.copies.map(c => c.file)
    if (row.folder === undefined) return files.map(alone)
    const dir = row.key.startsWith('folder|') && folderAt(root, row.folder.split('/'))
    return dir ? folderEntries(dir, everywhere) : titleEntries(files)
  }

  const crumbs = at ? inside(at)[1].split('/').filter(Boolean) : []
  const top = here?.label ?? (everywhere ? 'All storages' : video[0]?.label ?? 'This PC')
  const names = everywhere && at ? [top, storages.find(s => s.id === inside(at)[0])?.label ?? ''] : [top]
  const goUp = (depth: number) => {
    const path = [...(everywhere && at ? [inside(at)[0]] : []), ...crumbs.slice(0, depth)].join('/')
    // The storages have no row of their own: above a storage's folders is the whole list.
    if (unscanned) folder.open(path); else go('folders', depth ? path : '')
  }
  const shownView = views.find(v => v.id === view)!
  const facts = lengths.reading
    ? `Reading lengths, ${lengths.reading.done} of ${lengths.reading.total}`
    : at && node ? `${count(node.count, 'file')} · ${fmtSize(node.size)}`
      : at && folder.shown ? count(browsed.length, 'file')
      : view !== 'folders' ? count(rows.length, 'file') : ''
  const { extra } = extraRows(items, reading, LARGEST)
  const noted = views.map(v => ({
    ...v,
    note: v.id === 'folders' && !unscanned ? String(everywhere ? [...root.folders.values()].reduce((n, s) => n + s.folders.size, 0) : root.folders.size)
      : v.id === 'extra' && extra ? fmtSize(extra).replace(/(\d{3})\.\d/, '$1')
      : v.id === 'downloads' && downloads.activeCount ? String(downloads.activeCount) : undefined,
  }))
  const space = <Space video={root.size} usage={usageOf(here ? [here] : video)} />

  const bar = (viewsOnly: boolean) => (
    <FilesBar
      key={where}
      views={noted}
      view={view}
      onView={go}
      viewsOnly={viewsOnly}
      sort={sort}
      onSort={onSort}
      cards={cards}
      onCards={onCards}
      inFolder={at !== ''}
      where={at ? crumbs.at(-1)! : view === 'folders' ? top : shownView.label}
      find={find}
      onFind={onFind}
      selecting={mine.on}
      onSelecting={on => (on ? setSelection({ ...mine, on }) : clear())}
      canSelect={rows.some(r => r.copies.length > 0)}
    />
  )
  const folderMenu = (play: FolderPlay | undefined, extra?: MenuExtra[]) => (
    <TransferMenu
      name={crumbs.at(-1) ?? top}
      extra={extra}
      play={play}
      onPick={node && node.count && flat.every(c => sendable(c.file))
        ? mode => setSending({ mode, name: crumbs.at(-1)!, entries: folderEntries(node, everywhere) }) : undefined}
      onFix={!extra && !unscanned && node?.count ? () => setFixing({ files: flat.map(c => c.file), folder: crumbs.at(-1) }) : undefined}
      onDelete={canGo(flat.map(c => c.file)) ? () => setDeleting(flat.map(c => c.file)) : undefined}
      className="max-sm:ml-auto [&>summary]:max-lg:size-11"
    />
  )
  // A folder of audio is listened to, until its files are to be managed (docs/SPEC-media-listen.md §4).
  const audio = view === 'folders' && at !== '' && !place.manage
    && (unscanned ? browsed.length > 0 && browsed.every(c => c.file.kind === 'audio')
      : !!node?.files.length && flat.every(c => c.file.kind === 'audio'))
  const listen = audio && (() => {
    const [id, rel] = inside(at)
    return (
      <ListenFolder
        key={where}
        storage={id}
        path={rel}
        name={crumbs.at(-1)!}
        folders={unscanned ? folder.shown?.folders ?? [] : [...node!.folders.values()].map(f => f.name)}
        isPrivate={!!storages.find(s => s.id === id)?.private}
        onBack={() => goUp(crumbs.length - 1)}
        onFolder={name => { if (unscanned) folder.open(joinPath(at, name)); else go('folders', joinPath(at, name)); window.scrollTo({ top: 0 }) }}
        onOpen={(path, from) => onListen(id, path, from)}
        onManage={path => {
          open({ see: 'folders', at: { choice, path: at }, manage: true })
          const file = path && (unscanned ? browsed : flat).find(c => relOf(c.file) === path)?.file
          if (file) setSelection({ choice, files: new Map([[file.path, file]]), on: true })
        }}
        onQueued={onQueued}
        menu={extra => folderMenu(undefined, extra)}
      />
    )
  })()
  const heading = (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-3">
      <div className="flex min-w-0 flex-1 items-center gap-2 max-sm:basis-full">
        {at && (
          <button type="button" onClick={() => (place.manage ? close() : goUp(crumbs.length - 1))} aria-label={place.manage ? `Back to ${crumbs.at(-1)}` : `Back to ${crumbs.at(-2) ?? names.at(-1)}`} className="hit relative btn btn-ghost btn-square btn-sm -ml-1.5">
            <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M15 5l-7 7 7 7" /></svg>
          </button>
        )}
        <div className="min-w-0 xl:flex xl:items-baseline xl:gap-3">
          <h2 className={`truncate text-lg font-semibold tracking-tight ${at ? '' : 'max-xl:sr-only'}`}>
            {at ? (
              <>
                {[...names, ...crumbs.slice(0, -1)].map((name, i) => (
                  <span key={i} className="max-xl:hidden font-normal text-base-content/60">
                    <button type="button" onClick={() => goUp(Math.max(0, i - names.length + 1))} className="hover:text-base-content hover:underline underline-offset-4">{name}</button>
                    {' / '}
                  </span>
                ))}
                {crumbs.at(-1)}
              </>
            ) : view === 'folders' ? top : shownView.label}
          </h2>
          <p role="status" className="shrink-0 text-xs text-base-content/60 tabular-nums">{facts}</p>
        </div>
        {at && (playOf(at) || node) && folderMenu(playOf(at))}
      </div>
      {bar(false)}
    </div>
  )

  let body: ReactNode
  if (view === 'downloads') body = <Downloads downloads={downloads} bar={bar(true)} onPlay={play} onSearch={onSearch} />
  else if (unscanned && (folder.away || folder.shown?.error === 'offline')) body = <EmptyState title={`${top} is away`} message={`Nothing to show until ${top} is back.`} />
  else if (folder.shown?.error) body = <EmptyState title="Could not open this folder" message="The storage did not answer. Try again in a moment." action={{ label: 'Back to the top', onClick: () => folder.open('') }} />
  else if (unscanned ? !folder.shown : !loaded || (!storages.length && !listed.length)) {
    body = (
      <p role="status" className="py-16 text-center text-sm text-base-content/60">
        <span className="loading loading-spinner loading-sm mr-2 align-middle" />{unscanned ? 'Opening' : 'Reading your files'}
      </p>
    )
  } else if (!unscanned && !node) {
    body = <EmptyState title="This folder is empty now" message="Its files were moved or deleted." action={{ label: 'Back to the top', onClick: () => go('folders') }} />
  } else if (!sorted.length) {
    body = find.trim()
      ? <EmptyState title="Nothing matches" message={unscanned ? 'Find looks in the open folder only here.' : 'No file and no folder is named that way here.'} action={{ label: 'Clear', onClick: () => onFind('') }} />
      : <EmptyState title={EMPTY[view][0]} message={EMPTY[view][1]} />
  } else {
    const Shown = cards ? FileCards : FileList
    body = (
      <Shown
        key={where}
        label={at ? crumbs.at(-1)! : shownView.label}
        rows={sorted}
        sort={sort}
        onSort={onSort}
        picked={picked}
        onPick={pick}
        selecting={mine.on}
        onSelecting={() => setSelection(prev => ({ ...prev, choice, files: prev.choice === choice ? prev.files : new Map(), on: true }))}
        actions={{
          canSend: row => row.copies.length > 0 && row.copies.every(c => sendable(c.file)),
          onSend: (mode, row) => setSending({ mode, name: row.name, entries: entriesOf(row) }),
          playOf: row => (row.key.startsWith('folder|') ? playOf(row.folder!) : undefined),
          // An episode's file says it for its show; a folder, for what is in it.
          fixOf: row => (unscanned || !row.copies.length || row.key.startsWith('storage|') ? undefined
            : () => setFixing(row.folder === undefined ? { files: row.item?.files ?? [row.copies[0].file] } : { files: row.copies.map(c => c.file), folder: row.name })),
          deleteOf: row => (canGo(row.copies.map(c => c.file)) ? () => setDeleting(row.copies.map(c => c.file)) : undefined),
          onOpen: row => {
            if (row.folder === undefined) play(row.copies[0])
            else if (row.key.startsWith('storage|')) setStorageChoice(row.key.slice('storage|'.length))
            else if (unscanned) { folder.open(row.folder); window.scrollTo({ top: 0 }) } else go('folders', row.folder)
          },
        }}
      />
    )
  }

  const shows = view !== 'downloads' && (mine.on || inHand.entries.length > 0)
  return (
    <div className={`flex flex-col gap-5 xl:grid xl:grid-cols-[13.5rem_minmax(0,1fr)] xl:items-start xl:gap-7 ${shows ? 'pb-24' : ''}`}>
      <aside className="max-xl:hidden sticky top-4 flex flex-col gap-4 pt-2">
        {space}
        <ViewList views={noted} view={view} onView={go} />
      </aside>
      <div className="flex min-w-0 flex-col gap-3">
        <AwayBanner storage={here} />
        {!at && view !== 'downloads' && <div className="xl:hidden">{space}</div>}
        {listen || <>{view !== 'downloads' && heading}{body}</>}
      </div>
      {shows && (
        <PickedBar
          files={inHand.entries.length}
          size={inHand.entries.reduce((n, e) => n + e.file.size, 0)}
          canSend={storages.some(s => canSendFrom(storages, s.id)) && inHand.entries.every(e => sendable(e.file))}
          onSend={mode => setSending({ mode, name: inHand.names.length === 1 ? inHand.names[0] : count(inHand.entries.length, 'file'), entries: inHand.entries })}
          onDelete={canDelete && (!inHand.entries.length || canGo(inHand.entries.map(e => e.file))) ? () => setDeleting(inHand.entries.map(e => e.file)) : undefined}
          onClear={clear}
        />
      )}
      {sending && <TransferPicker request={sending} onClose={() => setSending(null)} />}
      {fixing && <FixTitle {...fixing} onClose={() => setFixing(null)} />}
      {deleting && <DeleteFiles files={deleting} onClose={() => setDeleting(null)} onDeleted={() => { clear(); reload(n => n + 1) }} />}
    </div>
  )
}
