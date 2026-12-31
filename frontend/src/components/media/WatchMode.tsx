import { useMemo, useState, type ReactNode } from 'react'
import { downloadedThumbUrl, orderPlayed, type DownloadedFile, type FolderOrder, type DownloadedTitle } from '../../api'
import { joinPath } from '../../browsePath'
import { useDownloadedLibrary, useDownloadedLoaded } from '../../downloadedLibrary'
import { matchesAllGenres } from '../../genreFilter'
import {
  continuing, copyToPlay, count, fileProgressIn, findIn, isWatched, itemsOf, keepOrder, lastLang, timeLeft, topFolders,
  type Continued, type Copy, type FolderCard, type Kind, type MediaItem,
} from '../../mediaItems'
import { audioFolders, goingFolders, type AudioFolder } from '../../listen'
import { SORTS_FOR, defaultSortFor, sortItems, type SortKey } from '../../sortItems'
import {
  ALL_STORAGES, offlineIds, onStorage, setStorageChoice, sinceLabel, useStorageChoice, useStorages, videoStorages,
} from '../../storageChoice'
import { canSendFrom, commonDir, deletable, relOf, type TransferRequest } from '../../transfers'
import { matchKey } from '../../topMatch'
import { useFolder } from '../../useFolder'
import { isReturning, useKeptTop, usePlace, type Place } from '../../usePlace'
import { fileKey, useWatchState, type WatchEntry } from '../../watchState'
import { StorageGlyph } from '../downloaded/StorageSwitcher'
import EmptyState from '../EmptyState'
import MediaCard from '../MediaCard'
import SortSelect from '../SortSelect'
import TransferPicker from '../storage/TransferPicker'
import AwayBanner from './AwayBanner'
import DeleteFiles from './DeleteFiles'
import FixTitle from './FixTitle'
import ContinueCard from './ContinueCard'
import FolderCards, { FRAMES, FolderMark } from './FolderCards'
import ItemCard from './ItemCard'
import { FolderCard as ListenCard, GoOnCard } from './listen/ListenCards'
import Shelf from './Shelf'
import TitleSheet from './TitleSheet'
import WatchFilters from './WatchFilters'

/** Cards on a shelf; the rest is behind See all. */
const ON_SHELF = 24
const CONTINUED = 12

const SHELVES: { id: Kind; title: string }[] = [
  { id: 'show', title: 'Shows' },
  { id: 'film', title: 'Films' },
  { id: 'other', title: 'Recordings and other videos' },
]
const VIDEOS = 'videos'
const LISTEN = 'listen'
const FOLDERS = 'folders'

interface Filters { storage: string; find: string; fresh: boolean; genres: string[]; sort: SortKey }
const none = (storage: string): Filters => ({ storage, find: '', fresh: false, genres: [], sort: defaultSortFor('saved') })
/** What was typed and picked, for coming back from the player. In memory only: it can name a private title. */
let left = none('')

interface Props {
  onPlay: (title: DownloadedTitle, file: DownloadedFile) => void
  /** Play a file in its folder, as one season. */
  onPlayFile: (file: DownloadedFile, order?: FolderOrder) => void
  onPlayFolder: (storage: string, path: string, shuffle: boolean) => void
  onListen: (storage: string, path: string, at?: number) => void
  onQueued: () => void
  /** The setting that allows deleting files is on. */
  canDelete: boolean
  /** Open the Files mode at a place. */
  onShowInFiles: (place: Place, browsing?: { id: string; path: string }) => void
}

/**
 * Media's Watch mode (docs/SPEC-media.md §6, §8): what is under way first, then what
 * there is, on shelves. A private library has its own shelves, made of its frames,
 * and one that is never scanned is walked folder by folder.
 */
export default function WatchMode({ onPlay, onPlayFile, onPlayFolder, onListen, onQueued, canDelete, onShowInFiles }: Props) {
  const everything = useDownloadedLibrary()
  const loaded = useDownloadedLoaded()
  const watched = useWatchState()
  const storages = useStorages()
  const choice = useStorageChoice()
  const video = videoStorages(storages)
  const here = video.find(s => s.id === choice)
  const labelOf = (id: string) => storages.find(s => s.id === id)?.label ?? id
  const away = offlineIds(storages)

  const { place, open, close } = usePlace()
  const [filters, setFilters] = useState(() => (isReturning() ? left : none(choice)))
  const change = (next: Partial<Filters>) => { left = { ...filters, storage: choice, ...next }; setFilters(left) }
  const { find, fresh, genres, sort } = filters.storage === choice ? filters : none(choice)
  const picked = new Set(genres)

  const [sending, setSending] = useState<TransferRequest | null>(null)
  const [deleting, setDeleting] = useState<DownloadedFile[] | null>(null)
  const [fixing, setFixing] = useState<DownloadedFile[] | null>(null)
  const isPrivate = Boolean(here?.private)
  const folder = useFolder(here?.browse_only || isPrivate ? here : undefined, { top: Boolean(here?.browse_only) })

  // What is new joins at the end while the page is open, so nothing in view moves.
  const listed = useMemo(() => itemsOf(onStorage(everything, choice)), [everything, choice])
  const [kept, setKept] = useState({ choice, listed, items: listed })
  if (kept.listed !== listed || kept.choice !== choice) {
    setKept({ choice, listed, items: kept.choice === choice ? keepOrder(listed, kept.items) : listed })
  }
  const items = kept.items

  const audio = useMemo(() => audioFolders(onStorage(everything, choice), watched), [everything, choice, watched])
  const sought = matchKey(find)
  const heard = audio.filter(f => !picked.size
    && !(fresh && f.files.every(x => watched[fileKey(f.storage, x.rel ?? x.path)]?.watched))
    && (!sought || [f.name, ...f.files.map(x => x.title)].some(n => matchKey(n).includes(sought))))

  const passes = (i: MediaItem) => !(fresh && isWatched(i, watched)) && matchesAllGenres(i.genres, picked)
  const shown = items.filter(passes)
  const allGenres = [...new Set(items.flatMap(i => i.genres))].sort((a, b) => a.localeCompare(b, 'fr'))
  // A card with no file on a storage that answers stays, greyed (SPEC-storage S14).
  const awayLabel = (on: string[]) => {
    if (!on.every(id => away.has(id))) return undefined
    const since = Math.min(...on.map(id => storages.find(s => s.id === id)?.since ?? Infinity))
    return `On ${on.map(labelOf).join(' + ')} · offline${Number.isFinite(since) ? ` since ${sinceLabel(since)}` : ''}`
  }

  const play = (copy: Copy) => {
    // Kept as a file of its folder, its progress is found there again.
    const entry = watched[`file|${copy.file.storage ?? 'local'}|${copy.file.rel ?? copy.file.path}`]
    if (entry && !entry.watched && fileProgressIn(copy, watched) === entry) onPlayFile(copy.file, orderPlayed(entry))
    else onPlay(copy.title, copy.file)
  }
  const openItem = (i: MediaItem) => open({ ...place, file: i.files[0].path })
  const sheet = place.file ? items.find(i => i.files.some(f => f.path === place.file)) : undefined
  const card = (i: MediaItem) => <ItemCard key={i.key} item={i} watched={watched} away={awayLabel(i.storages)} onOpen={() => openItem(i)} />
  const onShelf = (i: MediaItem) => (
    <div key={i.key} className={`${i.poster ? 'w-28 sm:w-32 lg:w-36' : 'w-52 sm:w-60'} shrink-0 snap-start`}>{card(i)}</div>
  )

  /** Files at a folder; on several storages, the storage is its first step. */
  const showFolder = (id: string, dir: string) =>
    onShowInFiles({ see: 'folders', at: { choice, path: choice === ALL_STORAGES && video.length > 1 ? joinPath(id, dir) : dir } })
  const listenCard = (f: AudioFolder) => (
    <ListenCard key={f.key} folder={f} watched={watched} label={labelOf(f.storage)} away={awayLabel([f.storage])} onOpen={() => showFolder(f.storage, f.path)} />
  )

  const going = [
    ...continuing(items.filter(i => !i.storages.every(id => away.has(id))), watched),
    ...goingFolders(audio.filter(f => !away.has(f.storage)), watched),
  ].sort((a, b) => ('item' in b ? b.at : b.last) - ('item' in a ? a.at : a.last)).slice(0, CONTINUED)
  const continueShelf = going.length > 0 && (
    <Shelf title="Continue">
      {going.map(c => {
        if ('folder' in c) return <GoOnCard key={c.folder.key} folder={c.folder} opening={c} watched={watched} label={labelOf(c.folder.storage)} onPlay={() => onListen(c.folder.storage, c.path)} />
        const copy = copyToPlay(c.episode, watched, lastLang(c.item, watched), away)
        return (
          <ContinueCard
            key={c.item.key}
            name={c.item.name}
            detail={whereTo(c, copy)}
            progress={c.entry?.duration ? c.entry.position / c.entry.duration : undefined}
            thumb={downloadedThumbUrl(copy.file.path)}
            onPlay={() => play(copy)}
          />
        )
      })}
    </Shelf>
  )

  const videos = shown.filter(i => i.episodes.length === 1)
  const inShelf = (id: string | undefined): { title: string; items: MediaItem[] } | undefined => {
    if (id === VIDEOS && isPrivate) return { title: 'Videos', items: videos }
    const shelf = SHELVES.find(s => s.id === id)
    return shelf && !isPrivate ? { title: shelf.title, items: shown.filter(i => i.kind === shelf.id) } : undefined
  }
  const wall = find.trim() ? { title: 'Found', items: findIn(shown, find) } : inShelf(place.see)

  /** Everything on one storage's top folders, for a private library. */
  const openFolder = (f: FolderCard) => (f.item ? openItem(f.item) : folder.open(f.name))
  const folderCard = (f: FolderCard) => (
    <MediaCard item={{
      key: f.name,
      title: f.name,
      subtitle: f.folders ? count(f.folders, 'folder') : count(f.videos, 'video'),
      poster_url: downloadedThumbUrl(topPicture(f, watched).path),
      wide: true,
      badge: <FolderMark />,
      away: here && away.has(here.id) ? `${here.label} is offline` : undefined,
      onClick: () => openFolder(f),
    }} />
  )

  const folderView = here && (here.browse_only || (isPrivate && folder.path && !find.trim()))
  useKeptTop(`watch|${choice}|${place.see ?? ''}|${folder.path}`, folderView ? folder.shown !== null : items.length + audio.length > 0)
  let body
  if (folderView) {
    const known = new Map(items.flatMap(i => i.episodes.flatMap(e => e.copies.map(c => [c.file.path, c] as const))))
    body = (
      <FolderCards
        storage={here}
        folder={folder}
        find={find}
        fresh={fresh}
        watched={watched}
        progressOf={f => {
          const copy = known.get(f.path)
          return copy ? fileProgressIn(copy, watched) : watched[`file|${f.storage ?? 'local'}|${f.rel ?? f.path}`]
        }}
        onPlayFile={onPlayFile}
        onPlayFolder={onPlayFolder}
        onListen={onListen}
        onQueued={onQueued}
        onManage={() => onShowInFiles({ see: 'folders', at: { choice: here.id, path: folder.path }, manage: true }, here.browse_only ? { id: here.id, path: folder.path } : undefined)}
      />
    )
  } else if (!items.length && !audio.length) {
    body = everything.length > 0 && here ? (
      <EmptyState
        title={`Nothing on ${here.label} yet`}
        message={here.state === 'offline'
          ? here.kind === 'bridged'
            ? `${here.label} is away: it opens again when ${here.via_label} joins ${here.wifi ?? 'its network'}.`
            : `${here.label} is offline: ${here.path} cannot be reached.`
          : `No video file sits in ${here.path ?? 'this storage'}.`}
        action={{ label: 'Show all storages', onClick: () => setStorageChoice(ALL_STORAGES) }}
      />
    ) : !loaded || !storages.length ? (
      <p role="status" className="py-16 text-center text-sm text-base-content/60">
        <span className="loading loading-spinner loading-sm mr-2 align-middle" />
        Reading your files
      </p>
    ) : (
      <EmptyState title="Nothing here yet" message="Episodes you download are kept here, ready to play without the source site." />
    )
  } else if (wall) {
    const found = Boolean(find.trim())
    const sounds = found && heard.length > 0
    body = (
      <>
        {(wall.items.length > 0 || !sounds) && (
          <Wall {...wall} found={found} sort={sort} onSort={next => change({ sort: next })} card={card} onBack={close}
            onClear={() => change({ find: '', fresh: false, genres: [] })} />
        )}
        {sounds && (
          <section aria-label="Listen" className="flex flex-col gap-4">
            <WallHeader title="Listen" count={heard.length} />
            <div className={FRAMES}>{heard.map(listenCard)}</div>
          </section>
        )}
      </>
    )
  } else if (place.see === LISTEN) {
    body = (
      <section aria-label="Listen" className="flex flex-col gap-4">
        <WallHeader title="Listen" count={heard.length} onBack={close} />
        <div className={FRAMES}>{heard.map(listenCard)}</div>
      </section>
    )
  } else if (place.see === FOLDERS && isPrivate) {
    body = (
      <section aria-label="Folders" className="flex flex-col gap-4">
        <WallHeader title="Folders" count={topFolders(shown).length} onBack={close} />
        <div className={FRAMES}>{topFolders(shown).map(f => <div key={f.name}>{folderCard(f)}</div>)}</div>
      </section>
    )
  } else {
    const folders = isPrivate ? topFolders(shown) : []
    const shelf = (id: string, title: string, items: MediaItem[]) => ({ id, title, count: items.length, cards: () => items.slice(0, ON_SHELF).map(onShelf) })
    const shelves = isPrivate ? [shelf(VIDEOS, 'Videos', videos)] : SHELVES.map(s => shelf(s.id, s.title, shown.filter(i => i.kind === s.id)))
    // After Films; a private library has one shelf before it.
    shelves.splice(isPrivate ? 1 : 2, 0, {
      id: LISTEN, title: 'Listen', count: heard.length,
      cards: () => heard.slice(0, ON_SHELF).map(f => <div key={f.key} className="w-52 sm:w-60 shrink-0 snap-start">{listenCard(f)}</div>),
    })
    body = (
      <div className="flex flex-col gap-7">
        {continueShelf}
        {folders.length > 0 && (
          <Shelf title="Folders" count={folders.length} onSeeAll={() => open({ see: FOLDERS })}>
            {folders.slice(0, ON_SHELF).map(f => <div key={f.name} className="w-52 sm:w-60 shrink-0 snap-start">{folderCard(f)}</div>)}
          </Shelf>
        )}
        {shelves.filter(s => s.count).map(s => (
          <Shelf key={s.id} title={s.title} count={s.count} onSeeAll={() => { open({ see: s.id }); window.scrollTo({ top: 0 }) }}>
            {s.cards()}
          </Shelf>
        ))}
        {!shown.length && !heard.length && (
          <EmptyState title="Nothing matches" message={fresh ? 'Everything that matches is watched.' : 'No title carries every genre you picked.'}
            action={{ label: 'Clear filters', onClick: () => change({ fresh: false, genres: [] }) }} />
        )}
      </div>
    )
  }

  // Storages that are never scanned have no titles here: a way into each.
  const foldersOnly = choice === ALL_STORAGES && video.length > 1 && !wall ? video.filter(s => s.browse_only) : []

  return (
    <div className="flex flex-col gap-5">
      <AwayBanner storage={here} />
      <WatchFilters
        where={here && video.length > 1 ? here.label : 'your library'}
        find={find}
        onFind={next => change({ find: next })}
        fresh={fresh}
        onFresh={next => change({ fresh: next })}
        genres={isPrivate || here?.browse_only ? [] : allGenres}
        picked={picked}
        onGenres={next => change({ genres: [...next] })}
      />
      {body}
      {foldersOnly.length > 0 && (
        <ul aria-label="Storages opened folder by folder" className="flex flex-col gap-1">
          {foldersOnly.map(s => (
            <li key={s.id}>
              <button type="button" onClick={() => setStorageChoice(s.id)} className="w-full min-h-11 flex items-center gap-2.5 px-3 py-2.5 rounded-box bg-base-200 hover:bg-base-300/70 text-left">
                <StorageGlyph storage={s} className="w-4.5 h-4.5 text-base-content/60" />
                <span className="text-sm font-medium">{s.label}</span>
                <span className="text-xs text-base-content/60">{s.state === 'offline' ? 'offline' : 'folders only'}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {sheet && !folderView && (
        <TitleSheet
          key={place.file}
          item={sheet}
          watched={watched}
          away={away}
          storageLabel={video.length > 1 ? labelOf : undefined}
          canSend={c => canSendFrom(storages, c.file.storage ?? 'local')}
          onPlay={play}
          onTransfer={setSending}
          canDelete={c => canDelete && deletable(storages.find(s => s.id === (c.file.storage ?? 'local')))}
          onDelete={setDeleting}
          onFix={() => setFixing(sheet.files)}
          onShowInFiles={() => {
            // On several storages, the first one that answers.
            const id = sheet.storages.find(s => !away.has(s)) ?? sheet.storages[0]
            const dir = commonDir(sheet.files.filter(f => (f.storage ?? 'local') === id).map(relOf))
            showFolder(id, dir)
          }}
          onClose={close}
        />
      )}
      {sending && <TransferPicker request={sending} onClose={() => setSending(null)} />}
      {fixing && <FixTitle files={fixing} onClose={() => setFixing(null)} />}
      {deleting && <DeleteFiles files={deleting} onClose={() => setDeleting(null)} onDeleted={() => {}} />}
    </div>
  )
}

/** "S1 E1 · 26 min left", "Next: S1 E3 · VF", "Next: 14 of 152". */
function whereTo({ item, episode, entry }: Continued, copy: Copy): string {
  const at = item.kind !== 'show' || !episode.number ? ''
    : item.private ? `${item.episodes.indexOf(episode) + 1} of ${item.episodes.length}` : `S${episode.season} E${episode.number}`
  if (entry) return [at, timeLeft(entry)].filter(Boolean).join(' · ')
  const lang = copy.file.lang && copy.file.lang !== 'other' && copy.file.lang.toUpperCase()
  return [`Next: ${at}`, lang].filter(Boolean).join(' · ')
}

/** What a folder of videos shows: the one under way in it, else its first. */
function topPicture(f: FolderCard, watched: Record<string, WatchEntry>): DownloadedFile {
  let last: { file: DownloadedFile; at: number } | undefined
  for (const file of f.files) {
    const e = watched[`file|${file.storage ?? 'local'}|${file.rel ?? file.path}`]
    if (e && !e.watched && e.updatedAt > (last?.at ?? 0)) last = { file, at: e.updatedAt }
  }
  return last?.file ?? f.files[0]
}

function WallHeader({ title, count: n, onBack, children }: { title: string; count: number; onBack?: () => void; children?: ReactNode }) {
  return (
    <div className="flex items-center gap-2.5 min-h-11">
      {onBack && (
        <button type="button" onClick={onBack} aria-label="Back to the shelves" className="hit relative btn btn-ghost btn-square btn-sm -ml-1.5">
          <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M15 5l-7 7 7 7" /></svg>
        </button>
      )}
      <h2 className="text-lg font-semibold tracking-tight">{title}</h2>
      <span className="text-sm text-base-content/60 tabular-nums" role="status">{n}</span>
      <div className="ml-auto">{children}</div>
    </div>
  )
}

/** Every card of a shelf, or of a search: the posters, then what only has a frame. */
function Wall({ title, items, found, sort, onSort, card, onBack, onClear }: {
  title: string
  items: MediaItem[]
  /** They answer a search, which has its own order. */
  found: boolean
  sort: SortKey
  onSort: (next: SortKey) => void
  card: (i: MediaItem) => ReactNode
  onBack: () => void
  onClear: () => void
}) {
  if (!items.length) return <EmptyState title="Nothing matches" message="No title and no file is named that way here." action={{ label: 'Clear', onClick: onClear }} />
  const sorted = found ? items : sortItems(items.map(i => ({ i, title: i.name, year: i.year || undefined, rating: i.rating || undefined, addedAt: i.mtime })), sort).map(r => r.i)
  const posters = sorted.filter(i => i.poster)
  const frames = sorted.filter(i => !i.poster)
  return (
    <section aria-label={title} className="flex flex-col gap-4">
      <WallHeader title={title} count={items.length} onBack={found ? undefined : onBack}>
        {!found && <SortSelect options={SORTS_FOR.saved} value={sort} onChange={onSort} />}
      </WallHeader>
      {posters.length > 0 && (
        <div className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-6 xl:grid-cols-8 gap-x-3 sm:gap-x-4 gap-y-5">
          {posters.map(card)}
        </div>
      )}
      {frames.length > 0 && (
        <>
          {posters.length > 0 && <h3 className="mt-3 font-semibold">Without a poster <span className="ml-1 text-sm font-normal text-base-content/60 tabular-nums">{frames.length}</span></h3>}
          <div className={FRAMES}>{frames.map(card)}</div>
        </>
      )}
    </section>
  )
}
