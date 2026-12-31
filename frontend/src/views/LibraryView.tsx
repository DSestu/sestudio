import { useEffect, useMemo, useState } from 'react'
import type { AppSettings } from '../api'
import { useActivityToast } from '../activityToast'
import { editList, entries as collectionEntries, useCollections, refKey, type CollectionEntry, type Edits, type ListName } from '../collections'
import ActivityToast from '../components/activity/ActivityToast'
import EmptyState from '../components/EmptyState'
import { VersionChip } from '../components/home/PosterStrip'
import FavouritesTab from '../components/library/FavouritesTab'
import OrderSheet from '../components/library/OrderSheet'
import { wide } from '../components/library/pictures'
import SelectionBar from '../components/library/SelectionBar'
import { sheetIcon } from '../components/library/sheetIcons'
import TitleActions, { type Action, type ActionsOf } from '../components/library/TitleActions'
import Toolbar from '../components/library/Toolbar'
import { artFor, askedAs, entryFor, goingDetail, goingProgress, playableFor } from '../components/library/watchingLabels'
import WatchingTab from '../components/library/WatchingTab'
import WatchlistTab from '../components/library/WatchlistTab'
import PageHeader from '../components/PageHeader'
import { SWIPE_PAGE, useSwipeTabs } from '../components/useSwipeTabs'
import { useDownloadedLibrary } from '../downloadedLibrary'
import { plainGenres } from '../genreFilter'
import { isFiltered, NO_FILTERS, passes, toggled, type Filters } from '../libraryFilters'
import { setLibraryLayout, useLibraryLayout } from '../libraryLayout'
import { goingShows, inOrder, onEach, ranked, savedShows, watchlistRows, type Going, type Kind, type RowId, type Saved } from '../libraryShows'
import { LISTEN_SOURCE, audioFolders, withNextHeard } from '../listen'
import { currentParams, patchParams, type Navigate } from '../nav'
import { cardFor, entryWithoutTimestamp, openWatching, type OpenTitle } from '../rowItems'
import { setSelectionActive } from '../selectionMode'
import { sortItems } from '../sortItems'
import { useMedia } from '../useMedia'
import { isReturning, useKeptTop, usePlace } from '../usePlace'
import { NO_METAS, useTitlesMeta, type TitleRef } from '../useTitlesMeta'
import { dismissMany, setWatched, undoable, useWatchState, watching } from '../watchState'

const TABS = [
  { id: 'watching', label: 'Watching' },
  { id: 'watchlist', label: 'Watchlist' },
  { id: 'favourites', label: 'Favourites' },
] as const
type LibraryTab = (typeof TABS)[number]['id']

/** What the count in the status line counts, per tab. */
const STATUS: Record<LibraryTab, string> = {
  watching: 'in progress',
  watchlist: 'saved',
  favourites: 'favourites',
}

const EMPTY_COPY: Record<LibraryTab, { title: string; message: string }> = {
  watching: {
    title: 'Nothing in progress',
    message: 'Episodes you start show up here so you can pick them back up.',
  },
  watchlist: {
    title: 'Your watchlist is empty',
    message: 'Use the ☆ control on any title to save it for later.',
  },
  favourites: {
    title: 'No favourites yet',
    message: 'Use the ♥ control on any title you love to keep it here.',
  },
}

/** Fewer favourites than this are found faster by looking. */
const MANY_FAVOURITES = 100

/** How each tab was left, for coming back from a title. In memory only: a search can name a private one. */
interface Left { filters: Record<LibraryTab, Filters>; favourite: string | null }
const fresh = (): Left => ({ filters: { watching: NO_FILTERS, watchlist: NO_FILTERS, favourites: NO_FILTERS }, favourite: null })
let left = fresh()

interface Props {
  settings: AppSettings
  onOpen: OpenTitle
  onNavigate: Navigate
}

/** What puts a change back. */
type Undo = () => Promise<unknown>

/** What is under way, what is to choose from, and what is loved: a page each (docs/SPEC-library.md). */
export default function LibraryView({ settings, onOpen, onNavigate }: Props) {
  // In the URL, so a link and the browser's Back open the tab they were on.
  const [tab, setTab] = useState<LibraryTab>(
    () => TABS.find(t => t.id === currentParams().get('tab'))?.id ?? 'watching',
  )
  const [now, setNow] = useState<Left>(() => (isReturning() ? left : fresh()))
  const keep = (next: Partial<Left>) => setNow(was => (left = { ...was, ...next }))
  const { place, open: goTo, close: goBack } = usePlace()
  const [selecting, setSelecting] = useState(false)
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set())
  const [actions, setActions] = useState<ActionsOf | null>(null)
  const [arranging, setArranging] = useState<'next' | 'order' | null>(null)
  const toast = useActivityToast()

  const collections = useCollections()
  const watch = useWatchState()
  const files = useDownloadedLibrary()
  const big = useMedia('(min-width: 640px)')
  const surface = big ? 'watchingWide' : 'watchingPhone'
  const layout = useLibraryLayout()[surface]

  // AppShell yields the dock's place while this is up.
  useEffect(() => {
    setSelectionActive(selecting)
    return () => setSelectionActive(false)
  }, [selecting])

  const going = useMemo(() => goingShows(withNextHeard(watching(watch), audioFolders(files, watch), watch)), [files, watch])
  const watchlist = useMemo(() => savedShows(collectionEntries('watchlist', collections), watch), [collections, watch])
  const favourites = useMemo(() => inOrder(savedShows(collectionEntries('favourites', collections), watch)), [collections, watch])
  const saved: Record<ListName, Saved[]> = { watchlist, favourites }
  const counts: Record<LibraryTab, number> = { watching: going.length, watchlist: watchlist.length, favourites: favourites.length }

  // A video is not in TMDB: a film of the same name would lend it its picture.
  const goingTitles = useMemo(() => going.filter(s => s.kind !== 'videos').map((s): TitleRef => ({ key: s.key, ...askedAs(s, files) })), [going, files])
  const titlesOf = (id: LibraryTab): TitleRef[] => id === 'watching'
    ? goingTitles
    : saved[id].map(s => ({ key: s.key, ...askedAs(s.entries[0], files) }))
  const titles = titlesOf(tab)
  const metasHere = useTitlesMeta(titles, settings.tmdb_configured)
  // The other tabs next: a page dragged into view already has its pictures.
  const metasNext = useTitlesMeta(
    TABS.filter(t => t.id !== tab).flatMap(t => titlesOf(t.id)),
    settings.tmdb_configured && (metasHere !== NO_METAS || !titles.length),
  )
  const metas = useMemo(() => new Map([...metasNext, ...metasHere]), [metasNext, metasHere])
  const waiting = settings.tmdb_configured && (tab === 'watchlist' ? metasHere : metasNext) === NO_METAS && watchlist.length > 0

  useKeptTop(`library|${place.see ?? ''}`, !(tab === 'watchlist' && waiting))

  const genresOf = (key: string) => plainGenres(metas.get(key)?.genres)

  /** What a tab shows, narrowed and in order: the open one, or the one it is dragged towards. */
  const lookAt = (id: LibraryTab) => {
    const f = now.filters[id]
    const ofAnyKind = going.filter(s => id === 'watching' && passes(f, { name: s.series, langs: [s.lang], genres: genresOf(s.key) }))
    const kinds: Record<Kind, number> = { series: 0, films: 0, videos: 0 }
    ofAnyKind.forEach(s => { kinds[s.kind] += 1 })
    const goingHere = sortItems(
      ofAnyKind.filter(s => f.kind === 'all' || s.kind === f.kind).map(s => ({
        ...s, title: s.series, rating: metas.get(s.key)?.rating,
        left: goingProgress(s) ? s.resume.duration - s.resume.position : undefined,
      })),
      f.sort,
    )
    const savedHere = id === 'watching' ? [] : saved[id].filter(s => passes(f, { name: s.name, langs: s.entries.map(e => e.lang), genres: genresOf(s.key) }))
    // A row opened whole is all there is on screen.
    const row = id === 'watchlist' && place.see ? watchlistRows(savedHere, metas)[place.see as RowId] : undefined
    const keys = (id === 'watching' ? goingHere : row?.length ? row : savedHere).map(s => s.key)
    return { f, kinds, goingHere, savedHere, keys }
  }
  const { keys: here } = lookAt(tab)
  const ticked = new Set(here.filter(k => picked.has(k)))

  const setFilters = (id: LibraryTab, next: Partial<Filters>) => keep({ filters: { ...now.filters, [id]: { ...now.filters[id], ...next } } })
  function stopSelecting() {
    setSelecting(false)
    setPicked(new Set())
  }
  function selectFrom(key?: string) {
    setSelecting(true)
    setPicked(new Set(key ? [key] : []))
  }
  function changeTab(next: LibraryTab) {
    setTab(next)
    patchParams({ tab: next === 'watching' ? undefined : next }, true)
    stopSelecting()
  }

  /** Makes a change and offers to undo it, or says it was not kept and offers to try again. */
  async function change(text: string, run: () => Promise<Undo>) {
    try {
      const undo = await run()
      toast.show({ text, run: () => void undo().catch(() => toast.show({ text: 'Not undone: the server did not answer', failed: true, run: () => void undo().catch(() => {}) })) })
    } catch {
      toast.show({ text: 'Not saved: the server did not answer', failed: true, run: () => void change(text, run) })
    }
  }
  const edit = (list: ListName, edits: Edits) => async (): Promise<Undo> => {
    const back = await editList(list, edits)
    return () => editList(list, back)
  }
  const howMany = (names: string[]) => (names.length === 1 ? names[0] : `${names.length} titles`)

  const removeGoing = (shows: Going[]) =>
    change(`Removed ${howMany(shows.map(s => s.series))}`, () => undoable(() => dismissMany(shows.flatMap(s => s.seasons))))
  const removeSaved = (list: ListName, shows: Saved[]) =>
    change(`Removed ${howMany(shows.map(s => s.name))}`, edit(list, onEach(shows, null)))
  const watchedGoing = (shows: Going[]) =>
    change(`Marked ${howMany(shows.map(s => s.series))} as watched`, () => undoable(() => shows.forEach(s => setWatched(playableFor(s), true))))
  /** The whole show: it leaves Watching too. A film is one record, so that one is marked. */
  const watchedSaved = (shows: Saved[]) => change(`Marked ${howMany(shows.map(s => s.name))} as watched`, async () => {
    const under = going.filter(g => shows.some(s => s.key === g.key))
    const undoWatch = await undoable(() => {
      under.filter(g => g.kind === 'films').forEach(g => setWatched(playableFor(g), true))
      return dismissMany(under.filter(g => g.kind !== 'films').flatMap(g => g.seasons))
    })
    const back = await editList('watchlist', onEach(shows, { seenAt: Date.now(), next: undefined }))
    return async () => {
      await editList('watchlist', back)
      await undoWatch()
    }
  })

  const openGoing = openWatching(onOpen)
  /** Goes on where it was left, else opens the season played last, else the first one saved. */
  const openSaved = (s: Saved) => {
    const under = s.state === 'started' && going.find(g => g.key === s.key)
    if (under) return openGoing(under)
    const entry = s.entries.find(e => e.season === s.lastSeason) ?? [...s.entries].sort((a, b) => a.season - b.season)[0]
    onOpen(cardFor(entry.series, entry.season, entry.poster_url, entry.page_url, entry.source), 0, entry.lang || settings.lang)
  }

  /** Puts a show in a list, or takes it out of it. */
  const saving = (key: string, name: string, list: ListName, entry: () => CollectionEntry): Action => {
    const label = list === 'watchlist' ? 'Watchlist' : 'Favourites'
    const known = saved[list].find(s => s.key === key)
    return {
      label: known ? `Remove from ${label}` : `Add to ${label}`,
      icon: list === 'watchlist' ? sheetIcon.watchlist : sheetIcon.favourite,
      onSelect: () => {
        const e = entry()
        void change(`${known ? 'Removed' : 'Added'} ${name} ${known ? 'from' : 'to'} ${label}`, edit(list, known ? onEach([known], null) : { [refKey(e)]: e }))
      },
    }
  }

  const rated = (key: string) => {
    const rating = metas.get(key)?.rating
    return rating ? <span>★ {rating.toFixed(1)}</span> : null
  }
  const actionsOfGoing = (s: Going, at: HTMLElement): ActionsOf => ({
    name: s.series, at,
    picture: wide(metas.get(s.key), 'w300') || artFor(s),
    facts: <>{rated(s.key)}<VersionChip lang={s.lang} />{goingDetail(s)}</>,
    actions: [
      { label: goingProgress(s) ? 'Resume' : 'Play', icon: sheetIcon.play, onSelect: () => openGoing(s) },
      { label: 'Mark as watched', icon: sheetIcon.watched, onSelect: () => void watchedGoing([s]) },
      // A folder of audio has no page to save.
      ...(s.source === LISTEN_SOURCE ? [] : (['watchlist', 'favourites'] as const).map(list => saving(s.key, s.series, list, () => ({ ...entryFor(s), addedAt: Date.now() })))),
      { label: 'Select several', icon: sheetIcon.select, onSelect: () => selectFrom(s.key) },
      { label: 'Remove from Watching', icon: sheetIcon.bin, onSelect: () => void removeGoing([s]) },
    ],
  })
  const actionsOfSaved = (list: ListName, s: Saved, at: HTMLElement): ActionsOf => {
    const meta = metas.get(s.key)
    const other = list === 'watchlist' ? 'favourites' : 'watchlist'
    const queued = watchlist.filter(o => o.next !== undefined).sort((a, b) => a.next! - b.next!)
    const inNext = s.next !== undefined
    return {
      name: s.name, at,
      picture: wide(meta, 'w300') || s.poster_url,
      facts: <>{rated(s.key)}{meta?.year ? <span>{meta.year}</span> : null}<span>{s.film ? 'Film' : 'Series'}</span><VersionChip lang={s.lang} /></>,
      actions: [
        { label: s.state === 'started' ? 'Resume' : s.state === 'finished' ? 'Watch again' : 'Watch', icon: sheetIcon.play, onSelect: () => openSaved(s) },
        ...(list === 'watchlist' ? [{
          label: inNext ? 'Take out of Next' : 'Add to Next',
          icon: inNext ? sheetIcon.remove : sheetIcon.add,
          onSelect: () => void change(`${inNext ? 'Took' : 'Added'} ${s.name} ${inNext ? 'out of' : 'to'} Next`, edit('watchlist', ranked(inNext ? queued.filter(o => o !== s) : [...queued, s], watchlist, 'next'))),
        }] : []),
        saving(s.key, s.name, other, () => ({ ...entryWithoutTimestamp(s.entries[0]), addedAt: Date.now() })),
        ...(list === 'watchlist' && s.state !== 'finished' ? [{ label: 'Mark as watched', icon: sheetIcon.watched, onSelect: () => void watchedSaved([s]) }] : []),
        ...(list === 'watchlist' && s.marked ? [{ label: 'Mark as not watched', icon: sheetIcon.watched, onSelect: () => void change(`Marked ${s.name} as not watched`, edit('watchlist', onEach([s], { seenAt: undefined }))) }] : []),
        { label: 'Select several', icon: sheetIcon.select, onSelect: () => selectFrom(s.key) },
        { label: `Remove from ${list === 'watchlist' ? 'Watchlist' : 'Favourites'}`, icon: sheetIcon.bin, onSelect: () => void removeSaved(list, [s]) },
      ],
    }
  }

  const pickOne = (key: string) => {
    const next = toggled(picked, key)
    // Unticking the last title on screen is done selecting.
    if (here.some(k => next.has(k))) setPicked(next)
    else stopSelecting()
  }
  const picking = { selecting, picked: ticked, onPick: pickOne }
  const removePicked = () => {
    void (tab === 'watching' ? removeGoing(going.filter(s => ticked.has(s.key))) : removeSaved(tab, saved[tab].filter(s => ticked.has(s.key))))
    stopSelecting()
  }
  const watchPicked = () => {
    void (tab === 'watching' ? watchedGoing(going.filter(s => ticked.has(s.key))) : watchedSaved(watchlist.filter(s => ticked.has(s.key))))
    stopSelecting()
  }

  const page = (id: LibraryTab) => {
    const label = TABS.find(t => t.id === id)!.label
    const { f, kinds, goingHere, savedHere, keys } = lookAt(id)
    let body
    if (counts[id] === 0) {
      body = <EmptyState title={EMPTY_COPY[id].title} message={EMPTY_COPY[id].message} action={{ label: 'Search', onClick: () => onNavigate('search') }} />
    } else if (!keys.length) {
      body = (
        <EmptyState
          title={f.find.trim() ? `Nothing here matches “${f.find.trim()}”` : 'No title matches those filters'}
          message="It may be on another tab, or not saved yet."
          action={{ label: 'Clear filters', onClick: () => setFilters(id, { ...NO_FILTERS, sort: f.sort }) }}
        />
      )
    } else if (id === 'watching') {
      body = (
        <WatchingTab {...picking} shows={goingHere} metas={metas} files={files} filters={f} onOlder={older => setFilters(id, { older })} layout={layout}
          onOpen={openGoing} onActions={(s, at) => setActions(actionsOfGoing(s, at))} />
      )
    } else if (id === 'watchlist') {
      body = (
        <WatchlistTab {...picking} shows={savedHere} metas={metas} files={files} waiting={waiting}
          see={place.see} onSee={see => { goTo({ see }); window.scrollTo({ top: 0 }) }} onBack={goBack} onEdit={() => setArranging('next')}
          onOpen={openSaved} onActions={(s, at) => setActions(actionsOfSaved(id, s, at))} />
      )
    } else {
      body = (
        <FavouritesTab {...picking} shows={savedHere} metas={metas} open={now.favourite} onShow={favourite => keep({ favourite })}
          onArrange={() => setArranging('order')} onWatch={openSaved} onRemove={s => void removeSaved(id, [s])}
          onSearch={q => onNavigate('search', { q })} onActions={(s, at) => setActions(actionsOfSaved(id, s, at))} />
      )
    }
    return (
      <div role="tabpanel" id={`library-panel-${id}`} aria-label={label} tabIndex={0} className="flex flex-col gap-5 outline-none">
        {counts[id] > 0 && (id !== 'favourites' || counts[id] >= MANY_FAVOURITES || isFiltered(f)) && (
          <Toolbar
            where={label} filters={f} onFilters={next => setFilters(id, next)} shown={keys.length}
            genres={titlesOf(id).map(t => genresOf(t.key))}
            selecting={selecting} onSelect={() => selectFrom()}
            {...(id === 'watching' && { kinds, layout, onLayout: next => setLibraryLayout(surface, next) })}
          />
        )}
        {body}
      </div>
    )
  }
  const { pager, pick, pill } = useSwipeTabs({ tabs: TABS, tab, onTab: changeTab, page, keep: false, className: SWIPE_PAGE })

  const arranged = arranging === 'next' ? watchlistRows(watchlist, metas).next : favourites
  return (
    <div className="flex flex-col gap-5">
      {/* The page name and its tabs live in the top card. */}
      <PageHeader
        title="Library"
        status={<><em className="not-italic text-primary font-semibold">{counts[tab]}</em> {STATUS[tab]}</>}
        tabs={TABS.map(t => ({ ...t }))}
        tab={tab}
        onTab={pick}
        pillRef={pill}
      />
      {pager}

      <TitleActions target={actions} onClose={() => setActions(null)} />
      {arranging && (
        <OrderSheet
          title={arranging === 'next' ? 'Next, in your order' : 'Arrange your favourites'}
          shows={arranged}
          takeOut={arranging === 'next' ? 'Take out of Next' : undefined}
          onClose={order => {
            setArranging(null)
            const [list, all] = arranging === 'next' ? ['watchlist', watchlist] as const : ['favourites', favourites] as const
            if (order) void change('Order saved', edit(list, ranked(order, all, arranging)))
          }}
        />
      )}
      {selecting && (
        <SelectionBar
          count={ticked.size}
          all={here.length}
          onAll={() => (ticked.size === here.length ? stopSelecting() : setPicked(new Set(here)))}
          onWatched={tab === 'favourites' ? undefined : watchPicked}
          onRemove={removePicked}
          onCancel={stopSelecting}
        />
      )}
      <ActivityToast note={toast.note} onAct={toast.act} />
    </div>
  )
}
